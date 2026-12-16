"""User management schemas."""
from __future__ import annotations

from pydantic import BaseModel, Field

from app.schemas.auth import UserPublic


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=64, pattern=r"^[\w.\-]+$")
    password: str = Field(min_length=8, max_length=256)
    role: str = Field(default="user", pattern=r"^(admin|user)$")
    is_active: bool = True
    can_control_remote: bool = True


class UserUpdate(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=64, pattern=r"^[\w.\-]+$")
    role: str | None = Field(default=None, pattern=r"^(admin|user)$")
    is_active: bool | None = None
    can_control_remote: bool | None = None


class UserPasswordReset(BaseModel):
    new_password: str = Field(min_length=8, max_length=256)


class UserList(BaseModel):
    items: list[UserPublic]
    total: int


class UserHistoryEntry(BaseModel):
    id: int
    action: str
    created_at: str | None = None
    details: str | None = None


class UserLoginHistory(BaseModel):
    items: list[UserHistoryEntry]
    total: int
