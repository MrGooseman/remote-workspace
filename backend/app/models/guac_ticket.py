"""Short-lived Guacamole ticket model."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class GuacTicket(Base):
    __tablename__ = "guac_tickets"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # connection_ref
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    computer_id: Mapped[int] = mapped_column(ForeignKey("remote_computers.id"), nullable=False)
    can_control: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
