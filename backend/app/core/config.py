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


def _empty_to_none(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str) and not value.strip():
        return None
    return value.strip() if isinstance(value, str) else value


class Settings(BaseSettings):
    """Paramètres d'exécution chargés depuis l'environnement."""

    model_config = SettingsConfigDict(
        env_file=(str(_REPO_ROOT / ".env"), str(_BACKEND_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )

    APP_NAME: str = Field(..., min_length=1, description="Nom public de l'application.")
    DEBUG_MODE: bool = Field(..., description="Active le mode diagnostic local.")
    ALLOWED_ORIGINS: Annotated[list[str], NoDecode] = Field(
        ...,
        min_length=1,
        description="Origines CORS autorisées. Jamais de joker '*'.",
    )
    FRONTEND_URL: str = Field(
        default="http://localhost:5173",
        description="URL publique du frontend React (pour redirections OAuth / liens).",
    )
    GOOGLE_API_KEY: str | None = Field(
        default=None,
        description="Clé API Google Gemini, fournie uniquement par l'environnement.",
    )
    DATABASE_URL: str | None = Field(
        default=None,
        description=(
            "URL SQLAlchemy/PostgreSQL (ex: Neon postgresql://...?sslmode=require). "
            "Laisser vide en local pour utiliser SQLite (backend/compagnon.db)."
        ),
    )
    JWT_SECRET_KEY: str = Field(
        ...,
        min_length=32,
        description="Clé secrète HMAC-SHA256 (>= 32 caractères) pour signer les JWT.",
    )
    JWT_EXPIRE_MINUTES: int = Field(
        default=15,
        ge=5,
        le=10080,
        description="Durée de validité d'un access token JWT en minutes.",
    )
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7, ge=1, le=90)
    REFRESH_TOKEN_REMEMBER_DAYS: int = Field(default=30, ge=7, le=180)
    COOKIE_SECURE: bool = Field(
        default=False,
        description="Passer à True en production HTTPS.",
    )

    # Mailer transactionnel (Brevo ou Resend API en prod, console dev si absent)
    BREVO_API_KEY: str | None = Field(default=None)
    RESEND_API_KEY: str | None = Field(default=None)
    EMAIL_FROM: str = Field(default="Olympia <no-reply@olympia.local>")
    VERIFY_EMAIL_DNS: bool = Field(
        default=True,
        description="Vérifie l'existence DNS/MX réelle du domaine e-mail à l'inscription.",
    )

    # Rate limiting distribué (Upstash Redis REST API — fallback mémoire en local)
    UPSTASH_REDIS_REST_URL: str | None = Field(default=None)
    UPSTASH_REDIS_REST_TOKEN: str | None = Field(default=None)

    # Observabilité & monitoring d'erreurs (Sentry — désactivé si vide)
    SENTRY_DSN: str | None = Field(default=None)
    ENVIRONMENT: str = Field(default="development")

    # Google OAuth 2.0 (PKCE)
    GOOGLE_OAUTH_CLIENT_ID: str | None = Field(default=None)
    GOOGLE_OAUTH_CLIENT_SECRET: str | None = Field(default=None)
    GOOGLE_OAUTH_REDIRECT_URI: str | None = Field(default=None)

    # Sign in with Apple (OIDC)
    APPLE_OAUTH_CLIENT_ID: str | None = Field(default=None)
    APPLE_OAUTH_TEAM_ID: str | None = Field(default=None)
    APPLE_OAUTH_KEY_ID: str | None = Field(default=None)
    APPLE_OAUTH_PRIVATE_KEY: str | None = Field(default=None)
    APPLE_OAUTH_REDIRECT_URI: str | None = Field(default=None)

    # WebAuthn / Passkeys
    WEBAUTHN_RP_ID: str = Field(default="localhost")
    WEBAUTHN_RP_NAME: str = Field(default="Olympia")
    WEBAUTHN_ORIGIN: str = Field(default="http://localhost:5173")

    @field_validator(
        "GOOGLE_API_KEY",
        "DATABASE_URL",
        "BREVO_API_KEY",
        "RESEND_API_KEY",
        "UPSTASH_REDIS_REST_URL",
        "UPSTASH_REDIS_REST_TOKEN",
        "SENTRY_DSN",
        "GOOGLE_OAUTH_CLIENT_ID",
        "GOOGLE_OAUTH_CLIENT_SECRET",
        "GOOGLE_OAUTH_REDIRECT_URI",
        "APPLE_OAUTH_CLIENT_ID",
        "APPLE_OAUTH_TEAM_ID",
        "APPLE_OAUTH_KEY_ID",
        "APPLE_OAUTH_PRIVATE_KEY",
        "APPLE_OAUTH_REDIRECT_URI",
        mode="before",
    )
    @classmethod
    def _normalize_optional_secrets(cls, value: object) -> object:
        return _empty_to_none(value)

    @field_validator("DATABASE_URL")
    @classmethod
    def _normalize_database_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value.startswith("postgres://"):
            return "postgresql+psycopg://" + value[len("postgres://") :]
        if value.startswith("postgresql://"):
            return "postgresql+psycopg://" + value[len("postgresql://") :]
        if value.startswith("postgresql+psycopg://") or value.startswith("sqlite:///"):
            return value
        raise ValueError(
            "DATABASE_URL non supportée : utiliser postgresql:// (Neon/Postgres) ou sqlite:///."
        )

    @field_validator("UPSTASH_REDIS_REST_URL")
    @classmethod
    def _validate_upstash_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.rstrip("/")
        if not cleaned.startswith("https://"):
            raise ValueError("UPSTASH_REDIS_REST_URL doit impérativement utiliser HTTPS.")
        return cleaned

    @field_validator("JWT_SECRET_KEY", mode="before")
    @classmethod
    def _validate_jwt_secret_key(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        cleaned = value.strip()
        if len(cleaned) < 32:
            raise ValueError("JWT_SECRET_KEY doit contenir au moins 32 caractères.")
        return cleaned

    @field_validator("APP_NAME", "FRONTEND_URL", "WEBAUTHN_RP_ID", "WEBAUTHN_RP_NAME", "WEBAUTHN_ORIGIN", mode="before")
    @classmethod
    def _strip_strings(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().rstrip("/") if "://" in value else value.strip()
        return value

    @field_validator("ALLOWED_ORIGINS", mode="before")
    @classmethod
    def _parse_allowed_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("ALLOWED_ORIGINS")
    @classmethod
    def _reject_unsafe_origins(cls, origins: list[str]) -> list[str]:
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
