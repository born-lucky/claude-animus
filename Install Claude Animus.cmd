@echo off
rem Claude Animus: double-click to install for this Windows user (no admin needed).
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -NoAiri %*
echo.
pause
