# Performance Monitor

A lightweight, local-first hardware monitoring dashboard for Windows. View system activity, temperatures and fan speeds from your PC or another device on the same local network, and run CPU and GPU performance tests on the monitored computer.

**Platform:** Windows 10/11 x64 · **Interface:** HTML, CSS and JavaScript · **Backend:** Node.js and C#

## Quick start

For a new Windows computer, clone or download this repository and double-click [Setup.cmd](Setup.cmd) once. When setup finishes, double-click [Start.cmd](Start.cmd).

1. Approve the Windows permission prompt to enable advanced hardware sensors.
2. Open the address printed in the console, usually [http://127.0.0.1:5189/#overview](http://127.0.0.1:5189/#overview).
3. To connect from a phone or another computer, open the private network address printed in the same console.

To stop the monitor, use the power button in the local web interface or press Ctrl+C in the console. Closing a browser tab leaves the monitor running. The web shutdown control is disabled during an active benchmark.

For a new checkout, follow the [installation instructions](#installation).

## Dashboard

| Section | What you can do |
| --- | --- |
| **Overview** | See CPU and RAM usage, detected graphics adapters, available temperatures and fan speeds, and recent usage charts. |
| **Telemetry** | Explore available sensors grouped by component, including clocks, power, voltages, temperatures and storage readings. |
| **Specs** | Inspect the monitored PC's processor, graphics adapters, memory, storage, display, battery, system software and firmware. See a practical capability assessment and available upgrade guidance. |
| **Tests** | Run a single-threaded CPU benchmark or a hardware-accelerated WebGL graphics benchmark on the monitored PC. |

Each metric includes contextual information and unavailable readings are clearly identified.

The monitoring mode controls the sampling interval for the entire server. Changes made from any connected device are reflected across the dashboard.

| Mode | Interval | Intended use |
| --- | --- | --- |
| Eco | 5 seconds | Occasional checks with fewer updates |
| Normal | 2 seconds | Everyday monitoring |
| Real-time | 1 second | More frequent updates while investigating performance |

## How it works

The application has three main responsibilities. The dashboard renders the information, the Node.js server collects and distributes it, and native Windows readers access hardware sensors.

```mermaid
flowchart TD
    Start["Start.cmd"] --> Server["Node.js server<br/>server.cjs"]
    Browser["Browser on PC or phone<br/>index.html"] <-->|HTTP and JSON| Server
    Server --> OS["Operating system<br/>CPU and RAM"]
    Server --> Reader["Reader.exe<br/>LibreHardwareMonitor"]
    Reader --> Sensors["Hardware sensors<br/>CPU, storage, battery and fans"]
    Server --> Watch["GpuWatch.exe<br/>Windows counters and AMD driver"]
    Watch --> GPUs["Detected GPU activity and power states<br/>plus supported AMD temperature"]
    Server -->|When detailed graphics readings are needed| NVIDIA["Graphics reader and optional nvidia-smi"]
    Server --> Tests["Benchmark runner<br/>benchmarks.cjs"]
    Tests --> CPU["CPU worker"]
    Tests --> GPU["Isolated host browser<br/>WebGL benchmark"]
```

All hardware access and benchmark calculations happen on the monitored computer. Browsers request data and send control actions through HTTP. The server keeps a rolling history of approximately one minute for the Overview charts.

### Hardware readings

| Reading | Data source |
| --- | --- |
| CPU and memory usage | Operating system counters through Node.js |
| CPU temperature and most detailed telemetry | LibreHardwareMonitor, with CPU package or core temperature selected when a supported sensor is available |
| CPU and GPU fan speeds | LibreHardwareMonitor and an additional ASUS firmware integration through Windows Management Instrumentation (WMI) |
| Intel, AMD and NVIDIA GPU usage | Windows GPU engine performance counters, grouped by graphics adapter |
| Supported AMD integrated GPU temperature | AMD driver through its ADL interface |
| NVIDIA core usage and temperature | NVIDIA SMI, with LibreHardwareMonitor as a fallback |
| Other GPU temperatures, hotspot and fan sensors | LibreHardwareMonitor when supported by the adapter and driver |

Some readings require administrative access and the signed PawnIO driver. At startup, the server runs without administrator privileges and requests elevation for **Reader.exe** only. The elevated reader sends its readings back over a local Windows named pipe.

The dashboard creates graphics cards for the adapters detected on the monitored Windows PC. It does not require an ASUS computer or a specific CPU/GPU combination. Sensor availability depends on installed drivers, firmware, the Windows graphics driver model and privileges. Unsupported or ambiguous readings are displayed as unavailable. Proprietary fan sensors may require manufacturer-specific support. The ASUS hybrid laptop is the tested physical configuration; Intel-only, AMD-only, NVIDIA-only and multiple-GPU layouts have also been exercised with simulated hardware data.

### GPU power management

GpuWatch discovers present PCI graphics devices and associates Windows DirectX adapter identifiers with GPU engine counters and device power states. These counters do not require starting the detailed graphics reader. Windows may expose only a subset of the information for some adapters.

The detailed LibreHardwareMonitor graphics reader may initialize several adapters together. Automatic detailed sampling therefore requires all detected adapters to report an awake power state. On systems with a dedicated or unidentified GPU, recent dedicated GPU activity and a visible dashboard are also required. On integrated-only systems, detailed sampling can run while a dashboard is visible. If an adapter is asleep or its power state is unknown, the automatic detailed reader remains paused.

Manual reading allows a temporary 60-second shared graphics sampling session and can wake graphics adapters. NVIDIA SMI is used only when NVIDIA hardware is detected and the detailed reader is permitted. A reported D3 power state indicates low power, although Windows does not distinguish D3hot from D3cold through the state used here. On hybrid systems, some integrated GPU temperatures may be unavailable while a dedicated GPU sleeps unless an independent driver reading is supported.

### Performance tests

Both tests execute on the monitored PC even when requested from a phone. Only one benchmark can run at a time.

- **CPU** calculates prime numbers on one worker thread for 10 seconds and reports completed cycles per second.
- **GPU** runs a 1280 × 720 WebGL workload for 10 seconds in a separate, isolated Edge or Chrome process on the PC. The result is completed render passes per second and includes the adapter selected by the browser. Hardware acceleration is required.

The server holds the latest result in memory. The viewing browser stores the results it receives in local storage, so history belongs to that browser. Scores are specific to these workloads and are best compared using consistent conditions.

### Hardware specifications

The server collects hardware specifications once in the background at startup. It uses Windows CIM, physical disk information and cached graphics driver registry values without starting the detailed graphics sensor reader. The inventory is collected without elevation and held in memory for the server session. Opening Specs reads the saved snapshot. Select Refresh specs to collect a new snapshot manually. Concurrent refresh requests share one collection. If a refresh fails, the previous successful snapshot remains available.

Battery capacity may be supplemented with existing sensor readings when available. Some Windows drivers or firmware do not report all details, so missing values are shown as unavailable. Display resolution and refresh rate refer to the monitor's reported preferred mode, and memory entries describe firmware-reported devices, not necessarily replaceable modules.

The capability assessment is qualitative. Upgrade guidance is marked as verified only when a manufacturer reference matches the detected model. Other computers receive general compatibility checks. The [manufacturer documentation for the ASUS UM535QE](https://www.asus.com/ca-en/laptops/for-home/zenbook/zenbook-pro-15-oled-um5500-amd-ryzen-5000-series/techspec/) confirms onboard memory and the internal M.2 storage format.

## Installation

The repository contains source code. Runtime dependencies, generated executables and machine-specific settings are stored locally and ignored by Git. Setup installs the pinned application dependencies inside `runtime/`.

### Requirements

Windows 10 or Windows 11 x64, Windows PowerShell and compatible hardware drivers are required. Windows GPU engine counters require a compatible WDDM graphics driver.

| Dependency | Required | Purpose |
| --- | --- | --- |
| [Node.js 26.15.0](https://nodejs.org/dist/v26.15.0/) | Yes | Runs the local HTTP server and monitoring logic. Kept in the project directory. |
| [LibreHardwareMonitor 0.9.6](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/tag/v0.9.6) | Yes | Provides access to supported hardware sensors. Libraries stay in the project directory. |
| .NET Framework 4.8 or later | Yes | Compiles and runs the native C# hardware readers. |
| [PawnIO](https://pawnio.eu/) | Optional | Enables access to supported advanced sensors, such as CPU temperature on compatible hardware. |
| Microsoft Edge or Google Chrome | Optional | Required only to run the GPU benchmark on the monitored PC. Setup checks for an existing installation. |

Without PawnIO, basic monitoring remains available. Without Edge or Chrome, the dashboard and CPU benchmark remain available, and the GPU benchmark requires a supported browser to be installed separately.

### Automated setup

1. Clone the repository or download and extract its source archive into a writable folder.
2. Double-click `Setup.cmd`. An internet connection is required to download missing dependencies.
3. If prompted, approve the Windows permission dialogs for missing system components and choose the signed official edition in the PawnIO installer.
4. When setup finishes, run `Start.cmd`. If Windows requests a restart after installing a system component, restart first and run Setup again if necessary.

Setup downloads the pinned Node.js and LibreHardwareMonitor releases from their official sources, verifies their SHA-256 checksums, extracts only the required files, and compiles the hardware readers. It automatically detects existing installations of .NET Framework 4.8 or later, PawnIO, and Edge or Chrome. Missing .NET Framework is installed through Microsoft's signed installer. PawnIO is obtained from its [official release](https://github.com/namazso/PawnIO.Setup/releases/tag/2.2.0) and installed through its own setup program. Setup checks for an existing Edge or Chrome installation and reports whether the optional GPU benchmark is available.

The Node.js runtime and hardware libraries remain local to the project. .NET Framework and PawnIO are managed by Windows. Existing system dependencies are reused.

You can run setup again after updating the source or if a dependency is missing. Stop Performance Monitor and wait for its readers to exit before rerunning setup. To skip optional system installations and use already installed system dependencies, run:

```powershell
.\Setup.cmd -SkipSystemDependencies
```

### Manual setup

1. Create the local `runtime/` and `runtime/hardware/` directories. Place Node's `node.exe` and its license in `runtime/`.
2. Extract the LibreHardwareMonitor release archive into a temporary directory. Copy the following libraries into `runtime/hardware/`, then download the matching [license](https://raw.githubusercontent.com/LibreHardwareMonitor/LibreHardwareMonitor/v0.9.6/LICENSE) (save as `LICENSE.txt`) and [third-party notices](https://raw.githubusercontent.com/LibreHardwareMonitor/LibreHardwareMonitor/v0.9.6/THIRD-PARTY-NOTICES.txt) from the source release.

   | Required files | |
   | --- | --- |
   | `LibreHardwareMonitorLib.dll` | `BlackSharp.Core.dll` |
   | `DiskInfoToolkit.dll` | `HidSharp.dll` |
   | `RAMSPDToolkit-NDD.dll` | `System.Buffers.dll` |
   | `System.Memory.dll` | `System.Numerics.Vectors.dll` |
   | `System.Runtime.CompilerServices.Unsafe.dll` | |

   The standalone LibreHardwareMonitor application, translations, debugging symbols and GUI libraries are optional and can remain outside the project.

3. With Performance Monitor stopped, open PowerShell in the project directory and run the build script.

   ```powershell
   .\scripts\build.ps1
   ```

   The script compiles `runtime/hardware/Reader.exe` and `runtime/hardware/GpuWatch.exe` from the C# source files.

4. Install PawnIO from its official source if advanced sensors require it.
5. Double-click `Start.cmd` to launch the server and hardware readers.

If the administrator permission prompt is declined, basic monitoring remains available. Run [StartSensors.cmd](scripts/StartSensors.cmd) to retry advanced readings while the server is running.

## Local network access

The server listens on port **5189**. It prints a loopback address for the host PC and available private IPv4 addresses for devices on the same subnet.

| Action | Host PC | Same-subnet device |
| --- | --- | --- |
| View live metrics and telemetry | ✓ | ✓ |
| View hardware specifications | ✓ | ✓ |
| Change monitoring mode | ✓ | ✓ |
| Start or stop manual graphics readings | ✓ | ✓ |
| Run performance tests | ✓ | ✓ |
| Shut down the monitor from the dashboard | ✓ | — |

The server validates the host address and the source subnet for network access. Control requests must originate from the dashboard's own address. Windows Firewall settings may affect accessibility. Use network access on a trusted local network. The application currently has no user authentication or HTTPS and is intended for local use.

## Project structure

```text
performance-monitor-web/
├── src/
│   ├── web/          Dashboard and graphics benchmark scene
│   ├── server/       HTTP server, network rules and benchmark logic
│   └── hardware/     Windows sensor reader source code
├── scripts/          Build and advanced sensor startup scripts
├── runtime/          Local dependencies (excluded from Git)
│   └── hardware/     Hardware DLLs, compiled readers and settings
├── Start.cmd         Main application launcher
├── Setup.cmd         One-time dependency setup
├── README.md         Project documentation
└── AGENTS.md         Development and collaboration instructions
```

The `src/` directory contains the code we maintain. The `runtime/` directory contains the tools and compiled components needed to run it. This keeps the repository focused on reusable source code and separates it from generated files and third-party binaries.

## Source code guide

| File | Responsibility |
| --- | --- |
| [index.html](src/web/index.html) | Dashboard layout, visual styling, live updates, graphs, controls and browser-local test history. |
| [server.cjs](src/server/server.cjs) | HTTP server, operating system sampling, sensor collection, GPU polling and application lifecycle. |
| [hardware.cjs](src/server/hardware.cjs) | Adapter classification, CPU sensor selection, graphics metric association and power-aware sampling rules. |
| [lan.cjs](src/server/lan.cjs) | Private network address discovery and HTTP access rules. |
| [benchmarks.cjs](src/server/benchmarks.cjs) | Starts, coordinates and stops the host-side CPU and GPU tests. |
| [specs.cjs](src/server/specs.cjs) | Caches hardware inventory from Windows and builds capability and upgrade guidance. |
| [specs.js](src/web/specs.js) | Renders specifications, capability assessment and upgrade information in the dashboard. |
| [specs.ps1](src/hardware/specs.ps1) | Reads static Windows hardware and system information without starting GPU sensor polling. |
| [gpu-test.html](src/web/gpu-test.html) | WebGL scene used by the GPU benchmark. |
| [Reader.cs](src/hardware/Reader.cs) | LibreHardwareMonitor and ASUS fan sensor reader. Compiles to Reader.exe. |
| [GpuWatch.cs](src/hardware/GpuWatch.cs) | PCI graphics adapter discovery, Windows engine counters and power states. Compiles to GpuWatch.exe. |
| [Amd.cs](src/hardware/Amd.cs) | Independent supported AMD integrated GPU temperature reading, integrated into GpuWatch.exe. |
| [Cadence.cs](src/hardware/Cadence.cs) | Shared sampling interval used by both native readers. |
| [build.ps1](scripts/build.ps1) | Compiles the native readers. |
| [setup.ps1](scripts/setup.ps1) | Downloads and verifies application dependencies, builds the readers, and checks optional system prerequisites. |
| [Setup.cmd](Setup.cmd) | Runs automated installation on a Windows computer. |
| [Start.cmd](Start.cmd) | Launches the complete monitor. |
| [StartSensors.cmd](scripts/StartSensors.cmd) | Retries the elevated sensor reader. |

The local `runtime/` directory contains the Node.js executable. Its `hardware/` subdirectory contains LibreHardwareMonitor's required libraries, the compiled readers and `interval.txt`, which stores the selected monitoring interval.

## Project status

Performance Monitor is under active local development. The Git repository tracks application source and documentation, while compiled components and runtime dependencies stay on the host computer.
