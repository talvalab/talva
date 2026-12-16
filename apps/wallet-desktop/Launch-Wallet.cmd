@echo off
setlocal
set "PWSH=%ProgramFiles%\PowerShell\7\pwsh.exe"
if not exist "%PWSH%" (
  echo Install PowerShell 7 x64 from Microsoft before opening Talva Wallet.
  pause
  exit /b 1
)
set "NODE_OPTIONS="
set "NODE_PATH="
set "OPENSSL_CONF="
set "OPENSSL_MODULES="
set "OPENSSL_CONF_INCLUDE="
"%PWSH%" -NoLogo -NoProfile -STA -File "%~dp0desktop.ps1"
if errorlevel 1 pause
