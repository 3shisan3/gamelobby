@echo off
setlocal
title GameLobby Server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js first.
  pause
  exit /b 1
)
echo.
echo ==================================================
echo   GameLobby  --  http://127.0.0.1:8787
echo   Close this window to stop the server.
echo   Server logs below are in Chinese.
echo ==================================================
echo.
node server.js
echo.
echo Server exited. Press any key to close this window...
pause
