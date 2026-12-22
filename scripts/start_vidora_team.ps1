param(
    [switch]$PreviewMode,
    [switch]$PublicMode,
    [int]$PreferredBackendPort = 8001,
    [int]$PreferredFrontendPort = 5174
)

if ($PublicMode) {
    $PreviewMode = $true
    $env:APP_ENV = "production"
    $secretFile = Join-Path (Split-Path -Parent $PSScriptRoot) ".vidora.secret"
    if (-not $env:SECRET_KEY) {
        if (-not (Test-Path $secretFile)) {
            $bytes = New-Object byte[] 32
            [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
            ($bytes | ForEach-Object { $_.ToString("x2") }) -join "" | Set-Content -Path $secretFile -Encoding Ascii -NoNewline
        }
        $env:SECRET_KEY = (Get-Content $secretFile -Raw).Trim()
    }
}

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$NodeModulesDir = Join-Path $FrontendDir "node_modules"
$LogsDir = Join-Path $RepoRoot "logs"
$RuntimeFile = Join-Path $RepoRoot ".vidora.runtime.json"

New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

function Get-ListeningProcessOnPort([int]$Port) {
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if (-not $conns) { return $null }
    foreach ($c in $conns) {
        if ($c.OwningProcess -gt 0) {
            $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction SilentlyContinue
            return [PSCustomObject]@{
                Pid          = [int]$c.OwningProcess
                LocalAddress = $c.LocalAddress
                Port         = $Port
                CommandLine  = if ($proc) { [string]$proc.CommandLine } else { "" }
                AllAddresses = @($conns | Select-Object -ExpandProperty LocalAddress -Unique)
            }
        }
    }
    return $null
}

function Test-VidoraHealth([int]$Port) {
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2 -ErrorAction Stop
        if ($resp -and $resp.service -eq "verilogtutor-api") {
            return $resp
        }
    } catch {
        return $null
    }
    return $null
}

function Find-FreePort([int[]]$Candidates) {
    foreach ($p in $Candidates) {
        if (-not (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)) {
            return $p
        }
    }
    return $null
}

function Resolve-TailscaleExe() {
    $cmd = Get-Command tailscale -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $fallbacks = @(
        "C:\Program Files\Tailscale\tailscale.exe",
        "C:\Program Files (x86)\Tailscale\tailscale.exe"
    )
    foreach ($f in $fallbacks) {
        if (Test-Path $f) { return $f }
    }
    return $null
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  VIDORA - Private Team Access Launcher" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# 1. Dependency checks
if (-not (Test-Path $VenvPython)) {
    Write-Host "[ERROR] Backend Python virtual environment not found at:" -ForegroundColor Red
    Write-Host "        $VenvPython" -ForegroundColor Red
    Write-Host "        Run backend setup first: python -m venv backend\.venv && backend\.venv\Scripts\pip install -r backend\requirements.txt" -ForegroundColor Yellow
    exit 1
}

$npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd -or -not $npmCmd) {
    Write-Host "[ERROR] Node.js / npm not found in PATH. Install Node.js 18+ first." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $NodeModulesDir)) {
    Write-Host "[ERROR] Frontend dependencies not found at $NodeModulesDir." -ForegroundColor Red
    Write-Host "        Run: cd frontend && npm install" -ForegroundColor Yellow
    exit 1
}

& $VenvPython -c "import fastapi, uvicorn, sqlalchemy" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] Backend Python dependencies (fastapi/uvicorn/sqlalchemy) failed to import." -ForegroundColor Red
    exit 1
}

# 2. Check existing runtime or ports to prevent duplicate processes
$existingRuntime = $null
if (Test-Path $RuntimeFile) {
    try {
        $existingRuntime = Get-Content $RuntimeFile -Raw | ConvertFrom-Json
    } catch {
        $existingRuntime = $null
    }
}

$BackPort = $null
$BackPid = $null
$BackendStartedHere = $false

$candidateBackendPorts = @($PreferredBackendPort) + (8000..8020 | Where-Object { $_ -ne $PreferredBackendPort })
foreach ($bp in $candidateBackendPorts) {
    $healthCheck = Test-VidoraHealth $bp
    if ($healthCheck) {
        $BackPort = $bp
        $listener = Get-ListeningProcessOnPort $bp
        if ($listener) { $BackPid = $listener.Pid }
        Write-Host "[INFO] Reusing existing VIDORA backend on http://127.0.0.1:$BackPort (PID: $BackPid)" -ForegroundColor Yellow
        break
    }
}

if (-not $BackPort) {
    $BackPort = Find-FreePort (@($PreferredBackendPort) + (8001..8020))
    if (-not $BackPort) {
        Write-Host "[ERROR] No free TCP port found in range 8001..8020 for FastAPI backend." -ForegroundColor Red
        exit 1
    }
    Write-Host "[1/2] Starting VIDORA FastAPI backend on http://127.0.0.1:$BackPort (loopback-only for security)..." -ForegroundColor Green
    $backOut = Join-Path $LogsDir "backend.out.log"
    $backErr = Join-Path $LogsDir "backend.err.log"
    $backProc = Start-Process -FilePath $VenvPython `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$BackPort", "--proxy-headers", "--forwarded-allow-ips", "127.0.0.1" `
        -WorkingDirectory $BackendDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $backOut `
        -RedirectStandardError $backErr `
        -PassThru
    $BackPid = $backProc.Id
    $BackendStartedHere = $true

    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 500
        if ($backProc.HasExited) {
            Write-Host "[ERROR] Backend exited prematurely (exit code $($backProc.ExitCode)). Last stderr:" -ForegroundColor Red
            if (Test-Path $backErr) { Get-Content $backErr -Tail 20 | Write-Host -ForegroundColor Red }
            exit 1
        }
        $h = Test-VidoraHealth $BackPort
        if ($h) {
            $ready = $true
            break
        }
    }
    if (-not $ready) {
        Write-Host "[ERROR] Timed out waiting for backend /api/health on 127.0.0.1:$BackPort." -ForegroundColor Red
        if (Test-Path $backErr) { Get-Content $backErr -Tail 20 | Write-Host -ForegroundColor Red }
        exit 1
    }
}

$health = Test-VidoraHealth $BackPort
$actualBackListener = Get-ListeningProcessOnPort $BackPort
if ($actualBackListener) { $BackPid = $actualBackListener.Pid }

# 3. Frontend startup / duplicate prevention
$FrontPort = $PreferredFrontendPort
$FrontPid = $null
$FrontendStartedHere = $false
$frontListener = Get-ListeningProcessOnPort $FrontPort

if ($frontListener) {
    $isVidoraProc = ($frontListener.CommandLine -match "vite" -or $frontListener.CommandLine -match "verilogtutor")
    if ($isVidoraProc -and ($frontListener.AllAddresses -contains "0.0.0.0" -or $frontListener.AllAddresses -contains "::")) {
        $FrontPid = $frontListener.Pid
        Write-Host "[INFO] Reusing existing VIDORA frontend on port $FrontPort (PID: $FrontPid, Bound: $($frontListener.AllAddresses -join ', '))" -ForegroundColor Yellow
    } elseif ($isVidoraProc) {
        Write-Host "[WARN] Port $FrontPort is running an old local-only VIDORA server (Bound: $($frontListener.AllAddresses -join ', '), PID: $($frontListener.Pid))." -ForegroundColor Yellow
        Write-Host "       Stopping old local-only frontend so VIDORA can bind 0.0.0.0:$FrontPort for Tailscale..." -ForegroundColor Yellow
        Stop-Process -Id $frontListener.Pid -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 800
        $frontListener = $null
    } else {
        $freeFront = Find-FreePort (5174..5190)
        if (-not $freeFront) {
            Write-Host "[ERROR] Port $FrontPort is busy by another app (PID: $($frontListener.Pid)) and no free ports remain in 5174..5190." -ForegroundColor Red
            exit 1
        }
        Write-Host "[WARN] Port $FrontPort is in use by PID $($frontListener.Pid); using port $freeFront instead." -ForegroundColor Yellow
        $FrontPort = $freeFront
        $frontListener = $null
    }
}

if (-not $frontListener) {
    $viteScript = if ($PreviewMode) { "preview" } else { "dev" }
    if ($PreviewMode -and -not (Test-Path (Join-Path $FrontendDir "dist\index.html"))) {
        Write-Host "[INFO] Building production frontend bundle for preview mode..." -ForegroundColor Cyan
        Push-Location $FrontendDir
        try {
            $env:VITE_API_BASE_URL = ""
            & $npmCmd.Source run build
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        } finally {
            Pop-Location
        }
    }

    Write-Host "[2/2] Starting VIDORA frontend ($viteScript mode) on 0.0.0.0:$FrontPort (API proxy -> 127.0.0.1:$BackPort)..." -ForegroundColor Green
    $frontOut = Join-Path $LogsDir "frontend.out.log"
    $frontErr = Join-Path $LogsDir "frontend.err.log"

    $env:VITE_HOST = "0.0.0.0"
    $env:VITE_PORT = "$FrontPort"
    $env:VITE_PROXY_TARGET = "http://127.0.0.1:$BackPort"
    $env:VITE_API_BASE_URL = ""

    $viteCliJs = Join-Path $FrontendDir "node_modules\vite\bin\vite.js"
    if (Test-Path $viteCliJs) {
        $viteArgs = @($viteCliJs)
        if ($PreviewMode) { $viteArgs += "preview" }
        $viteArgs += @("--host", "0.0.0.0", "--port", "$FrontPort", "--strictPort")
        $frontProc = Start-Process -FilePath $nodeCmd.Source `
            -ArgumentList $viteArgs `
            -WorkingDirectory $FrontendDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $frontOut `
            -RedirectStandardError $frontErr `
            -PassThru
    } else {
        $frontProc = Start-Process -FilePath $npmCmd.Source `
            -ArgumentList "run", $viteScript `
            -WorkingDirectory $FrontendDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $frontOut `
            -RedirectStandardError $frontErr `
            -PassThru
    }
    $FrontPid = $frontProc.Id
    $FrontendStartedHere = $true

    $frontReady = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 500
        if ($frontProc.HasExited) {
            Write-Host "[ERROR] Frontend exited prematurely (exit code $($frontProc.ExitCode)). Last stderr:" -ForegroundColor Red
            if (Test-Path $frontErr) { Get-Content $frontErr -Tail 20 | Write-Host -ForegroundColor Red }
            exit 1
        }
        $proxyCheck = Test-VidoraHealth $FrontPort
        if ($proxyCheck) {
            $frontReady = $true
            break
        }
    }
    if (-not $frontReady) {
        Write-Host "[ERROR] Timed out waiting for frontend + /api proxy readiness on port $FrontPort." -ForegroundColor Red
        if (Test-Path $frontErr) { Get-Content $frontErr -Tail 20 | Write-Host -ForegroundColor Red }
        if (Test-Path $frontOut) { Get-Content $frontOut -Tail 20 | Write-Host -ForegroundColor Yellow }
        exit 1
    }
    $actualFrontListener = Get-ListeningProcessOnPort $FrontPort
    if ($actualFrontListener) { $FrontPid = $actualFrontListener.Pid }
}

# Save runtime metadata cleanly (ignore existing non-started PIDs only cleanly for stop script)
$runtimeMeta = [ordered]@{
    startedAt    = (Get-Date).ToString("o")
    backendPort  = $BackPort
    backendPid   = $BackPid
    frontendPort = $FrontPort
    frontendPid  = $FrontPid
    mode         = if ($PreviewMode) { "preview" } else { "dev" }
}
$runtimeMeta | ConvertTo-Json | Set-Content -Path $RuntimeFile -Encoding UTF8

# 4. Detect Tailscale Status & Access URLs
$tsExe = Resolve-TailscaleExe
$tsIp = $null
$tsDns = $null
$tsState = "Not Installed"
$tsServeActive = $false

if ($tsExe) {
    try {
        $rawStatus = & $tsExe status --json 2>$null
        if ($LASTEXITCODE -eq 0 -and $rawStatus) {
            $tsJson = $rawStatus | ConvertFrom-Json
            $tsState = [string]$tsJson.BackendState
            if ($tsJson.Self -and $tsJson.Self.TailscaleIPs) {
                $tsIp = ($tsJson.Self.TailscaleIPs | Where-Object { $_ -match '^100\.' } | Select-Object -First 1)
            }
            if ($tsJson.Self -and $tsJson.Self.DNSName) {
                $tsDns = ([string]$tsJson.Self.DNSName).TrimEnd('.')
            }
        }
    } catch { }
    if (-not $tsIp) {
        try {
            $ipOut = & $tsExe ip -4 2>$null
            if ($LASTEXITCODE -eq 0 -and $ipOut) {
                $tsIp = ($ipOut | Select-Object -First 1).Trim()
            }
        } catch { }
    }
    try {
        $serveOut = & $tsExe serve status 2>$null
        if ($LASTEXITCODE -eq 0 -and $serveOut -and ($serveOut -match "http://127\.0\.0\.1:$FrontPort" -or $serveOut -match "http://localhost:$FrontPort")) {
            $tsServeActive = $true
        }
    } catch { }
} else {
    # Fallback check for Tailscale adapter IP even if CLI not in PATH
    $tsAdapter = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.InterfaceAlias -match "Tailscale" -and $_.IPAddress -match "^100\." } |
        Select-Object -First 1
    if ($tsAdapter) {
        $tsIp = $tsAdapter.IPAddress
        $tsState = "Adapter Active (CLI not in PATH)"
    }
}

# Detect primary same-network (Wi-Fi / Ethernet) IPv4 and PC hostname (excluding loopback/WSL/VirtualBox/Tailscale)
$lanIp = $null
$lanRoute = Get-NetRoute -DestinationPrefix "0.0.0.0/0" -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Sort-Object RouteMetric, InterfaceMetric |
    Select-Object -First 1
if ($lanRoute) {
    $lanIpObj = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $lanRoute.InterfaceIndex -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -ne "127.0.0.1" -and $_.IPAddress -notmatch "^169\.254\." } |
        Select-Object -First 1
    if ($lanIpObj) { $lanIp = $lanIpObj.IPAddress }
}
if (-not $lanIp) {
    $fallbackLan = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -ne "127.0.0.1" -and
            $_.IPAddress -notmatch "^169\.254\." -and
            $_.IPAddress -notmatch "^100\." -and
            $_.InterfaceAlias -notmatch "WSL|Hyper-V|VirtualBox|Loopback|Tailscale"
        } |
        Select-Object -First 1
    if ($fallbackLan) { $lanIp = $fallbackLan.IPAddress }
}
$localHostLower = $env:COMPUTERNAME.ToLowerInvariant()

Write-Host ""
Write-Host "------------------------------------------------------------" -ForegroundColor Cyan
Write-Host "  VIDORA IS RUNNING" -ForegroundColor Green
Write-Host "------------------------------------------------------------" -ForegroundColor Cyan
Write-Host "  Local URL:            http://localhost:$FrontPort" -ForegroundColor White
if ($lanIp) {
    Write-Host "  Same-Network IP URL:  http://${lanIp}:$FrontPort" -ForegroundColor Green
}
Write-Host "  Same-Network Name:    http://${localHostLower}.local:$FrontPort" -ForegroundColor Green
if ($tsIp) {
    Write-Host "  Team Tailscale URL:   http://${tsIp}:$FrontPort" -ForegroundColor Green
} else {
    Write-Host "  Team Tailscale URL:   [NOT READY] (Tailscale status: $tsState)" -ForegroundColor Yellow
}
if ($tsDns) {
    if ($tsServeActive) {
        Write-Host "  Tailscale HTTPS URL:  https://$tsDns" -ForegroundColor Green
    } else {
        Write-Host "  Tailscale MagicDNS:   http://${tsDns}:$FrontPort" -ForegroundColor White
        Write-Host "  Enable Private HTTPS: tailscale serve --bg http://127.0.0.1:$FrontPort" -ForegroundColor DarkGray
    }
}
Write-Host "  Backend API (local):  http://127.0.0.1:$BackPort (loopback only)" -ForegroundColor DarkGray
if ($health) {
    Write-Host "  HDL Simulator:        $($health.simulatorMode) ($($health.simulatorVersion))" -ForegroundColor White
}
Write-Host "  Logs directory:       $LogsDir" -ForegroundColor DarkGray
Write-Host "  Stop command:         stop-vidora.bat" -ForegroundColor DarkGray
Write-Host "------------------------------------------------------------" -ForegroundColor Cyan
if (-not $tsIp) {
    Write-Host "[NEXT STEP FOR REMOTE TEAM ACCESS]" -ForegroundColor Yellow
    Write-Host "  1. Install Tailscale from https://tailscale.com/download/windows and sign in." -ForegroundColor Yellow
    Write-Host "  2. Run scripts\configure_tailscale_firewall.ps1 as Administrator once." -ForegroundColor Yellow
    Write-Host "  3. Re-run start-vidora.bat to see your private 100.x.y.z team URL." -ForegroundColor Yellow
}
