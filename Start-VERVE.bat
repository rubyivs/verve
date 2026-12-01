@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js 24 LTS from https://nodejs.org/ and reopen this file.
  pause
  exit /b 1
)
node -e "require('node:sqlite')" >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 LTS to use built-in SQLite.
  pause
  exit /b 1
)
echo.
echo VERVE - The art of discovery
echo Open http://127.0.0.1:4173 in your browser.
echo Keep this window open while using VERVE. Press Ctrl+C to stop.
echo.
node server/index.js
pause
