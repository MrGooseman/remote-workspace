'use strict';

/**
 * Remote Workspace — guac-proxy.
 *
 * Browser (guacamole-common-js)  <--ws-->  guac-proxy  <--tcp-->  guacd  <--->  VNC (Windows 7)
 *
 * Security model:
 *  - The browser only receives an opaque, short-lived, AES-256-encrypted
 *    `token` (guacamole-lite format) issued by the FastAPI backend. It contains
 *    NO plaintext secrets. The VNC password inside the encrypted blob is only
 *    readable by this process, which shares GUAC_TOKEN_KEY with the backend.
 *  - Before connecting to guacd we ask the backend to validate the ticket
 *    (single-use, TTL) over an internal token-authenticated endpoint.
 *  - guacd and this control API are never exposed publicly.
 */

const http = require('http');
const GuacamoleLite = require('guacamole-lite');
const Crypt = require('guacamole-lite/lib/Crypt.js');

const PORT = parseInt(process.env.GUAC_PROXY_PORT || '8081', 10);
const CONTROL_PORT = parseInt(process.env.GUAC_PROXY_CONTROL_PORT || '8082', 10);
const BIND = process.env.GUAC_PROXY_BIND || '0.0.0.0';

const GUACD_HOST = process.env.GUACD_HOST || 'guacd';
const GUACD_PORT = parseInt(process.env.GUACD_PORT || '4822', 10);

const GUAC_TOKEN_KEY = process.env.GUAC_TOKEN_KEY || '';
const INTERNAL_TOKEN = process.env.GUAC_INTERNAL_TOKEN || '';
const BACKEND_URL = (process.env.BACKEND_INTERNAL_URL || 'http://backend:8000').replace(/\/$/, '');

if (GUAC_TOKEN_KEY.length !== 32) {
    console.error('[guac-proxy] FATAL: GUAC_TOKEN_KEY must be exactly 32 characters (AES-256-CBC).');
    process.exit(1);
}
if (!INTERNAL_TOKEN) {
    console.error('[guac-proxy] FATAL: GUAC_INTERNAL_TOKEN is required.');
    process.exit(1);
}

// ---- internal backend helpers -----------------------------------------

async function backendPost(path, body) {
    const resp = await fetch(BACKEND_URL + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Internal-Token': INTERNAL_TOKEN },
        body: JSON.stringify(body || {}),
    });
    if (!resp.ok) throw new Error('backend ' + path + ' -> ' + resp.status);
    return resp.json();
}

// ---- live connection bookkeeping --------------------------------------

const byTunnel = new Map();   // tunnelId -> ClientConnection
const byRef = new Map();      // connection_ref -> ClientConnection

function refOf(conn) {
    return (conn && conn.query && conn.query.connection_ref) || null;
}

// ---- Guacamole-lite server --------------------------------------------

const wsServer = http.createServer((req, res) => {
    if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
    }
    res.writeHead(404);
    res.end();
});

// Validate the short-lived ticket during the WebSocket handshake.
// guacamole-lite calls processConnectionSettings asynchronously but starts
// connecting to guacd immediately, so failing that callback leaves
// connectionSettings undefined and crashes the main process. `verifyClient`
// runs BEFORE any ClientConnection is created and is safe.
const tokenCrypt = new Crypt('AES-256-CBC', GUAC_TOKEN_KEY);

