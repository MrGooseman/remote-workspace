"""Authenticated user activity events for admin audit logs."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models import RemoteComputer, User
from app.services.audit import log_event

router = APIRouter(prefix="/api/activity", tags=["activity"])

AllowedAction = str


class ActivityPayload(BaseModel):
    action: AllowedAction = Field(min_length=1, max_length=64, pattern=r"^[a-z][a-z0-9_.-]*$")
    path: str | None = Field(default=None, max_length=256)
    label: str | None = Field(default=None, max_length=240)
    element: str | None = Field(default=None, max_length=64)
    computer_id: int | None = Field(default=None, ge=1)
    form_id: str | None = Field(default=None, max_length=128)
    title: str | None = Field(default=None, max_length=240)


@router.post("", status_code=status.HTTP_201_CREATED)
async def record_activity(
    payload: ActivityPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    computer_name: str | None = None
    if payload.computer_id is not None:
        computer = await db.get(RemoteComputer, payload.computer_id)
        if computer is not None:
            computer_name = computer.name

    client_ip = request.headers.get("x-real-ip") or (request.client.host if request.client else None)
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        client_ip = forwarded.split(",", 1)[0].strip() or client_ip

    details = {
        "path": payload.path,
        "label": payload.label,
        "element": payload.element,
        "form_id": payload.form_id,
        "title": payload.title,
        "computer_id": payload.computer_id,
        "computer_name": computer_name,
        "ip": client_ip,
        "user_agent": request.headers.get("user-agent", "")[:300],
    }
    details = {k: v for k, v in details.items() if v not in (None, "")}

    await log_event(
        db,
        payload.action,
        actor_user_id=user.id,
        actor_username=user.username,
        details=details,
    )
    await db.commit()
    return {"ok": True}
