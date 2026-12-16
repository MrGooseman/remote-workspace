# Guacamole configuration

This deployment uses the **official Apache Guacamole components**:

- `guacamole-common-js` (v1.6.0) in the browser — the JavaScript client library shipped by the Guacamole project.
- `guacd` (v1.6.0) — the Guacamole proxy daemon that speaks VNC to Windows 7 and outputs the Guacamole protocol.
- `guacamole-lite` (v1.2.0) in `guac-proxy` — a small Node.js WebSocket tunnel compatible with `guacamole-common-js`.

We deliberately do **not** use guacamole-client's Tomcat webapp / its own user database. Authentication and authorisation are handled by the Remote Workspace backend so that one account system controls both the web UI and the remote desktop.

`guacd` needs no user database or XML configuration. It is started with:

```
guacd -f -b 0.0.0.0 -p 4822 -l info
```

- `-f` foreground (required in Docker)
- `-b` bind address — **container network only**, never published to the host
- `-p` port
- `-l` log level

Connection parameters (VNC or RDP host/port/password, read-only flag, width/height) are assembled by the backend and sent to the proxy inside a short-lived AES-256-CBC encrypted ticket. See `backend/app/services/computer.py` and `guac-proxy/server.js`.

Supported `connection.type` values: `vnc` (all Windows versions including 7/Home, Linux, macOS) and `rdp` (Windows 10/11 Pro/Enterprise, Windows Server). guacd 1.6.0 includes both protocol proxies; no extra containers are required. See `docs/windows-compatibility.md`.

> Security: guacd's port 4822 and the VNC port on Windows 7 must never be exposed to the public internet. Use a VPN or an isolated network between the server and the Windows PC.