const guacServer = new GuacamoleLite(
    {
        server: wsServer,
        path: '/ws/guac',
        verifyClient: async (info, callback) => {
            try {
                const url = new URL(info.req.url || '/', 'http://localhost');
                const token = url.searchParams.get('token');
                if (!token) return callback(false, 403, 'Missing token');
                const settings = tokenCrypt.decrypt(token);
                const ref = settings && settings.query && settings.query.connection_ref;
                if (!ref) return callback(false, 403, 'Invalid token');
                const res = await backendPost('/api/connections/_internal/validate', { connection_ref: ref });
                if (!res || !res.ok) return callback(false, 403, 'Ticket rejected');
                return callback(true);
            } catch (error) {
                console.error('[guac-proxy] token validation failed:', error.message);
                return callback(false, 403, 'Invalid token');
            }
        },
    },
    { host: GUACD_HOST, port: GUACD_PORT },
    {
        log: { level: 'ERRORS', stdLog: () => {}, errorLog: (...a) => console.error('[guacd]', ...a) },
        crypt: { cypher: 'AES-256-CBC', key: GUAC_TOKEN_KEY },
        // 10 s was too aggressive: a user reading the screen got disconnected.
        // Keep idle sessions alive; the browser tunnel sends its own keepalive.
        maxInactivityTime: 0,
    },
    {}
);

// ---- WebSocket heartbeat ----------------------------------------------
// A frozen tab, laptop sleep or dropped VPN leaves half-open sockets that
// would otherwise linger as ghost sessions until the OS TCP timeout.
// Browsers answer protocol pings automatically; two missed rounds = dead.
const HEARTBEAT_MS = 30000;
const heartbeatTimer = setInterval(() => {
    for (const ws of guacServer.webSocketServer.clients) {
        if (ws._rwAlive === false) {
            try { ws.terminate(); } catch (e) { /* already gone */ }
            continue;
        }
        ws._rwAlive = false;
        try { ws.ping(); } catch (e) { /* already gone */ }
    }
}, HEARTBEAT_MS);
heartbeatTimer.unref();
guacServer.webSocketServer.on('connection', (ws) => {
    ws._rwAlive = true;
    ws.on('pong', () => { ws._rwAlive = true; });
});

const MAX_CLIPBOARD_BYTES = 1024 * 1024
const clientClipboardStreams = new WeakMap()
const serverClipboardStreams = new WeakMap()
const outgoingStreamSeq = new WeakMap()
const injectedStreams = new WeakMap()
const sessions = new Map() // guacSessionId -> Set<ClientConnection>

function clipboardState(store, conn) {
    let state = store.get(conn)
    if (!state) {
        state = new Map()
        store.set(conn, state)
    }
    return state
}

function guacArg(field) {
    const dot = String(field || '').indexOf('.')
    return dot < 0 ? '' : String(field).slice(dot + 1)
}

function guacInstruction(opcode, ...args) {
    return `${opcode.length}.${opcode},${args.map(arg => `${String(arg).length}.${arg}`).join(',')};`
}

/**
 * Collect complete text/plain clipboard streams from a Guacamole payload.
 * The clipboard instruction opens a stream, blob instructions carry base64
 * chunks and end closes it. Content is never logged.
 */
function collectClipboardInstructions(payload, store, conn) {
    const pending = clipboardState(store, conn)
    // Fast path: screen/audio/file traffic never mentions the clipboard
    // opcode, so skip the per-instruction parsing for every frame.
    if (pending.size === 0 && !String(payload || '').includes('clipboard')) return []
    const completed = []
    for (const part of String(payload || '').split(';')) {
        if (!part) continue
        const match = /^\d+\.([a-z-]+),/.exec(part)
        if (!match) continue
        const opcode = match[1]
        const fields = part.split(',')
        if (opcode === 'clipboard') {
            const index = guacArg(fields[1])
            const mimetype = guacArg(fields[2] || '').toLowerCase()
            if (!index || !/^\d+$/.test(index)) continue
            if (!mimetype.startsWith('text/plain')) {
                pending.set(index, { ignored: true })
                continue
            }
            pending.set(index, { chunks: [], bytes: 0 })
        } else if (opcode === 'blob') {
            const index = guacArg(fields[1])
            const stream = pending.get(index)
            if (!stream || stream.ignored) continue
            const chunk = Buffer.from(guacArg(fields[2] || ''), 'base64')
            if (stream.bytes + chunk.length > MAX_CLIPBOARD_BYTES) {
                pending.delete(index)
                continue
            }
            stream.chunks.push(chunk)
            stream.bytes += chunk.length
        } else if (opcode === 'end') {
            const index = guacArg(fields[1])
            const stream = pending.get(index)
            if (!stream) continue
            pending.delete(index)
            if (stream.ignored || !stream.chunks.length) continue
            const text = Buffer.concat(stream.chunks).toString('utf8')
            if (text) completed.push(text)
        }
    }
    return completed
}

