from __future__ import annotations

import hashlib

from tests.conftest import make_user


async def test_downloads_available_to_regular_user(client, app, tmp_path, monkeypatch):
    from app.api import downloads

    payload = b"official-signed-installer-bytes"
    folder = tmp_path / "downloads"
    folder.mkdir()
    (folder / "tightvnc-2.8.91-gpl-setup-64bit.msi").write_bytes(payload)
    monkeypatch.setattr(downloads, "DOWNLOADS_DIR", folder)
    monkeypatch.setitem(
        downloads.CATALOG["tightvnc64"],
        "sha256",
        hashlib.sha256(payload).hexdigest(),
    )

    await make_user(app)
    assert (await client.post("/api/auth/login", json={"username": "user", "password": "UserPass123!"})).status_code == 200

    r = await client.get("/api/downloads")
    assert r.status_code == 200, r.text
    assert (await client.get("/api/downloads/")).status_code == 200
    items = {i["key"]: i for i in r.json()}
    assert items["tightvnc64"]["available"] is True
    assert items["tightvnc64"]["size"] == len(payload)
    assert items["radminvpn"]["available"] is False

    d = await client.get("/api/downloads/tightvnc64/download")
    assert d.status_code == 200
    assert d.content == payload
    assert "tightvnc-2.8.91-gpl-setup-64bit.msi" in d.headers["content-disposition"]

    # Only whitelisted catalog keys are served; missing files return 404.
    assert (await client.get("/api/downloads/../../.env/download")).status_code == 404
    assert (await client.get("/api/downloads/radminvpn/download")).status_code == 404


async def test_download_requires_authentication(client, app):
    assert (await client.get("/api/downloads")).status_code == 401
    assert (await client.get("/api/downloads/tightvnc64/download")).status_code == 401


async def test_download_rejects_checksum_mismatch(client, app, tmp_path, monkeypatch):
    from app.api import downloads

    folder = tmp_path / "downloads"
    folder.mkdir()
    (folder / "tightvnc-2.8.91-gpl-setup-64bit.msi").write_bytes(b"tampered")
    monkeypatch.setattr(downloads, "DOWNLOADS_DIR", folder)

    await make_user(app)
    await client.post("/api/auth/login", json={"username": "user", "password": "UserPass123!"})
    r = await client.get("/api/downloads/tightvnc64/download")
    assert r.status_code == 503
