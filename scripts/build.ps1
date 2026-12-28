$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $compiler = "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    $hardware = 'runtime\hardware'
    $source = 'src\hardware'

    & $compiler /nologo /r:System.Management.dll "/r:$hardware\LibreHardwareMonitorLib.dll" /r:System.Web.Extensions.dll "/out:$hardware\Reader.exe" "$source\Reader.cs" "$source\Cadence.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Reader.exe compilation failed.' }

    & $compiler /nologo /r:System.Management.dll /r:System.Web.Extensions.dll "/out:$hardware\GpuWatch.exe" "$source\GpuWatch.cs" "$source\Cadence.cs" "$source\Amd.cs"
    if ($LASTEXITCODE -ne 0) { throw 'GpuWatch.exe compilation failed.' }
}
finally {
    Pop-Location
}
