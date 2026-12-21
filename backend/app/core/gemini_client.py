"""Client singleton google-genai persistant et routage vers les modèles les plus rapides."""

from __future__ import annotations

import threading

from google import genai
from google.genai import types

from app.core.config import settings

FAST_CHAT_MODELS: tuple[str, ...] = ("gemini-3.5-flash-lite", "gemini-3.1-flash-lite")
FAST_AUDIO_MODELS: tuple[str, ...] = ("gemini-3.5-transcribe", "gemini-3.5-flash-lite")
FAST_MEMORY_MODEL: str = "gemini-3.1-flash-lite"

_lock = threading.Lock()
_cached_client: genai.Client | None = None
_cached_api_key: str | None = None


def get_genai_client(api_key: str | None = None) -> genai.Client:
    """Retourne un client google-genai réutilisable (pool HTTP/TLS persistant, 1 tentative)."""
    global _cached_client, _cached_api_key
    resolved_key = (api_key or settings.GOOGLE_API_KEY or "").strip()
    if not resolved_key:
        raise ValueError("GOOGLE_API_KEY est manquante.")

    with _lock:
        if _cached_client is None or _cached_api_key != resolved_key:
            _cached_client = genai.Client(
                api_key=resolved_key,
                http_options=types.HttpOptions(
                    retry_options=types.HttpRetryOptions(attempts=1)
                ),
            )
            _cached_api_key = resolved_key
        return _cached_client


def thinking_config_for(model_name: str) -> types.ThinkingConfig | None:
    """Active le niveau de réflexion minimal uniquement sur les modèles compatibles."""
    if model_name == "gemini-3.5-flash-lite":
        return types.ThinkingConfig(thinking_level="minimal")
    return None
