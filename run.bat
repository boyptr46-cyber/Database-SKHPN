@echo off
title SIM-SKHPN Klinik Pratama BNNK Ciamis
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js belum terpasang di komputer ini!
    echo Silakan download dan install Node.js LTS dari https://nodejs.org
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [INFO] Menginstall paket pertama kali, mohon tunggu...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Gagal menginstall paket. Periksa koneksi internet Anda.
        pause
        exit /b 1
    )
)

echo ========================================================
echo   SIM-SKHPN Klinik Pratama BNNK Ciamis
echo   Membuka browser di http://localhost:3000 ...
echo   Biarkan jendela ini terbuka (atau gunakan
echo   Jalankan_SIM-SKHPN.vbs untuk mode tersembunyi).
echo ========================================================
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
node src\server.js
pause
