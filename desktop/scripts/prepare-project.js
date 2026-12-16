'use strict';

/**
 * Copy the compose project into the Electron app bundle.
 * Deliberately EXCLUDES secrets, databases, virtualenvs and build artifacts.
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const target = path.join(__dirname, '..', 'bundled-project');

const EXCLUDED_DIRS = new Set([
  'node_modules', '.venv', '__pycache__', '.pytest_cache', 'dist', 'release',
  'data', '.git', 'bundled-project', 'logs', 'certs',
]);
const EXCLUDED_FILES = /\.env$|.*\.db$|.*\.db-wal$|.*\.db-shm$|\.pem$|\.key$|package-lock\.json$/i;
const INCLUDED_TOP = new Set([
  'docker-compose.yml', '.env.example', 'README.md',
  'backend', 'frontend', 'guac-proxy', 'guacamole', 'nginx', 'docs',
]);

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (EXCLUDED_DIRS.has(entry.name) || EXCLUDED_FILES.test(entry.name)) continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else if (entry.isFile()) fs.copyFileSync(src, dst);
  }
}

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

for (const name of INCLUDED_TOP) {
  const src = path.join(root, name);
  if (!fs.existsSync(src)) continue;
  if (fs.statSync(src).isDirectory()) copyDir(src, path.join(target, name));
  else fs.copyFileSync(src, path.join(target, name));
}

if (!fs.existsSync(path.join(target, 'docker-compose.yml'))) {
  throw new Error('docker-compose.yml not found in bundled project');
}
console.log('Prepared bundled project at', target);
