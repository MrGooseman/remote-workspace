# Remote Workspace internal CA trust bootstrap (no admin rights required).
# One-liner from a client PC:
#   powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm http://26.8.80.0/trust-ca.ps1)))"
# Machine-wide trust (admin): set $env:RW_CA_MACHINE='1' before running.
$ErrorActionPreference = 'Stop'
$RW_CA_URL = 'http://26.8.80.0/ca.crt'
$RW_CA_THUMBPRINT = 'A6B6515B95AA1341D4AC654C8D66CBEF869C73C7'
$tmp = Join-Path $env:TEMP 'rw-internal-ca.crt'
try {
    Invoke-WebRequest -Uri $RW_CA_URL -OutFile $tmp -UseBasicParsing -TimeoutSec 20
    $cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($tmp)
    if ($cert.Subject -notlike '*Remote Workspace Internal CA*') {
        throw ('Unexpected certificate subject: ' + $cert.Subject)
    }
    if ($cert.Thumbprint -ne $RW_CA_THUMBPRINT) {
        throw ('CA thumbprint mismatch (got ' + $cert.Thumbprint + '). Refusing to install.')
    }
    $store = if ($env:RW_CA_MACHINE -eq '1') { 'Cert:\LocalMachine\Root' } else { 'Cert:\CurrentUser\Root' }
    $existing = Get-ChildItem $store -ErrorAction SilentlyContinue |
        Where-Object { $_.Thumbprint -eq $cert.Thumbprint }
    if ($existing) {
        Write-Host ('CA already trusted: ' + $cert.Subject + ' (' + $cert.Thumbprint + ')')
    }
    else {
        $flag = if ($env:RW_CA_MACHINE -eq '1') { '' } else { '-user' }
        certutil $flag -addstore -f Root $tmp | Out-Null
        if ($LASTEXITCODE -ne 0) { throw ('certutil failed with exit code ' + $LASTEXITCODE) }
        Write-Host ('CA installed into ' + $store + ' : ' + $cert.Subject + ' (' + $cert.Thumbprint + ')')
        Write-Host 'Now open https://26.8.80.0 - the connection should be trusted.'
    }
}
finally {
    if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}
