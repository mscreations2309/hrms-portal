@echo off
REM Start the HRMS portal on this Windows PC (for hosting on your office network).
REM Data is stored in %DATA_DIR% (default: C:\HRMS-Data). Keep it OUTSIDE OneDrive/Dropbox folders.
cd /d "%~dp0"
if "%DATA_DIR%"=="" set DATA_DIR=C:\HRMS-Data
if "%PORT%"=="" set PORT=3000
set NODE_ENV=production
set SECURE_COOKIES=false
set TRUST_PROXY=false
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
echo.
node server\index.js
goto :eof
:error
echo Something went wrong. See the messages above.
pause
