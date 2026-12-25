@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is required. Install Node.js 20+ from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing AuraTV Studio dependencies...
  call npm install --no-audit --no-fund
  if %errorlevel% neq 0 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

set AURATV_OPEN_WEB=1
echo Starting AuraTV Bridge on 127.0.0.1:4177 and opening Web Platform...
call npm run studio
pause
