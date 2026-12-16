'use strict';
const assert = require('assert');
const WebSocket = require('ws');

const BACKEND = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000';
const INTERNAL = process.env.GUAC_INTERNAL_TOKEN || 'test-internal';

async function api(path, opts = {}) {
    const r = await fetch(BACKEND + path, opts);
    const t = await r.text();
    if (!r.ok) throw new Error(path + ' -> ' + r.status + ': ' + t);
    return t ? JSON.parse(t) : null;
}

async function main() {
    const raw = await fetch(BACKEND + '/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'AdminPass123!' }),
    });
    const cookie = (raw.headers.get('set-cookie') || '').split(';')[0];
    const computers = await api('/api/computers', { headers: { Cookie: cookie } });
    assert.ok(computers.length > 0, 'need a computer');
    const ticket = await api('/api/connections', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ computer_id: computers[0].id, mode: 'control' }),
    });

    const ws = new WebSocket(`ws://127.0.0.1:8081/ws/guac?token=${encodeURIComponent(ticket.token)}`, 'guacamole');
    await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); setTimeout(() => rej(new Error('open timeout')), 5000); });
    await new Promise(r => setTimeout(r, 800));

    // no token -> 403
    let r = await fetch('http://127.0.0.1:8082/control/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.strictEqual(r.status, 403, 'control api must require internal token');
    console.log('✓ control API rejects unauthenticated requests');

    r = await fetch('http://127.0.0.1:8082/control/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Internal-Token': INTERNAL },
        body: JSON.stringify({ connection_ref: ticket.connection_ref }),
    });
    assert.strictEqual(r.status, 200);
    const body = await r.json();
    assert.strictEqual(body.closed, true, 'connection should be closed');
    console.log('✓ control API closed the live tunnel');

    await new Promise((res) => { if (ws.readyState === WebSocket.CLOSED) return res(); ws.on('close', res); setTimeout(res, 3000); });
    assert.ok(ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING, 'WS should close');
    console.log('✓ browser WebSocket closed');

    await new Promise(r => setTimeout(r, 600));
    const active = await api('/api/connections/active', { headers: { Cookie: cookie } });
    assert.ok(!active.items.some(i => i.connection_ref === ticket.connection_ref), 'active connection should be removed');
    console.log('✓ backend active connection list updated');
    process.exit(0);
}

main().catch(e => { console.error('✗ control test failed:', e.message); process.exit(1); });
