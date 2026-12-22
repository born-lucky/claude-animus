@echo off
rem Runs every automatic check on the newest build, out of sight, and opens the report at the end.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" -Mode auto -OpenReport
pause
