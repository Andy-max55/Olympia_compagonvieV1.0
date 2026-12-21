"""Tests de durcissement production : requirements figés, Upstash Redis & Sentry."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.core.config import Settings
from app.core.observability import scrub_sentry_event
from app.core.rate_limit import SlidingWindowRateLimiter

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_requirements_txt_are_strictly_pinned() -> None:
    lines = [
        line.strip()
        for line in (REPO_ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    assert lines, "requirements.txt ne doit pas être vide."
    for line in lines:
        assert "==" in line, f"Dépendance non figée détectée : {line}"


def test_upstash_url_must_use_https() -> None:
    with pytest.raises(ValidationError):
        Settings(
            APP_NAME="Olympia",
            DEBUG_MODE=False,
            ALLOWED_ORIGINS="http://localhost:5173",
            JWT_SECRET_KEY="x" * 32,
            UPSTASH_REDIS_REST_URL="http://insecure-redis.example.com",
        )


def test_rate_limiter_uses_upstash_and_falls_back_on_error() -> None:
    limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=60.0, namespace="test")

    mock_response = MagicMock()
    mock_response.raise_for_status.return_value = None
    mock_response.json.return_value = [{"result": 3}, {"result": True}]

    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.__exit__.return_value = None
    mock_client.post.return_value = mock_response

    with (
        patch("app.core.rate_limit.settings.UPSTASH_REDIS_REST_URL", "https://demo.upstash.io"),
        patch("app.core.rate_limit.settings.UPSTASH_REDIS_REST_TOKEN", "fake-token"),
        patch("app.core.rate_limit.httpx.Client", return_value=mock_client),
    ):
        with pytest.raises(HTTPException) as exc:
            limiter.check("user-123")
        assert exc.value.status_code == 429

    # En cas de panne Upstash, le repli mémoire prend le relais sans crash.
    mock_client.post.side_effect = httpx.ConnectTimeout("timeout")
    with (
        patch("app.core.rate_limit.settings.UPSTASH_REDIS_REST_URL", "https://demo.upstash.io"),
        patch("app.core.rate_limit.settings.UPSTASH_REDIS_REST_TOKEN", "fake-token"),
        patch("app.core.rate_limit.httpx.Client", return_value=mock_client),
    ):
        limiter.check("user-fallback")
        limiter.check("user-fallback")
        with pytest.raises(HTTPException) as exc:
            limiter.check("user-fallback")
        assert exc.value.status_code == 429


def test_scrub_sentry_event_filters_sensitive_headers() -> None:
    event = {
        "request": {
            "headers": {
                "Authorization": "Bearer secret",
                "Cookie": "refresh=abc",
                "X-API-Key": "gem-123",
                "User-Agent": "OlympiaTest",
            },
            "cookies": {"refresh": "abc"},
        }
    }
    cleaned = scrub_sentry_event(event)
    headers = cleaned["request"]["headers"]
    assert headers["Authorization"] == "[Filtered]"
    assert headers["Cookie"] == "[Filtered]"
    assert headers["X-API-Key"] == "[Filtered]"
    assert headers["User-Agent"] == "OlympiaTest"
    assert "cookies" not in cleaned["request"]
