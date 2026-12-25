from __future__ import annotations

from tests.conftest import make_admin, make_user


async def _make_computer(client, app, host="127.0.0.1", port=5900, **kw):
    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.post("/api/computers", json={"name": "Win7", "host": host, "port": port, **kw})
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def test_create_connection_ticket(client, app, db):
    cid = await _make_computer(client, app, vnc_password="vncSecret123")
    r = await client.post("/api/connections", json={"computer_id": cid, "mode": "control", "width": 1280, "height": 800})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["connection_ref"]
    assert body["ws_url"].startswith("/ws")
    assert body["token"]
    assert body["can_control"] is True
    assert body["mode"] == "control"
    assert "vncSecret123" not in r.text
    # token is encrypted; VNC secret not visible
    assert "vncSecret123" not in body["token"]

    # connection log created
    from app.models import ConnectionLog
    from sqlalchemy import select

    logs = (await db.execute(select(ConnectionLog))).scalars().all()
    assert len(logs) == 1 and logs[0].status.value == "connecting"

    # token decrypts to guacd params server-side with VNC password inside encrypted blob
    from app.security.guac_token import decrypt_guac_token

    payload = decrypt_guac_token(body["token"])
    assert payload["connection"]["type"] == "vnc"
    assert payload["connection"]["settings"]["hostname"] == "127.0.0.1"
    assert payload["connection"]["settings"]["password"] == "vncSecret123"
    assert payload["connection"]["settings"]["read-only"] == "false"


async def test_rdp_connection_ticket(client, app):
    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.post("/api/computers", json={
        "name": "Win11 Pro", "host": "192.168.10.30", "port": 3389, "protocol": "rdp",
        "vnc_password": "WindowsPass123",
        "extra_settings": {"rdp_username": "Administrator", "rdp_security": "nla"},
    })
    assert r.status_code == 201, r.text

    t = await client.post("/api/connections", json={
        "computer_id": r.json()["id"], "mode": "control", "width": 1600, "height": 900,
    })
    assert t.status_code == 201, t.text
    assert "WindowsPass123" not in t.text

    from app.security.guac_token import decrypt_guac_token

    payload = decrypt_guac_token(t.json()["token"])
    assert payload["connection"]["type"] == "rdp"
    settings = payload["connection"]["settings"]
    assert settings["hostname"] == "192.168.10.30"
    assert settings["port"] == "3389"
    assert settings["username"] == "Administrator"
    assert settings["security"] == "nla"
    assert settings["password"] == "WindowsPass123"


async def test_second_client_joins_existing_session(client, app):
    from app.services.connections import ActiveConnection, active_connections
    from app.security.guac_token import decrypt_guac_token
    from app.database.base import utcnow

    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.post("/api/computers", json={
        "name": "Shared PC", "host": "192.168.10.5", "port": 3389,
        "protocol": "rdp", "vnc_password": "Pass12345",
    })
    assert r.status_code == 201, r.text
    cid = r.json()["id"]

    active_connections.add(ActiveConnection(
        connection_ref="primary-ref", user_id=1, username="admin",
        computer_id=cid, computer_name="Shared PC", connected_at=utcnow(),
        can_control=True, client_ip="127.0.0.1", protocol="rdp",
        guac_session_id="$primary-session",
    ))
    try:
        t = await client.post("/api/connections", json={"computer_id": cid, "mode": "control"})
        assert t.status_code == 201, t.text
        payload = decrypt_guac_token(t.json()["token"])
        assert payload["connection"]["join"] == "$primary-session"
        assert payload["query"]["computer_id"] == str(cid)
        assert "password" not in payload["connection"]
    finally:
        active_connections.remove("primary-ref")


async def test_view_mode_and_no_control(client, app):
    cid = await _make_computer(client, app, vnc_password="p")
    r = await client.post("/api/connections", json={"computer_id": cid, "mode": "view"})
    assert r.json()["mode"] == "view" and r.json()["can_control"] is False
    from app.security.guac_token import decrypt_guac_token

    payload = decrypt_guac_token(r.json()["token"])
    assert payload["connection"]["settings"]["read-only"] == "true"


async def test_control_denied_for_user_without_permission(client, app):
    # admin creates computer
    cid = await _make_computer(client, app, vnc_password="p", allow_control=True)
    # create restricted user
    uid = await make_user(app, username="viewer", password="ViewerPass1!", can_control=False)
    await client.put(f"/api/users/{uid}/computers", json={"computer_ids": [cid]})
    await client.post("/api/auth/logout")
    await client.post("/api/auth/login", json={"username": "viewer", "password": "ViewerPass1!"})
    r = await client.post("/api/connections", json={"computer_id": cid, "mode": "control"})
    assert r.status_code == 201
    assert r.json()["can_control"] is False and r.json()["mode"] == "view"


async def test_control_denied_when_computer_disallows(client, app):
    cid = await _make_computer(client, app, vnc_password="p", allow_control=False)
    r = await client.post("/api/connections", json={"computer_id": cid, "mode": "control"})
    assert r.json()["can_control"] is False and r.json()["mode"] == "view"


