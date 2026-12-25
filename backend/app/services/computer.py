"""Remote computer service + health checks + connection helpers."""
from __future__ import annotations

import asyncio
import json
import os
import time
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import ComputerStatus, RemoteComputer
from app.security.crypto import decrypt_secret, encrypt_secret
from app.security.guac_token import encrypt_guac_token


# VNC display presets: "quality" favours fidelity, "speed" favours reaction
# time over a slow VPN link. "balanced" (default) uses the base values.
VNC_PERF_PRESETS: dict[str, dict[str, str]] = {
    "quality": {
        "color-depth": "24", "force_lossless": "true",
        "encodings": "zrle tight copyrect hextile zlib",
        "compress-level": "9", "quality-level": "9",
    },
    "speed": {
        "color-depth": "8", "force_lossless": "false",
        "encodings": "tight copyrect hextile zlib",
        # Low JPEG quality + moderate zlib: smallest frames, fastest decode.
        "compress-level": "6", "quality-level": "2",
    },
}


def get_vnc_password(computer: RemoteComputer) -> str | None:
    if not computer.vnc_password_encrypted:
        return None
    return decrypt_secret(computer.vnc_password_encrypted)


def set_vnc_password(computer: RemoteComputer, password: str | None) -> None:
    computer.vnc_password_encrypted = encrypt_secret(password) if password else None


def _extra(computer: RemoteComputer) -> dict:
    if not computer.extra_settings:
        return {}
    try:
        return json.loads(computer.extra_settings)
    except (ValueError, TypeError):
        return {}


def ensure_drive_dir(computer_id: int) -> Path:
    """Pre-create the per-computer shared-files directory (mode 0777).

    The same Docker volume backs the backend file bridge
    (/app/data/shared_files/<id>, written as appuser) and the guacd RDP drive
    (/tmp/rw-drives/<id>, written as the guacd uid 1000), so the directory must
    be writable by both. ACLs are enforced by the API and token issuance,
    not by filesystem permissions. Called before any RDP token is issued so
    guacd never creates its own owner-only directory first.
    """
    directory = get_settings().data_dir / "shared_files" / str(computer_id)
    try:
        directory.mkdir(parents=True, exist_ok=True)
        os.chmod(directory, 0o777)
    except OSError:
        pass
    return directory


async def measure_latency(host: str, port: int, timeout: float = 3.0) -> tuple[bool, float | None]:
    """TCP reachability probe returning the connect latency in milliseconds."""
    started = time.monotonic()
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=timeout)
    except (OSError, asyncio.TimeoutError, ConnectionError):
        return False, None
    latency_ms = round((time.monotonic() - started) * 1000, 1)
    writer.close()
    try:
        await writer.wait_closed()
    except OSError:
        pass
    return True, latency_ms


async def check_reachable(host: str, port: int, timeout: float = 3.0) -> bool:
    """TCP reachability probe."""
    reachable, _ = await measure_latency(host, port, timeout)
    return reachable


async def refresh_status(db: AsyncSession, computer: RemoteComputer) -> ComputerStatus:
    reachable = await check_reachable(computer.host, computer.port)
    computer.status = ComputerStatus.ONLINE if reachable else ComputerStatus.OFFLINE
    await db.flush()
    return computer.status


