"""Fixtures pytest globales : isole les tests unitaires des services cloud live (Upstash/Sentry)."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core.config import settings  # noqa: E402
from app.core.rate_limit import reset_all_rate_limiters  # noqa: E402


@pytest.fixture(autouse=True)
def _isolate_cloud_integrations(monkeypatch: pytest.MonkeyPatch) -> None:
    """Évite que pytest ne consomme les quotas live Upstash Redis ou n'envoie de faux événements Sentry."""
    monkeypatch.setattr(settings, "UPSTASH_REDIS_REST_URL", None)
    monkeypatch.setattr(settings, "UPSTASH_REDIS_REST_TOKEN", None)
    monkeypatch.setattr(settings, "SENTRY_DSN", None)
    reset_all_rate_limiters()
