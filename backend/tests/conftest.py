from __future__ import annotations

import os
from collections.abc import AsyncGenerator

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

# Test env must be set before importing app modules.
os.environ.setdefault("ENVIRONMENT", "test")
os.environ["SESSION_SECRET"] = "test-secret"
os.environ["VNC_SECRET_KEY"] = "q4T1oT6TG87PaWkUVg1VpMZTOyM5CgGTjysfbDPL4nY="
os.environ["GUAC_TOKEN_KEY"] = "0123456789abcdef0123456789abcdef"
os.environ["GUAC_INTERNAL_TOKEN"] = "test-internal"
os.environ["ADMIN_USERNAME"] = "admin"
os.environ["ADMIN_PASSWORD"] = ""  # don't auto-bootstrap in tests
os.environ["GUACD_PRECHECK"] = "false"  # no guacd in unit tests
os.environ["TESTING"] = "true"  # CSRF disabled for API unit tests
# Unit tests use http://test, so a Secure cookie from local .env must not apply.
os.environ["SESSION_COOKIE_SECURE"] = "false"


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    from app.services.ratelimit import login_limiter

    login_limiter._events.clear()
    yield


@pytest_asyncio.fixture
async def app(tmp_path):
    from app.config import get_settings
    from app.database.base import Base
    from app.database.session import dispose_engine, get_engine

    db_file = tmp_path / "test.db"
    os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{db_file}"
    get_settings.cache_clear()
    await dispose_engine()

    from app.main import create_app

    application = create_app()
    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield application
    await dispose_engine()


@pytest_asyncio.fixture
async def client(app) -> AsyncGenerator[AsyncClient, None]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def db(app):
    from app.database.session import get_session_factory

    factory = get_session_factory()
    async with factory() as session:
        yield session


async def make_admin(app, username="admin", password="AdminPass123!"):
    from app.database.session import get_session_factory
    from app.models import Role, User
    from app.security.passwords import hash_password

    factory = get_session_factory()
    async with factory() as session:
        user = User(username=username, password_hash=hash_password(password), role=Role.ADMIN, is_active=True, can_control_remote=True)
        session.add(user)
        await session.commit()
        await session.refresh(user)
        return user.id


async def make_user(app, username="user", password="UserPass123!", role="user", can_control=True):
    from app.database.session import get_session_factory
    from app.models import Role, User
    from app.security.passwords import hash_password

    factory = get_session_factory()
    async with factory() as session:
        user = User(username=username, password_hash=hash_password(password),
                    role=Role.ADMIN if role == "admin" else Role.USER, is_active=True, can_control_remote=can_control)
        session.add(user)
        await session.commit()
        await session.refresh(user)
        return user.id
