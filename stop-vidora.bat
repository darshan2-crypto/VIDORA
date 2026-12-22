@echo off
title VIDORA Shutdown
setlocal
set "ROOT=%~dp0"
set "NO_PAUSE=0"

if /I "%~1"=="--no-pause" set "NO_PAUSE=1"

powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\stop_vidora_team.ps1"
set "EXIT_CODE=%ERRORLEVEL%"

if "%NO_PAUSE%"=="0" (
    echo.
    pause
)

endlocal
exit /b %EXIT_CODE%
