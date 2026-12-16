"""Application configuration.

All configuration is read from environment variables (and an optional `.env`
file). No secrets are hard-coded. See `.env.example` in the project root.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Application display name. Change here OR via the APP_NAME env var.
DEFAULT_APP_NAME = "Remote Workspace"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ---- Branding -------------------------------------------------------
    app_name: str = Field(default=DEFAULT_APP_NAME, alias="APP_NAME")

    # ---- General --------------------------------------------------------
    environment: str = Field(default="production", alias="ENVIRONMENT")
    debug: bool = Field(default=False, alias="DEBUG")
    testing: bool = Field(default=False, alias="TESTING")
    # Comma separated list of allowed CORS origins. "*" is unsafe in prod.
    cors_origins: str = Field(default="http://localhost:5173", alias="CORS_ORIGINS")
    # Public base URL of the web app (used for links in notifications/docs).
    public_base_url: str = Field(default="http://localhost", alias="PUBLIC_BASE_URL")

    # ---- Database -------------------------------------------------------
    # SQLite for MVP. Switch to postgresql+asyncpg://user:pass@host/db for PG.
    database_url: str = Field(
        default="sqlite+aiosqlite:///./data/remote_workspace.db",
        alias="DATABASE_URL",
    )

    # ---- Session / auth -------------------------------------------------
    session_secret: str = Field(default="change-me-session-secret", alias="SESSION_SECRET")
    session_cookie_name: str = Field(default="rw_session", alias="SESSION_COOKIE_NAME")
    session_ttl_minutes: int = Field(default=480, alias="SESSION_TTL_MINUTES")
    session_cookie_secure: bool = Field(default=False, alias="SESSION_COOKIE_SECURE")
    session_cookie_samesite: str = Field(default="lax", alias="SESSION_COOKIE_SAMESITE")
    # Brute force protection.
    max_failed_logins: int = Field(default=5, alias="MAX_FAILED_LOGINS")
    lockout_minutes: int = Field(default=15, alias="LOCKOUT_MINUTES")
    login_rate_limit: int = Field(default=10, alias="LOGIN_RATE_LIMIT")
    login_rate_window_seconds: int = Field(default=60, alias="LOGIN_RATE_WINDOW_SECONDS")

    # ---- Admin bootstrap -----------------------------------------------
    admin_username: str = Field(default="admin", alias="ADMIN_USERNAME")
    admin_password: str = Field(default="", alias="ADMIN_PASSWORD")

    # ---- Secret encryption (VNC password at rest) ----------------------
    # Fernet key (urlsafe base64, 32 bytes). Generate: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
    vnc_secret_key: str = Field(default="", alias="VNC_SECRET_KEY")

    # ---- Guacamole / guacd ---------------------------------------------
    guacd_host: str = Field(default="guacd", alias="GUACD_HOST")
    guacd_port: int = Field(default=4822, alias="GUACD_PORT")
    # Optional preflight probe before issuing a desktop ticket. Uses separate
    # probe host/port so local setups can point at a different address.
    guacd_precheck: bool = Field(default=True, alias="GUACD_PRECHECK")
    guacd_probe_host: str = Field(default="", alias="GUACD_PROBE_HOST")
    guacd_probe_port: int = Field(default=4822, alias="GUACD_PROBE_PORT")
    # Control API (session termination) listens on 8082; 8081 is the WS tunnel port.
    guac_proxy_base_url: str = Field(default="http://guac-proxy:8082", alias="GUAC_PROXY_BASE_URL")
    # WebSocket URL given to the browser (relative path behind nginx).
    guac_ws_path: str = Field(default="/ws/guac", alias="GUAC_WS_PATH")
    # Shared secret for backend <-> guac-proxy <-> guacd ticket transport.
    guac_token_key: str = Field(default="change-me-32-char-token-key-0001", alias="GUAC_TOKEN_KEY")
    guac_internal_token: str = Field(default="change-me-internal-token", alias="GUAC_INTERNAL_TOKEN")
    # Short-lived ticket validity (seconds).
    guac_ticket_ttl_seconds: int = Field(default=30, alias="GUAC_TICKET_TTL_SECONDS")

    # Default remote screen geometry / VNC behaviour.
    default_width: int = Field(default=1280, alias="DEFAULT_WIDTH")
    default_height: int = Field(default=800, alias="DEFAULT_HEIGHT")
    default_dpi: int = Field(default=96, alias="DEFAULT_DPI")

    @property
    def is_production(self) -> bool:
        return self.environment.lower() in ("production", "prod")

    @property
    def cors_origin_list(self) -> list[str]:
        raw = self.cors_origins.strip()
        if raw == "*":
            return ["*"]
        return [o.strip() for o in raw.split(",") if o.strip()]

    @property
    def data_dir(self) -> Path:
        # Derive a data directory from the sqlite path when applicable.
        if self.database_url.startswith("sqlite"):
            # sqlite+aiosqlite:///./data/x.db -> ./data
            tail = self.database_url.split("///", 1)[-1]
            p = Path(tail)
            return p.parent if p.parent != Path("") else Path(".")
        return Path("./data")


@lru_cache
def get_settings() -> Settings:
    return Settings()


def app_name() -> str:
    return get_settings().app_name
