<#
  Открывает входящий TCP 443 для сети Radmin/AssistNet (26.0.0.0/8),
  чтобы удалённые ПК могли зайти на сервер по HTTPS и скачать установщики.
  При запуске без прав администратора сам запросит повышение через UAC.
#>
$ErrorActionPreference = 'Stop'

function Test-Elevated {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($id)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Elevated)) {
    Write-Host 'Запрашиваю права администратора (UAC)...'
    $argsLine = '-NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '"'
    Start-Process -FilePath 'powershell.exe' -ArgumentList $argsLine -Verb RunAs -Wait
    exit 0
}

$ruleName = 'Remote Workspace HTTPS (AssistNet)'
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
    Remove-NetFirewallRule -DisplayName $ruleName
    Write-Host "Обновляю существующее правило «$ruleName»"
}

New-NetFirewallRule `
    -DisplayName $ruleName `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 443 `
    -RemoteAddress 26.0.0.0/255.0.0.0 `
    -Profile Domain,Private `
    -Action Allow | Out-Null

$httpRule = Get-NetFirewallRule -DisplayName 'Remote Workspace HTTP (AssistNet)' -ErrorAction SilentlyContinue
if (-not $httpRule) {
    New-NetFirewallRule `
        -DisplayName 'Remote Workspace HTTP (AssistNet)' `
        -Direction Inbound `
        -Protocol TCP `
        -LocalPort 80 `
        -RemoteAddress 26.0.0.0/255.0.0.0 `
        -Profile Domain,Private `
        -Action Allow | Out-Null
    Write-Host 'Создано правило для HTTP 80 (нужно для /trust-ca.ps1)'
}

Write-Host ''
Write-Host 'Готово. Активные правила Remote Workspace:'
Get-NetFirewallRule -DisplayName 'Remote Workspace*' |
    ForEach-Object {
        $port = ($_ | Get-NetFirewallPortFilter).LocalPort
        $addr = ($_ | Get-NetFirewallAddressFilter).RemoteAddress
        [pscustomobject]@{ Имя = $_.DisplayName; Включено = $_.Enabled; Порт = $port; Источник = $addr; Действие = $_.Action }
    } | Format-Table -AutoSize

Write-Host 'Проверьте с удалённого ПК: https://26.8.80.0/health'
