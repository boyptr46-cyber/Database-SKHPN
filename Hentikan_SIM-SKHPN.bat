@echo off
title Hentikan SIM-SKHPN
set FOUND=0
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000 " ^| findstr LISTENING') do (
    taskkill /F /PID %%a >nul 2>nul
    set FOUND=1
)

if "%FOUND%"=="1" (
    echo [OK] Server SIM-SKHPN di port 3000 berhasil dihentikan.
) else (
    echo [INFO] Server SIM-SKHPN sedang tidak berjalan.
)
timeout /t 2 /nobreak >nul
