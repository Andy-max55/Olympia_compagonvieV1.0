"""Schémas Pydantic complets d'authentification, OTP, OAuth, Passkeys et Mon Compte."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.schemas.user import validate_preferences_payload

_OTP_RE = re.compile(r"^\d{6}$")


def _clean_email_value(value: object) -> object:
    if isinstance(value, str):
        return value.strip().lower()
    return value


def _validate_otp_code(value: str) -> str:
    cleaned = value.strip()
    if not _OTP_RE.fullmatch(cleaned):
        raise ValueError("Le code doit contenir exactement 6 chiffres.")
    return cleaned


class RegisterRequest(BaseModel):
    """Payload d'inscription. L'identifiant est toujours généré côté serveur."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    nom: str = Field(..., min_length=1, max_length=120, description="Nom affiché.")
    email: EmailStr = Field(..., description="Adresse e-mail unique.")
    password: str = Field(..., min_length=8, max_length=128, description="Mot de passe.")
    remember_me: bool = Field(default=True, description="Prolonge la session à 30 jours.")
    preferences: dict[str, Any] = Field(
        default_factory=dict,
        description="Préférences sportives optionnelles.",
    )

    @field_validator("nom")
    @classmethod
    def _clean_nom(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Le nom ne peut pas être vide.")
        return cleaned

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        return _clean_email_value(value)

    @field_validator("password")
    @classmethod
    def _non_blank_password(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Le mot de passe ne peut pas être composé uniquement d'espaces.")
        return value

    @field_validator("preferences")
    @classmethod
    def _valid_preferences_keys(cls, value: dict[str, Any]) -> dict[str, Any]:
        return validate_preferences_payload(value)


class LoginRequest(BaseModel):
    """Payload de connexion par e-mail et mot de passe."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    email: EmailStr = Field(..., description="Adresse e-mail du compte.")
    password: str = Field(..., min_length=1, max_length=128, description="Mot de passe.")
    remember_me: bool = Field(default=False, description="Session étendue 30 jours.")

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        return _clean_email_value(value)


class UserPublic(BaseModel):
    """Représentation publique d'un utilisateur (jamais de password_hash)."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    nom: str
    email: EmailStr
    preferences: dict[str, Any]
    email_verified: bool = False
    has_password: bool = True
    linked_providers: list[str] = Field(default_factory=list)
    passkey_count: int = 0


class TokenResponse(BaseModel):
    """Réponse retournée après authentification réussie."""

    model_config = ConfigDict(extra="forbid")

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserPublic
    dev_code: str | None = None


class MessageResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str
    dev_code: str | None = None


class AuthProvidersResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    google_enabled: bool
    apple_enabled: bool
    magic_link_enabled: bool
    passkeys_enabled: bool
    dev_mailer: bool


class VerifyEmailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    email: EmailStr
    code: str

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        return _clean_email_value(value)

    @field_validator("code")
    @classmethod
    def _valid_code(cls, value: str) -> str:
        return _validate_otp_code(value)


class EmailOnlyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    email: EmailStr

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        return _clean_email_value(value)


class ResetPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    email: EmailStr
    code: str
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        return _clean_email_value(value)

    @field_validator("code")
    @classmethod
    def _valid_code(cls, value: str) -> str:
        return _validate_otp_code(value)

    @field_validator("new_password")
    @classmethod
    def _non_blank_pw(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Le mot de passe ne peut pas être composé uniquement d'espaces.")
        return value


class MagicLinkVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    email: EmailStr
    code: str
    nom: str | None = Field(default=None, max_length=120)
    remember_me: bool = False

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        return _clean_email_value(value)

    @field_validator("code")
    @classmethod
    def _valid_code(cls, value: str) -> str:
        return _validate_otp_code(value)


class ProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nom: str | None = Field(default=None, min_length=1, max_length=120)
    preferences: dict[str, Any] | None = None

    @field_validator("preferences")
    @classmethod
    def _valid_prefs(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return None
        return validate_preferences_payload(value)


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    current_password: str | None = Field(default=None, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _non_blank_pw(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Le mot de passe ne peut pas être composé uniquement d'espaces.")
        return value


class DeleteAccountRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    confirmation: Literal["SUPPRIMER"]


class PasskeyItemPublic(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    label: str
    created_at: datetime
    last_used_at: datetime | None


class PasskeyRegisterVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_token: str = Field(..., min_length=10, max_length=2048)
    credential: dict[str, Any]
    label: str = Field(default="Mon appareil", min_length=1, max_length=80)


class PasskeyLoginOptionsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    email: EmailStr | None = None

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        return _clean_email_value(value)


class PasskeyLoginVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_token: str = Field(..., min_length=10, max_length=2048)
    credential: dict[str, Any]
    remember_me: bool = False
