"""Remote computer management."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, require_admin
from app.database.session import get_db
from app.models import ComputerStatus, ConnectionProtocol, ConnectionStatus, RemoteComputer, Role, User, UserComputer
from app.schemas.computer import (
    ComputerCreate,
    ComputerPublic,
    ComputerStatusResponse,
    ComputerTestResponse,
    ComputerUpdate,
)
from app.services.audit import log_event
from app.services.computer import check_reachable, measure_latency, set_vnc_password
from app.services.connections import active_connections, finalize_connection, request_proxy_close

router = APIRouter(prefix="/api/computers", tags=["computers"])


async def _get_or_404(db: AsyncSession, computer_id: int) -> RemoteComputer:
    c = await db.get(RemoteComputer, computer_id)
    if c is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Компьютер не найден")
    return c


# ---- user-facing -------------------------------------------------------

def _is_admin(user: User) -> bool:
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    return role == Role.ADMIN.value


def _shadow_active(computer_id: int) -> bool:
    """True while someone is connected to this PC in shadow mode (VNC)."""
    from app.services.connections import active_connections

    return any(c.computer_id == computer_id for c in active_connections.list())


def _is_adhoc(computer: RemoteComputer) -> bool:
    """Direct-address connections are session targets, not saved computers."""
    if not computer.extra_settings:
        return False
    try:
        parsed = json.loads(computer.extra_settings)
        return isinstance(parsed, dict) and bool(parsed.get("adhoc"))
    except (TypeError, ValueError):
        return False


async def _visible_computers(db: AsyncSession, user: User) -> list[RemoteComputer]:
    if _is_admin(user):
        rows = (await db.execute(select(RemoteComputer).order_by(RemoteComputer.name))).scalars().all()
        return [c for c in rows if not _is_adhoc(c)]
    stmt = (
        select(RemoteComputer)
        .join(UserComputer, UserComputer.computer_id == RemoteComputer.id)
        .where(UserComputer.user_id == user.id)
        .order_by(RemoteComputer.name)
    )
    return [c for c in (await db.execute(stmt)).scalars().all() if not _is_adhoc(c)]


@router.get("", response_model=list[ComputerPublic])
async def list_computers(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> list[ComputerPublic]:
    return [ComputerPublic.from_model(c, shadow_active=_shadow_active(c.id)) for c in await _visible_computers(db, user)]


@router.get("/assigned", response_model=list[ComputerPublic])
async def assigned_computers(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> list[ComputerPublic]:
    return [ComputerPublic.from_model(c, shadow_active=_shadow_active(c.id)) for c in await _visible_computers(db, user)]


@router.get("/{computer_id}", response_model=ComputerPublic)
async def get_computer(computer_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> ComputerPublic:
    c = await _get_or_404(db, computer_id)
    if not _is_admin(user):
        allowed = await db.get(UserComputer, (user.id, computer_id))
        if allowed is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Компьютер не назначен вам")
    return ComputerPublic.from_model(c, shadow_active=_shadow_active(c.id))


@router.get("/{computer_id}/status", response_model=ComputerStatusResponse)
async def computer_status(computer_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)) -> ComputerStatusResponse:
    c = await _get_or_404(db, computer_id)
    reachable, latency_ms = await measure_latency(c.host, c.port)
    c.status = ComputerStatus.ONLINE if reachable else ComputerStatus.OFFLINE
    await db.commit()
    return ComputerStatusResponse(id=c.id, status=c.status.value, reachable=reachable, latency_ms=latency_ms)


# ---- admin -------------------------------------------------------------

@router.post("", response_model=ComputerPublic, status_code=status.HTTP_201_CREATED)
async def create_computer(payload: ComputerCreate, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> ComputerPublic:
    c = RemoteComputer(
        name=payload.name,
        description=payload.description,
        host=payload.host,
        port=payload.port,
        protocol=ConnectionProtocol(payload.protocol),
        allow_control=payload.allow_control,
        extra_settings=json.dumps(payload.extra_settings) if payload.extra_settings else None,
    )
    if payload.vnc_password and not (payload.extra_settings or {}).get("no_password"):
        set_vnc_password(c, payload.vnc_password)
    db.add(c)
    await db.flush()
    await log_event(db, "admin.computer_created", actor_user_id=admin.id, actor_username=admin.username,
                    details={"computer_id": c.id, "name": c.name, "host": c.host, "port": c.port})
    await db.commit()
    await db.refresh(c)
    return ComputerPublic.from_model(c, shadow_active=_shadow_active(c.id))


async def _terminate_active_sessions(db: AsyncSession, admin: User, computer_id: int) -> None:
    active = [conn for conn in active_connections.list() if conn.computer_id == computer_id]
    for conn in active:
        await request_proxy_close(conn.connection_ref)
        await finalize_connection(
            db, conn.connection_ref,
            status=ConnectionStatus.TERMINATED, reason="settings_changed",
        )
        active_connections.remove(conn.connection_ref)
        await log_event(
            db, "admin.connection_terminated",
            actor_user_id=admin.id, actor_username=admin.username,
            details={"computer_id": computer_id, "connection_ref": conn.connection_ref, "reason": "settings_changed"},
        )


@router.patch("/{computer_id}", response_model=ComputerPublic)
async def update_computer(computer_id: int, payload: ComputerUpdate, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> ComputerPublic:
    c = await _get_or_404(db, computer_id)
    active = [conn for conn in active_connections.list() if conn.computer_id == c.id]
    if active and not payload.force:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Есть активные подключения к этому компьютеру",
        )
    if active and payload.force:
        await _terminate_active_sessions(db, admin, c.id)
    current_extra: dict = {}
    if c.extra_settings:
        try:
            parsed = json.loads(c.extra_settings)
            if isinstance(parsed, dict):
                current_extra = parsed
        except (TypeError, ValueError):
            current_extra = {}
    merged_extra = current_extra.copy()

    if payload.name is not None:
        c.name = payload.name
    if payload.description is not None:
        c.description = payload.description
    if payload.host is not None:
        c.host = payload.host
    if payload.port is not None:
        c.port = payload.port
    if payload.protocol is not None:
        c.protocol = ConnectionProtocol(payload.protocol)
    if payload.allow_control is not None:
        c.allow_control = payload.allow_control
    if payload.extra_settings is not None:
        merged_extra.update(payload.extra_settings)
        c.extra_settings = json.dumps(merged_extra, ensure_ascii=False)
    if merged_extra.get("no_password"):
        set_vnc_password(c, None)
    elif payload.clear_vnc_password:
        set_vnc_password(c, None)
    elif payload.vnc_password is not None:
        set_vnc_password(c, payload.vnc_password)
    await db.flush()
    await log_event(db, "admin.computer_updated", actor_user_id=admin.id, actor_username=admin.username,
                    details={
                        "computer_id": c.id,
                        "name": c.name,
                        "screen_preset": merged_extra.get("screen_preset"),
                        "screen_width": merged_extra.get("screen_width"),
                        "screen_height": merged_extra.get("screen_height"),
                    })
    await db.commit()
    await db.refresh(c)
    return ComputerPublic.from_model(c, shadow_active=_shadow_active(c.id))


@router.delete("/{computer_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_computer(computer_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> None:
    c = await _get_or_404(db, computer_id)
    await log_event(db, "admin.computer_deleted", actor_user_id=admin.id, actor_username=admin.username,
                    details={"computer_id": c.id, "name": c.name})
    await db.delete(c)
    await db.commit()


@router.post("/{computer_id}/test", response_model=ComputerTestResponse)
async def test_connection(computer_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> ComputerTestResponse:
    c = await _get_or_404(db, computer_id)
    reachable = await check_reachable(c.host, c.port, timeout=3.0)
    new_status = "online" if reachable else "offline"
    from app.models import ComputerStatus

    c.status = ComputerStatus.ONLINE if reachable else ComputerStatus.OFFLINE
    await db.commit()
    return ComputerTestResponse(
        reachable=reachable,
        status=new_status,
        message=(f"Порт {c.protocol.value.upper()} доступен. Полная проверка протокола выполняется через guacd." if reachable
                 else f"Не удалось установить TCP-соединение с {c.protocol.value.upper()}-сервером. Проверьте host/port и firewall."),
    )
