@echo off
cd /d "%~dp0"
runtime\node.exe src\server\server.cjs --start-sensors
if errorlevel 1 pause
