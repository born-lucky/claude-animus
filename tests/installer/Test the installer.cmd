@echo off
rem Opens a clean, throwaway Windows with the newest Claude Animus download in it. Close its window to reset.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" -Mode try
if errorlevel 1 pause
