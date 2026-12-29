"""FastAPI application entrypoint."""
from __future__ import annotations

import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import activity, admin, auth, chat, computers, connections, downloads, files, health, notifications, users
from app.config import get_settings
from app.database.base import Base
from app.database.session import dispose_engine, get_engine, get_session_factory
from app.security.passwords import hash_password
from app.services.audit import log_event

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("remote_workspace")


async def _bootstrap_admin() -> None:
    settings = get_settings()
    if not settings.admin_password:
        return
    factory = get_session_factory()
    async with factory() as db:
        from sqlalchemy import func, select

        from app.models import Role, User

        count = (await db.execute(select(func.count()).select_from(User))).scalar_one()
        if count > 0:
            return
        admin = User(
            username=settings.admin_username,
            password_hash=hash_password(settings.admin_password),
            role=Role.ADMIN,
            is_active=True,
            can_control_remote=True,
        )
        db.add(admin)
        await db.flush()
        await log_event(db, "admin.bootstrap", actor_user_id=admin.id, actor_username=admin.username,
                        details={"note": "initial admin created from environment"})
        await db.commit()
        logger.info("Bootstrapped initial admin user '%s'", settings.admin_username)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await _bootstrap_admin()
    logger.info("%s backend ready", settings.app_name)
    try:
        yield
    finally:
        await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description="Remote Workspace — multi-user shared remote desktop for Windows 7 via Apache Guacamole + VNC.",
        lifespan=lifespan,
    )

    # --- CSRF (double-submit cookie) ---------------------------------
    @app.middleware("http")
    async def csrf_protection(request: Request, call_next):
        path = request.url.path
        if not settings.testing \
                and path.startswith(("/api/auth/login", "/api/auth/logout", "/api/users", "/api/computers",
                                     "/api/connections", "/api/admin", "/api/notifications", "/api/activity", "/api/files", "/api/chat")) \
                and request.method in {"POST", "PATCH", "PUT", "DELETE"} \
                and not path.startswith("/api/connections/_internal/"):
            cookie_token = request.cookies.get("rw_csrf", "")
            header_token = request.headers.get("x-csrf-token", "")
            if not cookie_token or not secrets.compare_digest(cookie_token, header_token):
                return JSONResponse(status_code=403, content={"detail": "CSRF check failed"})
        response = await call_next(request)
        if not request.cookies.get("rw_csrf"):
            response.set_cookie(
                "rw_csrf", secrets.token_urlsafe(32),
                httponly=False, samesite="lax", secure=settings.session_cookie_secure, path="/",
            )
        return response

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(activity.router)
    app.include_router(chat.router)
    app.include_router(files.router)
    app.include_router(users.router)
    app.include_router(computers.router)
    app.include_router(connections.router)
    app.include_router(notifications.router)
    app.include_router(downloads.router)
    app.include_router(admin.router)

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception) -> JSONResponse:  # pragma: no cover
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Внутренняя ошибка сервера"})

    return app


app = create_app()
