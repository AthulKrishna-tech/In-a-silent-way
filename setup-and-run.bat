@echo off
echo ============================================
echo   In a Silent Way — Setup and Dev Server
echo ============================================
echo.

cd /d "%~dp0"

echo [1/2] Installing packages (this takes ~30 seconds)...
call npm install
if %errorlevel% neq 0 (
  echo ERROR: npm install failed. Make sure Node.js is installed.
  pause
  exit /b 1
)

echo.
echo [2/2] Starting dev server...
echo    Open your browser at: http://localhost:5173
echo.
call npm run dev
pause
