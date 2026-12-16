"""Connection log model."""
from __future__ import annotations

import enum
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Enum, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class ConnectionStatus(str, enum.Enum):
    CONNECTING = "connecting"
    ACTIVE = "active"
    DISCONNECTED = "disconnected"
    ERROR = "error"
    TERMINATED = "terminated"


class ConnectionLog(Base):
    __tablename__ = "connection_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True, nullable=False)
    computer_id: Mapped[int] = mapped_column(ForeignKey("remote_computers.id"), index=True, nullable=False)
    connection_ref: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    connected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    disconnected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[ConnectionStatus] = mapped_column(
        Enum(ConnectionStatus, native_enum=False, length=24),
        default=ConnectionStatus.CONNECTING,
        nullable=False,
    )
    client_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    protocol: Mapped[str] = mapped_column(String(16), default="vnc", nullable=False)
    can_control: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    disconnect_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
