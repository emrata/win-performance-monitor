Performance Monitor for Windows x64

Restoring a fresh Git checkout
The runtime and generated binaries are local dependencies. Skip these steps if the project is already configured.
1. Copy node.exe from Node.js 26.15.0 for Windows x64 into runtime/ using https://nodejs.org/dist/v26.15.0/.
2. Extract LibreHardwareMonitor.zip from https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/tag/v0.9.6 into vendor/ so vendor/LibreHardwareMonitorLib.dll exists.
3. Run .\build.ps1 in PowerShell from the project directory. Verify that vendor/Reader.exe and vendor/GpuWatch.exe were built.
4. For advanced sensors, check whether the signed PawnIO driver is installed. See https://pawnio.eu/.

Running locally
1. Run Start.cmd from the project directory without administrator privileges.
2. Open http://127.0.0.1:5189 in your browser.
3. For CPU temperature and ASUS fan speeds, run StartSensors.cmd and approve Reader.exe. Repeat after restarting the server. Keep the web server unprivileged.
4. Click the power icon next to the mode selector and confirm Stop monitor, or press Ctrl+C in the server console. Closing a browser tab alone leaves the server running. The power button is disabled during a test in that tab.

Overview shows system usage, both graphics adapters, temperatures and fan speeds. Telemetry groups readings by device. The Tests tab stores benchmark history in this browser.
The Live selector sets the sampling interval for the entire local server. Eco samples every 5 seconds, Normal every 2 seconds and Real-time every second. The server saves this choice in vendor/interval.txt.
AMD usage is the busiest Windows GPU engine. AMD temperature comes from the driver. NVIDIA monitoring follows activity reported by Windows while the dashboard is visible. Manual readings can wake the dedicated GPU. D3 indicates low power and does not distinguish D3hot from D3cold.
The local runtime includes Node.js and LibreHardwareMonitor. Windows PowerShell, .NET Framework 4.8 and compatible device drivers are required. Some sensors require the signed PawnIO driver. Run build.ps1 with the readers stopped to rebuild them.

Project conventions
Use English for all project file names, code, comments, documentation and interface text. Communicate with the project owner in Spanish.

Future improvements
Evaluate ASUS fan control with manufacturer thermal protections preserved. The current reader only reports fan speeds.
Cross-platform support — Start with automatic hardware and sensor detection across Windows PCs, then add Linux and macOS adapters while keeping a shared interface and API.
Specs tab — Show the computer model, CPU, GPUs, RAM, storage, display, battery, OS and BIOS. Explain in plain language what the machine can handle, likely bottlenecks and verified upgrade options.
