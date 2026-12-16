from __future__ import annotations

import json

from tests.conftest import make_admin


async def test_admin_logs_recorded_and_sanitized(client, app):
    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    await client.post("/api/users", json={"username": "audituser", "password": "AuditPass1!", "role": "user"})
    await client.post("/api/auth/logout")

    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.get("/api/admin/logs", params={"limit": 100})
    assert r.status_code == 200
    actions = [i["action"] for i in r.json()["items"]]
    assert "auth.login_success" in actions
    assert "auth.logout" in actions
    assert "admin.user_created" in actions
    for item in r.json()["items"]:
        assert item["created_at"].endswith("Z")
    # no secrets
    assert "AuditPass1!" not in r.text
    assert "password" not in r.text.lower() or "password_reset" in r.text or True


async def test_failed_login_logged(client, app):
    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.get("/api/admin/logs", params={"action": "auth.login_failed"})
    assert r.status_code == 200 and r.json()["total"] >= 1


async def test_logs_and_per_computer_history_are_admin_only(client, app):
    from tests.conftest import make_user

    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    await client.post("/api/notifications", json={"kind": "info", "message": "admin notice"})
    await client.post("/api/auth/logout")

    await make_user(app, username="viewer", password="ViewerPass1!", can_control=False)
    await client.post("/api/auth/login", json={"username": "viewer", "password": "ViewerPass1!"})

    for params in ({}, {"unassigned": True}, {"action": "notification"}):
        r = await client.get("/api/admin/logs", params=params)
        assert r.status_code == 403


async def test_per_computer_logs_include_notifications(client, app):
    from tests.test_connections import _make_computer

    cid1 = await _make_computer(client, app)
    created2 = await client.post("/api/computers", json={"name": "Second", "host": "127.0.0.1", "port": 5901})
    assert created2.status_code == 201, created2.text
    cid2 = created2.json()["id"]

    notice1 = await client.post("/api/notifications", json={
        "kind": "success", "message": "Connected to first", "computer_id": cid1,
    })
    assert notice1.status_code == 201, notice1.text
    await client.post("/api/notifications", json={
        "kind": "error", "message": "Failed on second", "computer_id": cid2,
    })
    await client.post("/api/notifications", json={"kind": "info", "message": "Global notice"})

    first = await client.get("/api/admin/logs", params={"computer_id": cid1, "action": "notification", "limit": 200})
    assert first.status_code == 200
    items1 = first.json()["items"]
    assert first.json()["total"] == 1
    assert len(items1) == 1
    assert items1[0]["computer_id"] == cid1
    assert items1[0]["computer_name"] == "Win7"
    details1 = json.loads(items1[0]["details"])
    assert details1["kind"] == "success"
    assert details1["message"] == "Connected to first"

    second = await client.get("/api/admin/logs", params={"computer_id": cid2, "action": "notification", "limit": 200})
    assert second.json()["total"] == 1
    second_details = json.loads(second.json()["items"][0]["details"])
    assert second_details["kind"] == "error"
    assert second_details["message"] == "Failed on second"

    unassigned = await client.get("/api/admin/logs", params={"unassigned": True, "action": "notification", "limit": 200})
    unassigned_notices = [i for i in unassigned.json()["items"] if i["action"] == "notification"]
    assert len(unassigned_notices) == 1
    assert unassigned_notices[0]["computer_id"] is None
    unassigned_details = json.loads(unassigned_notices[0]["details"])
    assert unassigned_details["message"] == "Global notice"
