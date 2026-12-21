"""Sécurité applicative : hachage de mots de passe (PBKDF2) et JWT HS256."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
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

_AUTH_ERROR = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Authentification invalide ou expirée.",
    headers={"WWW-Authenticate": "Bearer"},
)

bearer_scheme = HTTPBearer(auto_error=False)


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


# Hash factice généré une fois au chargement pour limiter les attaques temporelles
# lorsqu'un e-mail inconnu est testé sur /api/auth/login.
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
