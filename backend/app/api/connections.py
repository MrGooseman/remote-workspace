"""Remote-desktop connection lifecycle."""
from __future__ import annotations

import ipaddress
import json
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.deps import get_client_ip, get_current_user, require_admin, require_internal
from app.database.base import iso_utc, utcnow
from app.database.session import get_db
from app.models import (
    ConnectionLog,
    ConnectionProtocol,
    ConnectionStatus,
    GuacTicket,
    RemoteComputer,
    Role,
    User,
    UserComputer,
)
from app.schemas.computer import public_code
from app.schemas.connection import (
    ActiveConnectionEntry,
    ActiveConnectionList,
    AdhocRequest,
    AdhocResponse,
    ConnectionLogEntry,
    ConnectionLogList,
    ConnectionRequest,
    ConnectionTicketResponse,
)
from app.services.audit import log_event
from app.services.computer import build_guac_token, build_join_token, check_reachable, set_vnc_password
from app.services.connections import (
    ActiveConnection,
    active_connections,
    finalize_connection,
    request_proxy_close,
)

router = APIRouter(prefix="/api/connections", tags=["connections"])

CONTROL = "control"
VIEW = "view"


def _is_admin(user: User) -> bool:
    return (user.role.value if isinstance(user.role, Role) else str(user.role)) == Role.ADMIN.value


def _user_can_control(user: User, computer: RemoteComputer) -> bool:
    if not computer.allow_control:
        return False
    if _is_admin(user):
        return True
    return user.can_control_remote


@router.post("", response_model=ConnectionTicketResponse, status_code=status.HTTP_201_CREATED)
async def create_connection(
    payload: ConnectionRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ConnectionTicketResponse:
    settings = get_settings()
    if settings.guacd_precheck:
        probe_host = settings.guacd_probe_host or settings.guacd_host
        if not await check_reachable(probe_host, settings.guacd_probe_port, timeout=2.0):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    f"Сервис удалённого рабочего стола недоступен: guacd "
                    f"({probe_host}:{settings.guacd_probe_port}) не отвечает. "
                    "Запустите стек Docker Compose (docker compose up -d --build) "
                    "или проверьте сеть до guacd."
                ),
            )
    computer = await db.get(RemoteComputer, payload.computer_id)
    if computer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Компьютер не найден")
    if not _is_admin(user):
        assignment = await db.get(UserComputer, (user.id, computer.id))
        if assignment is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Компьютер не назначен вам")

    can_control = _user_can_control(user, computer)
    mode = payload.mode
    if mode == CONTROL and not can_control:
        mode = VIEW  # gracefully downgrade; backend enforces rights
    effective_control = can_control and mode == CONTROL

    connection_ref = uuid.uuid4().hex
    client_ip = get_client_ip(request)
    now = utcnow()

    # short-lived ticket record
    ticket = GuacTicket(
        id=connection_ref,
        user_id=user.id,
        computer_id=computer.id,
        can_control=effective_control,
        created_at=now,
        expires_at=now + timedelta(seconds=settings.guac_ticket_ttl_seconds),
    )
    db.add(ticket)

    # connection log row
    log = ConnectionLog(
        user_id=user.id,
        computer_id=computer.id,
        connection_ref=connection_ref,
        connected_at=now,
        status=ConnectionStatus.CONNECTING,
        client_ip=client_ip,
        protocol=computer.protocol.value,
        can_control=effective_control,
    )
    db.add(log)

    # If someone is already connected to this computer, attach the new browser
    # to the SAME guacd session instead of opening a second RDP/VNC connection.
    # This is the only way to share one Windows desktop between several users.
    primary = next(
        (
            c for c in active_connections.list()
            if c.computer_id == computer.id and c.guac_session_id and not c.joined
        ),
        None,
    )
    if primary is not None:
        token = build_join_token(
            primary.guac_session_id,
            connection_ref=connection_ref,
            can_control=effective_control,
            computer_id=computer.id,
            client_ip=client_ip,
        )
    else:
        token = build_guac_token(
            computer,
            can_control=effective_control,
            connection_ref=connection_ref,
            width=payload.width,
            height=payload.height,
            dpi=payload.dpi,
            client_ip=client_ip,
        )

    # register active connection (pending)
    active_connections.add(ActiveConnection(
        connection_ref=connection_ref,
        user_id=user.id,
        username=user.username,
        computer_id=computer.id,
        computer_name=computer.name,
        connected_at=now,
        can_control=effective_control,
        client_ip=client_ip,
        protocol=computer.protocol.value,
        mode=mode,
        joined=primary is not None,
    ))

    await log_event(db, "remote.request", actor_user_id=user.id, actor_username=user.username,
                    details={"computer_id": computer.id, "mode": mode, "can_control": effective_control})
    await db.commit()

    ws_url = settings.guac_ws_path
    return ConnectionTicketResponse(
        connection_ref=connection_ref,
        ws_url=ws_url,
        token=token,
        mode=mode,
        can_control=effective_control,
        expires_in_seconds=settings.guac_ticket_ttl_seconds,
    )


