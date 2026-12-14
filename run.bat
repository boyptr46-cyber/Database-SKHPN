@echo off
title SIM-SKHPN Klinik Pratama BNNK Ciamis (Auto-Update & Run)
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js belum terpasang di komputer ini!
    echo Silakan download dan install Node.js LTS dari https://nodejs.org
    pause
    exit /b 1
)

echo ========================================================
echo   SIM-SKHPN Klinik Pratama BNNK Ciamis
echo ========================================================

:: 1. Hentikan server lama di port 3000 jika masih aktif
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000 " ^| findstr LISTENING 2^>nul') do (
    echo [INFO] Menghentikan server lama (PID %%a)...
    taskkill /F /PID %%a >nul 2>nul
)

:: 2. Cek update terbaru langsung dari GitHub (Database di folder data\ 100%% AMAN)
echo [INFO] Mengecek update terbaru dari GitHub...
if exist ".git" (
    where git >nul 2>nul
    if %errorlevel% equ 0 (
        git pull origin main
    ) else (
        goto :ps_update
    )
) else (
    :ps_update
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "try { $ErrorActionPreference='Stop'; $tmp=Join-Path $env:TEMP 'skhpn_upd'; if(Test-Path $tmp){Remove-Item $tmp -Recurse -Force}; New-Item -ItemType Directory -Path $tmp | Out-Null; $zip=Join-Path $tmp 'main.zip'; Invoke-WebRequest -Uri 'https://github.com/boyptr46-cyber/Database-SKHPN/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing; Expand-Archive -Path $zip -DestinationPath $tmp -Force; $src=Join-Path $tmp 'Database-SKHPN-main'; Get-ChildItem -Path $src -Force | Where-Object { $_.Name -notin @('data','uploads','node_modules','.git','run.bat') } | ForEach-Object { Copy-Item -Path $_.FullName -Destination (Get-Location) -Recurse -Force }; Remove-Item $tmp -Recurse -Force; Write-Host '[OK] Update terbaru berhasil dipasang (folder data tetap aman).' -ForegroundColor Green } catch { Write-Host '[INFO] Lewati update (offline atau gagal terhubung ke GitHub).' -ForegroundColor Yellow }"
)

:: 3. Install dependensi otomatis jika belum ada atau ada paket baru
node -e "for(const d of Object.keys(require('./package.json').dependencies||{})) require.resolve(d)" >nul 2>nul
if %errorlevel% neq 0 (
    echo [INFO] Menginstall paket yang dibutuhkan, mohon tunggu...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Gagal menginstall paket. Periksa koneksi internet Anda.
        pause
        exit /b 1
    )
)

echo.
echo [OK] Menjalankan SIM-SKHPN di http://localhost:3000 ...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
node src\server.js
pause
