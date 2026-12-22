@echo off
title VIDORA Team Launcher
setlocal enabledelayedexpansion
set "ROOT=%~dp0"
set "NO_PAUSE=0"
set "PREVIEW_FLAG="

for %%A in (%*) do (
    if /I "%%~A"=="--no-pause" set "NO_PAUSE=1"
    if /I "%%~A"=="--preview" set "PREVIEW_FLAG=-PreviewMode"
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\start_vidora_team.ps1" %PREVIEW_FLAG%
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
    echo.
    echo [ERROR] VIDORA failed to start. Check logs in "%ROOT%logs" for details.
)

if "%NO_PAUSE%"=="0" (
    echo.
    pause
)

endlocal
exit /b %EXIT_CODE%