def build_guac_token(
    computer: RemoteComputer,
    *,
    can_control: bool,
    connection_ref: str,
    width: int | None = None,
    height: int | None = None,
    dpi: int | None = None,
    client_ip: str | None = None,
) -> str:
    """Build an AES-256 encrypted guacamole-lite token (server-side only)."""
    settings = get_settings()
    extra = _extra(computer)

    protocol = computer.protocol.value
    common: dict = {
        "hostname": computer.host,
        "port": str(computer.port),
        "width": str(width or settings.default_width),
        "height": str(height or settings.default_height),
        "dpi": str(dpi or settings.default_dpi),
    }
    password = get_vnc_password(computer)

    no_password = bool(extra.get("no_password", False))
    internal_keys = {
        "rdp_username", "rdp_domain", "rdp_security", "ignore_cert", "disable_auth",
        "enable_wallpaper", "enable_font_smoothing", "enable_desktop_composition",
        "enable_theming", "enable_full_window_drag", "enable_menu_animations",
        "screen_preset", "screen_width", "screen_height", "no_password", "shadow_mode", "perf_preset",
        "compress-level", "quality-level",
        "enable_drive", "create_drive_path", "drive_name", "drive_path",
        "force_lossless", "disable_audio",
        "disable_bitmap_caching", "disable_offscreen_caching", "disable_gfx",
        "timezone", "cursor", "encodings",
    }

    if protocol == "rdp":
        ensure_drive_dir(computer.id)
        # RDP is available on Windows 10/11 Pro/Enterprise and Windows Server.
        # guacd's RDP support is bundled with the standard guacd image.
        connection_settings: dict = {
            **common,
            "username": str(extra.get("rdp_username", "")),
            "domain": str(extra.get("rdp_domain", "")),
            "security": str(extra.get("rdp_security", "any")),
            "ignore-cert": str(extra.get("ignore_cert", "true")).lower(),
            # Send credentials unless the admin explicitly disables auth.
            "disable-auth": str(extra.get("disable_auth", "false")).lower(),
            # Performance defaults: disable expensive Windows visual effects.
            # These are Guacamole performance flags and can be overridden per PC.
            "enable-wallpaper": str(extra.get("enable_wallpaper", "false")).lower(),
            "enable-theming": str(extra.get("enable_theming", "false")).lower(),
            "enable-font-smoothing": str(extra.get("enable_font_smoothing", "false")).lower(),
            "enable-full-window-drag": str(extra.get("enable_full_window_drag", "false")).lower(),
            "enable-desktop-composition": str(extra.get("enable_desktop_composition", "false")).lower(),
            "enable-menu-animations": str(extra.get("enable_menu_animations", "false")).lower(),
            "disable-bitmap-caching": str(extra.get("disable_bitmap_caching", "false")).lower(),
            "disable-offscreen-caching": str(extra.get("disable_offscreen_caching", "false")).lower(),
            "disable-gfx": str(extra.get("disable_gfx", "true")).lower(),
            "force-lossless": str(extra.get("force_lossless", "false")).lower(),
            "disable-audio": str(extra.get("disable_audio", "true")).lower(),
            "disable-copy": "false",
            "disable-paste": "false",
            "normalize-clipboard": "windows",
            # 16 bpp is much lighter than 24/32 bpp for shared VPN desktops.
            "color-depth": str(extra.get("color-depth", 16)),
            # Shared RDP drive: the same directory the backend file bridge
            # writes to (Docker volume rw_shared_files mounted at
            # /tmp/rw-drives in guacd and /app/data/shared_files in backend),
            # so files uploaded in chat appear on the drive in Windows.
            "enable-drive": str(extra.get("enable_drive", "true")).lower(),
            "drive-name": str(extra.get("drive_name", "Remote Workspace")),
            "drive-path": str(extra.get("drive_path", f"/tmp/rw-drives/{computer.id}")),
            "create-drive-path": str(extra.get("create_drive_path", "true")).lower(),
            "timezone": str(extra.get("timezone", "")),
        }
        if no_password:
            # Explicitly send an empty credential instead of accidentally
            # reusing an older encrypted password saved on this computer.
            connection_settings["password"] = ""
        elif password is not None:
            connection_settings["password"] = password
        # RDP has no universal read-only flag in guacd. Permissions are also
        # enforced in the browser (no input handlers) — see docs for caveats.
        if not (can_control and computer.allow_control):
            connection_settings["disable-input"] = "true"
    else:
        # Per-computer performance preset (admin UI): individual keys below
        # still win over the preset, so a PC can be tuned by hand as well.
        preset = VNC_PERF_PRESETS.get(str(extra.get("perf_preset") or ""), {})
        connection_settings = {
            **common,
            "read-only": "false" if (can_control and computer.allow_control) else "true",
            "color-depth": str(extra.get("color-depth", preset.get("color-depth", 16))),
            "username": "",
            "cursor": extra.get("cursor", "local"),
            # Tight first: far cheaper to decode than Ultra/ZRLE over a VPN
            # link, then the efficient lossless/rectangle encodings.
            "encodings": extra.get("encodings", preset.get("encodings", "tight zrle copyrect hextile zlib corre rre raw")),
            "force-lossless": str(extra.get("force_lossless", preset.get("force_lossless", "false"))).lower(),
        }
        # Tight tuning is only sent when configured (preset or per-PC override),
        # so the default "balanced" behaviour stays exactly as before.
        for tuning_key in ("compress-level", "quality-level"):
            tuning_value = extra.get(tuning_key, preset.get(tuning_key))
            if tuning_value is not None:
                connection_settings[tuning_key] = str(tuning_value)
        if no_password:
            connection_settings["password"] = ""
        elif password is not None:
            connection_settings["password"] = password

    # Merge non-secret admin overrides (never allow overriding security-critical
    # or internal keys). Unknown keys are ignored by guacd, but keeping them out
    # avoids accidental parameter collisions.
    for key, value in extra.items():
        if key in internal_keys or key in {"hostname", "port", "password", "read-only", "disable-input", "no_password"}:
            continue
        connection_settings[key] = value

    payload = {
        "connection": {"type": protocol, "settings": connection_settings},
        "query": {
            "connection_ref": connection_ref,
            "client_ip": client_ip or "",
            "join": "false",
            "computer_id": str(computer.id),
            "can_control": "true" if can_control else "false",
        },
    }
    return encrypt_guac_token(payload)


def build_join_token(
    guac_session_id: str,
    *,
    connection_ref: str,
    can_control: bool,
    computer_id: int | None = None,
    client_ip: str | None = None,
) -> str:
    """Build a token that attaches a second browser to an existing guacd session.

    Only one RDP/VNC connection is opened to the remote computer; all browsers
    join the same Guacamole session and therefore see the same desktop.
    """
    payload = {
        "connection": {"join": guac_session_id},
        "query": {
            "connection_ref": connection_ref,
            "client_ip": client_ip or "",
            "join": "true",
            "computer_id": str(computer_id or ""),
            "can_control": "true" if can_control else "false",
        },
    }
    return encrypt_guac_token(payload)
