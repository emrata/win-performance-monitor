& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /r:System.Management.dll /out:vendor\Reader.exe /r:vendor\LibreHardwareMonitorLib.dll /r:System.Web.Extensions.dll Reader.cs

& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /r:System.Management.dll /out:vendor\GpuWatch.exe GpuWatch.cs Cadence.cs Amd.cs

