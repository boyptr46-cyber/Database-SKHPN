@echo off
rem Jalan tersembunyi: relaunch diri sendiri tanpa jendela CMD (window style 0),
rem lalu jendela awal langsung menutup. Browser tetap terbuka ke localhost:8884.
if not "%~1"=="hidden" (
  mshta vbscript:CreateObject("WScript.Shell").Run("""%~f0"" hidden",0,False)(window.close)
  exit /b
)
title SIM-SKHPN Klinik Pratama BNNK Ciamis
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto no_node

echo ========================================================
echo   SIM-SKHPN Klinik Pratama BNNK Ciamis
echo ========================================================

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8884 " ^| findstr LISTENING 2^>nul') do (
    echo [INFO] Menghentikan server lama - PID %%a...
    taskkill /F /PID %%a >nul 2>nul
)

echo [INFO] Mengecek update terbaru dari GitHub...
if not exist ".git" goto ps_update
where git >nul 2>nul
if errorlevel 1 goto ps_update
git pull origin main
goto check_deps

:ps_update
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $ErrorActionPreference='Stop'; $tmp=Join-Path $env:TEMP 'skhpn_upd'; if(Test-Path $tmp){Remove-Item $tmp -Recurse -Force}; New-Item -ItemType Directory -Path $tmp | Out-Null; $zip=Join-Path $tmp 'main.zip'; Invoke-WebRequest -Uri 'https://github.com/boyptr46-cyber/Database-SKHPN/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing; Expand-Archive -Path $zip -DestinationPath $tmp -Force; $src=Join-Path $tmp 'Database-SKHPN-main'; Get-ChildItem -Path $src -Force | Where-Object { $_.Name -notin @('data','uploads','Arsip_SKHPN','node_modules','.git','run.bat') } | ForEach-Object { Copy-Item -Path $_.FullName -Destination (Get-Location) -Recurse -Force }; Remove-Item $tmp -Recurse -Force; Write-Host '[OK] Update terbaru berhasil dipasang (folder data & Arsip_SKHPN aman).' -ForegroundColor Green } catch { Write-Host '[INFO] Lewati update (offline/gagal konek).' -ForegroundColor Yellow }"

:check_deps
node -e "for(const d of Object.keys(require('./package.json').dependencies||{})) require.resolve(d)" >nul 2>nul
if errorlevel 1 goto install_deps
goto start_app

:install_deps
echo [INFO] Menginstall paket yang dibutuhkan, mohon tunggu...
call npm install
if errorlevel 1 goto install_err
goto start_app

:start_app
echo.
echo [OK] Menjalankan SIM-SKHPN di http://localhost:8884 ...
rem Server jalan tersembunyi (hidden) seperti aplikasi lain; jendela ini
rem hanya untuk update, lalu menutup sendiri. Server tetap jalan.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath 'node' -ArgumentList 'src\server.js' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden"
timeout /t 2 /nobreak >nul
start http://localhost:8884
echo [OK] SIM-SKHPN berjalan di latar belakang. Jendela ini menutup sendiri...
timeout /t 2 /nobreak >nul
exit /b 0

:no_node
echo [ERROR] Node.js belum terpasang di komputer ini!
echo Silakan download dan install Node.js LTS dari https://nodejs.org
exit /b 1

:install_err
echo [ERROR] Gagal menginstall paket. Periksa koneksi internet Anda.
exit /b 1