function stripInjectedAcks(payload, conn) {
    const injected = injectedStreams.get(conn)
    if (!injected || injected.size === 0) return payload
    return String(payload || '').split(';').filter(part => {
        const match = /^\d+\.([a-z-]+),([^,]*)/.exec(part)
        return !(match && match[1] === 'ack' && injected.has(match[2]))
    }).join(';')
}

function sendClipboardToClient(target, text) {
    const socket = target && target.webSocket
    if (!socket || socket.readyState !== socket.OPEN) return
    let index = outgoingStreamSeq.get(target) || 1000
    if (index > 1000000) index = 1000
    outgoingStreamSeq.set(target, index + 1)
    let injected = injectedStreams.get(target)
    if (!injected) {
        injected = new Set()
        injectedStreams.set(target, injected)
    }
    injected.add(String(index))
    const data = Buffer.from(text, 'utf8').toString('base64')
    const message = guacInstruction('clipboard', index, 'text/plain')
        + guacInstruction('blob', index, data)
        + guacInstruction('end', index)
    try {
        socket.send(message, { binary: false, mask: false }, () => {})
    } catch { /* peer disconnected mid-write */ }
}

function peersOf(conn) {
    const id = conn && conn._rwSessionId
    const peers = id ? sessions.get(id) : null
    return peers ? Array.from(peers).filter(peer => peer !== conn) : []
}

function broadcastClipboard(source, text) {
    if (!text) return
    const peers = peersOf(source)
    if (process.env.RW_DEBUG_RELAY) console.log('[guac-proxy] relay clipboard', source._rwSessionId, 'peers=' + peers.length)
    for (const peer of peers) sendClipboardToClient(peer, text)
}

// VNC clipboard text is Latin-1 only: guacd/TightVNC turn any character
// outside Latin-1 (e.g. Cyrillic) into '?'. Russian Windows interprets the
// received bytes as ANSI (CP1251), so for the guacd leg we re-encode the
// text as CP1251 bytes carried as Latin-1 codepoints. Peer browsers still
// receive the original UTF-8 text via broadcastClipboard(). Only applied
// when the text actually contains non-Latin-1 characters.
const CP1251_ENCODE = new Map()
for (let i = 0; i < 32; i++) {
    CP1251_ENCODE.set(0x0410 + i, 0xC0 + i) // А-Я
    CP1251_ENCODE.set(0x0430 + i, 0xE0 + i) // а-я
}
CP1251_ENCODE.set(0x0401, 0xA8) // Ё
CP1251_ENCODE.set(0x0451, 0xB8) // ё
CP1251_ENCODE.set(0x0404, 0xAA).set(0x0454, 0xBA) // Є є
CP1251_ENCODE.set(0x0406, 0xB2).set(0x0456, 0xB3) // І і
CP1251_ENCODE.set(0x0407, 0xAF).set(0x0457, 0xBF) // Ї ї
CP1251_ENCODE.set(0x0490, 0xA5).set(0x0491, 0xB4) // Ґ ґ
CP1251_ENCODE.set(0x2116, 0xB9) // №
CP1251_ENCODE.set(0x201C, 0x93).set(0x201D, 0x94).set(0x2018, 0x91).set(0x2019, 0x92)
CP1251_ENCODE.set(0x201E, 0x84).set(0x2026, 0x85).set(0x2013, 0x96).set(0x2014, 0x97)

