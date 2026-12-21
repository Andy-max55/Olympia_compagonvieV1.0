"""Couche d'accès à la base de données SQLite locale + migrations additives idempotentes."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import DeclarativeMeta, Session, declarative_base, sessionmaker

_BACKEND_ROOT: Path = Path(__file__).resolve().parents[2]
_DATABASE_FILE: Path = _BACKEND_ROOT / "compagnon.db"
_DATABASE_URL: str = f"sqlite:///{_DATABASE_FILE.as_posix()}"

engine: Engine = create_engine(
    _DATABASE_URL,
    connect_args={"check_same_thread": False},
    echo=False,
    pool_pre_ping=True,
)

SessionLocal: sessionmaker[Session] = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

Base: DeclarativeMeta = declarative_base()


def ensure_schema(target_engine: Engine = engine) -> None:
    """Applique les migrations additives simples sur SQLite si nécessaire."""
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
