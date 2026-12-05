@echo off
REM Start the HRMS portal on this Windows PC (for hosting on your office network).
REM Data is stored in %DATA_DIR% (default: C:\HRMS-Data). Keep it OUTSIDE OneDrive/Dropbox folders.
cd /d "%~dp0"
if "%DATA_DIR%"=="" set DATA_DIR=C:\HRMS-Data
if "%PORT%"=="" set PORT=3000
set NODE_ENV=production
set SECURE_COOKIES=false
set TRUST_PROXY=false
title HRMS Portal - keep this window open
where node >nul 2>nul || (
  echo Node.js is not installed. Download it from https://nodejs.org ^(LTS^), install, then run this file again.
  goto :error
)
netstat -ano | findstr /R /C:":%PORT% .*LISTENING" >nul && (
  echo HRMS already seems to be running on port %PORT%. Opening the browser...
  start "" http://localhost:%PORT%
  ping -n 4 127.0.0.1 >nul
  goto :eof
)
if not exist node_modules (
  echo Installing dependencies...
  call npm ci --include=dev || goto :error
)
if not exist dist\index.html (
  echo Building the web app...
  call npm run build || goto :error
)
echo.
echo HRMS is starting on http://localhost:%PORT%
echo Other computers on your network can use http://%COMPUTERNAME%:%PORT%
echo Data folder: %DATA_DIR%
echo Close this window to stop the portal.
echo.
start "" /b cmd /c "ping -n 4 127.0.0.1 >nul && start "" http://localhost:%PORT%"
node server\index.js
echo.
echo The HRMS server stopped.
:error
echo Something went wrong. See the messages above.
pause
