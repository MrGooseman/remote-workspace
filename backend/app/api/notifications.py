"""Persist user-facing notifications in the audit log."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models import RemoteComputer, User
from app.services.audit import log_event

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

NoticeKind = Literal["info", "success", "warning", "error"]


class NotificationPayload(BaseModel):
    kind: NoticeKind = "info"
    message: str = Field(min_length=1, max_length=4000)
    computer_id: int | None = Field(default=None, ge=1)


@router.post("", status_code=status.HTTP_201_CREATED)
async def record_notification(
    payload: NotificationPayload,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    computer_name: str | None = None
    if payload.computer_id is not None:
        computer = await db.get(RemoteComputer, payload.computer_id)
        if computer is not None:
            computer_name = computer.name

    await log_event(
        db,
        "notification",
        actor_user_id=user.id,
        actor_username=user.username,
        details={
            "kind": payload.kind,
            "message": payload.message,
            "computer_id": payload.computer_id,
            "computer_name": computer_name,
        },
    )
    await db.commit()
    return {"ok": True}
