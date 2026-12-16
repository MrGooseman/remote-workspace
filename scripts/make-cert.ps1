# Generates a self-signed TLS certificate for local/AssistNet testing.
# For production use a real CA certificate (Let's Encrypt / internal CA).

$ErrorActionPreference = 'Stop'
$certDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'certs'
New-Item -ItemType Directory -Force -Path $certDir | Out-Null

$openssl = Get-Command openssl -ErrorAction SilentlyContinue
if (-not $openssl) {
    Write-Host 'openssl not found. Install OpenSSL or use a CA-issued certificate.'
    exit 1
}

$key = Join-Path $certDir 'privkey.pem'
$crt = Join-Path $certDir 'fullchain.pem'

& openssl req -x509 -nodes -days 365 -newkey rsa:2048 `
    -keyout $key -out $crt `
    -subj '/CN=remote-workspace.local'

Write-Host "Created: $key"
Write-Host "Created: $crt"
Write-Host 'Enable the HTTPS block in nginx/config/nginx.conf, mount ./certs and port 443, then set SESSION_COOKIE_SECURE=true.'
