'use strict';

/** Unit tests for the safety-critical pure helpers used by the main process. */
const assert = require('node:assert/strict');
const Module = require('node:module');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

// Minimal electron stub so main-process modules can be required under plain Node.
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
        return {
            app: {
                getPath: () => os.tmpdir(),
                isPackaged: false,
                getAppPath: () => path.resolve(__dirname, '..'),
                setLoginItemSettings: () => {},
            },
            ipcMain: { handle: () => {} },
            contextBridge: { exposeInMainWorld: () => {} },
            ipcRenderer: { invoke: async () => ({}), on: () => {}, removeListener: () => {} },
        };
    }
    return originalLoad.apply(this, arguments);
};

const { redact } = require('../dist-electron/utils/logger.js');
const docker = require('../dist-electron/services/docker.js');
const { SettingsService, DEFAULT_SETTINGS } = require('../dist-electron/services/settings.js');

test('redaction removes passwords, tokens and secrets from log lines', () => {
    const input = 'run --password secret123 ADMIN_PASSWORD=hunter2 token=abc123 GUAC_TOKEN_KEY=abcdefgh VNC_SECRET_KEY=key1234';
    const out = redact(input);
    assert.ok(!out.includes('secret123'));
    assert.ok(!out.includes('hunter2'));
    assert.ok(!out.includes('abc123'));
    assert.ok(!out.includes('key1234'));
    assert.match(out, /\*\*\*/);
});

test('settings contain no secrets by default', () => {
    const json = JSON.stringify(DEFAULT_SETTINGS);
    for (const key of ['token', 'password', 'secret', 'vnc_password']) {
        assert.ok(!json.toLowerCase().includes(key), `unexpected field ${key}`);
    }
    assert.equal(DEFAULT_SETTINGS.contextIsolation, undefined);
});

test('settings service merges partial saved values and keeps defaults', () => {
    const service = new SettingsService();
    const current = service.get();
    assert.equal(current.appName, 'Remote Workspace');
    assert.equal(current.minimizeToTray, true);
    const next = service.save({ theme: 'dark', notifications: false });
    assert.equal(next.theme, 'dark');
    assert.equal(next.notifications, false);
    assert.equal(next.minimizeToTray, true);
});

test('project validation rejects a missing compose file', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-test-'));
    const result = docker.checkProject(tmp);
    assert.equal(result.exists, true);
    assert.equal(result.composeExists, false);
    assert.match(result.error, /docker-compose/);
});

test('env check reports missing required secrets without returning values', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-env-'));
    fs.writeFileSync(path.join(tmp, '.env'), 'ADMIN_PASSWORD=CHANGE_ME_test\nSESSION_SECRET=abc\n');
    const result = docker.checkEnv(tmp);
    assert.ok(result.missing.includes('ADMIN_PASSWORD'));
    assert.ok(result.missing.includes('VNC_SECRET_KEY'));
    assert.equal(result.secretsStatus.ADMIN_PASSWORD, 'placeholder');
    assert.ok(!JSON.stringify(result).includes('abc'));
});

test('generated env has 32-char AES key and no placeholder values', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-envgen-'));
    fs.writeFileSync(path.join(tmp, '.env.example'), [
        'ADMIN_PASSWORD=CHANGE_ME_ADMIN_PASSWORD',
        'SESSION_SECRET=CHANGE_ME_SESSION_SECRET',
        'VNC_SECRET_KEY=CHANGE_ME_FERNET_KEY',
        'GUAC_TOKEN_KEY=CHANGE_ME_32_BYTES_AES_KEY_00000',
        'GUAC_INTERNAL_TOKEN=CHANGE_ME_INTERNAL_TOKEN',
        'APP_NAME=Remote Workspace',
    ].join('\n'));
    const result = docker.generateEnv(tmp);
    assert.equal(result.created, true);
    assert.ok(result.generated.includes('GUAC_TOKEN_KEY'));
    const content = fs.readFileSync(path.join(tmp, '.env'), 'utf8');
    const key = content.match(/GUAC_TOKEN_KEY=(.*)/)[1];
    assert.equal(key.length, 32);
    assert.ok(!content.includes('CHANGE_ME'));
});

test('port check resolves and reports occupied ports', async () => {
    const ports = await docker.checkPorts([0, 70000, 80, 8000]);
    assert.equal(Object.keys(ports).length, 2);
    assert.equal(typeof ports['80'], 'boolean');
});

test('status detects an externally running service without Docker', async () => {
    const settings = {
        ...DEFAULT_SETTINGS,
        serviceUrl: 'http://localhost:5173',
        backendUrl: 'http://127.0.0.1:8000',
        projectPath: path.resolve(__dirname, '..', '..'),
    };
    // This case must be deterministic even when Docker Desktop is installed
    // on the test machine. Force checkDocker() into its "not installed" path.
    const savedPath = process.env.PATH;
    const savedProgramFiles = process.env.ProgramFiles;
    try {
        process.env.PATH = '';
        process.env.ProgramFiles = path.join(os.tmpdir(), 'no-docker-here');
        const result = await docker.getStatus(settings);
        assert.equal(result.state, 'running');
        assert.equal(result.external, true);
    } finally {
        process.env.PATH = savedPath;
        process.env.ProgramFiles = savedProgramFiles;
    }
});

test('http check rejects non-local addresses', async () => {
    const result = await docker.checkHttp('http://evil.example.com');
    assert.equal(result.ok, false);
    assert.match(result.error, /локальн/);
});
