@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch-platform.ps1" -Country "%~1"
exit /b %errorlevel%