function transcodeClipboardTextForVnc(text) {
    if (!/[^\x00-\xFF]/.test(text)) return text
    let out = ''
    for (const ch of text) {
        const cp = ch.codePointAt(0)
        if (cp < 0x80) { out += ch; continue }
        const mapped = CP1251_ENCODE.get(cp)
        if (mapped !== undefined) out += String.fromCharCode(mapped)
        else if (cp <= 0xFF) out += ch
        else out += '?'
    }
    return out
}

// Hold browser-originated text clipboard streams, re-send them to guacd
// transcoded for VNC, and forward all other instructions immediately.
function extractClipboardStreams(payload, conn, held) {
    // Fast path: forward untouched unless a held clipboard stream is in
    // progress or this message opens one.
    if (held.size === 0 && !String(payload || '').includes('clipboard')) return payload
    const out = []
    for (const part of String(payload || '').split(';')) {
        if (!part) continue
        const match = /^\d+\.([a-z-]+),/.exec(part)
        if (!match) { out.push(part); continue }
        const opcode = match[1]
        const fields = part.split(',')
        const index = guacArg(fields[1])
        if (opcode === 'clipboard') {
            const mimetype = guacArg(fields[2] || '').toLowerCase()
            if (index && /^\d+$/.test(index) && mimetype.startsWith('text/plain')) {
                held.set(index, { chunks: [], bytes: 0, dropped: false })
                if (process.env.RW_DEBUG_RELAY) console.log('[guac-proxy] clipboard stream held idx=' + index)
                continue
            }
            out.push(part)
            continue
        }
        if (opcode === 'blob' && held.has(index)) {
            const stream = held.get(index)
            const chunk = Buffer.from(guacArg(fields[2] || ''), 'base64')
            if (stream.bytes + chunk.length > MAX_CLIPBOARD_BYTES) stream.dropped = true
            else { stream.chunks.push(chunk); stream.bytes += chunk.length }
            continue
        }
        if (opcode === 'end' && held.has(index)) {
            const stream = held.get(index)
            held.delete(index)
            if (!stream.dropped && stream.chunks.length) {
                const original = Buffer.concat(stream.chunks).toString('utf8')
                const transcoded = transcodeClipboardTextForVnc(original)
                if (process.env.RW_DEBUG_RELAY) console.log('[guac-proxy] clipboard stream end idx=' + index + ' bytes=' + stream.bytes + ' dropped=' + !!stream.dropped + ' transcoded=' + (transcoded !== original) + ' outBytes=' + Buffer.byteLength(transcoded, 'utf8'))
                const encoded = Buffer.from(transcoded, 'utf8').toString('base64')
                let msg = guacInstruction('clipboard', index, 'text/plain')
                if (encoded.length === 0) msg += guacInstruction('blob', index, '')
                for (let i = 0; i < encoded.length; i += 8192) {
                    msg += guacInstruction('blob', index, encoded.slice(i, i + 8192))
                }
                msg += guacInstruction('end', index)
                try { conn.sendMessageToGuacd(msg) } catch { /* guacd gone */ }
            }
            continue
        }
        out.push(part)
    }
    // Preserve the original termination: some messages (e.g. the initial
    // connect data) are not ';'-terminated instructions and must be
    // forwarded byte-for-byte.
    return out.length ? out.join(';') + (String(payload || '').endsWith(';') ? ';' : '') : ''
}

// A single WebSocket frame containing only mouse/key instructions needs no
// clipboard/ack parsing at all. Fast-pathing it keeps input latency minimal.
const INPUT_ONLY_RE = /^(?:\d+\.(?:mouse|key),[^;]*;?)+$/;

