<#
.SYNOPSIS
  Automatic (silent) TightVNC Server installer for Remote Workspace shadow mode.

.DESCRIPTION
  Installs TightVNC as a Windows service (autostart), presets the VNC password,
  and opens TCP 5900 in Windows Firewall ONLY from the Remote Workspace server
  (default 26.8.80.0, the Radmin/AssistNet address of the server host).
  The bundled MSI is the official GPL build from tightvnc.com; its SHA-256 is
  pinned below and verified before install. No internet is needed when the MSI
  sits next to this script (the normal case for the zip package).

  IMPORTANT - VNC classic authentication uses only the first 8 characters of
  the password, so this script requires a password of 4-8 characters without
  spaces. Enter the SAME password in Remote Workspace when you enable
  shadow mode for this computer.

.PARAMETER Password
  VNC password (4-8 chars). If omitted, you are prompted twice (hidden input).
  WARNING: passing -Password on the command line exposes it in process lists /
  command history. Prefer the interactive prompt on the target machine.

.PARAMETER Port
  VNC listen port. Default 5900.

.PARAMETER AllowedFrom
  Remote addresses allowed to connect. Default '26.8.80.0' (the server host on
  the Radmin VPN). Accepts single IPs or CIDR ranges, comma separated.

.PARAMETER Uninstall
  Silently uninstall TightVNC and remove the firewall rules created here.

.PARAMETER DryRun
  Print what would be executed (password masked) and exit without changes.
  Useful on the server machine to preview the command.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-tightvnc.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-tightvnc.ps1 -Password 'ChangeMe1' -AllowedFrom 26.8.80.0

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-tightvnc.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  [string]$Password,
  [int]$Port = 5900,
  [string[]]$AllowedFrom = @('26.8.80.0'),
  [switch]$Uninstall,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$RuleName = 'Remote Workspace VNC (AssistNet)'
$ServiceName = 'tvnserver'
$Msi64Name = 'tightvnc-2.8.91-gpl-setup-64bit.msi'
$Msi64Url = 'https://www.tightvnc.com/download/2.8.91/tightvnc-2.8.91-gpl-setup-64bit.msi'
$Msi64Sha256 = '1E62D0C6A61EA0CBE8427C1ED4A926E84C53B0DA85BF97056BD2261A88AC8BF8'
$Msi32Name = 'tightvnc-2.8.91-gpl-setup-32bit.msi'
$Msi32Url = 'https://www.tightvnc.com/download/2.8.91/tightvnc-2.8.91-gpl-setup-32bit.msi'
$LogPath = Join-Path $env:TEMP 'tightvnc-install.log'

function Test-RwAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Assert-RwPassword([string]$Value) {
  if ($Value -notmatch '^.{4,8}$' -or $Value -match '[\s"]') {
    throw 'Password must be 4-8 characters, no spaces or quotes (VNC auth truncates to 8 chars).'
  }
}

function Get-RwMsi {
  $is64 = [Environment]::Is64BitOperatingSystem
  $name = if ($is64) { $Msi64Name } else { $Msi32Name }
  $url = if ($is64) { $Msi64Url } else { $Msi32Url }
  $path = Join-Path $PSScriptRoot $name
  if (-not (Test-Path $path)) {
    Write-Host "MSI not found next to the script, downloading official build from tightvnc.com..."
    Invoke-WebRequest $url -OutFile $path -UseBasicParsing -TimeoutSec 180
  }
  if ($is64) {
    $actual = (Get-FileHash $path -Algorithm SHA256).Hash
    if ($actual -ne $Msi64Sha256) { throw "MSI SHA-256 mismatch (expected $Msi64Sha256, got $actual). Aborting." }
    Write-Host 'MSI SHA-256 verified (official tightvnc.com build).'
  }
  $sig = Get-AuthenticodeSignature $path
  if ($sig.Status -ne 'Valid') { throw "MSI signature is not valid (status: $($sig.Status)). Aborting." }
  Write-Host "MSI signature OK: $($sig.SignerCertificate.Subject)"
  return $path
}

function Remove-RwFirewallRules {
  foreach ($pattern in @($RuleName, 'TightVNC*')) {
    Get-NetFirewallRule -DisplayName $pattern -ErrorAction SilentlyContinue |
      ForEach-Object { Write-Host "Removing firewall rule: $($_.DisplayName)"; $_ | Remove-NetFirewallRule }
  }
}

# --- Dry run: show the plan, change nothing ----------------------------------
if ($DryRun) {
  $masked = if ($Password) { $Password.Substring(0,1) + '***' } else { '<prompted>' }
  Write-Host 'DRY RUN - nothing will be changed.'
  Write-Host "MSI:        $(Join-Path $PSScriptRoot $Msi64Name) (64-bit; 32-bit build is downloaded on 32-bit Windows)"
  if ($Uninstall) {
    Write-Host 'Command:    msiexec /x <msi> /qn /norestart'
    Write-Host "Then:       remove firewall rules '$RuleName' and 'TightVNC*'"
  } else {
    if ($Password) { Assert-RwPassword $Password }
    Write-Host 'Command:    msiexec /i <msi> /qn /norestart ADDLOCAL=Server'
    Write-Host '              SERVER_REGISTER_AS_SERVICE=1 SERVER_ADD_FIREWALL_EXCEPTION=0 SERVER_ALLOW_SAS=1'
    Write-Host "              SET_RFBPORT=1 VALUE_OF_RFBPORT=$Port"
    Write-Host '              SET_USEVNCAUTHENTICATION=1 VALUE_OF_USEVNCAUTHENTICATION=1 SET_PASSWORD=1'
    Write-Host "              VALUE_OF_PASSWORD=$masked"
    Write-Host '              SET_USECONTROLAUTHENTICATION=1 VALUE_OF_USECONTROLAUTHENTICATION=1'
    Write-Host "              SET_CONTROLPASSWORD=1 VALUE_OF_CONTROLPASSWORD=$masked"
    Write-Host '              SET_ACCEPTHTTPCONNECTIONS=1 VALUE_OF_ACCEPTHTTPCONNECTIONS=0'
    Write-Host '              SET_ALWAYSSHARED=1 VALUE_OF_ALWAYSSHARED=1'
    Write-Host "Service:    $ServiceName -> Automatic, started; wait for TCP $Port listening."
    Write-Host "Firewall:   inbound TCP $Port allowed only from $($AllowedFrom -join ', '); any broad TightVNC rules removed."
  }
  exit 0
}

