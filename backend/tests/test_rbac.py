from __future__ import annotations

from tests.conftest import make_admin, make_user


async def _login(client, username, password):
    r = await client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text


async def test_user_cannot_access_admin(client, app):
    await make_user(app, username="u", password="UserPass123!")
    await _login(client, "u", "UserPass123!")
    assert (await client.get("/api/users")).status_code == 403
    assert (await client.get("/api/admin/logs")).status_code == 403
    assert (await client.post("/api/computers", json={"name": "x", "host": "127.0.0.1"})).status_code == 403
    assert (await client.get("/api/connections/active")).status_code == 403


async def test_admin_can_list_users(client, app):
    await make_admin(app)
    await make_user(app, username="someone", password="UserPass123!")
    await _login(client, "admin", "AdminPass123!")
    r = await client.get("/api/users")
    assert r.status_code == 200
    names = [u["username"] for u in r.json()["items"]]
    assert "admin" in names and "someone" in names


async def test_admin_create_update_block_unblock_delete(client, app):
    await make_admin(app)
    await _login(client, "admin", "AdminPass123!")

    # create
    r = await client.post("/api/users", json={"username": "newbie", "password": "NewPass123!", "role": "user"})
    assert r.status_code == 201, r.text
    uid = r.json()["id"]
    assert r.json()["role"] == "user"

    # duplicate
    assert (await client.post("/api/users", json={"username": "newbie", "password": "NewPass123!"})).status_code == 409

    # invalid role
    assert (await client.post("/api/users", json={"username": "x2", "password": "NewPass123!", "role": "root"})).status_code == 422

    # weak password
    assert (await client.post("/api/users", json={"username": "x3", "password": "short"})).status_code in (422,)

    # update role
    r = await client.patch(f"/api/users/{uid}", json={"role": "admin"})
    assert r.status_code == 200 and r.json()["role"] == "admin"

    # block
    r = await client.post(f"/api/users/{uid}/block")
    assert r.status_code == 200 and r.json()["is_active"] is False

    # blocked user can't login
    r = await client.post("/api/auth/login", json={"username": "newbie", "password": "NewPass123!"})
    assert r.status_code == 401

    # unblock
    r = await client.post(f"/api/users/{uid}/unblock")
    assert r.status_code == 200 and r.json()["is_active"] is True

    # reset sessions
    r = await client.post(f"/api/users/{uid}/reset-sessions")
    assert r.status_code == 200

    # reset password
    r = await client.post(f"/api/users/{uid}/password", json={"new_password": "AnotherPass1!"})
    assert r.status_code == 200

    # delete
    assert (await client.delete(f"/api/users/{uid}")).status_code == 204
    assert (await client.get(f"/api/users/{uid}")).status_code == 404


async def test_cannot_block_self_or_remove_last_admin(client, app):
    await make_admin(app, username="solo")
    await _login(client, "solo", "AdminPass123!")
    r = await client.get("/api/auth/me")
    uid = r.json()["id"]
    assert (await client.post(f"/api/users/{uid}/block")).status_code == 400
    assert (await client.delete(f"/api/users/{uid}")).status_code == 400
    assert (await client.patch(f"/api/users/{uid}", json={"role": "user"})).status_code == 400


async def test_create_user_with_cyrillic_username(client, app):
    await make_admin(app)
    await _login(client, "admin", "AdminPass123!")
    r = await client.post("/api/users", json={
        "username": "Оператор1", "password": "StrongPass123!", "role": "user",
    })
    assert r.status_code == 201, r.text
    assert r.json()["username"] == "Оператор1"


async def test_user_history(client, app):
    await make_admin(app)
    await _login(client, "admin", "AdminPass123!")
    me = (await client.get("/api/auth/me")).json()["id"]
    r = await client.get(f"/api/users/{me}/history")
    assert r.status_code == 200
    assert any(i["action"] == "auth.login_success" for i in r.json()["items"])
