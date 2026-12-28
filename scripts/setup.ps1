param([switch]$SkipSystemDependencies)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# Prefer the built-in Windows PowerShell modules, even when called from PowerShell 7.
$env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$runtime = Join-Path $project 'runtime'
$hardware = Join-Path $runtime 'hardware'
$nodeVersion = '26.15.0'
$lhmVersion = '0.9.6'
$pawnVersion = '2.2.0'
$hardwareFiles = @(
    'LibreHardwareMonitorLib.dll', 'BlackSharp.Core.dll', 'DiskInfoToolkit.dll',
    'HidSharp.dll', 'RAMSPDToolkit-NDD.dll', 'System.Buffers.dll',
    'System.Memory.dll', 'System.Numerics.Vectors.dll',
    'System.Runtime.CompilerServices.Unsafe.dll'
)

function Confirm-Checksum($file, $expected) {
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
        throw "SHA-256 verification failed for $(Split-Path $file -Leaf)."
    }
}

function Receive-Dependency($url, $destination, $checksum = $null) {
    Write-Host "Downloading $(Split-Path $destination -Leaf)..."
    Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $destination -TimeoutSec 300
    if ($checksum) { Confirm-Checksum $destination $checksum }
}

function Confirm-MicrosoftSignature($file) {
    $signature = Get-AuthenticodeSignature -FilePath $file
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
        throw "Microsoft signature verification failed for $(Split-Path $file -Leaf)."
    }
}

function Expand-RequiredFiles($archive, $entries, $destination) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        foreach ($entryName in $entries) {
            $entry = $zip.GetEntry($entryName)
            if (!$entry) { throw "Required file missing from archive: $entryName" }
            $target = Join-Path $destination ([IO.Path]::GetFileName($entryName))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
        }
    } finally { $zip.Dispose() }
}

function Test-Framework {
    $release = Get-ItemPropertyValue -Path 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -Name Release -ErrorAction SilentlyContinue
    return ($release -ge 528040)
}

function Install-Framework($temporary) {
    if (Test-Framework) {
        Write-Host '.NET Framework 4.8 or later is available.'
        return
    }
    if ($SkipSystemDependencies) { throw '.NET Framework 4.8 or later is required. Run Setup.cmd without -SkipSystemDependencies.' }
    $installer = Join-Path $temporary 'dotnet-framework48.exe'
    Receive-Dependency 'https://go.microsoft.com/fwlink/?linkid=2088631' $installer
    Confirm-MicrosoftSignature $installer
    Write-Host 'Installing Microsoft .NET Framework 4.8. Approve the Windows permission prompt.'
    $process = Start-Process -FilePath $installer -ArgumentList '/passive','/norestart' -Verb RunAs -Wait -PassThru
    if ($process.ExitCode -in 3010,1641) { throw 'Windows requires a restart. Restart the computer and run Setup.cmd again.' }
    if ($process.ExitCode -ne 0 -or !(Test-Framework)) { throw ".NET Framework installation failed (exit code $($process.ExitCode))." }
}

function Install-Node($temporary) {
    $node = Join-Path $runtime 'node.exe'
    $license = Join-Path $runtime 'LICENSE.txt'
    if ((Test-Path -LiteralPath $node) -and (Test-Path -LiteralPath $license)) {
        try {
            $version = & $node --version 2>$null
            if ($LASTEXITCODE -eq 0 -and $version -eq "v$nodeVersion") {
                Write-Host "Node.js $nodeVersion is already available."
                return
            }
        } catch {}
    }
    $archive = Join-Path $temporary 'node.zip'
    $folder = "node-v$nodeVersion-win-x64"
    Receive-Dependency "https://nodejs.org/dist/v$nodeVersion/$folder.zip" $archive '879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53'
    Expand-RequiredFiles $archive @("$folder/node.exe", "$folder/LICENSE") $temporary
    Copy-Item -LiteralPath (Join-Path $temporary 'node.exe') -Destination $node -Force
    Copy-Item -LiteralPath (Join-Path $temporary 'LICENSE') -Destination $license -Force
    $version = & $node --version
    if ($LASTEXITCODE -ne 0 -or $version -ne "v$nodeVersion") { throw 'Node.js could not start.' }
    Write-Host "Node.js $nodeVersion installed locally."
}

