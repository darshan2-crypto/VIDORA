@echo off
title VerilogTutor Launcher
setlocal enabledelayedexpansion
set "ROOT=%~dp0"
set "BACKEND=%ROOT%backend"
set "FRONTEND=%ROOT%frontend"
set "VENV_PY=%BACKEND%\.venv\Scripts\python.exe"

if not exist "%VENV_PY%" (
    echo [ERROR] Backend virtual environment not found at "%VENV_PY%".
    pause
    exit /b 1
)

for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "foreach($p in 8000..8020){if(-not (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)){$p; break}}"`) do set "BACK_PORT=%%p"
if not defined BACK_PORT set "BACK_PORT=8001"

for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "foreach($p in 5173..5190){if(-not (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)){$p; break}}"`) do set "FRONT_PORT=%%p"
if not defined FRONT_PORT set "FRONT_PORT=5174"

echo [1/2] Starting VerilogTutor FastAPI Backend on http://127.0.0.1:%BACK_PORT% ...
start "VerilogTutor Backend (%BACK_PORT%)" /D "%BACKEND%" "%VENV_PY%" -m uvicorn app.main:app --host 127.0.0.1 --port %BACK_PORT%

echo [2/2] Starting Vite Frontend on http://localhost:%FRONT_PORT%/ (API -^> :%BACK_PORT%) ...
set "VITE_API_BASE_URL=http://127.0.0.1:%BACK_PORT%"
set "VITE_PORT=%FRONT_PORT%"
start "" /B cmd /c "timeout /t 3 /nobreak >nul && start "" http://localhost:%FRONT_PORT%/"
cd /d "%FRONTEND%"
call npm.cmd run dev

echo Stopping VerilogTutor FastAPI Backend (port %BACK_PORT%)...
taskkill /FI "WINDOWTITLE eq VerilogTutor Backend (%BACK_PORT%)*" /T /F >nul 2>&1

endlocal
