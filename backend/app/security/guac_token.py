"""Guacamole-lite compatible encrypted token generation.

Produces the exact token format expected by `guacamole-lite`:
  base64( JSON( {"iv": base64(iv), "value": base64(ciphertext)} ) )
where ciphertext = AES-256-CBC(key, iv, PKCS#7(JSON(connectionSettings))).

The VNC password is only ever placed inside this encrypted blob; the browser
never sees it and the guac-proxy is the only component holding the key.
"""
from __future__ import annotations

import base64
import json
import os

from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from app.config import get_settings


def _key_bytes() -> bytes:
    raw = get_settings().guac_token_key.encode("utf-8")
    if len(raw) != 32:
        raise RuntimeError("GUAC_TOKEN_KEY must be exactly 32 bytes (ASCII) for AES-256-CBC")
    return raw


def encrypt_guac_token(payload: dict) -> str:
    key = _key_bytes()
    iv = os.urandom(16)
    data = json.dumps(payload, separators=(",", ":")).encode("utf-8")

    padder = padding.PKCS7(128).padder()
    padded = padder.update(data) + padder.finalize()

    encryptor = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
    ciphertext = encryptor.update(padded) + encryptor.finalize()

    blob = {
        "iv": base64.b64encode(iv).decode("ascii"),
        "value": base64.b64encode(ciphertext).decode("ascii"),
    }
    return base64.b64encode(json.dumps(blob).encode("utf-8")).decode("ascii")


def decrypt_guac_token(token: str) -> dict:  # used in tests / self-check
    key = _key_bytes()
    blob = json.loads(base64.b64decode(token))
    iv = base64.b64decode(blob["iv"])
    ciphertext = base64.b64decode(blob["value"])
    decryptor = Cipher(algorithms.AES(key), modes.CBC(iv)).decryptor()
    padded = decryptor.update(ciphertext) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    data = unpadder.update(padded) + unpadder.finalize()
    return json.loads(data)
