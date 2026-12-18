@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "Start-Process -FilePath '.\vendor\Reader.exe' -ArgumentList '--elevated' -Verb RunAs -WindowStyle Hidden"
