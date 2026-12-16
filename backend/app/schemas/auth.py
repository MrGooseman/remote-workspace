"""Auth schemas."""
from __future__ import annotations

from pydantic import BaseModel, Field

from app.database.base import iso_utc


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)


class UserPublic(BaseModel):
    id: int
    username: str
    role: str
    is_active: bool
    can_control_remote: bool
    created_at: str | None = None
    last_login: str | None = None

    @classmethod
    def from_model(cls, user) -> "UserPublic":
        return cls(
            id=user.id,
            username=user.username,
            role=user.role.value if hasattr(user.role, "value") else str(user.role),
            is_active=user.is_active,
            can_control_remote=user.can_control_remote,
            created_at=iso_utc(user.created_at),
            last_login=iso_utc(user.last_login),
        )


class LoginResponse(BaseModel):
    user: UserPublic
    app_name: str
