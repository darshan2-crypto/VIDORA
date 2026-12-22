param(
    [int]$Port = 5174,
    [switch]$RequireAuth,
    [switch]$DevServer,
    [switch]$TunnelOnly,
    [ValidateSet("auto", "cloudflare", "pinggy", "localhostrun")]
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

if (-not $TunnelOnly) {
    Write-Host "[1/2] Preparing VIDORA backend (127.0.0.1:8001) & frontend (0.0.0.0:$Port)..." -ForegroundColor Cyan
    & (Join-Path $PSScriptRoot "stop_vidora_team.ps1") | Out-Null
    & (Join-Path $PSScriptRoot "start_vidora_team.ps1") -PublicMode -PreviewMode:(-not $DevServer) -PreferredFrontendPort $Port
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host ""
Write-Host "[2/2] Starting Auto-Healing Public HTTPS Tunnel -> http://127.0.0.1:$Port ..." -ForegroundColor Green
Write-Host "      Main Owner retains control at http://localhost:$Port/dashboard" -ForegroundColor Cyan
Write-Host ""

$pubUrlFile = Join-Path $RepoRoot ".vidora.public_url"
$restartFlag = Join-Path $RepoRoot ".vidora.tunnel_restart"
$pidFile = Join-Path $RepoRoot ".vidora.tunnel.pid"
$logDir = Join-Path $RepoRoot "logs"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$tunnelLog = Join-Path $logDir "cloudflared-tunnel.log"
$sshOutLog = Join-Path $logDir "openssh-tunnel.out.log"
$sshErrLog = Join-Path $logDir "openssh-tunnel.err.log"
$sshKey = Join-Path $logDir "vidora_tunnel_ed25519"
if ($sshExe -and -not (Test-Path $sshKey)) {
    & ssh-keygen -t ed25519 -N '""' -f $sshKey -q 2>$null
}

Set-Content -Path $pidFile -Value $PID -Encoding ascii -NoNewline

$modeOrder = @()
switch ($Provider) {
    "cloudflare" { if ($cfExe) { $modeOrder = @("cloudflare") } }
    "pinggy" { if ($sshExe) { $modeOrder = @("pinggy") } }
    "localhostrun" { if ($sshExe) { $modeOrder = @("localhostrun") } }
    default {
        if ($cfExe) { $modeOrder += "cloudflare" }
        if ($sshExe) { $modeOrder += @("pinggy", "localhostrun") }
    }
}
$modeIdx = 0
$activeProc = $null

try {
    while ($true) {
        if ($modeOrder.Count -eq 0) { break }
        $currentMode = $modeOrder[$modeIdx % $modeOrder.Count]

        if (Test-Path $pubUrlFile) { Remove-Item $pubUrlFile -Force -ErrorAction SilentlyContinue }
        if (Test-Path $restartFlag) { Remove-Item $restartFlag -Force -ErrorAction SilentlyContinue }
        if (Test-Path $tunnelLog) { Remove-Item $tunnelLog -Force -ErrorAction SilentlyContinue }
        if (Test-Path $sshOutLog) { Remove-Item $sshOutLog -Force -ErrorAction SilentlyContinue }
        if (Test-Path $sshErrLog) { Remove-Item $sshErrLog -Force -ErrorAction SilentlyContinue }

        $captured = $false
        $needsRestart = $false
        $startedAt = Get-Date

        if ($currentMode -eq "pinggy") {
            Write-Host "[Tunnel] Connecting OpenSSH HTTPS tunnel via Pinggy (port 443)..." -ForegroundColor Cyan
            $activeProc = Start-Process -FilePath $sshExe -ArgumentList @(
                "-p", "443",
                "-i", $sshKey,
                "-o", "StrictHostKeyChecking=no",
                "-o", "ConnectTimeout=10",
                "-o", "ServerAliveInterval=20",
                "-R0:127.0.0.1:$Port",
                "a.pinggy.io"
            ) -RedirectStandardOutput $sshOutLog -RedirectStandardError $sshErrLog -PassThru -NoNewWindow

            while (-not $activeProc.HasExited) {
                if (Test-Path $restartFlag) {
                    Write-Host "[Tunnel] Owner requested new public HTTPS link; rotating tunnel..." -ForegroundColor Yellow
                    $needsRestart = $true
                    break
                }
                # Free Pinggy tunnels expire after 60 min; rotate cleanly at 50 min
                if (((Get-Date) - $startedAt).TotalMinutes -ge 50) {
                    Write-Host "[Tunnel] Refreshing Pinggy tunnel before 60-minute rotation..." -ForegroundColor Yellow
                    $needsRestart = $true
                    break
                }
                if (-not $captured -and (Test-Path $sshOutLog)) {
                    $rawPg = Get-Content $sshOutLog -Raw -ErrorAction SilentlyContinue
                    if ($rawPg) {
                        $pgMatches = [regex]::Matches($rawPg, "https://[a-zA-Z0-9.-]+\.pinggy(?:-free)?\.(?:link|net|io)")
                        foreach ($m in $pgMatches) {
                            if ($m.Value -ne "https://dashboard.pinggy.io" -and $m.Value -ne "https://pinggy.io") {
                                $pubUrl = $m.Value
                                Set-Content -Path $pubUrlFile -Value $pubUrl -Encoding ascii -NoNewline
                                $captured = $true
                                Write-Host "PUBLIC HTTPS URL: $pubUrl" -ForegroundColor Green
                                break
                            }
                        }
                    }
                }
                if (-not $captured -and ((Get-Date) - $startedAt).TotalSeconds -ge 20) {
                    Write-Host "[Tunnel] Pinggy handshake timed out; switching provider..." -ForegroundColor Yellow
                    $modeIdx++
                    $needsRestart = $true
                    break
                }
                Start-Sleep -Milliseconds 500
            }
            if (-not $captured -and $modeOrder.Count -gt 1) { $modeIdx++ }
        }
        elseif ($currentMode -eq "localhostrun") {
            Write-Host "[Tunnel] Connecting OpenSSH HTTPS tunnel via localhost.run..." -ForegroundColor Cyan
            $activeProc = Start-Process -FilePath $sshExe -ArgumentList @(
                "-i", $sshKey,
                "-o", "StrictHostKeyChecking=no",
                "-o", "ConnectTimeout=10",
                "-o", "ServerAliveInterval=15",
                "-R", "80:127.0.0.1:$Port",
                "nokey@localhost.run",
                "--", "--output", "json"
            ) -RedirectStandardOutput $sshOutLog -RedirectStandardError $sshErrLog -PassThru -NoNewWindow

            while (-not $activeProc.HasExited) {
                if (Test-Path $restartFlag) {
                    $needsRestart = $true
                    break
                }
                if (Test-Path $sshOutLog) {
                    $sshLines = Get-Content $sshOutLog -ErrorAction SilentlyContinue
                    if ($sshLines) {
                        $activeLhr = $null
                        foreach ($line in $sshLines) {
                            $trimLine = $line.Trim()
                            if (-not $trimLine) { continue }
                            if ($trimLine.StartsWith("{")) {
                                try {
                                    $evt = $trimLine | ConvertFrom-Json -ErrorAction SilentlyContinue
                                    if ($evt.type -eq "run.localhost.tunnel.registered" -and $evt.data.address) {
                                        $activeLhr = "https://" + $evt.data.address
                                    } elseif ($evt.type -eq "run.localhost.tunnel.removed" -and $evt.data.address) {
                                        $remUrl = "https://" + $evt.data.address
                                        if ($activeLhr -eq $remUrl) { $activeLhr = $null }
                                    }
                                    continue
                                } catch {
                                    # fall back to regex match below
                                }
                            }
                            if ($trimLine -match "(https://[a-zA-Z0-9.-]+\.(?:lhr\.life|localhost\.run))") {
                                if ($Matches[1] -ne "https://admin.localhost.run") {
                                    $activeLhr = $Matches[1]
                                }
                            }
                        }
                        if ($activeLhr) {
                            $curRaw = if (Test-Path $pubUrlFile) { Get-Content $pubUrlFile -Raw -ErrorAction SilentlyContinue } else { "" }
                            $curSaved = if ($curRaw) { $curRaw.Trim() } else { "" }
                            if ($activeLhr -ne $curSaved) {
                                Set-Content -Path $pubUrlFile -Value $activeLhr -Encoding ascii -NoNewline
                                $captured = $true
                                Write-Host "PUBLIC HTTPS URL: $activeLhr" -ForegroundColor Green
                            }
                        }
                    }
                }
                if (-not $captured -and ((Get-Date) - $startedAt).TotalSeconds -ge 20) {
                    Write-Host "[Tunnel] localhost.run handshake timed out; switching provider..." -ForegroundColor Yellow
                    $modeIdx++
                    $needsRestart = $true
                    break
                }
                Start-Sleep -Milliseconds 500
            }
            if (-not $captured -and $modeOrder.Count -gt 1) { $modeIdx++ }
        }
        else {
            Write-Host "[Tunnel] Trying Cloudflare Quick Tunnel (HTTP/2)..." -ForegroundColor Cyan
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
                    if ($rawLog) {
                        if (-not $captured -and $rawLog -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
                            $candidateUrl = $Matches[1]
                            $reachable = $false
                            for ($probe = 0; $probe -lt 4; $probe++) {
                                try {
                                    $resp = Invoke-WebRequest -Uri "$candidateUrl/api/health" -UseBasicParsing -TimeoutSec 4
                                    if ($resp.StatusCode -eq 200) {
                                        $reachable = $true
                                        break
                                    }
                                } catch {
                                    Start-Sleep -Seconds 2
                                }
                            }
                            if ($reachable) {
                                $pubUrl = $candidateUrl
                                Set-Content -Path $pubUrlFile -Value $pubUrl -Encoding ascii -NoNewline
                                $captured = $true
                                Write-Host "PUBLIC HTTPS URL: $pubUrl" -ForegroundColor Green
                            } elseif ($modeOrder.Count -gt 1) {
                                Write-Host "[Tunnel] Cloudflare URL failed DNS/health probe ($candidateUrl); switching provider..." -ForegroundColor Yellow
                                $modeIdx++
                                $needsRestart = $true
                                break
                            }
                        }
                        if ($modeOrder.Count -gt 1 -and ($rawLog -match "failed to request quick Tunnel" -or $rawLog -match "wsarecv: An existing connection was forcibly closed")) {
                            Write-Host "[Tunnel] Cloudflare blocked on this network; switching to Pinggy (port 443)..." -ForegroundColor Yellow
                            $modeIdx++
                            $needsRestart = $true
                            break
                        }
                        if ($rawLog -match "Unauthorized:\s*Tunnel not found" -or ($rawLog | Select-String -Pattern "Retrying connection in up to 32s" -AllMatches).Matches.Count -ge 2) {
                            Write-Host "[Tunnel] Quick tunnel expired or unreachable; regenerating URL..." -ForegroundColor Yellow
                            $needsRestart = $true
                            break
                        }
                    }
                }
                Start-Sleep -Milliseconds 500
            }
            if (-not $captured -and -not $needsRestart -and $modeOrder.Count -gt 1) { $modeIdx++ }
        }

        if ($activeProc -and -not $activeProc.HasExited) {
            Stop-Process -Id $activeProc.Id -Force -ErrorAction SilentlyContinue
        }
        if (Test-Path $pubUrlFile) { Remove-Item $pubUrlFile -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Seconds $(if ($needsRestart) { 1 } else { 3 })
    }
} finally {
    if ($activeProc -and -not $activeProc.HasExited) {
        Stop-Process -Id $activeProc.Id -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path $pubUrlFile) { Remove-Item $pubUrlFile -Force -ErrorAction SilentlyContinue }
    if (Test-Path $pidFile) { Remove-Item $pidFile -Force -ErrorAction SilentlyContinue }
}
