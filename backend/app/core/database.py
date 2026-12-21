"""Couche d'accès à la base de données (PostgreSQL/Neon en prod, SQLite en fallback local)."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import DeclarativeMeta, Session, declarative_base, sessionmaker

from app.core.config import settings

_BACKEND_ROOT: Path = Path(__file__).resolve().parents[2]
_DATABASE_FILE: Path = _BACKEND_ROOT / "compagnon.db"
_DEFAULT_SQLITE_URL: str = f"sqlite:///{_DATABASE_FILE.as_posix()}"


def resolve_database_url(configured_url: str | None = None) -> str:
    """Retourne l'URL SQLAlchemy active (PostgreSQL Neon si configurée, sinon SQLite local)."""
    raw = (configured_url if configured_url is not None else settings.DATABASE_URL) or ""
    cleaned = raw.strip()
    if not cleaned:
        return _DEFAULT_SQLITE_URL
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    return cleaned


def is_sqlite_url(database_url: str) -> bool:
    """Indique si l'URL cible une base SQLite."""
    return database_url.startswith("sqlite")


def build_engine(database_url: str) -> Engine:
    """Construit un moteur SQLAlchemy adapté au SGBD (SQLite ou PostgreSQL/Neon)."""
    kwargs: dict[str, Any] = {
        "echo": False,
        "pool_pre_ping": True,
    }
    if is_sqlite_url(database_url):
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        # Neon serverless ferme les connexions inactives : pool_recycle + pool_pre_ping évitent les drops.
        kwargs["pool_size"] = 5
        kwargs["max_overflow"] = 10
        kwargs["pool_recycle"] = 300
    return create_engine(database_url, **kwargs)


DATABASE_URL: str = resolve_database_url()
engine: Engine = build_engine(DATABASE_URL)

SessionLocal: sessionmaker[Session] = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

Base: DeclarativeMeta = declarative_base()


def ensure_schema(target_engine: Engine = engine) -> None:
    """Applique les migrations additives simples sur SQLite uniquement.

    Sur PostgreSQL (Neon), le schéma est géré par Alembic (`alembic upgrade head`).
    """
    if target_engine.dialect.name != "sqlite":
        return

    with target_engine.begin() as conn:
        columns = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()
        }
        if not columns:
            return
        if "password_hash" not in columns:
            conn.execute(
                text("ALTER TABLE users ADD COLUMN password_hash VARCHAR NOT NULL DEFAULT ''")
            )
        if "email_verified" not in columns:
            conn.execute(
                text("ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT 0")
            )
        if "email_verified_at" not in columns:
            conn.execute(
                text("ALTER TABLE users ADD COLUMN email_verified_at DATETIME NULL")
            )
        if "created_at" not in columns:
            conn.execute(text("ALTER TABLE users ADD COLUMN created_at DATETIME NULL"))
            conn.execute(
                text(
                    "UPDATE users SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL"
                )
            )


def get_db() -> Generator[Session, None, None]:
    """Fournit une session SQLAlchemy à une route FastAPI."""
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()
