@echo off
setlocal
set "FOUND=0"

for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R /C:":3000 .*LISTENING"') do (
  set "FOUND=1"
  echo Stopping Echoes Beneath server process PID %%a on port 3000...
  taskkill /F /PID %%a >nul 2>nul
)

if "%FOUND%"=="0" (
  echo No Echoes Beneath server process is currently listening on port 3000.
) else (
  echo [OK] Echoes Beneath server stopped.
)
exit /b 0
