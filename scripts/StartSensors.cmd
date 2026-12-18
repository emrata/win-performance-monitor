@echo off
cd /d "%~dp0.."
powershell -NoProfile -Command "Start-Process -FilePath '.\runtime\hardware\Reader.exe' -WorkingDirectory (Join-Path (Get-Location) 'runtime\hardware') -ArgumentList '--elevated' -Verb RunAs -WindowStyle Hidden"