async def test_disconnect_and_history(client, app):
    cid = await _make_computer(client, app, vnc_password="p")
    r = await client.post("/api/connections", json={"computer_id": cid})
    ref = r.json()["connection_ref"]
    d = await client.post(f"/api/connections/{ref}/disconnect")
    assert d.status_code == 200
    hist = await client.get("/api/connections/history", params={"only_mine": True})
    assert hist.status_code == 200
    assert hist.json()["total"] >= 1
    item = hist.json()["items"][0]
    assert item["status"] in ("disconnected", "terminated", "error", "connecting", "active")
    assert item["computer_name"] == "Win7"


async def test_active_admin_only(client, app):
    cid = await _make_computer(client, app, vnc_password="p")
    await client.post("/api/connections", json={"computer_id": cid})
    r = await client.get("/api/connections/active")
    assert r.status_code == 200 and r.json()["total"] >= 1
    entry = r.json()["items"][0]
    assert entry["username"] == "admin"
    assert "token" not in r.text


async def test_terminate(client, app):
    cid = await _make_computer(client, app, vnc_password="p")
    r = await client.post("/api/connections", json={"computer_id": cid})
    ref = r.json()["connection_ref"]
    t = await client.post(f"/api/connections/{ref}/terminate")
    assert t.status_code == 200
    active = await client.get("/api/connections/active")
    assert all(i["connection_ref"] != ref for i in active.json()["items"])


async def test_vnc_ticket_prefers_fast_encodings(client, app):
    from app.security.guac_token import decrypt_guac_token

    cid = await _make_computer(client, app, port=5900, protocol="vnc", vnc_password="p")
    r = await client.post("/api/connections", json={"computer_id": cid, "mode": "control"})
    assert r.status_code == 201, r.text
    settings = decrypt_guac_token(r.json()["token"])["connection"]["settings"]
    encodings = settings["encodings"].split()
    # Tight decodes far cheaper than Ultra over the VPN link and must be preferred.
    assert encodings[0] == "tight"
    assert "ultra" not in encodings
    assert settings["color-depth"] == "16"
    assert settings["force-lossless"] == "false"
    assert settings["cursor"] == "local"
    # Balanced is the default: no Tight tuning is forced.
    assert "compress-level" not in settings and "quality-level" not in settings

    # The "speed" preset lowers colour depth and JPEG quality (Tight tuning).
    # (Admin is already logged in; create the second PC directly.)
    speed_created = await client.post("/api/computers", json={
        "name": "Win7-speed", "host": "127.0.0.1", "port": 5900,
        "protocol": "vnc", "vnc_password": "p", "extra_settings": {"perf_preset": "speed"},
    })
    assert speed_created.status_code == 201, speed_created.text
    speed_id = speed_created.json()["id"]
    speed = await client.post("/api/connections", json={"computer_id": speed_id, "mode": "control"})
    assert speed.status_code == 201, speed.text
    speed_settings = decrypt_guac_token(speed.json()["token"])["connection"]["settings"]
    assert speed_settings["color-depth"] == "8"
    assert speed_settings["quality-level"] == "2"
    assert speed_settings["compress-level"] == "6"
    assert speed_settings["encodings"].split()[0] == "tight"


async def test_internal_callbacks_require_token(client, app):
    assert (await client.post("/api/connections/_internal/opened", json={})).status_code == 403
    assert (await client.post("/api/connections/_internal/closed", json={})).status_code == 403
    ok = await client.post("/api/connections/_internal/closed", json={"connection_ref": "nope"}, headers={"X-Internal-Token": "test-internal"})
    assert ok.status_code == 200


async def test_invalid_computer(client, app):
    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.post("/api/connections", json={"computer_id": 999})
    assert r.status_code == 404


async def test_validation(client, app):
    cid = await _make_computer(client, app, vnc_password="p")
    assert (await client.post("/api/connections", json={"computer_id": cid, "mode": "hack"})).status_code == 422
    assert (await client.post("/api/connections", json={"computer_id": cid, "width": 5})).status_code == 422


async def test_ticket_uses_performance_defaults_and_empty_password(client, app):
    from app.security.guac_token import decrypt_guac_token

    cid = await _make_computer(
        client, app, port=3389, protocol="rdp",
        extra_settings={"rdp_username": "User", "no_password": True},
    )
    r = await client.post("/api/connections", json={"computer_id": cid, "mode": "control"})
    assert r.status_code == 201, r.text
    payload = decrypt_guac_token(r.json()["token"])
    assert payload["query"]["computer_id"] == str(cid)
    settings = payload["connection"]["settings"]
    assert settings["enable-wallpaper"] == "false"
    assert settings["enable-theming"] == "false"
    assert settings["enable-font-smoothing"] == "false"
    assert settings["enable-desktop-composition"] == "false"
    assert settings["disable-gfx"] == "true"
    assert settings["color-depth"] == "16"
    assert settings["disable-copy"] == "false" and settings["disable-paste"] == "false"
    assert settings["enable-drive"] == "true"
    assert settings["create-drive-path"] == "true"
    assert settings["drive-name"] == "Remote Workspace"
    assert settings["drive-path"] == f"/tmp/rw-drives/{cid}"
    assert settings["password"] == ""
