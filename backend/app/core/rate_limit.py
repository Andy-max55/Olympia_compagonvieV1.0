"""Garde-fous anti-abus (LLM06) : rate limiting distribué (Upstash Redis) + fallback mémoire."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import time
from collections import deque

import httpx
from fastapi import HTTPException, status

from app.core.config import settings

logger = logging.getLogger(__name__)


def _hash_key(namespace: str, raw_key: str) -> str:
    """Hash SHA-256 pour ne jamais exposer d'IP ou d'e-mail brut dans Redis."""
    digest = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:24]
    return f"olympia:rl:{namespace}:{digest}"


class SlidingWindowRateLimiter:
    """Limite le nombre de requêtes par clé via Upstash Redis (si configuré) ou mémoire locale."""

    def __init__(self, max_requests: int, window_seconds: float, namespace: str = "default") -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.namespace = namespace
        self._buckets: dict[str, deque[float]] = {}

    def _check_memory(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        bucket = self._buckets.get(key)
        if bucket is None:
            bucket = deque()
            self._buckets[key] = bucket

        while bucket and bucket[0] < cutoff:
            bucket.popleft()

        if len(bucket) >= self.max_requests:
            retry_after = max(1, int(self.window_seconds))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Trop de requêtes. Patiente quelques instants avant de réessayer.",
                headers={"Retry-After": str(retry_after)},
            )

        bucket.append(now)

        # Nettoyage opportuniste des clés inactives pour éviter toute fuite mémoire.
        if len(self._buckets) > 1000:
            stale_keys = [
                k for k, dq in self._buckets.items() if not dq or dq[-1] < cutoff
            ]
            for stale_key in stale_keys:
                self._buckets.pop(stale_key, None)

    def _check_upstash(self, key: str) -> bool:
        """Tente un incrément atomique sur Upstash Redis REST.

        Retourne True si la vérification distribuée a réussi, False en cas d'erreur réseau
        (déclenchant alors le repli mémoire local).
        """
        url = settings.UPSTASH_REDIS_REST_URL
        token = settings.UPSTASH_REDIS_REST_TOKEN
        if not url or not token:
            return False

        redis_key = _hash_key(self.namespace, key)
        ttl_seconds = max(1, int(self.window_seconds))

        try:
            with httpx.Client(timeout=1.5) as client:
                response = client.post(
                    f"{url}/pipeline",
                    headers={"Authorization": f"Bearer {token}"},
                    json=[
                        ["INCR", redis_key],
                        ["EXPIRE", redis_key, str(ttl_seconds), "NX"],
                    ],
                )
            response.raise_for_status()
            payload = response.json()
            count = int(payload[0]["result"])
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError):
            logger.warning("Upstash Redis indisponible — repli temporaire sur le rate limiter mémoire.")
            return False

        if count > self.max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Trop de requêtes. Patiente quelques instants avant de réessayer.",
                headers={"Retry-After": str(ttl_seconds)},
            )
        return True

    def check(self, key: str) -> None:
        """Lève HTTP 429 si la clé dépasse le quota sur la fenêtre courante."""
        if self._check_upstash(key):
            return
        self._check_memory(key)

    def reset(self) -> None:
        """Réinitialise tous les compteurs locaux (utile pour l'isolation des tests)."""
        self._buckets.clear()


def get_rate_limiter_backend() -> str:
    """Indique le backend actif pour le rate limiting ('upstash-redis' ou 'memory')."""
    if settings.UPSTASH_REDIS_REST_URL and settings.UPSTASH_REDIS_REST_TOKEN:
        return "upstash-redis"
    return "memory"


auth_rate_limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=60.0, namespace="auth")
chat_rate_limiter = SlidingWindowRateLimiter(max_requests=15, window_seconds=60.0, namespace="chat")
audio_rate_limiter = SlidingWindowRateLimiter(max_requests=6, window_seconds=60.0, namespace="audio")
program_rate_limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=60.0, namespace="programs")
gemini_concurrency_semaphore = asyncio.Semaphore(10)


def reset_all_rate_limiters() -> None:
    """Vide tous les compteurs locaux de rate limiting."""
    auth_rate_limiter.reset()
    chat_rate_limiter.reset()
    audio_rate_limiter.reset()
    program_rate_limiter.reset()