function attachClipboardBridge(conn, canControl) {
    const heldClipboardStreams = new Map()
    // guacd terminates a user ("User is not responding") if it gets no sync
    // echo within ~30 s of a frame. A hidden browser tab still answers WebSocket
    // protocol pings, but stops echoing sync, so guacd drops the shared session
    // while the backend keeps a stale active connection that breaks later joins.
    // Echo the last guacd sync from the proxy when the browser has been silent.
    let lastSync = null
    let lastClientMessage = Date.now()
    const syncKeepalive = setInterval(() => {
        if (lastSync && Date.now() - lastClientMessage >= 12000) {
            try { conn.sendMessageToGuacd(lastSync) } catch (e) { /* guacd gone */ }
        }
    }, 10000)
    syncKeepalive.unref?.()
    conn.webSocket.once('close', () => clearInterval(syncKeepalive))
    conn.webSocket.removeAllListeners('message')
    conn.webSocket.on('message', (message) => {
        lastClientMessage = Date.now()
        const payload = message.toString()
        if (INPUT_ONLY_RE.test(payload)) {
            // Viewers must never forward input; controllers send it untouched.
            if (canControl) conn.sendMessageToGuacd(payload)
            return
        }
        const safePayload = stripInjectedAcks(payload, conn)
        if (canControl) {
            let forwarded
            try {
                forwarded = extractClipboardStreams(safePayload, conn, heldClipboardStreams)
            } catch (err) {
                console.error('[guac-proxy] clipboard extract failed, forwarding raw:', err && err.message)
                heldClipboardStreams.clear()
                forwarded = safePayload
            }
            if (forwarded) conn.sendMessageToGuacd(forwarded)
            for (const text of collectClipboardInstructions(payload, clientClipboardStreams, conn)) {
                broadcastClipboard(conn, text)
            }
        } else {
            const forwarded = stripInputInstructions(safePayload)
            if (forwarded) conn.sendMessageToGuacd(forwarded)
        }
    })

    const originalSend = conn.send.bind(conn)
    conn.send = (message) => {
        const raw = String(message || '')
        const sync = /(\d+\.sync,\d+\.\d+;?)/.exec(raw)
        if (sync) lastSync = sync[1].endsWith(';') ? sync[1] : sync[1] + ';'
        originalSend(message)
        for (const text of collectClipboardInstructions(message, serverClipboardStreams, conn)) {
            broadcastClipboard(conn, text)
        }
    }
}

function addToSession(conn) {
    // computer_id comes from the encrypted token and is the stable identity of
    // the shared desktop. guacamoleConnectionId may differ between join users.
    const computerId = conn.query && conn.query.computer_id
    const id = (computerId && String(computerId)) || conn.guacamoleConnectionId || refOf(conn) || conn.connectionId
    conn._rwSessionId = id
    if (!sessions.has(id)) sessions.set(id, new Set())
    sessions.get(id).add(conn)
    if (process.env.RW_DEBUG_RELAY) console.log('[guac-proxy] session add', id, 'size=' + sessions.get(id).size)
}

function removeFromSession(conn) {
    const id = conn && conn._rwSessionId
    if (!id) return
    const peers = sessions.get(id)
    if (!peers) return
    peers.delete(conn)
    if (peers.size === 0) sessions.delete(id)
}

function stripInputInstructions(payload) {
    // Guacamole protocol: each instruction starts with <length>.<opcode>.
    // mouse/key/clipboard are input channels; ping/sync/cursor must remain.
    // Clipboard streams have following blob/end instructions carrying the same
    // stream index, so the entire stream is removed.
    const blockedStreams = new Set()
    const output = []
    for (const part of payload.split(';')) {
        const match = /^\d+\.([a-z-]+),([^,]*)/.exec(part)
        if (!match) {
            output.push(part)
            continue
        }
        const opcode = match[1]
        const first = match[2]
        if (opcode === 'mouse' || opcode === 'key') continue
        if (opcode === 'clipboard' || opcode === 'file') {
            blockedStreams.add(first)
            continue
        }
        if (blockedStreams.has(first) && (opcode === 'blob' || opcode === 'end' || opcode === 'ack')) continue
        output.push(part)
    }
    return output.join(';')
}