function Install-HardwareLibraries($temporary) {
    $missing = @($hardwareFiles | Where-Object { !(Test-Path -LiteralPath (Join-Path $hardware $_)) })
    $library = Join-Path $hardware 'LibreHardwareMonitorLib.dll'
    $version = $null
    if (Test-Path -LiteralPath $library) {
        try { $version = [Reflection.AssemblyName]::GetAssemblyName($library).Version.ToString() } catch {}
    }
    if (!$missing.Count -and $version -eq "$lhmVersion.0") {
        Write-Host "LibreHardwareMonitor $lhmVersion is already available."
    } else {
        $archive = Join-Path $temporary 'LibreHardwareMonitor.zip'
        Receive-Dependency "https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/download/v$lhmVersion/LibreHardwareMonitor.zip" $archive '086d9f1b5a99e643edc2cfaaac16051685b551e4c5ac0b32a57c58c0e529c001'
        $staging = Join-Path $temporary 'hardware'
        New-Item -ItemType Directory -Path $staging | Out-Null
        Expand-RequiredFiles $archive $hardwareFiles $staging
        foreach ($file in $hardwareFiles) {
            Copy-Item -LiteralPath (Join-Path $staging $file) -Destination (Join-Path $hardware $file) -Force
        }
        Write-Host "LibreHardwareMonitor $lhmVersion libraries installed locally."
    }

    # The binary release excludes the license texts. Preserve the matching source-release copies.
    $documents = @(
        @{ Source = 'LICENSE'; Destination = 'LICENSE.txt'; Hash = '1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5' },
        @{ Source = 'THIRD-PARTY-NOTICES.txt'; Destination = 'THIRD-PARTY-NOTICES.txt'; Hash = 'a60d5ee62f4d700caff38566f42874d554b8b530437c72804fb28b958cfbda9b' }
    )
    foreach ($document in $documents) {
        $target = Join-Path $hardware $document.Destination
        if ((Test-Path -LiteralPath $target) -and (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $document.Hash) { continue }
        $download = Join-Path $temporary $document.Destination
        Receive-Dependency "https://raw.githubusercontent.com/LibreHardwareMonitor/LibreHardwareMonitor/v$lhmVersion/$($document.Source)" $download $document.Hash
        Copy-Item -LiteralPath $download -Destination $target -Force
    }
}

function Test-PawnIO {
    $service = Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Services\PawnIO' -ErrorAction SilentlyContinue
    return ($null -ne $service -and [bool]$service.ImagePath)
}

function Install-PawnIO($temporary) {
    if (Test-PawnIO) {
        Write-Host 'PawnIO is already installed.'
        return
    }
    if ($SkipSystemDependencies) {
        Write-Warning 'PawnIO is missing. Advanced sensors may be unavailable.'
        return
    }
    try {
        $installer = Join-Path $temporary 'PawnIO_setup.exe'
        Receive-Dependency "https://github.com/namazso/PawnIO.Setup/releases/download/$pawnVersion/PawnIO_setup.exe" $installer '1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032'
        if ((Get-AuthenticodeSignature -FilePath $installer).Status -ne 'Valid') {
            throw 'PawnIO installer signature verification failed.'
        }
        Write-Host 'Opening the official PawnIO installer. Approve the Windows prompt and select the signed official edition.'
        $process = Start-Process -FilePath $installer -Verb RunAs -Wait -PassThru
        if ($process.ExitCode -in 3010,1641) { Write-Warning 'PawnIO requires a Windows restart.' }
        if (!(Test-PawnIO)) { Write-Warning 'PawnIO was not installed. Basic monitoring is available.' }
        else { Write-Host 'PawnIO is installed.' }
    } catch {
        Write-Warning "PawnIO setup did not finish. Basic monitoring is available. $($_.Exception.Message)"
    }
}

function Test-BenchmarkBrowser {
    foreach ($root in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA)) {
        if (!$root) { continue }
        foreach ($relative in @('Microsoft\Edge\Application\msedge.exe', 'Google\Chrome\Application\chrome.exe')) {
            if (Test-Path -LiteralPath (Join-Path $root $relative) -PathType Leaf) { return $true }
        }
    }
    return $false
}

if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -and $env:PROCESSOR_ARCHITEW6432 -ne 'AMD64') {
    throw 'Performance Monitor setup supports Windows x64.'
}

# Existing readers should be stopped before their binaries are rebuilt.
foreach ($file in @('Reader.exe', 'GpuWatch.exe')) {
    $target = Join-Path $hardware $file
    if (Test-Path -LiteralPath $target) {
        try {
            $stream = [IO.File]::Open($target, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
            $stream.Dispose()
        } catch { throw 'Stop Performance Monitor and wait for its readers to exit before running Setup.cmd.' }
    }
}

New-Item -ItemType Directory -Path $runtime,$hardware -Force | Out-Null
$temporary = Join-Path $runtime ('.setup-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temporary | Out-Null
try {
    Write-Host 'Performance Monitor setup'
    Install-Framework $temporary
    Install-Node $temporary
    Install-HardwareLibraries $temporary
    Write-Host 'Building hardware readers...'
    & (Join-Path $PSScriptRoot 'build.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Hardware reader build failed.' }
    Install-PawnIO $temporary
    if (Test-BenchmarkBrowser) {
        Write-Host 'A supported browser is available for graphics tests.'
    } else {
        Write-Warning 'The optional graphics benchmark requires an existing installation of Edge or Chrome. Monitoring and CPU tests remain available.'
    }
    Write-Host 'Setup complete. Run Start.cmd to launch Performance Monitor.'
} finally {
    # This directory is created exclusively for this setup run.
    $resolved = (Resolve-Path -LiteralPath $temporary).Path
    if ($resolved -eq $temporary -and (Split-Path $resolved -Parent) -eq $runtime) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    } else {
        Write-Warning "Temporary setup files remain at $temporary."
    }
}
