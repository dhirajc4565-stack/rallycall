@echo off
cd /d "%~dp0"
start "" cmd /c "timeout /t 1 /nobreak >nul & start "" http://localhost:8080"

where npx >nul 2>nul
if %ERRORLEVEL%==0 (
  npx serve . -p 8080
  goto :eof
)

where python >nul 2>nul
if %ERRORLEVEL%==0 (
  python -m http.server 8080
  goto :eof
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 8080