_ADHOC_NETWORKS = [
    ipaddress.ip_network("26.0.0.0/8"),        # Radmin VPN (AssistNet)
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
]


def _validate_adhoc_host(host: str) -> str:
    try:
        ip = ipaddress.ip_address(host.strip())
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Для прямого подключения укажите IP-адрес",
        )
    if not any(ip in network for network in _ADHOC_NETWORKS):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Прямое подключение разрешено только к адресам сети Radmin и локальной сети",
        )
    return str(ip)


@router.post("/adhoc", response_model=AdhocResponse, status_code=status.HTTP_201_CREATED)
async def adhoc_connection(
    payload: AdhocRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AdhocResponse:
    """AnyDesk-style direct connection by address (admin only, not listed)."""
    if not _is_admin(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Прямое подключение доступно администратору")
    host = _validate_adhoc_host(payload.host)
    protocol = ConnectionProtocol(payload.protocol)
    port = payload.port or (3389 if protocol == ConnectionProtocol.RDP else 5900)

    candidates = list((await db.execute(
        select(RemoteComputer).where(
            RemoteComputer.host == host,
            RemoteComputer.port == port,
            RemoteComputer.protocol == protocol,
        )
    )).scalars().all())
    computer = None
    for candidate in candidates:
        try:
            extra = json.loads(candidate.extra_settings or "{}")
        except (TypeError, ValueError):
            extra = {}
        if isinstance(extra, dict) and extra.get("adhoc"):
            computer = candidate
            current_extra = extra
            break
    if computer is None:
        current_extra = {}
        computer = RemoteComputer(
            name=f"Прямое подключение {host}",
            description="Ad-hoc подключение по адресу (не отображается в списке)",
            host=host,
            port=port,
            protocol=protocol,
            allow_control=True,
        )
        db.add(computer)
        await db.flush()

    extra = dict(current_extra)
    extra.update({
        "adhoc": True,
        "rdp_username": payload.username or "",
        "rdp_domain": "",
        "rdp_security": "any",
        "no_password": not bool(payload.password),
        "screen_preset": "1280x800",
        "screen_width": 1280,
        "screen_height": 800,
    })
    computer.extra_settings = json.dumps(extra, ensure_ascii=False)
    set_vnc_password(computer, payload.password or None)
    await log_event(
        db, "remote.adhoc_request",
        actor_user_id=user.id, actor_username=user.username,
        details={"computer_id": computer.id, "host": host, "port": port, "protocol": protocol.value},
    )
    await db.commit()
    await db.refresh(computer)
    return AdhocResponse(
        computer_id=computer.id,
        public_id=public_code(computer.id),
        host=computer.host,
        port=computer.port,
        protocol=protocol.value,
    )


@router.post("/{connection_ref}/disconnect", status_code=status.HTTP_200_OK)
async def disconnect_self(
    connection_ref: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    conn = active_connections.get(connection_ref)
    if conn is None:
        # maybe already finalized; treat as idempotent
        await finalize_connection(db, connection_ref, status=ConnectionStatus.DISCONNECTED, reason="user_disconnect")
        await db.commit()
        return {"ok": True}
    if conn.user_id != user.id and not _is_admin(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")
    await request_proxy_close(connection_ref)
    await finalize_connection(db, connection_ref, status=ConnectionStatus.DISCONNECTED, reason="user_disconnect")
    await log_event(db, "remote.disconnect", actor_user_id=user.id, actor_username=user.username,
                    details={"connection_ref": connection_ref, "computer_id": conn.computer_id if conn else None})
    await db.commit()
    return {"ok": True}


@router.get("/active", response_model=ActiveConnectionList)
async def list_active(db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> ActiveConnectionList:
    now = utcnow()
    items = []
    for c in active_connections.list():
        start = c.connected_at
        dur = (now - start).total_seconds() if start else 0.0
        items.append(ActiveConnectionEntry(
            connection_ref=c.connection_ref,
            user_id=c.user_id,
            username=c.username,
            computer_id=c.computer_id,
            computer_name=c.computer_name,
            connected_at=iso_utc(start),
            duration_seconds=max(0.0, dur),
            can_control=c.can_control,
            client_ip=c.client_ip,
            protocol=c.protocol,
            mode=c.mode,
            joined=c.joined,
        ))
    items.sort(key=lambda x: x.connected_at or "", reverse=True)
    return ActiveConnectionList(items=items, total=len(items))


@router.get("/active/mine", response_model=list[ActiveConnectionEntry])
async def list_active_mine(user: User = Depends(get_current_user)) -> list[ActiveConnectionEntry]:
    now = utcnow()
    out = []
    for c in active_connections.list():
        if c.user_id != user.id:
            continue
        start = c.connected_at
        dur = (now - start).total_seconds() if start else 0.0
        out.append(ActiveConnectionEntry(
            connection_ref=c.connection_ref, user_id=c.user_id, username=c.username,
            computer_id=c.computer_id, computer_name=c.computer_name,
            connected_at=iso_utc(start), duration_seconds=max(0.0, dur),
            can_control=c.can_control, client_ip=c.client_ip, protocol=c.protocol, mode=c.mode, joined=c.joined))
    return out


@router.post("/{connection_ref}/terminate", status_code=status.HTTP_200_OK)
async def terminate_connection(
    connection_ref: str,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> dict:
    await request_proxy_close(connection_ref)
    connection_log = await finalize_connection(db, connection_ref, status=ConnectionStatus.TERMINATED, reason="admin_terminated")
    await log_event(db, "admin.connection_terminated", actor_user_id=admin.id, actor_username=admin.username,
                    details={"connection_ref": connection_ref, "computer_id": connection_log.computer_id if connection_log else None})
    await db.commit()
    return {"ok": True}


@router.get("/history", response_model=ConnectionLogList)
async def connection_history(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    limit: int = 50,
    offset: int = 0,
    only_mine: bool = False,
) -> ConnectionLogList:
    is_admin = _is_admin(user)
    base = select(ConnectionLog)
    count_base = select(func.count()).select_from(ConnectionLog)
    if not is_admin or only_mine:
        base = base.where(ConnectionLog.user_id == user.id)
        count_base = count_base.where(ConnectionLog.user_id == user.id)
    total = (await db.execute(count_base)).scalar_one()
    rows = (await db.execute(base.order_by(ConnectionLog.connected_at.desc()).limit(min(limit, 200)).offset(max(offset, 0)))).scalars().all()

    user_ids = {r.user_id for r in rows}
    computer_ids = {r.computer_id for r in rows}
    users = {}
    computers = {}
    if user_ids:
        users = {u.id: u.username for u in (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()}
    if computer_ids:
        computers = {c.id: c.name for c in (await db.execute(select(RemoteComputer).where(RemoteComputer.id.in_(computer_ids)))).scalars().all()}

    items = [ConnectionLogEntry(
        id=r.id, user_id=r.user_id, username=users.get(r.user_id), computer_id=r.computer_id,
        computer_name=computers.get(r.computer_id),
        connected_at=iso_utc(r.connected_at),
        disconnected_at=iso_utc(r.disconnected_at),
        duration_seconds=r.duration_seconds,
        status=r.status.value if hasattr(r.status, "value") else str(r.status),
        client_ip=r.client_ip, protocol=r.protocol, can_control=r.can_control,
        disconnect_reason=r.disconnect_reason,
    ) for r in rows]
    return ConnectionLogList(items=items, total=total)


# ---- internal callbacks from guac-proxy -------------------------------

@router.post("/_internal/opened", dependencies=[Depends(require_internal)])
async def internal_opened(payload: dict, db: AsyncSession = Depends(get_db)) -> dict:
    from app.services.connections import record_opened

    connection_ref = payload.get("connection_ref")
    tunnel_id = payload.get("tunnel_id")
    if connection_ref:
        await record_opened(
            db,
            connection_ref,
            tunnel_id,
            guac_session_id=payload.get('guac_session_id'),
            is_join=bool(payload.get('is_join')),
        )
        await db.commit()
    return {"ok": True}


@router.post("/_internal/validate", dependencies=[Depends(require_internal)])
async def internal_validate(payload: dict, db: AsyncSession = Depends(get_db)) -> dict:
    connection_ref = payload.get("connection_ref")
    if not connection_ref:
        raise HTTPException(status_code=400, detail="missing connection_ref")
    ticket = await db.get(GuacTicket, connection_ref)
    if ticket is None:
        return {"ok": False, "reason": "unknown_ticket"}
    from app.database.base import utcnow

    now = utcnow()
    exp = ticket.expires_at
    if exp.tzinfo is None:
        from datetime import timezone

        exp = exp.replace(tzinfo=timezone.utc)
    if ticket.consumed:
        return {"ok": False, "reason": "already_used"}
    if exp <= now:
        return {"ok": False, "reason": "expired"}
    ticket.consumed = True
    await db.commit()
    return {"ok": True, "connection_ref": connection_ref, "can_control": ticket.can_control}


@router.post("/_internal/closed", dependencies=[Depends(require_internal)])
async def internal_closed(payload: dict, db: AsyncSession = Depends(get_db)) -> dict:
    connection_ref = payload.get("connection_ref")
    error = payload.get("error")
    if connection_ref:
        st = ConnectionStatus.ERROR if error else ConnectionStatus.DISCONNECTED
        connection_log = await finalize_connection(db, connection_ref, status=st, reason=error or "closed")
        await log_event(db, "remote.disconnect", details={
            "connection_ref": connection_ref,
            "error": bool(error),
            "computer_id": connection_log.computer_id if connection_log else None,
        })
        await db.commit()
    return {"ok": True}
