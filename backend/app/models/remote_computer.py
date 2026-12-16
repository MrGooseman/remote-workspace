"""Remote computer model."""
from __future__ import annotations

import enum

from sqlalchemy import Boolean, Enum, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin


class ConnectionProtocol(str, enum.Enum):
    VNC = "vnc"
    RDP = "rdp"


class ComputerStatus(str, enum.Enum):
    UNKNOWN = "unknown"
    ONLINE = "online"
    OFFLINE = "offline"


class RemoteComputer(Base, TimestampMixin):
    __tablename__ = "remote_computers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    host: Mapped[str] = mapped_column(String(255), nullable=False)
    port: Mapped[int] = mapped_column(Integer, default=5900, nullable=False)
    protocol: Mapped[ConnectionProtocol] = mapped_column(
        Enum(ConnectionProtocol, native_enum=False, length=16),
        default=ConnectionProtocol.VNC,
        nullable=False,
    )
    status: Mapped[ComputerStatus] = mapped_column(
        Enum(ComputerStatus, native_enum=False, length=16),
        default=ComputerStatus.UNKNOWN,
        nullable=False,
    )
    # Protected VNC secret (Fernet-encrypted). Never exposed via API.
    vnc_password_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    # VNC "read-only" support etc. Whether controlling users can send input.
    allow_control: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Extra guacd VNC settings as JSON (no secrets).
    extra_settings: Mapped[str | None] = mapped_column(Text, nullable=True)
