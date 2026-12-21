"""Observabilité & monitoring d'erreurs (Sentry), désactivé si SENTRY_DSN est vide."""

from __future__ import annotations

from typing import Any

from app.core.config import settings

_SENSITIVE_HEADERS = {"authorization", "cookie", "set-cookie", "x-api-key"}


def scrub_sentry_event(event: dict[str, Any], _hint: dict[str, Any] | None = None) -> dict[str, Any]:
    """Supprime les en-têtes sensibles avant tout envoi vers Sentry (protection LLM02/PII)."""
    request = event.get("request")
    if isinstance(request, dict):
        headers = request.get("headers")
        if isinstance(headers, dict):
            for key in list(headers.keys()):
                if key.lower() in _SENSITIVE_HEADERS:
                    headers[key] = "[Filtered]"
        request.pop("cookies", None)
    return event


def init_sentry() -> bool:
    """Initialise Sentry uniquement si SENTRY_DSN est configuré."""
    dsn = settings.SENTRY_DSN
    if not dsn:
        return False

    import sentry_sdk

    sentry_sdk.init(
        dsn=dsn,
        environment=settings.ENVIRONMENT,
        traces_sample_rate=0.1,
        before_send=scrub_sentry_event,
    )
    return True
