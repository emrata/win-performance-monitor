@echo off
cd /d "%~dp0"
runtime\node.exe server.cjs --start-sensors
if errorlevel 1 pause
