"""Garde-fous anti-abus (LLM06) : rate limiting par fenêtre glissante et concurrence Gemini."""

from __future__ import annotations

import asyncio
import time
from collections import deque

from fastapi import HTTPException, status


class SlidingWindowRateLimiter:
    """Limite le nombre de requêtes par clé (IP ou user_id) sur une fenêtre glissante."""

    def __init__(self, max_requests: int, window_seconds: float) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = {}

    def check(self, key: str) -> None:
        """Lève HTTP 429 si la clé dépasse le quota sur la fenêtre courante."""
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

    def reset(self) -> None:
        """Réinitialise tous les compteurs (utile pour l'isolation des tests)."""
        self._buckets.clear()


auth_rate_limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=60.0)
chat_rate_limiter = SlidingWindowRateLimiter(max_requests=15, window_seconds=60.0)
audio_rate_limiter = SlidingWindowRateLimiter(max_requests=6, window_seconds=60.0)
program_rate_limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=60.0)
gemini_concurrency_semaphore = asyncio.Semaphore(10)


def reset_all_rate_limiters() -> None:
    """Vide tous les compteurs de rate limiting."""
    auth_rate_limiter.reset()
    chat_rate_limiter.reset()
    audio_rate_limiter.reset()
    program_rate_limiter.reset()
