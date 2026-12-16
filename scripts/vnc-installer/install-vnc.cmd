@echo off
title Remote Workspace - TightVNC automatic install
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-tightvnc.ps1" %*
echo.
echo Installation finished or stopped with an error above.
echo Press any key to close this window.
pause >nul
