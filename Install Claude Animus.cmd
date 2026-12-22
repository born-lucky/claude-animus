@echo off
rem Claude Animus: double-click to install for this Windows user (no admin needed).
cd /d "%~dp0"
if not exist "%~dp0install.ps1" (
  echo Please unzip first: right-click the zip, choose Extract All, then double-click Install Claude Animus.cmd in the new folder.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
echo.
pause
