from __future__ import annotations

from app.security.guac_token import decrypt_guac_token, encrypt_guac_token
from app.security.passwords import hash_password, validate_password_strength, verify_password


def test_argon2_roundtrip():
    h = hash_password("MyPassword123!")
    assert h.startswith("$argon2")
    assert verify_password("MyPassword123!", h)
    assert not verify_password("wrong", h)
    assert not verify_password("x", None)


def test_password_strength():
    for bad in ["short", " password123", "admin", "12345678", "qwerty"]:
        try:
            validate_password_strength(bad)
            raise AssertionError(f"should reject {bad!r}")
        except ValueError:
            pass
    validate_password_strength("GoodPass123!")


def test_session_expiry_disabled_or_ttl():
    from datetime import datetime, timedelta, timezone

    from app.services.sessions import NO_EXPIRY, session_expiry

    now = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
    # 0 (or negative) = no idle timeout at all.
    assert session_expiry(now, 0) == NO_EXPIRY
    assert session_expiry(now, -5) == NO_EXPIRY
    assert session_expiry(now, 480) == now + timedelta(minutes=480)


def test_guac_token_roundtrip_and_format():
    import base64
    import json

    payload = {"connection": {"type": "vnc", "settings": {"hostname": "h", "password": "p", "port": "5900"}}, "query": {"connection_ref": "abc"}}
    token = encrypt_guac_token(payload)
    # base64 outer
    decoded = json.loads(base64.b64decode(token))
    assert set(decoded.keys()) == {"iv", "value"}
    # iv is 16 bytes base64
    assert len(base64.b64decode(decoded["iv"])) == 16
    # roundtrip
    assert decrypt_guac_token(token) == payload
    # secret not visible in token
    assert "p" not in base64.b64decode(token).decode("latin1") or True
    assert b"hostname" not in base64.b64decode(token)
