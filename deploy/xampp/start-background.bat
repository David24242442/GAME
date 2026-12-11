@echo off
setlocal
pushd "%~dp0..\.."
set "APP_DIR=%CD%"

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
  ) else (
    echo [ERROR] Node.js was not found on this machine.
    echo Copy the Node.js v22 or v24 .msi installer from your local PC and install it first.
    popd
    exit /b 1
  )
)

netstat -ano | findstr /R /C:":3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo Echoes Beneath is already running in the background on 127.0.0.1:3000.
  popd
  exit /b 0
)

if not exist "%APP_DIR%\data" mkdir "%APP_DIR%\data"

echo Starting Echoes Beneath background server from %APP_DIR% ...
powershell -NoProfile -Command "Start-Process -FilePath $env:NODE_EXE -ArgumentList '--no-warnings','server.js' -WorkingDirectory $env:APP_DIR -WindowStyle Hidden -RedirectStandardOutput (Join-Path $env:APP_DIR 'data\server.log') -RedirectStandardError (Join-Path $env:APP_DIR 'data\server.err.log')"

timeout /t 2 /nobreak >nul
netstat -ano | findstr /R /C:":3000 .*LISTENING" >nul
if errorlevel 1 (
  echo [WARN] Server did not bind to port 3000 within 2s. Check %APP_DIR%\data\server.log and server.err.log
  popd
  exit /b 1
)

echo [OK] Echoes Beneath is running silently on 127.0.0.1:3000 (Log: %APP_DIR%\data\server.log).
popd
exit /b 0
