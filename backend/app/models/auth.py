"""Modèles ORM de sécurité & authentification multi-méthodes (Sessions, OTP, OAuth, Passkeys)."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import JSON, Column, DateTime, Integer, String, UniqueConstraint

from app.core.database import Base


class RefreshToken(Base):
    """Session persistante révocable stockée hachée (SHA-256) avec rotation par famille."""

    __tablename__ = "refresh_tokens"

    id = Column(String, primary_key=True, default=lambda: str(uuid4()))
    user_id = Column(String, nullable=False, index=True)
    token_hash = Column(String(64), unique=True, nullable=False, index=True)
    family_id = Column(String, nullable=False, index=True)
    user_agent = Column(String(200), nullable=False, default="")
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, nullable=True)
    created_at = Column(
        DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class VerificationToken(Base):
    """Code OTP 6 chiffres haché pour vérification d'e-mail, reset mot de passe et lien magique."""

    __tablename__ = "verification_tokens"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(String, nullable=True, index=True)
    email = Column(String, nullable=False, index=True)
    purpose = Column(String(32), nullable=False, index=True)  # email_verify | password_reset | magic_link
    code_hash = Column(String(64), nullable=False)
    attempts = Column(Integer, nullable=False, default=0)
    expires_at = Column(DateTime, nullable=False)
    consumed_at = Column(DateTime, nullable=True)
    created_at = Column(
        DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class AuthIdentity(Base):
    """Liaison OAuth externe (Google / Apple) rattachée à un utilisateur Olympia."""

    __tablename__ = "auth_identities"
    __table_args__ = (
        UniqueConstraint("provider", "provider_user_id", name="uq_auth_identity_provider_sub"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(String, nullable=False, index=True)
    provider = Column(String(32), nullable=False)  # google | apple
    provider_user_id = Column(String(255), nullable=False)
    email = Column(String(255), nullable=False, default="")
    created_at = Column(
        DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class PasskeyCredential(Base):
    """Clé publique WebAuthn (Face ID, Touch ID, Windows Hello) rattachée à un utilisateur."""

    __tablename__ = "passkey_credentials"

    id = Column(String, primary_key=True, default=lambda: str(uuid4()))
    user_id = Column(String, nullable=False, index=True)
    credential_id = Column(String(512), unique=True, nullable=False, index=True)
    public_key = Column(String(1024), nullable=False)
    sign_count = Column(Integer, nullable=False, default=0)
    label = Column(String(80), nullable=False, default="Mon appareil")
    transports = Column(JSON, nullable=False, default=list)
    created_at = Column(
        DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    last_used_at = Column(DateTime, nullable=True)
