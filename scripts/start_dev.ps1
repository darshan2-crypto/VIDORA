# Start VerilogTutor Backend + Frontend locally on Windows (auto-selects free ports if 8000/5173 are occupied)
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    throw "Backend virtualenv not found at $VenvPython. Create it and install backend\requirements.txt first."
}

function Find-FreePort([int[]]$Candidates) {
    foreach ($p in $Candidates) {
        $inUse = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
        if (-not $inUse) { return $p }
    }
    return $Candidates[0]
}

$BackendPort = Find-FreePort @(8000..8020)
$FrontendPort = Find-FreePort @(5173..5190)

Write-Host "Starting FastAPI backend on http://127.0.0.1:$BackendPort ..." -ForegroundColor Cyan
$BackendProc = Start-Process -FilePath $VenvPython -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$BackendPort" -WorkingDirectory $BackendDir -PassThru

try {
    $env:VITE_API_BASE_URL = "http://127.0.0.1:$BackendPort"
    $env:VITE_PORT = "$FrontendPort"
    Write-Host "Starting Vite frontend on http://localhost:$FrontendPort (proxying /api -> :$BackendPort) ..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    npm.cmd run dev
} finally {
    Pop-Location
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Write-Host "Stopping FastAPI backend..." -ForegroundColor Yellow
        Stop-Process -Id $BackendProc.Id -Force
    }
}