guacServer.on('open', (conn) => {
    // Guacamole-lite opens the guacd leg with Net.connect() defaults (Nagle
    // enabled). Small mouse/key instructions then wait for delayed ACKs,
    // adding 40-200 ms of input lag on VPN links. Disable Nagle on both legs.
    try { conn.guacdClient?.guacdConnection?.setNoDelay?.(true) } catch (e) { /* optional */ }
    try { conn.webSocket?._socket?.setNoDelay?.(true) } catch (e) { /* optional */ }
    const canControl = String(conn.query.can_control || 'true') !== 'false'
    if (conn.webSocket) attachClipboardBridge(conn, canControl)
    const ref = refOf(conn);
    addToSession(conn)
    byTunnel.set(conn.connectionId, conn);
    if (ref) byRef.set(ref, conn);
    if (ref) {
        backendPost('/api/connections/_internal/opened', {
            connection_ref: ref,
            tunnel_id: conn.connectionId,
            guac_session_id: conn.guacamoleConnectionId,
            is_join: String(conn.query.join || '') === 'true',
        })
            .catch((e) => console.error('[guac-proxy] opened callback failed', e.message));
    }
});

guacServer.on('close', (conn, err) => {
    const ref = refOf(conn);
    console.log('[guac-proxy] tunnel closed', conn.connectionId, 'ref=' + ref);
    removeFromSession(conn)
    byTunnel.delete(conn.connectionId);
    if (ref) byRef.delete(ref);
    if (ref) {
        backendPost('/api/connections/_internal/closed', { connection_ref: ref, error: err ? String(err.message || err) : null })
            .catch((e) => console.error('[guac-proxy] closed callback failed', e.message));
    }
});

guacServer.on('error', (conn, err) => {
    console.error('[guac-proxy] connection error', err && err.message ? err.message : err);
});

// ---- control API (internal only) --------------------------------------

const controlServer = http.createServer((req, res) => {
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

    if (req.method === 'GET' && req.url === '/health') return json(200, { status: 'ok', connections: byTunnel.size });

    if (req.method !== 'POST' || req.url !== '/control/close') return json(404, { error: 'not found' });
    if ((req.headers['x-internal-token'] || '') !== INTERNAL_TOKEN) return json(403, { error: 'forbidden' });

    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
        let data = {};
        try { data = JSON.parse(body || '{}'); } catch { /* ignore */ }
        let conn = null;
        if (data.tunnel_id && byTunnel.has(data.tunnel_id)) conn = byTunnel.get(data.tunnel_id);
        else if (data.connection_ref && byRef.has(data.connection_ref)) conn = byRef.get(data.connection_ref);

        if (!conn) return json(200, { ok: true, closed: false, reason: 'not_found' });
        // Guacamole.Client only reacts to an "error" instruction, not to a
        // bare socket close (its UI would stay "connected" forever).
        try { if (typeof conn.sendErrorToClient === 'function') conn.sendErrorToClient('Session terminated by administrator', 'CONNECTION_ERROR'); } catch (e) { /* socket already gone */ }
        try { conn.close(); } catch (e) { /* already closing */ }
        // guacamole-lite's close() may not surface a close event to every
        // browser client; force-terminate the socket so the UI disconnects.
        try { if (conn.webSocket && typeof conn.webSocket.terminate === 'function') conn.webSocket.terminate(); } catch (e) { /* socket already gone */ }
        return json(200, { ok: true, closed: true });
    });
});

// ---- start ------------------------------------------------------------

wsServer.listen(PORT, BIND, () => console.log('[guac-proxy] ws listening on ' + BIND + ':' + PORT + ' path /ws/guac'));
controlServer.listen(CONTROL_PORT, BIND, () => console.log('[guac-proxy] control api on ' + BIND + ':' + CONTROL_PORT));

function shutdown() {
    console.log('[guac-proxy] shutting down');
    clearInterval(heartbeatTimer);
    try { for (const c of byTunnel.values()) { try { c.close(); } catch {} } } catch {}
    wsServer.close(() => process.exit(0));
    controlServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = {
    collectClipboardInstructions,
    guacInstruction,
    stripInputInstructions,
    stripInjectedAcks,
    MAX_CLIPBOARD_BYTES,
};

// Container healthcheck: backend reachability optional.
