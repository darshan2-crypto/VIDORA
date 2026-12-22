param(
    [int]$Port = 5174,
    [switch]$RequireAuth,
    [switch]$DevServer,
    [ValidateSet("auto", "cloudflare", "openssh")]
    [string]$Provider = "auto"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

function Resolve-Cloudflared() {
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
        "$env:LOCALAPPDATA\cloudflared\cloudflared.exe",
        "$env:ProgramFiles\cloudflared\cloudflared.exe",
        "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
        "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe"
    )
    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) { return $c }
    }
    return $null
}

$cfExe = Resolve-Cloudflared
$sshCmd = Get-Command ssh -ErrorAction SilentlyContinue
$sshExe = if ($sshCmd) { $sshCmd.Source } else { $null }
if (-not $cfExe -and -not $sshExe) {
    Write-Host "[ERROR] Neither cloudflared nor OpenSSH (ssh) is installed." -ForegroundColor Red
    exit 1
}

if ($RequireAuth) {
    $env:ALLOW_LOCAL_DEV_MODE = "false"
}

Write-Host "[1/2] Preparing VIDORA backend (127.0.0.1:8001) & frontend (0.0.0.0:$Port)..." -ForegroundColor Cyan

# Stop any prior local-dev instance before launching public hardened mode
& (Join-Path $PSScriptRoot "stop_vidora_team.ps1") | Out-Null
& (Join-Path $PSScriptRoot "start_vidora_team.ps1") -PublicMode -PreviewMode:(-not $DevServer) -PreferredFrontendPort $Port
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "[2/2] Starting Auto-Healing Cloudflare Tunnel (HTTP/2) -> http://127.0.0.1:$Port ..." -ForegroundColor Green
Write-Host "      Backend 127.0.0.1:8001 & SQLite DB stay unexposed behind Vite reverse proxy." -ForegroundColor DarkGray
Write-Host "      Main Owner retains control at http://localhost:$Port/dashboard" -ForegroundColor Cyan
Write-Host "      Automatically recovers if Wi-Fi changes or Cloudflare expires the quick tunnel." -ForegroundColor DarkGray
Write-Host "      Press Ctrl+C in this window to close the public tunnel." -ForegroundColor Yellow
Write-Host ""

$pubUrlFile = Join-Path $RepoRoot ".vidora.public_url"
$restartFlag = Join-Path $RepoRoot ".vidora.tunnel_restart"
$logDir = Join-Path $RepoRoot "logs"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$tunnelLog = Join-Path $logDir "cloudflared-tunnel.log"
$sshOutLog = Join-Path $logDir "openssh-tunnel.out.log"
$sshErrLog = Join-Path $logDir "openssh-tunnel.err.log"

