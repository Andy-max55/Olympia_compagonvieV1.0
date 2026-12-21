"""Schémas Pydantic d'authentification et de profil public."""

from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.schemas.user import validate_preferences_payload


class RegisterRequest(BaseModel):
    """Payload d'inscription. L'identifiant est toujours généré côté serveur."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)

    nom: str = Field(..., min_length=1, max_length=120, description="Nom affiché.")
    email: EmailStr = Field(..., description="Adresse e-mail unique.")
    password: str = Field(..., min_length=8, max_length=128, description="Mot de passe.")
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
        if isinstance(value, str):
            return value.strip().lower()
        return value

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

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower()
        return value


class UserPublic(BaseModel):
    """Représentation publique d'un utilisateur (jamais de password_hash)."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    nom: str
    email: EmailStr
    preferences: dict[str, Any]


class TokenResponse(BaseModel):
    """Réponse retournée après inscription ou connexion réussie."""

    model_config = ConfigDict(extra="forbid")

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserPublic
