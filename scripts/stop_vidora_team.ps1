$ErrorActionPreference = "SilentlyContinue"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$RuntimeFile = Join-Path $RepoRoot ".vidora.runtime.json"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Stopping VIDORA Servers" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

$stoppedAny = $false

function Stop-VidoraProcessTree([int]$ProcessId, [string]$Label) {
    if ($ProcessId -le 0) { return $false }
    $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if (-not $proc) { return $false }
    Write-Host "  Stopping $Label (PID: $ProcessId)..." -ForegroundColor Yellow
    & taskkill.exe /PID $ProcessId /T /F >$null 2>&1
    return $true
}

if (Test-Path $RuntimeFile) {
    try {
        $meta = Get-Content $RuntimeFile -Raw | ConvertFrom-Json
        if ($meta.frontendPid) {
            if (Stop-VidoraProcessTree ([int]$meta.frontendPid) "Frontend (port $($meta.frontendPort))") {
                $stoppedAny = $true
            }
        }
        if ($meta.backendPid) {
            if (Stop-VidoraProcessTree ([int]$meta.backendPid) "Backend (port $($meta.backendPort))") {
                $stoppedAny = $true
            }
        }
    } catch { }
    Remove-Item $RuntimeFile -Force -ErrorAction SilentlyContinue
}

# Clean up any matching VIDORA backend/frontend listeners from this workspace specifically
$repoEscaped = [Regex]::Escape($RepoRoot)
$procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    ($_.CommandLine -match "uvicorn\s+app\.main:app" -and (($_.ExecutablePath -match $repoEscaped) -or ($_.CommandLine -match "verilogtutor"))) -or
    ($_.CommandLine -match "vite\.js" -and $_.CommandLine -match $repoEscaped)
}

foreach ($p in $procs) {
    if ($p.ProcessId -eq $PID) { continue }
    if (Stop-VidoraProcessTree ([int]$p.ProcessId) "$($p.Name)") {
        $stoppedAny = $true
    }
}

if ($stoppedAny) {
    Write-Host "[OK] VIDORA frontend and backend processes stopped cleanly." -ForegroundColor Green
} else {
    Write-Host "[INFO] No running VIDORA server processes were found." -ForegroundColor Gray
}
