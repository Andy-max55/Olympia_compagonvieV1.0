"""Services partagés d'authentification : émission de sessions, rotation refresh token, OTP."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from fastapi import HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    generate_otp_code,
    set_refresh_cookie,
    sha256_hex,
)
from app.models.auth import AuthIdentity, PasskeyCredential, RefreshToken, VerificationToken
from app.models.user import User
from app.schemas.auth import TokenResponse, UserPublic

OTP_EXPIRE_MINUTES = 15
OTP_MAX_ATTEMPTS = 5


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def build_user_public(user: User, db: Session) -> UserPublic:
    """Construit la vue publique enrichie (jamais de password_hash)."""
    uid = str(user.id)
    providers = [
        str(row.provider)
        for row in db.query(AuthIdentity.provider).filter(AuthIdentity.user_id == uid).all()
    ]
    passkey_count = (
        db.query(PasskeyCredential).filter(PasskeyCredential.user_id == uid).count()
    )
    return UserPublic(
        id=UUID(uid),
        nom=str(user.nom),
        email=str(user.email),
        preferences=dict(user.preferences) if isinstance(user.preferences, dict) else {},
        email_verified=bool(user.email_verified),
        has_password=bool(user.password_hash),
        linked_providers=sorted(set(providers)),
        passkey_count=passkey_count,
    )


def issue_session(
    *,
    user: User,
    db: Session,
    request: Request,
    response: Response,
    remember_me: bool = False,
    family_id: str | None = None,
    dev_code: str | None = None,
) -> TokenResponse:
    """Émet un Access Token JWT + pose un Refresh Token rotatif en cookie HttpOnly."""
    days = (
        settings.REFRESH_TOKEN_REMEMBER_DAYS
        if remember_me
        else settings.REFRESH_TOKEN_EXPIRE_DAYS
    )
    max_age_seconds = days * 86400
    raw_refresh = generate_opaque_token()
    now = datetime.now(timezone.utc)
    ua = (request.headers.get("user-agent") or "")[:200]

    db.add(
        RefreshToken(
            id=str(uuid4()),
            user_id=str(user.id),
            token_hash=sha256_hex(raw_refresh),
            family_id=family_id or str(uuid4()),
            user_agent=ua,
            expires_at=now + timedelta(seconds=max_age_seconds),
            revoked_at=None,
            created_at=now,
        )
    )
    db.commit()
    set_refresh_cookie(response, raw_refresh, max_age_seconds)
    access_token = create_access_token(str(user.id))
    return TokenResponse(
        access_token=access_token,
        user=build_user_public(user, db),
        dev_code=dev_code,
    )


def revoke_all_user_sessions(db: Session, user_id: str) -> None:
    """Révoque immédiatement tous les refresh tokens actifs d'un utilisateur."""
    now = datetime.now(timezone.utc)
    rows = (
        db.query(RefreshToken)
        .filter(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .all()
    )
    for row in rows:
        row.revoked_at = now
    db.commit()


def create_otp_token(
    *,
    db: Session,
    email: str,
    purpose: str,
    user_id: str | None = None,
) -> str:
    """Invalide les anciens codes du même type et génère un nouvel OTP 6 chiffres haché."""
    normalized_email = email.strip().lower()
    now = datetime.now(timezone.utc)

    # Invalide les anciens codes non consommés pour le même (email, purpose).
    old_rows = (
        db.query(VerificationToken)
        .filter(
            VerificationToken.email == normalized_email,
            VerificationToken.purpose == purpose,
            VerificationToken.consumed_at.is_(None),
        )
        .all()
    )
    for row in old_rows:
        row.consumed_at = now

    raw_code = generate_otp_code()
    db.add(
        VerificationToken(
            user_id=user_id,
            email=normalized_email,
            purpose=purpose,
            code_hash=sha256_hex(raw_code),
            attempts=0,
            expires_at=now + timedelta(minutes=OTP_EXPIRE_MINUTES),
            consumed_at=None,
            created_at=now,
        )
    )
    db.commit()
    return raw_code


def consume_otp_token(
    *,
    db: Session,
    email: str,
    purpose: str,
    code: str,
) -> VerificationToken:
    """Vérifie un code OTP (expiration, max 5 essais, usage unique) et le consomme."""
    normalized_email = email.strip().lower()
    now = datetime.now(timezone.utc)

    token_row = (
        db.query(VerificationToken)
        .filter(
            VerificationToken.email == normalized_email,
            VerificationToken.purpose == purpose,
            VerificationToken.consumed_at.is_(None),
        )
        .order_by(VerificationToken.id.desc())
        .first()
    )
    if token_row is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Code invalide ou expiré.",
        )

    if _ensure_utc(token_row.expires_at) < now:
        token_row.consumed_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ce code a expiré. Demande un nouveau code.",
        )

    if token_row.attempts >= OTP_MAX_ATTEMPTS:
        token_row.consumed_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Trop d'essais incorrects. Demande un nouveau code.",
        )

    if sha256_hex(code.strip()) != str(token_row.code_hash):
        token_row.attempts += 1
        if token_row.attempts >= OTP_MAX_ATTEMPTS:
            token_row.consumed_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Code invalide ou expiré.",
        )

    token_row.consumed_at = now
    db.commit()
    return token_row
