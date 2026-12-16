"""Connection schemas."""
from __future__ import annotations

from pydantic import BaseModel, Field


class ConnectionRequest(BaseModel):
    computer_id: int
    mode: str = Field(default="control", pattern=r"^(control|view)$")
    width: int = Field(default=1280, ge=320, le=7680)
    height: int = Field(default=800, ge=240, le=4320)
    dpi: int = Field(default=96, ge=48, le=384)


class AdhocRequest(BaseModel):
    host: str = Field(min_length=1, max_length=64)
    port: int | None = Field(default=None, ge=1, le=65535)
    protocol: str = Field(default="rdp", pattern=r"^(vnc|rdp)$")
    username: str | None = Field(default=None, max_length=128)
    password: str | None = Field(default=None, max_length=256)


class AdhocResponse(BaseModel):
    computer_id: int
    public_id: str
    host: str
    port: int
    protocol: str


class ConnectionTicketResponse(BaseModel):
    connection_ref: str
    # WebSocket URL (relative). The token is appended by the client as ?token=
    ws_url: str
    token: str
    mode: str
    can_control: bool
    expires_in_seconds: int


class ConnectionLogEntry(BaseModel):
    id: int
    user_id: int
    username: str | None = None
    computer_id: int
    computer_name: str | None = None
    connected_at: str | None = None
    disconnected_at: str | None = None
    duration_seconds: float | None = None
    status: str
    client_ip: str | None = None
    protocol: str
    can_control: bool
    disconnect_reason: str | None = None


class ConnectionLogList(BaseModel):
    items: list[ConnectionLogEntry]
    total: int


class ActiveConnectionEntry(BaseModel):
    connection_ref: str
    user_id: int
    username: str
    computer_id: int
    computer_name: str
    connected_at: str | None = None
    duration_seconds: float
    can_control: bool
    client_ip: str | None = None
    protocol: str
    mode: str
    joined: bool = False


class ActiveConnectionList(BaseModel):
    items: list[ActiveConnectionEntry]
    total: int


class AuditLogEntry(BaseModel):
    id: int
    actor_user_id: int | None = None
    actor_username: str | None = None
    action: str
    details: str | None = None
    created_at: str | None = None
    computer_id: int | None = None
    computer_name: str | None = None


class AuditLogList(BaseModel):
    items: list[AuditLogEntry]
    total: int
