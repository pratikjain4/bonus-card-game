@echo off
title Bonus Card Game Scorekeeper
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed on this computer.
  echo  Please download and install the LTS version from:
  echo    https://nodejs.org/
  echo.
  echo  After installing Node.js, double-click this file again!
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo.
  echo  First-time setup: installing dependencies...
  echo  (This only happens once and takes ~15 seconds.)
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo  Setup failed. Make sure you have an internet connection and try again.
    pause
    exit /b 1
  )
)

echo.
echo  Starting Bonus Card Game at http://localhost:4800/
echo  Keep this window open while playing. Press Ctrl+C or close it when done.
echo.
start "" http://localhost:4800/
call npm run dev -- --port 4800
pause
