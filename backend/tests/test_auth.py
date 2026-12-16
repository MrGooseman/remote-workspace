from __future__ import annotations

from tests.conftest import make_admin, make_user


async def test_login_success_sets_cookie(client, app):
    await make_admin(app)
    r = await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["user"]["username"] == "admin"
    assert body["user"]["role"] == "admin"
    assert body["app_name"]
    assert "rw_session" in r.cookies
    # no secrets leaked
    assert "password" not in r.text.lower() or "password_hash" not in r.text
    assert "password_hash" not in r.text


async def test_me_requires_auth(client):
    r = await client.get("/api/auth/me")
    assert r.status_code == 401


async def test_me_after_login(client, app):
    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.get("/api/auth/me")
    assert r.status_code == 200
    assert r.json()["username"] == "admin"


async def test_login_bad_password(client, app):
    await make_admin(app)
    r = await client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
    assert r.status_code == 401


async def test_login_unknown_user(client):
    r = await client.post("/api/auth/login", json={"username": "ghost", "password": "whatever1"})
    assert r.status_code == 401


async def test_login_invalid_data(client):
    r = await client.post("/api/auth/login", json={"username": "", "password": ""})
    assert r.status_code == 422


async def test_logout(client, app):
    await make_admin(app)
    await client.post("/api/auth/login", json={"username": "admin", "password": "AdminPass123!"})
    r = await client.post("/api/auth/logout")
    assert r.status_code == 204
    r = await client.get("/api/auth/me")
    assert r.status_code == 401


async def test_password_hash_not_plaintext(client, app, db):
    from sqlalchemy import select

    from app.models import User

    await make_admin(app, password="SuperSecret123!")
    user = (await db.execute(select(User))).scalar_one()
    assert "SuperSecret123!" not in user.password_hash
    assert user.password_hash.startswith("$argon2")


async def test_rate_limit_login(client, app):
    await make_admin(app)
    statuses = []
    for _ in range(15):
        r = await client.post("/api/auth/login", json={"username": "admin", "password": "nope"})
        statuses.append(r.status_code)
    assert 429 in statuses


async def test_lockout_after_max_failed(client, app, db):
    await make_user(app, username="lockme", password="Correct123!")
    for _ in range(6):
        await client.post("/api/auth/login", json={"username": "lockme", "password": "nope"})
    # now correct password should be rejected due to lockout (or rate limit)
    r = await client.post("/api/auth/login", json={"username": "lockme", "password": "Correct123!"})
    assert r.status_code in (401, 423, 429)


async def test_inactive_user_cannot_login(client, app, db):
    uid = await make_user(app, username="blocked", password="Correct123!")
    from app.models import User

    user = await db.get(User, uid)
    user.is_active = False
    await db.commit()
    r = await client.post("/api/auth/login", json={"username": "blocked", "password": "Correct123!"})
    assert r.status_code == 401
