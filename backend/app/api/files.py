"""Per-computer shared file bridge for remote desktop participants."""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.deps import get_current_user
from app.database.base import iso_utc, utcnow
from app.database.session import get_db
from app.models import RemoteComputer, Role, User, UserComputer
from app.services.audit import log_event
from app.services.computer import ensure_drive_dir

router = APIRouter(prefix="/api/files", tags=["files"])

MAX_FILE_SIZE = 25 * 1024 * 1024
FILE_ID_RE = re.compile(r"^[0-9a-f]{32}$")


def _safe_name(name: str | None) -> str:
    clean = Path(name or "file").name
    clean = clean.replace("\x00", "")
    clean = re.sub(r"[\r\n\t]+", " ", clean).strip()
    return clean[:180] or "file"


async def _computer_dir(db: AsyncSession, user: User, computer_id: int) -> Path:
    computer = await db.get(RemoteComputer, computer_id)
    if computer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Компьютер не найден")
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    if role != Role.ADMIN.value:
        assignment = await db.get(UserComputer, (user.id, computer_id))
        if assignment is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Компьютер не назначен вам")
    return get_settings().data_dir / "shared_files" / str(computer_id)


def _meta_dir(computer_id: int) -> Path:
    # Metadata lives outside the payload directory: the payload directory is
    # the RDP drive seen from Windows, so it must contain only real files.
    return get_settings().data_dir / "file_meta" / str(computer_id)


def _meta_path(meta_directory: Path, file_id: str) -> Path:
    return meta_directory / f"{file_id}.json"


def _payload_path(directory: Path, meta: dict[str, Any], file_id: str) -> Path:
    stored = meta.get("stored_name")
    if isinstance(stored, str) and stored and Path(stored).name == stored:
        return directory / stored
    return directory / file_id  # legacy uploads stored under the hex file id


async def _read_meta(meta_directory: Path, file_id: str) -> dict[str, Any]:
    if not FILE_ID_RE.match(file_id):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid file id")
    path = _meta_path(meta_directory, file_id)
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл не найден")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл не найден")


@router.get("")
async def list_files(
    computer_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    directory = await _computer_dir(db, user, computer_id)
    meta_directory = _meta_dir(computer_id)
    items: list[dict[str, Any]] = []
    if meta_directory.is_dir():
        for meta_file in sorted(meta_directory.glob("*.json"), reverse=True):
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            file_id = meta.get("id")
            if not isinstance(file_id, str) or not FILE_ID_RE.match(file_id):
                continue
            if not _payload_path(directory, meta, file_id).is_file():
                continue
            items.append({
                "id": file_id,
                "name": meta.get("name") or "file",
                "size": meta.get("size") or 0,
                "content_type": meta.get("content_type") or "application/octet-stream",
                "created_at": meta.get("created_at"),
                "actor_username": meta.get("actor_username"),
            })
    items.sort(key=lambda item: item.get("created_at") or "", reverse=True)
    return {"items": items}


@router.post("", status_code=status.HTTP_201_CREATED)
async def upload_file(
    computer_id: int = Form(..., ge=1),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await _computer_dir(db, user, computer_id)  # ACL + existence check
    directory = ensure_drive_dir(computer_id)
    meta_directory = _meta_dir(computer_id)
    meta_directory.mkdir(parents=True, exist_ok=True)
    file_id = uuid.uuid4().hex
    original_name = _safe_name(file.filename)
    stored_name = original_name
    if (directory / stored_name).exists():
        stored_name = f"{Path(original_name).stem}-{file_id[:6]}{Path(original_name).suffix}"
    target = directory / stored_name
    temp = directory / f".{file_id}.upload"
    size = 0
    try:
        with temp.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_FILE_SIZE:
                    raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Файл слишком большой")
                out.write(chunk)
        temp.replace(target)
    finally:
        if temp.exists():
            temp.unlink()

    meta = {
        "id": file_id,
        "name": original_name,
        "stored_name": stored_name,
        "content_type": file.content_type or "application/octet-stream",
        "size": size,
        "created_at": iso_utc(utcnow()),
        "actor_user_id": user.id,
        "actor_username": user.username,
    }
    _meta_path(meta_directory, file_id).write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    await log_event(
        db,
        "file.upload",
        actor_user_id=user.id,
        actor_username=user.username,
        details={"computer_id": computer_id, "file_id": file_id, "file_name": meta["name"], "size": size},
    )
    await db.commit()
    return {"id": file_id, "name": meta["name"], "size": size}


@router.get("/{file_id}/download")
async def download_file(
    file_id: str,
    computer_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    directory = await _computer_dir(db, user, computer_id)
    meta = await _read_meta(_meta_dir(computer_id), file_id)
    path = _payload_path(directory, meta, file_id)
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл не найден")
    await log_event(
        db,
        "file.download",
        actor_user_id=user.id,
        actor_username=user.username,
        details={"computer_id": computer_id, "file_id": file_id, "file_name": meta.get("name")},
    )
    await db.commit()
    return FileResponse(path, filename=_safe_name(meta.get("name")), media_type=meta.get("content_type") or "application/octet-stream")


@router.delete("/{file_id}", status_code=status.HTTP_200_OK)
async def delete_file(
    file_id: str,
    computer_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    directory = await _computer_dir(db, user, computer_id)
    meta_directory = _meta_dir(computer_id)
    meta = await _read_meta(meta_directory, file_id)
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    if role != Role.ADMIN.value and meta.get("actor_user_id") != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Можно удалить только свой файл")
    path = _payload_path(directory, meta, file_id)
    if path.is_file():
        path.unlink()
    meta_path = _meta_path(meta_directory, file_id)
    if meta_path.is_file():
        meta_path.unlink()
    await log_event(
        db,
        "file.delete",
        actor_user_id=user.id,
        actor_username=user.username,
        details={"computer_id": computer_id, "file_id": file_id, "file_name": meta.get("name")},
    )
    await db.commit()
    return {"ok": True}