$activeProc = $null
$useOpenSshFallback = ($Provider -eq "openssh") -or (-not $cfExe)
try {
    while ($true) {
        if (Test-Path $pubUrlFile) { Remove-Item $pubUrlFile -Force -ErrorAction SilentlyContinue }
        if (Test-Path $restartFlag) { Remove-Item $restartFlag -Force -ErrorAction SilentlyContinue }
        if (Test-Path $tunnelLog) { Remove-Item $tunnelLog -Force -ErrorAction SilentlyContinue }
        if (Test-Path $sshOutLog) { Remove-Item $sshOutLog -Force -ErrorAction SilentlyContinue }
        if (Test-Path $sshErrLog) { Remove-Item $sshErrLog -Force -ErrorAction SilentlyContinue }

        $captured = $false
        $needsRestart = $false

        if ($useOpenSshFallback -and $sshExe) {
            Write-Host "[Tunnel] Using Open-Source OpenSSH reverse tunnel (localhost.run)..." -ForegroundColor Cyan
            $activeProc = Start-Process -FilePath $sshExe -ArgumentList @(
                "-o", "StrictHostKeyChecking=no",
                "-o", "ConnectTimeout=10",
                "-o", "ServerAliveInterval=15",
                "-R", "80:127.0.0.1:$Port",
                "nokey@localhost.run",
                "--", "--output", "json"
            ) -RedirectStandardOutput $sshOutLog -RedirectStandardError $sshErrLog -PassThru -NoNewWindow

            while (-not $activeProc.HasExited) {
                if (Test-Path $restartFlag) {
                    Write-Host "[Tunnel] Owner requested new public HTTPS link; rotating tunnel..." -ForegroundColor Yellow
                    $needsRestart = $true
                    break
                }
                if (Test-Path $sshOutLog) {
                    $rawSsh = Get-Content $sshOutLog -Raw -ErrorAction SilentlyContinue
                    if (-not $captured -and $rawSsh -match "(https://[a-zA-Z0-9.-]+\.(?:lhr\.life|localhost\.run))") {
                        $pubUrl = $Matches[1]
                        if ($pubUrl -ne "https://admin.localhost.run") {
                            Set-Content -Path $pubUrlFile -Value $pubUrl -Encoding ascii -NoNewline
                            $captured = $true
                            Write-Host "============================================================" -ForegroundColor Green
                            Write-Host "  PUBLIC HTTPS URL: $pubUrl" -ForegroundColor White
                            Write-Host "  OWNER DASHBOARD:  http://localhost:$Port/dashboard" -ForegroundColor Cyan
                            Write-Host "============================================================" -ForegroundColor Green
                        }
                    }
                }
                Start-Sleep -Milliseconds 500
            }
            if ($Provider -eq "auto" -and $cfExe -and -not $captured) { $useOpenSshFallback = $false }
        } else {
            $activeProc = Start-Process -FilePath $cfExe -ArgumentList @(
                "tunnel",
                "--url", "http://127.0.0.1:$Port",
                "--protocol", "http2",
                "--no-autoupdate",
                "--logfile", $tunnelLog
            ) -PassThru -NoNewWindow

            while (-not $activeProc.HasExited) {
                if (Test-Path $restartFlag) {
                    Write-Host "[Tunnel] Owner requested new public HTTPS link; rotating tunnel..." -ForegroundColor Yellow
                    $needsRestart = $true
                    break
                }
                if (Test-Path $tunnelLog) {
                    $rawLog = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue
                    if (-not $captured -and $rawLog -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
                        $pubUrl = $Matches[1]
                        Set-Content -Path $pubUrlFile -Value $pubUrl -Encoding ascii -NoNewline
                        $captured = $true
                        Write-Host "============================================================" -ForegroundColor Green
                        Write-Host "  PUBLIC HTTPS URL: $pubUrl" -ForegroundColor White
                        Write-Host "  OWNER DASHBOARD:  http://localhost:$Port/dashboard" -ForegroundColor Cyan
                        Write-Host "============================================================" -ForegroundColor Green
                    }
                    if ($Provider -eq "auto" -and $sshExe -and ($rawLog -match "failed to request quick Tunnel" -or $rawLog -match "wsarecv: An existing connection was forcibly closed")) {
                        Write-Host "[Tunnel] Cloudflare Quick Tunnel blocked on current network; switching to OpenSSH (localhost.run)..." -ForegroundColor Yellow
                        $useOpenSshFallback = $true
                        $needsRestart = $true
                        break
                    }
                    if ($rawLog -match "Unauthorized:\s*Tunnel not found" -or ($rawLog | Select-String -Pattern "Retrying connection in up to 32s" -AllMatches).Matches.Count -ge 2) {
                        Write-Host "[Tunnel] Quick tunnel expired or unreachable after network switch; regenerating URL..." -ForegroundColor Yellow
                        $needsRestart = $true
                        break
                    }
                }
                Start-Sleep -Milliseconds 500
            }
        }

        if ($activeProc -and -not $activeProc.HasExited) {
            Stop-Process -Id $activeProc.Id -Force -ErrorAction SilentlyContinue
        }
        if (Test-Path $pubUrlFile) { Remove-Item $pubUrlFile -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Seconds $(if ($needsRestart) { 2 } else { 4 })
    }
} finally {
    if ($activeProc -and -not $activeProc.HasExited) {
        Stop-Process -Id $activeProc.Id -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path $pubUrlFile) { Remove-Item $pubUrlFile -Force -ErrorAction SilentlyContinue }
}
