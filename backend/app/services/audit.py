"""Audit logging service.

Never logs passwords, tokens, VNC secrets, or session ids. `details` is JSON.
"""
from __future__ import annotations

import json
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog

_SECRET_KEYS = {
    "password",
    "password_hash",
    "new_password",
    "token",
    "token_hash",
    "vnc_password",
    "vnc_password_encrypted",
    "session",
    "secret",
    "key",
}


def _sanitize(value: Any) -> Any:
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if k.lower() in _SECRET_KEYS:
                out[k] = "***"
            else:
                out[k] = _sanitize(v)
        return out
    if isinstance(value, list):
        return [_sanitize(v) for v in value]
    return value


async def log_event(
    db: AsyncSession,
    action: str,
    *,
    actor_user_id: int | None = None,
    actor_username: str | None = None,
    details: Any = None,
    commit: bool = False,
) -> AuditLog:
    entry = AuditLog(
        actor_user_id=actor_user_id,
        actor_username=actor_username,
        action=action,
        details=json.dumps(_sanitize(details), ensure_ascii=False) if details is not None else None,
    )
    db.add(entry)
    await db.flush()
    if commit:
        await db.commit()
    return entry
