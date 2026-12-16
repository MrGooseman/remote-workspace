from __future__ import annotations

from tests.conftest import make_admin


async def _admin_login(client, app):
    await make_admin(app)
    r = await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    assert r.status_code == 200


async def test_create_computer_secret_not_returned(client, app, db):
    await _admin_login(client, app)
    r = await client.post("/api/computers", json={
        "name": "Win7 PC", "host": "192.168.1.50", "port": 5900,
        "vnc_password": "vncSecret123", "description": "office pc"})
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["has_vnc_password"] is True
    assert "vnc_password" not in data
    assert "vnc_password_encrypted" not in data
    assert "vncSecret123" not in r.text
    cid = data["id"]

    # stored encrypted
    from app.models import RemoteComputer

    c = await db.get(RemoteComputer, cid)
    assert c.vnc_password_encrypted and c.vnc_password_encrypted != "vncSecret123"
    assert "vncSecret123" not in c.vnc_password_encrypted

    # list + get don't leak
    listing = (await client.get("/api/computers")).text
    assert "vncSecret123" not in listing
    detail = (await client.get(f"/api/computers/{cid}")).text
    assert "vncSecret123" not in detail


async def test_update_clear_password(client, app):
    await _admin_login(client, app)
    r = await client.post("/api/computers", json={"name": "c", "host": "127.0.0.1", "vnc_password": "x" * 9})
    cid = r.json()["id"]
    r = await client.patch(f"/api/computers/{cid}", json={"clear_vnc_password": True})
    assert r.json()["has_vnc_password"] is False


async def test_validation(client, app):
    await _admin_login(client, app)
    assert (await client.post("/api/computers", json={"name": "", "host": "h"})).status_code == 422
    assert (await client.post("/api/computers", json={"name": "n", "host": "h", "port": 0})).status_code == 422
    assert (await client.post("/api/computers", json={"name": "n", "host": "h", "port": 99999})).status_code == 422
    assert (await client.post("/api/computers", json={"name": "n", "host": "h", "protocol": "ftp"})).status_code == 422


async def test_rdp_computer(client, app):
    await _admin_login(client, app)
    r = await client.post("/api/computers", json={
        "name": "Win11", "host": "192.168.10.30", "port": 3389,
        "protocol": "rdp", "vnc_password": "WindowsPass123",
        "extra_settings": {"rdp_username": "Administrator", "rdp_domain": "OFFICE", "rdp_security": "nla"},
    })
    assert r.status_code == 201, r.text
    assert r.json()["protocol"] == "rdp"
    assert r.json()["has_vnc_password"] is True
    assert "WindowsPass123" not in r.text


async def test_status_and_test_endpoints(client, app):
    await _admin_login(client, app)
    r = await client.post("/api/computers", json={"name": "c", "host": "127.0.0.1", "port": 1})
    cid = r.json()["id"]
    s = await client.get(f"/api/computers/{cid}/status")
    assert s.status_code == 200 and s.json()["reachable"] is False
    t = await client.post(f"/api/computers/{cid}/test")
    assert t.status_code == 200 and t.json()["reachable"] is False


async def test_resolution_update_preserves_settings_and_is_logged_per_computer(client, app):
    import json

    await _admin_login(client, app)
    created = await client.post("/api/computers", json={
        "name": "вава", "host": "127.0.0.1", "protocol": "rdp", "port": 3389,
        "extra_settings": {"rdp_username": "User", "rdp_domain": "", "rdp_security": "any", "custom": "keep"},
    })
    assert created.status_code == 201, created.text
    cid = created.json()["id"]

    patched = await client.patch(f"/api/computers/{cid}", json={
        "extra_settings": {"screen_preset": "2560x1440", "screen_width": 2560, "screen_height": 1440},
    })
    assert patched.status_code == 200, patched.text
    public = patched.json()
    assert public["screen_preset"] == "2560x1440"
    assert public["screen_width"] == 2560
    assert public["screen_height"] == 1440
    assert public["rdp_username"] == "User"
    assert public["rdp_domain"] == ""
    assert public["rdp_security"] == "any"

    logs = await client.get("/api/admin/logs", params={"computer_id": cid, "action": "admin.computer_updated", "limit": 200})
    assert logs.status_code == 200
    event = logs.json()["items"][0]
    assert event["computer_id"] == cid
    assert event["computer_name"] == "вава"
    details = json.loads(event["details"])
    assert details["screen_preset"] == "2560x1440"
    assert details["screen_width"] == 2560
    assert details["screen_height"] == 1440


async def test_shadow_mode_flag_roundtrip(client, app):
    await _admin_login(client, app)
    created = await client.post("/api/computers", json={
        "name": "Shadow PC", "host": "127.0.0.1", "port": 5900, "protocol": "vnc",
        "extra_settings": {"shadow_mode": True},
    })
    assert created.status_code == 201, created.text
    assert created.json()["shadow_mode"] is True
    cid = created.json()["id"]

    patched = await client.patch(f"/api/computers/{cid}", json={
        "extra_settings": {"screen_preset": "1280x800", "screen_width": 1280, "screen_height": 800},
    })
    assert patched.status_code == 200, patched.text
    assert patched.json()["shadow_mode"] is True
    assert patched.json()["screen_preset"] == "1280x800"


async def test_update_blocked_by_active_sessions_until_forced(client, app):
    from app.database.base import utcnow
    from app.services.connections import ActiveConnection, active_connections

    await _admin_login(client, app)
    created = await client.post("/api/computers", json={
        "name": "Busy PC", "host": "127.0.0.1", "port": 3389, "protocol": "rdp",
    })
    assert created.status_code == 201, created.text
    cid = created.json()["id"]

    active_connections.add(ActiveConnection(
        connection_ref="qa-active-ref", user_id=1, username="admin",
        computer_id=cid, computer_name="Busy PC", connected_at=utcnow(),
        can_control=True, client_ip="127.0.0.1", protocol="rdp",
        guac_session_id="$qa-session",
    ))
    try:
        blocked = await client.patch(f"/api/computers/{cid}", json={"name": "Renamed"})
        assert blocked.status_code == 409, blocked.text
        current = await client.get(f"/api/computers/{cid}")
        assert current.json()["name"] == "Busy PC"
        assert active_connections.get("qa-active-ref") is not None

        forced = await client.patch(f"/api/computers/{cid}", json={"name": "Renamed", "force": True})
        assert forced.status_code == 200, forced.text
        assert forced.json()["name"] == "Renamed"
        assert active_connections.get("qa-active-ref") is None
    finally:
        active_connections.remove("qa-active-ref")


async def test_assigned_requires_auth(client):
    assert (await client.get("/api/computers/assigned")).status_code == 401
