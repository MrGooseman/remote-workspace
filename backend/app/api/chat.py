"""Per-computer chat for users sharing one remote desktop."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.database.base import iso_utc
from app.database.session import get_db
from app.models import ChatMessage, RemoteComputer, Role, User, UserComputer
from app.services.audit import log_event

router = APIRouter(prefix="/api/chat", tags=["chat"])

MAX_MESSAGE_LENGTH = 2000


class ChatCreate(BaseModel):
    computer_id: int = Field(ge=1)
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_LENGTH)


def _role(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


async def _require_access(db: AsyncSession, user: User, computer_id: int) -> RemoteComputer:
    computer = await db.get(RemoteComputer, computer_id)
    if computer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Компьютер не найден")
    if _role(user) != Role.ADMIN.value:
        assignment = await db.get(UserComputer, (user.id, computer_id))
        if assignment is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Компьютер не назначен вам")
    return computer


def _entry(message: ChatMessage) -> dict[str, Any]:
    return {
        "id": message.id,
        "computer_id": message.computer_id,
        "user_id": message.user_id,
        "username": message.username,
        "message": message.message,
        "created_at": iso_utc(message.created_at),
    }


@router.get("", status_code=status.HTTP_200_OK)
async def list_messages(
    computer_id: int = Query(..., ge=1),
    after_id: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await _require_access(db, user, computer_id)
    stmt = (
        select(ChatMessage)
        .where(ChatMessage.computer_id == computer_id, ChatMessage.id > after_id)
        .order_by(ChatMessage.id.asc())
    )
    if after_id == 0:
        # Initial load: return the most recent window, in chronological order.
        rows = list((await db.execute(stmt.limit(limit))).scalars().all())
        if len(rows) == limit:
            recent = (
                select(ChatMessage)
                .where(ChatMessage.computer_id == computer_id)
                .order_by(ChatMessage.id.desc())
                .limit(limit)
            )
            rows = list(reversed((await db.execute(recent)).scalars().all()))
    else:
        rows = list((await db.execute(stmt.limit(limit))).scalars().all())
    return {"items": [_entry(row) for row in rows]}


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_message(
    payload: ChatCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    computer = await _require_access(db, user, payload.computer_id)
    text = payload.message.strip()
    if not text:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Сообщение пустое")
    message = ChatMessage(
        computer_id=computer.id,
        user_id=user.id,
        username=user.username,
        message=text,
    )
    db.add(message)
    await db.flush()
    # Audit log records that a chat message was sent, without its content.
    await log_event(
        db,
        "chat.message",
        actor_user_id=user.id,
        actor_username=user.username,
        details={"computer_id": computer.id, "message_id": message.id, "length": len(text)},
    )
    await db.commit()
    await db.refresh(message)
    return _entry(message)


@router.delete("/{message_id}", status_code=status.HTTP_200_OK)
async def delete_message(
    message_id: int,
    computer_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await _require_access(db, user, computer_id)
    message = await db.get(ChatMessage, message_id)
    if message is None or message.computer_id != computer_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Сообщение не найдено")
    if _role(user) != Role.ADMIN.value and message.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Можно удалить только своё сообщение")
    await db.delete(message)
    await log_event(
        db,
        "chat.message_deleted",
        actor_user_id=user.id,
        actor_username=user.username,
        details={"computer_id": computer_id, "message_id": message_id},
    )
    await db.commit()
    return {"ok": True}
