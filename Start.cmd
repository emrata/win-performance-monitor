@echo off
cd /d "%~dp0"
echo Performance Monitor - http://127.0.0.1:5189
echo Press Ctrl+C to stop the server.
runtime\node.exe server.cjs
if errorlevel 1 pause

