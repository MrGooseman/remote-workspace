from __future__ import annotations

from tests.conftest import make_admin, make_user


async def _create_computer(client):
    created = await client.post("/api/computers", json={
        "name": "Shared PC", "host": "127.0.0.1", "port": 5900,
    })
    assert created.status_code == 201, created.text
    return created.json()["id"]


async def test_shared_files_upload_list_download_delete(client, app):
    await make_admin(app)
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    cid = await _create_computer(client)

    uploaded = await client.post(
        "/api/files",
        data={"computer_id": str(cid)},
        files={"file": ("note.txt", b"hello from pc", "text/plain")},
    )
    assert uploaded.status_code == 201, uploaded.text
    body = uploaded.json()
    assert body["name"] == "note.txt" and body["size"] == 13
    file_id = body["id"]

    listed = await client.get("/api/files", params={"computer_id": cid})
    assert listed.status_code == 200
    items = listed.json()["items"]
    assert len(items) == 1 and items[0]["id"] == file_id
    assert items[0]["actor_username"] == "admin"
    assert items[0]["created_at"].endswith("Z")

    downloaded = await client.get(f"/api/files/{file_id}/download", params={"computer_id": cid})
    assert downloaded.status_code == 200
    assert downloaded.content == b"hello from pc"

    # Payload lives in the shared drive directory under its real name (this is
    # the directory guacd serves as the RDP drive); metadata stays outside it.
    from app.config import get_settings

    drive_dir = get_settings().data_dir / "shared_files" / str(cid)
    assert (drive_dir / "note.txt").read_bytes() == b"hello from pc"
    assert not (drive_dir / f"{file_id}.json").exists()
    assert (get_settings().data_dir / "file_meta" / str(cid) / f"{file_id}.json").is_file()

    deleted = await client.delete(f"/api/files/{file_id}", params={"computer_id": cid})
    assert deleted.status_code == 200
    assert (await client.get("/api/files", params={"computer_id": cid})).json()["items"] == []


async def test_shared_files_requires_computer_assignment(client, app):
    await make_admin(app)
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    cid = await _create_computer(client)
    uid = await make_user(app, username="fileuser", password="FilePass123!", can_control=False)
    await client.put(f"/api/users/{uid}/computers", json={"computer_ids": [cid]})
    await client.post("/api/auth/logout")

    assert (await client.post("/api/auth/login", json={
        "username": "fileuser", "password": "FilePass123!",
    })).status_code == 200
    uploaded = await client.post(
        "/api/files",
        data={"computer_id": str(cid)},
        files={"file": ("from-user.txt", b"user data", "text/plain")},
    )
    assert uploaded.status_code == 201
    file_id = uploaded.json()["id"]

    listed = await client.get("/api/files", params={"computer_id": cid})
    assert [item["id"] for item in listed.json()["items"]] == [file_id]

    await client.post("/api/auth/logout")
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    assert (await client.put(f"/api/users/{uid}/computers", json={"computer_ids": []})).status_code == 200
    await client.post("/api/auth/logout")
    assert (await client.post("/api/auth/login", json={
        "username": "fileuser", "password": "FilePass123!",
    })).status_code == 200
    assert (await client.get("/api/files", params={"computer_id": cid})).status_code == 403


async def test_shared_file_delete_only_by_owner_or_admin(client, app):
    await make_admin(app)
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    cid = await _create_computer(client)
    uid_a = await make_user(app, username="owner_a", password="OwnerPass123!", can_control=False)
    uid_b = await make_user(app, username="owner_b", password="OwnerPass123!", can_control=False)
    await client.put(f"/api/users/{uid_a}/computers", json={"computer_ids": [cid]})
    await client.put(f"/api/users/{uid_b}/computers", json={"computer_ids": [cid]})
    await client.post("/api/auth/logout")

    assert (await client.post("/api/auth/login", json={
        "username": "owner_a", "password": "OwnerPass123!",
    })).status_code == 200
    uploaded = await client.post(
        "/api/files", data={"computer_id": str(cid)},
        files={"file": ("a-only.txt", b"mine", "text/plain")},
    )
    assert uploaded.status_code == 201
    file_id = uploaded.json()["id"]
    await client.post("/api/auth/logout")

    assert (await client.post("/api/auth/login", json={
        "username": "owner_b", "password": "OwnerPass123!",
    })).status_code == 200
    assert (await client.delete(f"/api/files/{file_id}", params={"computer_id": cid})).status_code == 403
    assert [i["id"] for i in (await client.get("/api/files", params={"computer_id": cid})).json()["items"]] == [file_id]
    await client.post("/api/auth/logout")

    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    assert (await client.delete(f"/api/files/{file_id}", params={"computer_id": cid})).status_code == 200
