@echo off
setlocal
cd /d "%~dp0"
echo.
echo  ===============================================
echo          ARENA ECOSYSTEM - STARTING SERVER
echo  ===============================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  echo Install Node.js 20 or newer from https://nodejs.org/ and reopen this file.
  echo.
  pause
  exit /b 1
)
if not exist "node_modules\express" (
  echo Installing game dependencies for the first run...
  call npm install
  if errorlevel 1 (
    echo.
    echo Dependency installation failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)
echo.
echo Open http://localhost:3000 on the laptop.
echo Keep this window open while you play.
echo.
call npm start
pause