# --- Self-elevation ------------------------------------------------------------
if (-not (Test-RwAdmin)) {
  Write-Host 'Administrator rights are required, requesting elevation...'
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  if ($Password) { $argList += @('-Password', "`"$Password`"") }
  $argList += @('-Port', $Port, '-AllowedFrom', ($AllowedFrom -join ','))
  if ($Uninstall) { $argList += '-Uninstall' }
  $proc = Start-Process powershell -ArgumentList $argList -Verb RunAs -Wait -PassThru
  exit $proc.ExitCode
}

$msi = Get-RwMsi

# --- Uninstall ------------------------------------------------------------------
if ($Uninstall) {
  Write-Host 'Uninstalling TightVNC silently...'
  $p = Start-Process msiexec.exe -ArgumentList @('/x', "`"$msi`"", '/qn', '/norestart') -Wait -PassThru
  if ($p.ExitCode -notin @(0, 1605)) { throw "msiexec exit code $($p.ExitCode). See $LogPath" }
  Remove-RwFirewallRules
  Write-Host 'Done. TightVNC removed, firewall rules cleaned up.'
  exit 0
}

# --- Password (prompt if not supplied) ------------------------------------------
if (-not $Password) {
  $secure1 = Read-Host 'Enter VNC password (4-8 chars, no spaces)' -AsSecureString
  $plain1 = [Net.NetworkCredential]::new('', $secure1).Password
  $secure2 = Read-Host 'Repeat VNC password' -AsSecureString
  $plain2 = [Net.NetworkCredential]::new('', $secure2).Password
  if ($plain1 -cne $plain2) { throw 'Passwords do not match.' }
  $Password = $plain1
}
Assert-RwPassword $Password

# --- Silent install ---------------------------------------------------------------
Write-Host 'Installing TightVNC Server silently (service mode)...'
$props = @(
  'ADDLOCAL=Server',
  'SERVER_REGISTER_AS_SERVICE=1',
  'SERVER_ADD_FIREWALL_EXCEPTION=0',
  'SERVER_ALLOW_SAS=1',
  'SET_RFBPORT=1', "VALUE_OF_RFBPORT=$Port",
  'SET_USEVNCAUTHENTICATION=1', 'VALUE_OF_USEVNCAUTHENTICATION=1',
  'SET_PASSWORD=1', "VALUE_OF_PASSWORD=$Password",
  'SET_USECONTROLAUTHENTICATION=1', 'VALUE_OF_USECONTROLAUTHENTICATION=1',
  'SET_CONTROLPASSWORD=1', "VALUE_OF_CONTROLPASSWORD=$Password",
  'SET_ACCEPTHTTPCONNECTIONS=1', 'VALUE_OF_ACCEPTHTTPCONNECTIONS=0',
  'SET_ALWAYSSHARED=1', 'VALUE_OF_ALWAYSSHARED=1'
)
$arguments = @('/i', "`"$msi`"", '/qn', '/norestart', '/L*v', "`"$LogPath`"") + $props
$p = Start-Process msiexec.exe -ArgumentList $arguments -Wait -PassThru
if ($p.ExitCode -notin @(0, 3010)) { throw "msiexec failed with exit code $($p.ExitCode). Log: $LogPath" }
Write-Host "Install finished (exit $($p.ExitCode)). Log: $LogPath"

# --- Service: autostart + running -------------------------------------------------
$svc = Get-Service $ServiceName -ErrorAction Stop
Set-Service $ServiceName -StartupType Automatic
if ($svc.Status -ne 'Running') { Start-Service $ServiceName }

# --- Firewall: own restricted rule only --------------------------------------------
Remove-RwFirewallRules
New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Action Allow `
  -Protocol TCP -LocalPort $Port -RemoteAddress $AllowedFrom -Profile Any | Out-Null
Write-Host "Firewall rule '$RuleName' created (TCP $Port from $($AllowedFrom -join ', '))."

# --- Verify listening ---------------------------------------------------------------
$deadline = (Get-Date).AddSeconds(30)
$listening = $false
while ((Get-Date) -lt $deadline) {
  if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { $listening = $true; break }
  Start-Sleep -Milliseconds 500
}
if (-not $listening) { throw "TightVNC service is running but TCP $Port is not listening yet. Check service '$ServiceName'." }

Write-Host ''
Write-Host '=== DONE ==='
Write-Host "TightVNC Server installed as service '$ServiceName' (Automatic), listening on TCP $Port."
Write-Host "Allowed source: $($AllowedFrom -join ', '). Port 5900 is NOT open to the internet/LAN."
Write-Host 'Next step in Remote Workspace: Computers -> this PC -> enable "Shadow mode"'
Write-Host 'switch (it selects VNC/5900) and enter the SAME password you just set here.'
