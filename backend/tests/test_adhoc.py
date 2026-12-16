from __future__ import annotations

from tests.conftest import make_admin, make_user


async def test_adhoc_admin_direct_connection_hidden_and_reused(client, app):
    from app.security.guac_token import decrypt_guac_token

    await make_admin(app)
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200

    created = await client.post("/api/connections/adhoc", json={
        "host": "26.22.193.89", "port": 3389, "protocol": "rdp",
        "username": "User", "password": "secretpw",
    })
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["host"] == "26.22.193.89" and body["port"] == 3389
    assert len(body["public_id"]) == 9
    cid = body["computer_id"]

    # Hidden from the saved computers list.
    listed = await client.get("/api/computers")
    assert listed.status_code == 200
    assert cid not in [c["id"] for c in listed.json()]

    # Normal ticket flow works for the adhoc row and carries credentials.
    ticket = await client.post("/api/connections", json={"computer_id": cid, "mode": "control"})
    assert ticket.status_code == 201, ticket.text
    settings = decrypt_guac_token(ticket.json()["token"])["connection"]["settings"]
    assert settings["hostname"] == "26.22.193.89"
    assert settings["port"] == "3389"
    assert settings["username"] == "User"
    assert settings["password"] == "secretpw"

    # Same address reuses the same hidden row.
    again = await client.post("/api/connections/adhoc", json={
        "host": "26.22.193.89", "port": 3389, "protocol": "rdp",
        "username": "User", "password": "secretpw",
    })
    assert again.status_code == 201
    assert again.json()["computer_id"] == cid

    # The ticket above registered a live session in the shared in-memory
    # registry; remove it so later tests (fresh DBs reusing ids) stay isolated.
    from app.services.connections import active_connections

    for conn in list(active_connections.list()):
        if conn.computer_id == cid:
            active_connections.remove(conn.connection_ref)


async def test_adhoc_rejects_public_and_non_admin(client, app):
    await make_admin(app)
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    assert (await client.post("/api/connections/adhoc", json={
        "host": "8.8.8.8", "protocol": "vnc",
    })).status_code == 400
    assert (await client.post("/api/connections/adhoc", json={
        "host": "example.com", "protocol": "rdp",
    })).status_code == 400

    await make_user(app, username="adhocuser", password="AdhocPass123!", can_control=True)
    await client.post("/api/auth/logout")
    assert (await client.post("/api/auth/login", json={
        "username": "adhocuser", "password": "AdhocPass123!",
    })).status_code == 200
    assert (await client.post("/api/connections/adhoc", json={
        "host": "26.22.193.89", "protocol": "rdp",
    })).status_code == 403
