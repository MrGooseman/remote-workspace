"""User management (admin)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import require_admin
from app.database.base import iso_utc
from app.database.session import get_db
from app.models import AuditLog, RemoteComputer, Role, User, UserComputer
from app.schemas.auth import UserPublic
from app.schemas.users import UserCreate, UserList, UserPasswordReset, UserUpdate, UserLoginHistory, UserHistoryEntry
from app.security.passwords import hash_password, validate_password_strength
from app.services.audit import log_event
from app.services.sessions import revoke_all_user_sessions

router = APIRouter(prefix="/api/users", tags=["users"])


def _role(value: str) -> Role:
    return Role.ADMIN if value == "admin" else Role.USER


async def _get_or_404(db: AsyncSession, user_id: int) -> User:
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пользователь не найден")
    return user


@router.get("", response_model=UserList)
async def list_users(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
    q: str | None = Query(default=None, max_length=64),
    role: str | None = Query(default=None, pattern=r"^(admin|user)$"),
    is_active: bool | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> UserList:
    base = select(User)
    count_base = select(func.count()).select_from(User)
    if q:
        like = f"%{q.lower()}%"
        cond = or_(func.lower(User.username).like(like))
        base = base.where(cond)
        count_base = count_base.where(cond)
    if role:
        base = base.where(User.role == _role(role))
        count_base = count_base.where(User.role == _role(role))
    if is_active is not None:
        base = base.where(User.is_active == is_active)
        count_base = count_base.where(User.is_active == is_active)

    total = (await db.execute(count_base)).scalar_one()
    rows = (await db.execute(base.order_by(User.username).limit(limit).offset(offset))).scalars().all()
    return UserList(items=[UserPublic.from_model(u) for u in rows], total=total)


@router.post("", response_model=UserPublic, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> UserPublic:
    existing = (await db.execute(select(User).where(User.username == payload.username))).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Пользователь с таким логином уже существует")
    try:
        validate_password_strength(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    user = User(
        username=payload.username,
        password_hash=hash_password(payload.password),
        role=_role(payload.role),
        is_active=payload.is_active,
        can_control_remote=payload.can_control_remote,
    )
    db.add(user)
    await db.flush()
    await log_event(db, "admin.user_created", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username, "role": user.role.value})
    await db.commit()
    await db.refresh(user)
    return UserPublic.from_model(user)


@router.get("/{user_id}", response_model=UserPublic)
async def get_user(user_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> UserPublic:
    user = await _get_or_404(db, user_id)
    return UserPublic.from_model(user)


@router.patch("/{user_id}", response_model=UserPublic)
async def update_user(
    user_id: int,
    payload: UserUpdate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> UserPublic:
    user = await _get_or_404(db, user_id)

    if payload.username is not None and payload.username != user.username:
        clash = (await db.execute(select(User).where(User.username == payload.username))).scalar_one_or_none()
        if clash is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Логин уже занят")
        user.username = payload.username

    if payload.role is not None:
        new_role = _role(payload.role)
        # don't allow removing the last admin
        if user.role == Role.ADMIN and new_role != Role.ADMIN:
            await _ensure_not_last_admin(db, user.id)
        user.role = new_role

    if payload.is_active is not None:
        if user.id == admin.id and payload.is_active is False:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя заблокировать самого себя")
        if user.role == Role.ADMIN and payload.is_active is False:
            await _ensure_not_last_admin(db, user.id)
        user.is_active = payload.is_active
        if not payload.is_active:
            await revoke_all_user_sessions(db, user.id)

    if payload.can_control_remote is not None:
        user.can_control_remote = payload.can_control_remote

    await db.flush()
    await log_event(db, "admin.user_updated", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username})
    await db.commit()
    await db.refresh(user)
    return UserPublic.from_model(user)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(user_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> None:
    user = await _get_or_404(db, user_id)
    if user.id == admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя удалить самого себя")
    if user.role == Role.ADMIN:
        await _ensure_not_last_admin(db, user.id)
    await revoke_all_user_sessions(db, user.id)
    await db.execute(delete(UserComputer).where(UserComputer.user_id == user.id))
    await log_event(db, "admin.user_deleted", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username}, commit=False)
    await db.delete(user)
    await db.commit()


@router.post("/{user_id}/block", response_model=UserPublic)
async def block_user(user_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> UserPublic:
    user = await _get_or_404(db, user_id)
    if user.id == admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя заблокировать самого себя")
    if user.role == Role.ADMIN:
        await _ensure_not_last_admin(db, user.id)
    user.is_active = False
    await revoke_all_user_sessions(db, user.id)
    await db.flush()
    await log_event(db, "user.locked", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username, "reason": "admin_block"})
    await db.commit()
    await db.refresh(user)
    return UserPublic.from_model(user)


@router.post("/{user_id}/unblock", response_model=UserPublic)
async def unblock_user(user_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> UserPublic:
    user = await _get_or_404(db, user_id)
    user.is_active = True
    user.locked_until = None
    user.failed_login_attempts = 0
    await db.flush()
    await log_event(db, "user.unlocked", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username})
    await db.commit()
    await db.refresh(user)
    return UserPublic.from_model(user)


@router.post("/{user_id}/password", response_model=UserPublic)
async def reset_password(
    user_id: int,
    payload: UserPasswordReset,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> UserPublic:
    user = await _get_or_404(db, user_id)
    try:
        validate_password_strength(payload.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    user.password_hash = hash_password(payload.new_password)
    await revoke_all_user_sessions(db, user.id)
    await db.flush()
    await log_event(db, "admin.password_reset", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username})
    await db.commit()
    await db.refresh(user)
    return UserPublic.from_model(user)


@router.post("/{user_id}/reset-sessions", status_code=status.HTTP_200_OK)
async def reset_sessions(user_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> dict:
    user = await _get_or_404(db, user_id)
    count = await revoke_all_user_sessions(db, user.id)
    await log_event(db, "admin.sessions_reset", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username, "revoked": count})
    await db.commit()
    return {"revoked": count}


@router.put("/{user_id}/computers", status_code=status.HTTP_200_OK)
async def set_user_computers(
    user_id: int,
    payload: dict,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> dict:
    user = await _get_or_404(db, user_id)
    ids = payload.get("computer_ids", [])
    if not isinstance(ids, list) or any(not isinstance(i, int) or i < 1 for i in ids):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="computer_ids must be a list of ids")
    await db.execute(delete(UserComputer).where(UserComputer.user_id == user_id))
    for cid in set(ids):
        exists = await db.get(RemoteComputer, cid)
        if exists is not None:
            db.add(UserComputer(user_id=user_id, computer_id=cid))
    await log_event(db, "admin.user_computers_updated", actor_user_id=admin.id, actor_username=admin.username,
                    details={"user_id": user.id, "username": user.username, "count": len(set(ids))})
    await db.commit()
    return {"computer_ids": sorted(set(ids))}


@router.get("/{user_id}/computers", status_code=status.HTTP_200_OK)
async def get_user_computers(user_id: int, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)) -> dict:
    await _get_or_404(db, user_id)
    rows = (await db.execute(select(UserComputer.computer_id).where(UserComputer.user_id == user_id))).scalars().all()
    return {"computer_ids": sorted(rows)}


@router.get("/{user_id}/history", response_model=UserLoginHistory)
async def user_history(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> UserLoginHistory:
    await _get_or_404(db, user_id)
    actions = ["auth.login_success", "auth.login_failed", "auth.logout", "user.locked", "user.unlocked", "admin.sessions_reset"]
    count = (await db.execute(
        select(func.count()).select_from(AuditLog).where(AuditLog.actor_user_id == user_id, AuditLog.action.in_(actions))
    )).scalar_one()
    rows = (await db.execute(
        select(AuditLog).where(AuditLog.actor_user_id == user_id, AuditLog.action.in_(actions))
        .order_by(AuditLog.created_at.desc()).limit(limit).offset(offset)
    )).scalars().all()
    return UserLoginHistory(
        items=[UserHistoryEntry(id=r.id, action=r.action,
                                created_at=iso_utc(r.created_at),
                                details=r.details) for r in rows],
        total=count,
    )


async def _ensure_not_last_admin(db: AsyncSession, excluding_user_id: int) -> None:
    count = (await db.execute(
        select(func.count()).select_from(User).where(User.role == Role.ADMIN, User.is_active.is_(True), User.id != excluding_user_id)
    )).scalar_one()
    if count < 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя оставить систему без администратора")
