"""Active connection tracking + lifecycle for remote desktop sessions."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from threading import Lock

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database.base import utcnow
from app.models import ConnectionLog, ConnectionStatus
from app.services.audit import log_event

CONTROL = "control"
VIEW = "view"


@dataclass
class ActiveConnection:
    connection_ref: str
    user_id: int
    username: str
    computer_id: int
    computer_name: str
    connected_at: datetime
    can_control: bool
    client_ip: str | None
    protocol: str = "vnc"
    tunnel_id: str | None = None
    guac_session_id: str | None = None
    joined: bool = False
    mode: str = CONTROL


class ActiveConnectionRegistry:
    """In-memory registry of currently active remote-desktop connections."""

    def __init__(self) -> None:
        self._items: dict[str, ActiveConnection] = {}
        self._lock = Lock()

    def add(self, conn: ActiveConnection) -> None:
        with self._lock:
            self._items[conn.connection_ref] = conn

    def update_tunnel(self, connection_ref: str, tunnel_id: str) -> None:
        with self._lock:
            if connection_ref in self._items:
                self._items[connection_ref].tunnel_id = tunnel_id

    def get(self, connection_ref: str) -> ActiveConnection | None:
        with self._lock:
            return self._items.get(connection_ref)

    def find_tunnel(self, connection_ref: str) -> str | None:
        with self._lock:
            c = self._items.get(connection_ref)
            return c.tunnel_id if c else None

    def remove(self, connection_ref: str) -> ActiveConnection | None:
        with self._lock:
            return self._items.pop(connection_ref, None)

    def list(self) -> list[ActiveConnection]:
        with self._lock:
            return list(self._items.values())

    def count_for_user(self, user_id: int) -> int:
        with self._lock:
            return sum(1 for c in self._items.values() if c.user_id == user_id)


active_connections = ActiveConnectionRegistry()


async def request_proxy_close(connection_ref: str) -> bool:
    """Ask guac-proxy to terminate a live connection."""
    settings = get_settings()
    tunnel_id = active_connections.find_tunnel(connection_ref)
    url = settings.guac_proxy_base_url.rstrip("/") + "/control/close"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(
                url,
                json={"connection_ref": connection_ref, "tunnel_id": tunnel_id},
                headers={"X-Internal-Token": settings.guac_internal_token},
            )
            return 200 <= resp.status_code < 300
    except httpx.HTTPError:
        return False


async def finalize_connection(
    db: AsyncSession,
    connection_ref: str,
    *,
    status: ConnectionStatus,
    reason: str | None = None,
) -> ConnectionLog | None:
    result = await db.execute(select(ConnectionLog).where(ConnectionLog.connection_ref == connection_ref))
    log = result.scalar_one_or_none()
    if log is None:
        return None
    now = utcnow()
    if log.status in (ConnectionStatus.DISCONNECTED, ConnectionStatus.TERMINATED, ConnectionStatus.ERROR):
        return log
    log.disconnected_at = now
    start = log.connected_at
    if start is not None and start.tzinfo is None:
        from datetime import timezone

        start = start.replace(tzinfo=timezone.utc)
    log.duration_seconds = max(0.0, (now - start).total_seconds()) if start else None
    log.status = status
    log.disconnect_reason = reason
    await db.flush()
    active_connections.remove(connection_ref)
    return log


async def record_opened(
    db: AsyncSession,
    connection_ref: str,
    tunnel_id: str | None,
    *,
    guac_session_id: str | None = None,
    is_join: bool = False,
) -> None:
    result = await db.execute(select(ConnectionLog).where(ConnectionLog.connection_ref == connection_ref))
    log = result.scalar_one_or_none()
    conn = active_connections.get(connection_ref)
    if log is not None:
        log.status = ConnectionStatus.ACTIVE
        await db.flush()
    if conn is not None:
        if tunnel_id:
            active_connections.update_tunnel(connection_ref, tunnel_id)
        if guac_session_id and not is_join:
            conn.guac_session_id = guac_session_id
        if is_join:
            conn.joined = True
    await log_event(
        db,
        "remote.connect",
        actor_user_id=conn.user_id if conn else None,
        actor_username=conn.username if conn else None,
        details={"computer_id": conn.computer_id if conn else None, "can_control": conn.can_control if conn else None},
    )
