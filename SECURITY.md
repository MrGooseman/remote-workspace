# Security policy

## Reporting a vulnerability

Please do **not** open a public issue for security problems.

Use GitHub's private vulnerability reporting for this repository
(**Security → Report a vulnerability**), or contact the maintainer
privately. Include reproduction steps, affected components, and impact.
We aim to acknowledge reports within a few days and to ship a fix before
public disclosure.

## Deployment rules (important)

This service brokers remote-desktop access. Treat it as highly sensitive
infrastructure:

- **Never expose it directly to the public internet without TLS.** Put it
  behind an HTTPS reverse proxy (or a VPN/mesh network such as Tailscale,
  WireGuard, or a Radmin-style private network) and set
  `SESSION_COOKIE_SECURE=true`. The bundled nginx only publishes port 80 on
  the host's loopback / private-network interface by default.
- **Never publish guacd (4822), the proxy control API, backend (8000),
  VNC (5900), or target RDP (3389) ports.** Only nginx (80/443) is meant to
  be reachable, and target-machine ports should accept connections only
  from this server.
- **Rotate every secret before first use.** `.env` must never be committed
  (it is git-ignored). Generate fresh values, e.g.:

  ```bash
  # Fernet key for encrypted VNC passwords
  python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
  # 32-byte Guacamole token key (exactly 32 ASCII chars)
  python -c "import secrets,string; print(''.join(secrets.choice(string.ascii_letters+string.digits) for _ in range(32)))"
  # Session secret and internal token
  python -c "import secrets; print(secrets.token_urlsafe(48))"
  ```

- **Change the bootstrap admin password immediately** after first login
  (Users → admin → reset password). Test fixtures in `backend/tests/` use a
  dummy password that is only valid inside throwaway test databases — it
  must never be a real deployment password.
- VNC passwords are limited to 8 characters by the protocol. Compensate
  with network restrictions: allow TCP 5900 from the server only
  (see `scripts/vnc-installer/`).
- Stop the stack with `docker compose stop`. Do **not** use
  `docker compose down -v` unless you intend to destroy all data volumes
  (users, computers, encrypted VNC passwords, shared files).
- Back up the `backend_data` volume encrypted; it contains password hashes
  and encrypted remote-desktop credentials.

## Built-in protections

Argon2id password hashing, login lockout + rate limiting, CSRF
double-submit cookies, per-user computer ACLs, audit logging without
secrets, encrypted VNC passwords at rest (Fernet), short-lived single-use
Guacamole tickets, viewer input stripping in the proxy, and strict
security headers (CSP, frame ancestors, nosniff) in nginx.
