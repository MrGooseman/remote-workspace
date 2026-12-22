"""Remote computer schemas. Secrets are never returned."""
from __future__ import annotations

import json

from pydantic import BaseModel, Field

from app.database.base import iso_utc
from app.models import RemoteComputer


def public_code(computer_id: int) -> str:
    """Stable 9-digit AnyDesk-style code shown in the connect widget."""
    return str(100000000 + int(computer_id))


class ComputerPublic(BaseModel):
    id: int
    public_id: str = ""
    name: str
    description: str | None = None
    host: str
    port: int
    protocol: str
    status: str
    allow_control: bool
    has_vnc_password: bool
    screen_width: int | None = None
    screen_height: int | None = None
    screen_preset: str | None = None
    rdp_username: str = ""
    rdp_domain: str = ""
    rdp_security: str = "any"
    no_password: bool = False
    shadow_mode: bool = False
    shadow_active: bool = False
    perf_preset: str = "balanced"
    created_at: str | None = None

    @classmethod
    def from_model(cls, c: RemoteComputer, shadow_active: bool = False) -> "ComputerPublic":
        extra: dict = {}
        if c.extra_settings:
            try:
                parsed = json.loads(c.extra_settings)
                if isinstance(parsed, dict):
                    extra = parsed
            except (ValueError, TypeError):
                pass
        return cls(
            screen_width=int(extra["screen_width"]) if str(extra.get("screen_width", "")).isdigit() else None,
            screen_height=int(extra["screen_height"]) if str(extra.get("screen_height", "")).isdigit() else None,
            screen_preset=str(extra.get("screen_preset") or "") or None,
            rdp_username=str(extra.get("rdp_username") or ""),
            rdp_domain=str(extra.get("rdp_domain") or ""),
            rdp_security=str(extra.get("rdp_security") or "any"),
            no_password=bool(extra.get("no_password", False)),
            shadow_mode=bool(extra.get("shadow_mode", False)),
            shadow_active=bool(shadow_active),
            perf_preset=str(extra.get("perf_preset") or "balanced"),
            id=c.id,
            public_id=public_code(c.id),
            name=c.name,
            description=c.description,
            host=c.host,
            port=c.port,
            protocol=c.protocol.value if hasattr(c.protocol, "value") else str(c.protocol),
            status=c.status.value if hasattr(c.status, "value") else str(c.status),
            allow_control=c.allow_control,
            has_vnc_password=bool(c.vnc_password_encrypted),
            created_at=iso_utc(c.created_at),
        )


class ComputerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=1024)
    host: str = Field(min_length=1, max_length=255)
    port: int = Field(default=5900, ge=1, le=65535)
    protocol: str = Field(default="vnc", pattern=r"^(vnc|rdp)$")
    vnc_password: str | None = Field(default=None, max_length=256)
    allow_control: bool = True
    extra_settings: dict | None = None


class ComputerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=1024)
    host: str | None = Field(default=None, min_length=1, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    protocol: str | None = Field(default=None, pattern=r"^(vnc|rdp)$")
    vnc_password: str | None = Field(default=None, max_length=256)
    clear_vnc_password: bool = False
    # When true, terminate active sessions to this computer before applying.
    force: bool = False
    allow_control: bool | None = None
    extra_settings: dict | None = None


class ComputerStatusResponse(BaseModel):
    id: int
    status: str
    reachable: bool
    latency_ms: float | None = None


class ComputerTestResponse(BaseModel):
    reachable: bool
    status: str
    message: str
