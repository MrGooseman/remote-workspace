from __future__ import annotations

from tests.conftest import make_admin, make_user


async def _create_computer(client, name="Chat PC"):
    created = await client.post("/api/computers", json={
        "name": name, "host": "127.0.0.1", "port": 5900,
    })
    assert created.status_code == 201, created.text
    return created.json()["id"]


async def test_chat_is_per_computer_and_requires_assignment(client, app):
    await make_admin(app)
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    cid1 = await _create_computer(client, "Chat PC 1")
    cid2 = await _create_computer(client, "Chat PC 2")
    uid = await make_user(app, username="chatter", password="ChatPass123!", can_control=False)
    await client.put(f"/api/users/{uid}/computers", json={"computer_ids": [cid1]})
    await client.post("/api/auth/logout")

    assert (await client.post("/api/auth/login", json={
        "username": "chatter", "password": "ChatPass123!",
    })).status_code == 200
    # Not assigned to the second computer.
    assert (await client.get("/api/chat", params={"computer_id": cid2})).status_code == 403
    assert (await client.post("/api/chat", json={
        "computer_id": cid2, "message": "cannot",
    })).status_code == 403

    sent = await client.post("/api/chat", json={"computer_id": cid1, "message": " hello team "})
    assert sent.status_code == 201, sent.text
    body = sent.json()
    assert body["message"] == "hello team"
    assert body["username"] == "chatter"
    assert body["created_at"].endswith("Z")
    message_id = body["id"]

    assert (await client.post("/api/chat", json={"computer_id": cid1, "message": "   "})).status_code == 422

    listed = await client.get("/api/chat", params={"computer_id": cid1})
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()["items"]] == [message_id]

    after = await client.get("/api/chat", params={"computer_id": cid1, "after_id": message_id})
    assert after.json()["items"] == []

    deleted = await client.delete(f"/api/chat/{message_id}", params={"computer_id": cid1})
    assert deleted.status_code == 200
    assert (await client.get("/api/chat", params={"computer_id": cid1})).json()["items"] == []


async def test_chat_admin_can_read_and_delete(client, app):
    await make_admin(app)
    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    cid = await _create_computer(client)
    uid = await make_user(app, username="chatuser", password="ChatPass123!", can_control=False)
    await client.put(f"/api/users/{uid}/computers", json={"computer_ids": [cid]})
    await client.post("/api/auth/logout")
    assert (await client.post("/api/auth/login", json={
        "username": "chatuser", "password": "ChatPass123!",
    })).status_code == 200
    sent = await client.post("/api/chat", json={"computer_id": cid, "message": "from user"})
    assert sent.status_code == 201
    message_id = sent.json()["id"]
    await client.post("/api/auth/logout")

    assert (await client.post("/api/auth/login", json={
        "username": "admin", "password": "AdminPass123!",
    })).status_code == 200
    listed = await client.get("/api/chat", params={"computer_id": cid})
    assert [item["message"] for item in listed.json()["items"]] == ["from user"]
    assert (await client.delete(f"/api/chat/{message_id}", params={"computer_id": cid})).status_code == 200
