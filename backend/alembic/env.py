"""Configuration Alembic pour Olympia (compatible PostgreSQL/Neon et SQLite)."""

from __future__ import annotations

import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import engine_from_config, pool

# Rend le package `app` importable depuis `backend/`.
_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core.database import DATABASE_URL, Base, is_sqlite_url  # noqa: E402
from app.models.auth import (  # noqa: E402, F401
    AuthIdentity,
    PasskeyCredential,
    RefreshToken,
    VerificationToken,
)
from app.models.conversation import Conversation, ConversationMessage  # noqa: E402, F401
from app.models.program import Program  # noqa: E402, F401
from app.models.user import User  # noqa: E402, F401
from app.models.user_memory import UserMemory  # noqa: E402, F401
from app.models.workout_log import WorkoutLog  # noqa: E402, F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Échappe `%` pour ConfigParser (ex: mots de passe PostgreSQL URL-encodés).
config.set_main_option("sqlalchemy.url", DATABASE_URL.replace("%", "%%"))

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Exécute les migrations en mode hors ligne (génération SQL)."""
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=is_sqlite_url(DATABASE_URL),
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Exécute les migrations en mode connecté (PostgreSQL/Neon ou SQLite)."""
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=connection.dialect.name == "sqlite",
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
