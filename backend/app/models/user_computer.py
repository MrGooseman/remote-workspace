"""Assignment of computers to users (ACL)."""
from __future__ import annotations

from sqlalchemy import ForeignKey, PrimaryKeyConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class UserComputer(Base):
    __tablename__ = "user_computers"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    computer_id: Mapped[int] = mapped_column(ForeignKey("remote_computers.id", ondelete="CASCADE"), nullable=False)

    __table_args__ = (PrimaryKeyConstraint("user_id", "computer_id"),)
