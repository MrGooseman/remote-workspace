<#
.SYNOPSIS
    Generates an internal CA and a TLS server certificate for Remote Workspace.

.DESCRIPTION
    Creates certs/ca.crt, certs/ca.key, certs/server.crt and certs/server.key
    signed for the Radmin/AssistNet server IP. certs/ is gitignored — private
    keys must never be committed.

    After generation, trust the CA on every client PC:
        certutil -addstore -f Root certs\ca.crt

    Requires OpenSSL (Git for Windows includes it in usr\bin).
#>
param(
    [string]$ServerIp = '26.8.80.0',
    [string]$ServerName = 'rw-server',
    [int]$ServerDays = 1095,
    [int]$CaDays = 3650
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$certDir = Join-Path $root 'certs'
New-Item -ItemType Directory -Force -Path $certDir | Out-Null

$openssl = (Get-Command openssl -ErrorAction SilentlyContinue).Source
if (-not $openssl) {
    $gitOpenssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
    if (Test-Path $gitOpenssl) { $openssl = $gitOpenssl }
}
if (-not $openssl) { throw 'OpenSSL not found. Install Git for Windows or add openssl to PATH.' }

$caKey = Join-Path $certDir 'ca.key'
$caCrt = Join-Path $certDir 'ca.crt'
$srvKey = Join-Path $certDir 'server.key'
$srvCsr = Join-Path $certDir 'server.csr'
$srvCrt = Join-Path $certDir 'server.crt'
$extFile = Join-Path $certDir 'server.ext'

@"
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=@alt_names

[alt_names]
IP.1=$ServerIp
IP.2=127.0.0.1
DNS.1=localhost
DNS.2=$ServerName
"@ | Set-Content -Path $extFile -Encoding ascii

# 1. Internal root CA (3072-bit RSA, 10 years).
& $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out $caKey
if ($LASTEXITCODE -ne 0) { throw 'CA key generation failed' }
& $openssl req -x509 -new -key $caKey -sha256 -days $CaDays -out $caCrt `
    -subj '/CN=Remote Workspace Internal CA/O=Remote Workspace'
if ($LASTEXITCODE -ne 0) { throw 'CA certificate generation failed' }

# 2. Server key + CSR + signed certificate.
& $openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out $srvKey
if ($LASTEXITCODE -ne 0) { throw 'Server key generation failed' }
& $openssl req -new -key $srvKey -out $srvCsr -subj "/CN=$ServerIp"
if ($LASTEXITCODE -ne 0) { throw 'CSR generation failed' }
& $openssl x509 -req -in $srvCsr -CA $caCrt -CAkey $caKey -CAcreateserial `
    -out $srvCrt -days $ServerDays -sha256 -extfile $extFile
if ($LASTEXITCODE -ne 0) { throw 'Server certificate signing failed' }

Write-Host "`nGenerated in $certDir :"
Write-Host "  ca.crt / ca.key         internal root CA (install ca.crt on client PCs)"
Write-Host "  server.crt / server.key nginx certificate for $ServerIp, 127.0.0.1, localhost, $ServerName"
Write-Host "`nTrust the CA on this PC (admin PowerShell):"
Write-Host "  certutil -addstore -f Root `"$caCrt`""
Write-Host "`nVerify SANs:"
& $openssl x509 -in $srvCrt -noout -text | Select-String -Pattern 'Subject Alternative Name' -Context 0,1
