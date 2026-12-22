"""Sécurité applicative : PBKDF2, JWT HS256, Cookies HttpOnly, OTP & States signés."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.models.user import User

_PBKDF2_ALGORITHM = "pbkdf2_sha256"
_PBKDF2_ITERATIONS = 600_000
_SALT_BYTES = 16
_JWT_ALGORITHM = "HS256"
_JWT_ISSUER = "olympia-api"

REFRESH_COOKIE_NAME = "olympia_refresh"

_AUTH_ERROR = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Authentification invalide ou expirée.",
    headers={"WWW-Authenticate": "Bearer"},
)

bearer_scheme = HTTPBearer(auto_error=False)


def sha256_hex(raw: str) -> str:
    """Retourne l'empreinte SHA-256 hexadécimale d'un jeton ou code OTP."""
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def generate_otp_code() -> str:
    """Génère un code numérique cryptographiquement sûr à 6 chiffres."""
    return f"{secrets.randbelow(1_000_000):06d}"


def generate_opaque_token() -> str:
    """Génère un jeton opaque haute entropie (pour refresh token / PKCE)."""
    return secrets.token_urlsafe(48)


def hash_password(password: str) -> str:
    """Hache un mot de passe avec PBKDF2-HMAC-SHA256 et sel aléatoire."""
    salt = secrets.token_bytes(_SALT_BYTES)
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        _PBKDF2_ITERATIONS,
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    dk_b64 = base64.b64encode(derived).decode("ascii")
    return f"{_PBKDF2_ALGORITHM}${_PBKDF2_ITERATIONS}${salt_b64}${dk_b64}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Vérifie un mot de passe en temps constant contre le hash stocké."""
    if not stored_hash or not isinstance(stored_hash, str):
        return False
    parts = stored_hash.split("$")
    if len(parts) != 4 or parts[0] != _PBKDF2_ALGORITHM:
        return False
    try:
        iterations = int(parts[1])
        salt = base64.b64decode(parts[2].encode("ascii"), validate=True)
        expected_dk = base64.b64decode(parts[3].encode("ascii"), validate=True)
    except (ValueError, TypeError):
        return False
    if iterations < 100_000 or not salt or not expected_dk:
        return False
    candidate_dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
    )
    return hmac.compare_digest(candidate_dk, expected_dk)


_DUMMY_PASSWORD_HASH: str = hash_password(secrets.token_urlsafe(24))


def dummy_verify_password(password: str) -> None:
    """Exécute un calcul PBKDF2 factice pour égaliser le temps de réponse."""
    verify_password(password, _DUMMY_PASSWORD_HASH)


def create_access_token(user_id: str) -> str:
    """Émet un JWT signé HS256 lié à un UUID utilisateur."""
    canonical_id = str(UUID(str(user_id)))
    now = datetime.now(timezone.utc)
    payload = {
        "sub": canonical_id,
        "iss": _JWT_ISSUER,
        "iat": now,
        "exp": now + timedelta(minutes=settings.JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=_JWT_ALGORITHM)


def decode_access_token(token: str) -> str:
    """Vérifie la signature, l'émetteur et l'expiration du JWT et renvoie le user_id."""
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[_JWT_ALGORITHM],
            issuer=_JWT_ISSUER,
            options={"require": ["exp", "iat", "sub", "iss"]},
        )
        subject = payload.get("sub")
        if not isinstance(subject, str):
            raise _AUTH_ERROR
        return str(UUID(subject))
    except HTTPException:
        raise
    except (jwt.PyJWTError, ValueError, TypeError):
        raise _AUTH_ERROR from None


def create_signed_state(data: dict[str, Any], expires_seconds: int = 600) -> str:
    """Signe un jeton temporaire (OAuth state/PKCE ou challenge WebAuthn)."""
    now = datetime.now(timezone.utc)
    payload = {
        **data,
        "iss": f"{_JWT_ISSUER}:state",
        "iat": now,
        "exp": now + timedelta(seconds=expires_seconds),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=_JWT_ALGORITHM)


def verify_signed_state(token: str, expected_purpose: str) -> dict[str, Any]:
    """Vérifie un jeton temporaire signé et son ``purpose``."""
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[_JWT_ALGORITHM],
            issuer=f"{_JWT_ISSUER}:state",
            options={"require": ["exp", "iat", "iss", "purpose"]},
        )
        if payload.get("purpose") != expected_purpose:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Jeton de vérification invalide.",
            )
        return payload
    except HTTPException:
        raise
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Session temporaire expirée ou invalide. Recommence l'opération.",
        ) from None


def set_refresh_cookie(response: Response, raw_token: str, max_age_seconds: int) -> None:
    """Pose le refresh token dans un cookie HttpOnly (inaccessible au JavaScript)."""
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_token,
        max_age=max_age_seconds,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path="/api/auth",
    )


def clear_refresh_cookie(response: Response) -> None:
    """Supprime le cookie HttpOnly de session."""
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path="/api/auth",
    )


def get_current_user_id(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> str:
    """Extrait et vérifie le user_id uniquement depuis le header Authorization Bearer."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _AUTH_ERROR
    return decode_access_token(credentials.credentials)


def get_current_user(
    user_id: Annotated[str, Depends(get_current_user_id)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    """Charge l'utilisateur authentifié depuis la base avant tout traitement métier."""
    user = db.get(User, user_id)
    if user is None:
        raise _AUTH_ERROR
    return user
