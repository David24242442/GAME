@echo off
setlocal
pushd "%~dp0..\.."
set "APP_DIR=%CD%"
set "START_BAT=%APP_DIR%\deploy\xampp\start-background.bat"

net session >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Please right-click this file and select "Run as administrator".
  popd
  exit /b 1
)

schtasks /Create /TN "EchoesBeneathServer" /TR "\"%START_BAT%\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F
if errorlevel 1 (
  echo [ERROR] Failed to register Windows boot auto-start task.
  popd
  exit /b 1
)

echo [OK] Scheduled task "EchoesBeneathServer" installed.
echo Running start-background.bat now...
call "%START_BAT%"
popd
exit /b 0
