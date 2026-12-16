"""FastAPI dependencies: current user + RBAC."""
from __future__ import annotations

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database.session import get_db
from app.models import Role, User
from app.services.sessions import get_user_by_token


def get_client_ip(request: Request) -> str | None:
    # Trust X-Forwarded-For only from the reverse proxy in front; take first hop.
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    if request.client:
        return request.client.host
    return None


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    user = await get_user_by_token(db, token)
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Не авторизован")
    return user


async def get_current_user_optional(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    return await get_user_by_token(db, token)


def require_role(*roles: Role):
    async def _checker(user: User = Depends(get_current_user)) -> User:
        allowed = {r.value for r in roles}
        role_value = user.role.value if isinstance(user.role, Role) else str(user.role)
        if role_value not in allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")
        return user

    return _checker


def require_admin(user: User = Depends(get_current_user)) -> User:
    role_value = user.role.value if isinstance(user.role, Role) else str(user.role)
    if role_value != Role.ADMIN.value:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Требуются права администратора")
    return user


def require_internal(request: Request) -> None:
    """Auth for service-to-service calls from guac-proxy."""
    settings = get_settings()
    token = request.headers.get("x-internal-token")
    if not token or token != settings.guac_internal_token:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
