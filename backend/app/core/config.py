"""Chargement centralisé de la configuration applicative.

Les valeurs proviennent exclusivement de l'environnement (variables
système ou fichier ``.env``). Aucun secret ni origine CORS permissive
n'est figé dans le code source.
"""

from __future__ import annotations

from pathlib import Path
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_BACKEND_ROOT: Path = Path(__file__).resolve().parents[2]
_REPO_ROOT: Path = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Paramètres d'exécution chargés depuis l'environnement.

    Les paramètres de sécurité (origines, mode debug, nom, clé JWT) sont
    obligatoires. ``GOOGLE_API_KEY`` est optionnelle : aucune clé
    n'est jamais figée dans le code.
    """

    model_config = SettingsConfigDict(
        env_file=(str(_REPO_ROOT / ".env"), str(_BACKEND_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )

    APP_NAME: str = Field(
        ...,
        min_length=1,
        description="Nom public de l'application.",
    )
    DEBUG_MODE: bool = Field(
        ...,
        description=(
            "Active le mode diagnostic. Doit rester False hors environnement "
            "de développement contrôlé."
        ),
    )
    ALLOWED_ORIGINS: Annotated[list[str], NoDecode] = Field(
        ...,
        min_length=1,
        description="Origines CORS autorisées. Jamais de joker '*'.",
    )
    GOOGLE_API_KEY: str | None = Field(
        default=None,
        description="Clé API Google Gemini, fournie uniquement par l'environnement.",
    )
    JWT_SECRET_KEY: str = Field(
        ...,
        min_length=32,
        description="Clé secrète HMAC-SHA256 (>= 32 caractères) pour signer les JWT.",
    )
    JWT_EXPIRE_MINUTES: int = Field(
        default=1440,
        ge=5,
        le=10080,
        description="Durée de validité d'un jeton JWT en minutes (5 min à 7 jours).",
    )

    @field_validator("GOOGLE_API_KEY", mode="before")
    @classmethod
    def _normalize_google_api_key(cls, value: object) -> object:
        """Traite une clé vide comme absente, sans valeur de repli."""
        if value is None:
            return None
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("JWT_SECRET_KEY", mode="before")
    @classmethod
    def _validate_jwt_secret_key(cls, value: object) -> object:
        """Refuse une clé JWT absente, vide ou trop courte après suppression d'espaces."""
        if not isinstance(value, str):
            return value
        cleaned = value.strip()
        if len(cleaned) < 32:
            raise ValueError("JWT_SECRET_KEY doit contenir au moins 32 caractères.")
        return cleaned

    @field_validator("APP_NAME", mode="before")
    @classmethod
    def _strip_app_name(cls, value: object) -> object:
        """Normalise le nom d'application sans introduire de défaut."""
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("ALLOWED_ORIGINS", mode="before")
    @classmethod
    def _parse_allowed_origins(cls, value: object) -> object:
        """Accepte une liste JSON ou une chaîne d'origines séparées par des virgules."""
        if isinstance(value, str):
            origins: list[str] = [
                origin.strip() for origin in value.split(",") if origin.strip()
            ]
            return origins
        return value

    @field_validator("ALLOWED_ORIGINS")
    @classmethod
    def _reject_unsafe_origins(cls, origins: list[str]) -> list[str]:
        """Refuse les origines vides, le joker CORS et les schémas non HTTP(S)."""
        sanitized: list[str] = []
        for origin in origins:
            candidate: str = origin.strip()
            if not candidate:
                raise ValueError("Une origine CORS ne peut pas être vide.")
            if candidate == "*":
                raise ValueError(
                    "L'origine CORS '*' est interdite : elle expose l'API à tout domaine."
                )
            if not (
                candidate.startswith("https://")
                or candidate.startswith("http://localhost")
                or candidate.startswith("http://127.0.0.1")
            ):
                raise ValueError(
                    f"Origine CORS non autorisée : {candidate!r}. "
                    "Seuls HTTPS et le loopback HTTP de développement sont acceptés."
                )
            sanitized.append(candidate)
        return sanitized


settings: Settings = Settings()
