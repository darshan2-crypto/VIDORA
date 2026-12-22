# VerilogTutor Environment & Dependency Check (Windows PowerShell)
$ErrorActionPreference = "Continue"
Write-Host "=== VerilogTutor Environment Check ===" -ForegroundColor Cyan

foreach ($tool in @("node", "npm", "python", "docker", "wsl", "iverilog", "vvp")) {
    $cmd = Get-Command $tool -ErrorAction SilentlyContinue
    if ($cmd) {
        Write-Host "[OK] $tool -> $($cmd.Source)" -ForegroundColor Green
    } else {
        Write-Host "[INFO] $tool not in Windows PATH" -ForegroundColor Yellow
    }
}

$venvPy = Join-Path $PSScriptRoot "..\backend\.venv\Scripts\python.exe"
if (Test-Path $venvPy) {
    Write-Host "[OK] Backend venv Python -> $venvPy" -ForegroundColor Green
} else {
    Write-Host "[WARN] Backend venv missing. Run: python -m venv backend\.venv" -ForegroundColor Yellow
}

if (Get-Command wsl -ErrorAction SilentlyContinue) {
    $prevEncoding = $env:WSL_UTF8
    $env:WSL_UTF8 = "1"
    Write-Host "Checking WSL2 distribution for iverilog..."
    $wslCheck = wsl -- sh -lc "which iverilog vvp && iverilog -V 2>&1 | sed -n '1p'" 2>$null
    if ($LASTEXITCODE -eq 0) {
        $wslCheck
    } else {
        $distros = wsl -l -q 2>$null | ForEach-Object { ($_ -replace "`0", "").Trim() } | Where-Object { $_ -and $_ -match "Ubuntu|Debian|Linux" }
        $found = $false
        foreach ($d in $distros) {
            Write-Host "Checking WSL2 ($d) for iverilog..."
            $dOut = wsl -d $d -- sh -lc "which iverilog vvp && iverilog -V 2>&1 | sed -n '1p'" 2>$null
            if ($LASTEXITCODE -eq 0) {
                $dOut
                $found = $true
                break
            }
        }
        if (-not $found) {
            Write-Host "[WARN] iverilog/vvp not found in tested WSL2 distributions."
        }
    }
    $env:WSL_UTF8 = $prevEncoding
}
