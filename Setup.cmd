@echo off
cd /d "%~dp0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1" %*
set "setupResult=%errorlevel%"
if not "%setupResult%"=="0" echo Setup did not finish. Check the message above and run Setup.cmd again.
pause
exit /b %setupResult%
