"""Password hashing with Argon2id."""
from __future__ import annotations

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

_ph = PasswordHasher(
    time_cost=3,
    memory_cost=65536,  # 64 MiB
    parallelism=4,
    hash_len=32,
    salt_len=16,
)

# Pre-computed dummy hash so login timing is ~constant for unknown users.
_DUMMY_HASH = _ph.hash("not-a-real-password-placeholder")


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        # Still do work to avoid user enumeration via timing.
        try:
            _ph.verify(_DUMMY_HASH, password)
        except (VerifyMismatchError, InvalidHashError):
            pass
        return False
    try:
        return _ph.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _ph.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


def validate_password_strength(password: str) -> None:
    """Raise ValueError if too weak."""
    if len(password) < 8:
        raise ValueError("Пароль должен содержать минимум 8 символов")
    if password.strip() != password:
        raise ValueError("Пароль не должен начинаться или заканчиваться пробелом")
    if password.lower() in {"password", "12345678", "admin", "qwerty", "11111111", "administrator"}:
        raise ValueError("Пароль слишком простой")
