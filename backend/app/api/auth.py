"""Authentication endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.deps import get_client_ip, get_current_user
from app.database.base import utcnow
from app.database.session import get_db
from app.models import User
from app.schemas.auth import LoginRequest, LoginResponse, UserPublic
from app.security.passwords import verify_password
from app.services import sessions as session_service
from app.services.audit import log_event
from app.services.ratelimit import login_limiter

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_cookie(response: Response, token: str) -> None:
    s = get_settings()
    response.set_cookie(
        key=s.session_cookie_name,
        value=token,
        httponly=True,
        secure=s.session_cookie_secure,
        samesite=s.session_cookie_samesite,
        # TTL 0 = no idle timeout: keep the cookie for a year (browsers cap
        # persistent cookies at 400 days anyway).
        max_age=(s.session_ttl_minutes * 60) if s.session_ttl_minutes > 0 else 365 * 24 * 3600,
        path="/",
    )


@router.post("/login", response_model=LoginResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    settings = get_settings()
    ip = get_client_ip(request)
    username = payload.username.strip()
    rate_key = f"{ip}:{username.lower()}"

    if not login_limiter.allow(rate_key):
        await log_event(db, "auth.login_failed", actor_username=username,
                        details={"reason": "rate_limited", "ip": ip})
        await db.commit()
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                            detail="Слишком много попыток входа. Попробуйте позже.")

    result = await db.execute(select(User).where(User.username == username))
    user = result.scalar_one_or_none()

    # Uniform error to avoid user enumeration.
    invalid = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Неверный логин или пароль")

    now = utcnow()
    if user is None:
        # do dummy verify work
        verify_password(payload.password, None)
        await log_event(db, "auth.login_failed", actor_username=username, details={"reason": "no_user", "ip": ip})
        await db.commit()
        raise invalid

    if user.is_locked(now):
        await log_event(db, "auth.login_failed", actor_user_id=user.id, actor_username=user.username,
                        details={"reason": "locked", "ip": ip})
        await db.commit()
        raise HTTPException(status_code=status.HTTP_423_LOCKED, detail="Аккаунт временно заблокирован")

    if not user.is_active:
        await log_event(db, "auth.login_failed", actor_user_id=user.id, actor_username=user.username,
                        details={"reason": "inactive", "ip": ip})
        await db.commit()
        raise invalid

    if not verify_password(payload.password, user.password_hash):
        user.failed_login_attempts += 1
        locked_now = False
        if user.failed_login_attempts >= settings.max_failed_logins:
            from datetime import timedelta

            user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
            user.failed_login_attempts = 0
            locked_now = True
        await log_event(db, "auth.login_failed", actor_user_id=user.id, actor_username=user.username,
                        details={"reason": "bad_password", "ip": ip})
        if locked_now:
            await log_event(db, "user.locked", actor_user_id=user.id, actor_username=user.username,
                            details={"reason": "too_many_failed_logins"})
        await db.commit()
        raise invalid

    # success
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login = now
    sess, token = await session_service.create_session(
        db, user, ip=ip, user_agent=request.headers.get("user-agent")
    )
    await log_event(db, "auth.login_success", actor_user_id=user.id, actor_username=user.username, details={"ip": ip})
    await db.commit()

    _set_cookie(response, token)
    return LoginResponse(user=UserPublic.from_model(user), app_name=settings.app_name)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    await session_service.revoke_token(db, token)
    await log_event(db, "auth.logout", actor_user_id=user.id, actor_username=user.username, commit=True)
    response.delete_cookie(settings.session_cookie_name, path="/")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserPublic)
async def me(user: User = Depends(get_current_user)) -> UserPublic:
    return UserPublic.from_model(user)


@router.get("/config")
async def public_config() -> dict:
    s = get_settings()
    return {"app_name": s.app_name, "ws_path": s.guac_ws_path, "protocol": "vnc"}
