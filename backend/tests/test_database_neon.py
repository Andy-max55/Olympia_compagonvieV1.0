"""Tests de préparation PostgreSQL (Neon) & migrations Alembic."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.database import is_sqlite_url, resolve_database_url

BACKEND_DIR = Path(__file__).resolve().parents[1]


def test_resolve_database_url_normalizes_neon_schemes() -> None:
    neon_pg = "postgresql://user:pass@ep-cool-123.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    neon_legacy = "postgres://user:pass@ep-cool-123.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    expected = "postgresql+psycopg://user:pass@ep-cool-123.eu-central-1.aws.neon.tech/neondb?sslmode=require"

    assert resolve_database_url(neon_pg) == expected
    assert resolve_database_url(neon_legacy) == expected
    assert resolve_database_url(expected) == expected
    assert is_sqlite_url(expected) is False


def test_resolve_database_url_falls_back_to_sqlite_when_empty() -> None:
    url = resolve_database_url("")
    assert url.startswith("sqlite:///")
    assert url.endswith("/compagnon.db")
    assert is_sqlite_url(url) is True


def test_settings_rejects_unsupported_database_url() -> None:
    with pytest.raises(ValidationError):
        Settings(
            APP_NAME="Olympia",
            DEBUG_MODE=False,
            ALLOWED_ORIGINS="http://localhost:5173",
            JWT_SECRET_KEY="x" * 32,
            DATABASE_URL="mysql://user:pass@localhost/olympia",
        )


def test_alembic_generates_postgresql_ddl_offline() -> None:
    env = os.environ.copy()
    env["DATABASE_URL"] = "postgresql://user:pass%40word@localhost:5432/olympia?sslmode=require"
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head", "--sql"],
        cwd=str(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert "CREATE TABLE users" in result.stdout
    assert "CREATE TABLE conversations" in result.stdout
    assert "CREATE TABLE programs" in result.stdout
    assert "CREATE TABLE refresh_tokens" in result.stdout
    assert "CREATE TABLE passkey_credentials" in result.stdout
    assert "PRAGMA" not in result.stdout
