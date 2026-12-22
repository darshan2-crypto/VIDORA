param(
    [int]$FrontendPort = 5174,
    [switch]$AllowSameNetwork,
    [switch]$Remove
)

$ErrorActionPreference = "Stop"
$RuleName = "VIDORA Private Team Access (TCP $FrontendPort - Tailscale/Private Only)"
$LanRuleName = "VIDORA Same-Network Access (TCP $FrontendPort - LocalSubnet Only)"
$LegacyRulePattern = "VIDORA Private Team Access*"
$LegacyLanPattern = "VIDORA Same-Network Access*"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
$isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "[ERROR] Administrator privileges are required to modify Windows Defender Firewall rules." -ForegroundColor Red
    Write-Host "        Right-click PowerShell -> 'Run as Administrator', then run:" -ForegroundColor Yellow
    Write-Host "        powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -ForegroundColor White
    exit 1
}

# Remove previous VIDORA firewall rules cleanly
Get-NetFirewallRule -DisplayName $LegacyRulePattern -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
Get-NetFirewallRule -DisplayName $LegacyLanPattern -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue

if ($Remove) {
    Write-Host "[OK] Removed VIDORA Windows Firewall rules." -ForegroundColor Green
    exit 0
}

if ($AllowSameNetwork) {
    New-NetFirewallRule `
        -DisplayName $LanRuleName `
        -Direction Inbound `
        -Action Allow `
        -Protocol TCP `
        -LocalPort $FrontendPort `
        -RemoteAddress "LocalSubnet" `
        -Profile Any `
        -Description "Allows devices on the same local Wi-Fi/LAN subnet ONLY to access VIDORA frontend on TCP $FrontendPort." | Out-Null

    Write-Host "[OK] Same-network (LocalSubnet) firewall rule added:" -ForegroundColor Green
    Write-Host "     Rule:            $LanRuleName" -ForegroundColor White
    Write-Host "     Allowed Port:    TCP $FrontendPort ONLY (backend 8001 & DB remain closed)" -ForegroundColor White
    Write-Host "     Allowed Source:  LocalSubnet (same Wi-Fi/LAN only)" -ForegroundColor White
}

# Detect Tailscale virtual network adapter if Tailscale is already installed
$tsAdapter = Get-NetAdapter -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match "Tailscale" -or $_.InterfaceDescription -match "Tailscale" } |
    Select-Object -First 1

if ($tsAdapter) {
    # Strictest rule: bind ONLY to the encrypted Tailscale adapter AND Tailscale 100.64.0.0/10 CGNAT range.
    # Wi-Fi / Ethernet / Public interfaces remain completely blocked for port $FrontendPort.
    New-NetFirewallRule `
        -DisplayName $RuleName `
        -Direction Inbound `
        -Action Allow `
        -Protocol TCP `
        -LocalPort $FrontendPort `
        -InterfaceAlias $tsAdapter.Name `
        -RemoteAddress "100.64.0.0/10" `
        -Profile Any `
        -Description "Allows authorized Tailscale devices over interface '$($tsAdapter.Name)' (100.64.0.0/10) to access VIDORA on TCP $FrontendPort." | Out-Null

    Write-Host "[OK] Windows Firewall configured strictly for the Tailscale interface:" -ForegroundColor Green
    Write-Host "     Rule:            $RuleName" -ForegroundColor White
    Write-Host "     Interface:       $($tsAdapter.Name)" -ForegroundColor White
    Write-Host "     Allowed Port:    TCP $FrontendPort ONLY (backend 8001 & DB remain closed)" -ForegroundColor White
    Write-Host "     Allowed Source:  100.64.0.0/10 (Tailscale VPN range ONLY)" -ForegroundColor White
} else {
    # Fallback before Tailscale installation: restrict strictly to 100.64.0.0/10 on Private/Domain profiles.
    New-NetFirewallRule `
        -DisplayName $RuleName `
        -Direction Inbound `
        -Action Allow `
        -Protocol TCP `
        -LocalPort $FrontendPort `
        -RemoteAddress "100.64.0.0/10" `
        -Profile Private,Domain `
        -Description "Allows Tailscale CGNAT subnet (100.64.0.0/10) to access VIDORA frontend proxy on TCP $FrontendPort." | Out-Null

    Write-Host "[WARN] Tailscale virtual adapter not detected yet." -ForegroundColor Yellow
    Write-Host "[OK] Created fallback firewall rule scoped to 100.64.0.0/10 (Private/Domain profiles)." -ForegroundColor Green
    Write-Host "     After installing Tailscale, re-run this script so the rule binds directly to the Tailscale interface." -ForegroundColor Yellow
}
