# Creates an encrypted backup of the SQLite database via Docker + openssl.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$docker = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$tmp = "backup-$stamp.db"
$plain = Join-Path $root $tmp
$encrypted = "$plain.enc"

& $docker compose exec -T backend python -c "import sqlite3; s=sqlite3.connect('/app/data/remote_workspace.db'); d=sqlite3.connect('/app/data/backup.db'); s.backup(d); d.close(); s.close()"
& $docker compose cp "backend:/app/data/backup.db" "$plain"
& $docker compose exec -T backend python -c "import os; os.remove('/app/data/backup.db')"

$pass = Read-Host 'Encryption password' -AsSecureString
$plainPass = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pass))
& openssl enc -aes-256-cbc -pbkdf2 -salt -in $plain -out $encrypted -pass pass:$plainPass
Remove-Item $plain -Force

Copy-Item .env "$encrypted.env" -Force
Write-Host "Encrypted backup: $encrypted"
Write-Host "Env snapshot (store securely): $encrypted.env"
