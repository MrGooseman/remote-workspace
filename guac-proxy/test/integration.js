'use strict';

/**
 * Local integration test (no real Windows 7 required):
 *   backend (FastAPI) -> guac-proxy (WebSocket) -> fake guacd (TCP)
 *
 * Verifies: ticket validation, AES token decryption, guacd handshake,
 * instruction forwarding, active-connection callbacks and control API.
 */
const net = require('net');
const assert = require('assert');
const WebSocket = require('ws');

const BACKEND = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000';
const INTERNAL_TOKEN = process.env.GUAC_INTERNAL_TOKEN || 'test-internal';

async function api(path, options = {}) {
    const config = await fetch(BACKEND + '/api/auth/config');
    const csrfCookie = ((config.headers.get('set-cookie') || '').match(/rw_csrf=[^;,]+/) || [''])[0];
    const csrf = decodeURIComponent(csrfCookie.split('=')[1] || '');
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (options.method && !['GET', 'HEAD'].includes(options.method.toUpperCase())) {
        headers.Cookie = [headers.Cookie, csrfCookie].filter(Boolean).join('; ');
        headers['X-CSRF-Token'] = csrf;
    }
    const resp = await fetch(BACKEND + path, { ...options, headers });
    const text = await resp.text();
    if (!resp.ok) throw new Error(`${path} -> ${resp.status}: ${text}`);
    return text ? JSON.parse(text) : null;
}

function fakeGuacd() {
    return new Promise((resolve) => {
        const server = net.createServer((socket) => {
            let buffer = '';
            socket.on('data', (chunk) => {
                buffer += chunk.toString();
                if (!buffer.includes(';')) return;
                if (buffer.includes('6.select') && !server._selected) {
                    server._selected = true;
                    socket.write('4.args,8.hostname,4.port,8.password,9.read-only,5.width,6.height,3.dpi;');
                    buffer = '';
                } else if (buffer.includes('7.connect')) {
                    socket.write('5.ready,5.test1;');
                    socket.write('4.size,4.1280,3.800,2.96;');
                    socket.write('4.sync,4.1234;');
                    buffer = '';
                }
            });
        });
        server.on('error', () => resolve(null)); // already running externally
        server.listen(4823, '127.0.0.1', () => resolve(server));
    });
}

function loginAndCreateTicket() {
    return (async () => {
        // fetch() in Node does not persist cookies; capture set-cookie manually.
        const config = await fetch(BACKEND + '/api/auth/config');
        const csrfCookie = ((config.headers.get('set-cookie') || '').match(/rw_csrf=[^;,]+/) || [''])[0];
        const csrf = decodeURIComponent(csrfCookie.split('=')[1] || '');
        const raw = await fetch(BACKEND + '/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: csrfCookie, 'X-CSRF-Token': csrf },
            body: JSON.stringify({ username: 'admin', password: 'AdminPass123!' }),
        });
        const setCookie = raw.headers.get('set-cookie') || '';
        const session = (setCookie.match(/rw_session=[^;,]+/) || [''])[0];
        assert.ok(session.startsWith('rw_session='), 'session cookie expected');

        const computers = await api('/api/computers', { headers: { Cookie: session } });
        let computer = computers[0];
        if (!computer) {
            computer = await api('/api/computers', {
                method: 'POST',
                headers: { Cookie: session },
                body: JSON.stringify({ name: 'Fake Win7', host: '127.0.0.1', port: 5900, vnc_password: 'vncPass123' }),
            });
        }
        const ticket = await api('/api/connections', {
            method: 'POST',
            headers: { Cookie: session },
            body: JSON.stringify({ computer_id: computer.id, mode: 'control', width: 1280, height: 800, dpi: 96 }),
        });
        return { ticket, session };
    })();
}

async function main() {
    const guacd = await fakeGuacd();
    const { ticket, session } = await loginAndCreateTicket();

    const ws = new WebSocket(`ws://127.0.0.1:8081/ws/guac?token=${encodeURIComponent(ticket.token)}`, 'guacamole');
    const messages = [];
    ws.on('message', (data) => messages.push(data.toString()));

    await new Promise((resolve, reject) => {
        ws.on('open', resolve);
        ws.on('error', reject);
        setTimeout(() => reject(new Error('ws open timeout')), 5000);
    });

    await new Promise((resolve) => setTimeout(resolve, 1500));

    const joined = messages.join('');
    assert.ok(joined.includes('5.test1'), 'UUID instruction expected: ' + joined);
    assert.ok(joined.includes('4.size'), 'size instruction expected: ' + joined);
    assert.ok(joined.includes('4.sync'), 'sync instruction expected: ' + joined);
    console.log('✓ guacd handshake completed and instructions forwarded:', joined.slice(0, 120));

    // backend should have marked connection active
    const active = await api('/api/connections/active', { headers: { Cookie: session } });
    const entry = active.items.find(i => i.connection_ref === ticket.connection_ref);
    assert.ok(entry, 'active connection should be registered');
    console.log('✓ backend registered active connection for', entry.username);

    return { guacd, ws, ticket, session };
}

main().then(async ({ guacd, ws }) => {
    ws.close();
    if (guacd) guacd.close();
    console.log('✓ integration test complete');
    process.exit(0);
}).catch((err) => {
    console.error('✗ integration test failed:', err.message);
    process.exit(1);
});
