"""Server-side session service (opaque random token, hashed in DB)."""
from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database.base import utcnow
from app.models import Session, User


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_session_token() -> str:
    return secrets.token_urlsafe(48)


async def create_session(
    db: AsyncSession, user: User, *, ip: str | None, user_agent: str | None
) -> tuple[Session, str]:
    settings = get_settings()
    token = new_session_token()
    now = utcnow()
    session = Session(
        id=uuid.uuid4().hex,
        user_id=user.id,
        token_hash=_hash_token(token),
        created_at=now,
        expires_at=now + timedelta(minutes=settings.session_ttl_minutes),
        ip=ip,
        user_agent=(user_agent or "")[:255],
    )
    db.add(session)
    await db.flush()
    return session, token


def _norm(dt):
    if dt is not None and dt.tzinfo is None:
        from datetime import timezone

        return dt.replace(tzinfo=timezone.utc)
    return dt


async def get_user_by_token(db: AsyncSession, token: str | None) -> User | None:
    if not token:
        return None
    now = utcnow()
    token_hash = _hash_token(token)
    stmt = select(Session).where(Session.token_hash == token_hash, Session.revoked_at.is_(None))
    result = await db.execute(stmt)
    session = result.scalar_one_or_none()
    if session is None:
        return None
    if _norm(session.expires_at) <= now:
        return None
    user = await db.get(User, session.user_id)
    if user is None or not user.is_active or user.is_locked():
        return None
    return user


async def revoke_token(db: AsyncSession, token: str | None) -> bool:
    if not token:
        return False
    now = utcnow()
    stmt = (
        update(Session)
        .where(Session.token_hash == _hash_token(token), Session.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    result = await db.execute(stmt)
    await db.flush()
    return bool(result.rowcount)


async def revoke_all_user_sessions(db: AsyncSession, user_id: int) -> int:
    now = utcnow()
    stmt = update(Session).where(Session.user_id == user_id, Session.revoked_at.is_(None)).values(revoked_at=now)
    result = await db.execute(stmt)
    await db.flush()
    return result.rowcount or 0
