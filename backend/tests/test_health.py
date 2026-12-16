from __future__ import annotations


async def test_health(client):
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


async def test_ready(client):
    r = await client.get("/health/ready")
    assert r.status_code == 200
    assert r.json()["database"] is True


async def test_openapi(client):
    r = await client.get("/openapi.json")
    assert r.status_code == 200
    paths = r.json()["paths"]
    assert "/api/auth/login" in paths
    assert "/api/users" in paths
    assert "/api/connections" in paths
    assert "/api/admin/logs" in paths
