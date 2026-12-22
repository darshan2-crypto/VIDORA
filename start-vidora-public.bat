@echo off
title VIDORA Public HTTPS Tunnel (Cloudflare)
setlocal
set "ROOT=%~dp0"
set "REQ_AUTH="

for %%A in (%*) do (
    if /I "%%~A"=="--require-auth" set "REQ_AUTH=-RequireAuth"
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\start_cloudflare_tunnel.ps1" %REQ_AUTH%
if not "%ERRORLEVEL%"=="0" (
    echo.
    echo [ERROR] Public tunnel exited with error code %ERRORLEVEL%.
    pause
)
endlocal
