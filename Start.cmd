@echo off
cd /d "%~dp0"
if not exist "runtime\node.exe" (
    echo Node.js runtime is missing. Follow the installation instructions in README.md.
    pause
    exit /b 1
)
if not exist "runtime\hardware\LibreHardwareMonitorLib.dll" (
    echo Hardware monitoring libraries are missing. Follow the installation instructions in README.md.
    pause
    exit /b 1
)
if not exist "runtime\hardware\Reader.exe" (
    echo Reader.exe is missing. Run scripts\build.ps1 from PowerShell.
    pause
    exit /b 1
)
if not exist "runtime\hardware\GpuWatch.exe" (
    echo GpuWatch.exe is missing. Run scripts\build.ps1 from PowerShell.
    pause
    exit /b 1
)
runtime\node.exe src\server\server.cjs --start-sensors
if errorlevel 1 pause
