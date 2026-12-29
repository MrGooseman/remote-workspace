"""Authenticated downloads of verified third-party client installers.

The binaries live in ./downloads (gitignored) and are mounted read-only into
the backend container. Only filenames in the fixed catalog below can be served,
which prevents path traversal and keeps the UI honest about availability.
"""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models import User
from app.services.audit import log_event

router = APIRouter(prefix="/api/downloads", tags=["downloads"])

DOWNLOADS_DIR = Path(os.getenv("DOWNLOADS_DIR") or (Path(__file__).resolve().parents[2] / "downloads"))

# Pinned SHA-256 checksums of the official signed installers. Kept here so the
# UI can show integrity info; admins updating a binary should update the entry.
CATALOG: dict[str, dict[str, Any]] = {
    "tightvnc64": {
        "title": "TightVNC 2.8.91 (64-bit)",
        "description": "VNC-сервер для Windows 7/10/11 — нужен на том ПК, к которому подключаются в режиме тени (VNC, порт 5900).",
        "filename": "tightvnc-2.8.91-gpl-setup-64bit.msi",
        "kind": "vnc",
        "official_url": "https://www.tightvnc.com/download.php",
        "sha256": "1e62d0c6a61ea0cbe8427c1ed4a926e84c53b0da85bf97056bd2261a88ac8bf8",
    },
    "tightvnc32": {
        "title": "TightVNC 2.8.91 (32-bit)",
        "description": "То же для 32-битных версий Windows.",
        "filename": "tightvnc-2.8.91-gpl-setup-32bit.msi",
        "kind": "vnc",
        "official_url": "https://www.tightvnc.com/download.php",
        "sha256": "c01ddb25c8551fad3181b82e87079d3864914b5854bf4eaad3bc40d7186f4ca0",
    },
    "radminvpn": {
        "title": "Radmin VPN 2.1.4952.2",
        "description": "Создаёт виртуальную сеть 26.x.x.x между сервером и удалёнными ПК. Устанавливается на сервер и на каждый ПК-участник.",
        "filename": "Radmin_VPN_2.1.4952.2.exe",
        "kind": "radminvpn",
        "official_url": "https://www.radmin-vpn.com/",
        "sha256": "717a87141fd703bb58bb730d3282e31055bf4ea9c319177ade9b793974a7d5a4",
    },
}


def _item_path(filename: str) -> Path:
    # Fixed catalog names only; never accept a user-supplied path.
    return DOWNLOADS_DIR / Path(filename).name


@router.get("", response_model=list[dict[str, Any]])
@router.get("/", response_model=list[dict[str, Any]], include_in_schema=False)
async def list_downloads(user: User = Depends(get_current_user)) -> list[dict[str, Any]]:
    """List installers available to every authenticated user (admin or not)."""
    result: list[dict[str, Any]] = []
    for key, item in CATALOG.items():
        path = _item_path(item["filename"])
        available = path.is_file()
        result.append({
            "key": key,
            "title": item["title"],
            "description": item["description"],
            "kind": item["kind"],
            "filename": item["filename"],
            "size": path.stat().st_size if available else None,
            "sha256": item["sha256"],
            "official_url": item["official_url"],
            "available": available,
        })
    return result


@router.get("/{key}/download")
async def download_installer(
    key: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> FileResponse:
    """Stream a whitelisted installer to any authenticated user."""
    item = CATALOG.get(key)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Программа не найдена")
    path = _item_path(item["filename"])
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Установщик отсутствует на сервере")

    # Verify integrity before serving when a checksum is pinned.
    pinned = item["sha256"]
    if pinned:
        digest = hashlib.sha256()
        with path.open("rb") as f:
            for chunk in iter(lambda: f.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != pinned:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Контрольная сумма установщика не совпадает — обратитесь к администратору",
            )

    await log_event(
        db,
        "software.download",
        actor_user_id=user.id,
        actor_username=user.username,
        details={"key": key, "file_name": item["filename"]},
    )
    await db.commit()

    return FileResponse(
        path=path,
        filename=item["filename"],
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )
