"""Simple in-memory sliding-window rate limiter for login attempts.

Good enough for a single-node MVP. For multi-instance deployments swap for a
Redis-backed limiter. Keys never contain secrets.
"""
from __future__ import annotations

import time
from collections import defaultdict, deque
from threading import Lock


class SlidingWindowLimiter:
    def __init__(self, max_events: int, window_seconds: int) -> None:
        self.max_events = max_events
        self.window_seconds = window_seconds
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._events[key]
            while q and now - q[0] > self.window_seconds:
                q.popleft()
            if len(q) >= self.max_events:
                return False
            q.append(now)
            return True

    def reset(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)


def build_login_limiter() -> SlidingWindowLimiter:
    from app.config import get_settings

    s = get_settings()
    return SlidingWindowLimiter(s.login_rate_limit, s.login_rate_window_seconds)


login_limiter = build_login_limiter()
