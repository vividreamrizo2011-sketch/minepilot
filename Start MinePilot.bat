@echo off
setlocal
cd /d "%~dp0"
title MinePilot

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo MinePilot needs Node.js 18 or newer.
  echo Install it from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\mineflayer" (
  echo Installing dependencies for the first run. This can take a few minutes...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo npm install failed. Check the messages above.
    pause
    exit /b 1
  )
)

echo.
echo Starting MinePilot at http://127.0.0.1:3000
echo Close this window or press Ctrl+C to stop every bot.
echo.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:3000'"
node server/index.js
echo.
echo MinePilot stopped.
pause
