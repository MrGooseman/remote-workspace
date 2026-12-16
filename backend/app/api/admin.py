"""Admin logs + settings."""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.deps import require_admin
from app.database.base import iso_utc
from app.database.session import get_db
from app.models import AuditLog, RemoteComputer, User
from app.schemas.connection import AuditLogEntry, AuditLogList

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _event_details(entry: AuditLog) -> dict[str, Any]:
    if not entry.details:
        return {}
    try:
        value = json.loads(entry.details)
        return value if isinstance(value, dict) else {}
    except (TypeError, ValueError, json.JSONDecodeError):
        return {}


def _event_computer_id(entry: AuditLog) -> int | None:
    value = _event_details(entry).get("computer_id")
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value > 0:
        return value
    if isinstance(value, str) and value.isdigit() and int(value) > 0:
        return int(value)
    return None


def _serialize(entry: AuditLog, computer_names: dict[int, str]) -> AuditLogEntry:
    computer_id = _event_computer_id(entry)
    details = _event_details(entry)
    embedded_name = details.get("computer_name") or details.get("name")
    computer_name = computer_names.get(computer_id) if computer_id is not None else None
    if not computer_name and isinstance(embedded_name, str):
        computer_name = embedded_name
    return AuditLogEntry(
        id=entry.id,
        actor_user_id=entry.actor_user_id,
        actor_username=entry.actor_username,
        action=entry.action,
        details=entry.details,
        created_at=iso_utc(entry.created_at),
        computer_id=computer_id,
        computer_name=computer_name,
    )


@router.get("/logs", response_model=AuditLogList)
async def list_logs(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
    q: str | None = Query(default=None, max_length=128),
    action: str | None = Query(default=None, max_length=64),
    computer_id: int | None = Query(default=None, ge=1),
    unassigned: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> AuditLogList:
    base = select(AuditLog)
    count_base = select(func.count()).select_from(AuditLog)
    if action:
        base = base.where(AuditLog.action == action)
        count_base = count_base.where(AuditLog.action == action)
    if q:
        like = f"%{q.lower()}%"
        cond = or_(func.lower(AuditLog.action).like(like), func.lower(AuditLog.actor_username).like(like), func.lower(AuditLog.details).like(like))
        base = base.where(cond)
        count_base = count_base.where(cond)

    computers = (await db.execute(select(RemoteComputer))).scalars().all()
    computer_names = {int(c.id): c.name for c in computers}
    ordered = base.order_by(AuditLog.created_at.desc())

    # `details` is portable JSON text, so per-PC filtering is applied after
    # SQL filters. Existing global entries remain visible under "unassigned".
    if computer_id is not None or unassigned:
        all_rows = (await db.execute(ordered)).scalars().all()
        if computer_id is not None:
            rows = [r for r in all_rows if _event_computer_id(r) == computer_id]
        else:
            rows = [r for r in all_rows if _event_computer_id(r) is None]
        if computer_id is not None and unassigned:
            rows = []
        total = len(rows)
        page = rows[offset:offset + limit]
    else:
        total = (await db.execute(count_base)).scalar_one()
        page = (await db.execute(ordered.limit(limit).offset(offset))).scalars().all()

    return AuditLogList(items=[_serialize(r, computer_names) for r in page], total=total)


@router.delete("/logs", status_code=status.HTTP_200_OK)
async def purge_old_logs(
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
    older_than_days: int = Query(default=90, ge=1, le=3650),
) -> dict:
    cutoff = datetime.now(timezone.utc) - timedelta(days=older_than_days)
    result = await db.execute(delete(AuditLog).where(AuditLog.created_at < cutoff))
    await db.commit()
    return {"deleted": result.rowcount or 0, "older_than_days": older_than_days}


@router.get("/settings")
async def get_admin_settings(admin: User = Depends(require_admin)) -> dict:
    s = get_settings()
    return {
        "app_name": s.app_name,
        "protocol": "vnc",
        "guacd_host": s.guacd_host,
        "guacd_port": s.guacd_port,
        "guac_ws_path": s.guac_ws_path,
        "default_width": s.default_width,
        "default_height": s.default_height,
        "default_dpi": s.default_dpi,
        "session_ttl_minutes": s.session_ttl_minutes,
        "max_failed_logins": s.max_failed_logins,
        "lockout_minutes": s.lockout_minutes,
        "environment": s.environment,
        # secrets intentionally NOT exposed
    }


@router.get("/system")
async def system_status(admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)) -> dict:
    from app.models import Role

    users = (await db.execute(select(func.count()).select_from(User))).scalar_one()
    admins = (await db.execute(select(func.count()).select_from(User).where(User.role == Role.ADMIN))).scalar_one()
    return {"users": users, "admins": admins}
