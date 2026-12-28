$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function Read-Cim($class, $namespace = 'root/cimv2', $filter = $null) {
    try {
        if ($filter) { Get-CimInstance -Namespace $namespace -ClassName $class -Filter $filter }
        else { Get-CimInstance -Namespace $namespace -ClassName $class }
    } catch {}
}

function Clean-Text($value) {
    if ($null -ne $value) {
        $text = ([string]$value).Trim()
        if ($text -and $text -notin @('Unknown', 'To Be Filled By O.E.M.', 'Default string')) { return $text }
    }
    return $null
}

function Positive-Number($value) {
    if ($null -ne $value -and $value -gt 0) { return $value }
    return $null
}

function Monitor-Text($codes) {
    Clean-Text (-join ($codes | Where-Object { $_ -gt 0 } | ForEach-Object { [char]$_ }))
}

$computer = Read-Cim Win32_ComputerSystem | Select-Object -First 1
$os = Read-Cim Win32_OperatingSystem | Select-Object -First 1
$bios = Read-Cim Win32_BIOS | Select-Object -First 1
$board = Read-Cim Win32_BaseBoard | Select-Object -First 1

$processors = @(Read-Cim Win32_Processor | ForEach-Object {
    @{
        name = Clean-Text $_.Name
        cores = Positive-Number $_.NumberOfCores
        threads = Positive-Number $_.NumberOfLogicalProcessors
        clockMHz = Positive-Number $_.MaxClockSpeed
        l3KiB = Positive-Number $_.L3CacheSize
        socket = Clean-Text $_.SocketDesignation
    }
})
$memory = @(Read-Cim Win32_PhysicalMemory | ForEach-Object {
    @{
        capacity = Positive-Number $_.Capacity
        typeCode = $_.SMBIOSMemoryType
        speed = Positive-Number $_.ConfiguredClockSpeed
        part = Clean-Text $_.PartNumber
        manufacturer = Clean-Text $_.Manufacturer
    }
})

# PnP inventory and cached driver registry values avoid probing a sleeping GPU.
$graphics = @(Read-Cim Win32_PnPEntity 'root/cimv2' "PNPClass='Display' AND Present=TRUE" | ForEach-Object {
    $device = Get-ItemProperty -LiteralPath ('HKLM:\SYSTEM\CurrentControlSet\Enum\' + $_.PNPDeviceID) -ErrorAction SilentlyContinue
    $driver = $null
    if ($device.Driver) {
        $driver = Get-ItemProperty -LiteralPath ('HKLM:\SYSTEM\CurrentControlSet\Control\Class\' + $device.Driver) -ErrorAction SilentlyContinue
    }
    $vendorId = $null
    if ($_.PNPDeviceID -match 'VEN_([0-9A-F]{4})') { $vendorId = [Convert]::ToInt32($Matches[1], 16) }
    @{
        name = Clean-Text $_.Name
        vendor = Clean-Text $_.Manufacturer
        vendorId = $vendorId
        driver = Clean-Text $driver.DriverVersion
        reportedMemory = Positive-Number $driver.'HardwareInformation.qwMemorySize'
    }
})

$storage = @()
try {
    $storage = @(Get-PhysicalDisk | ForEach-Object {
        @{
            name = Clean-Text $_.FriendlyName
            capacity = Positive-Number $_.Size
            media = Clean-Text $_.MediaType
            bus = Clean-Text $_.BusType
        }
    })
} catch {}
if (!$storage.Count) {
    $storage = @(Read-Cim Win32_DiskDrive | ForEach-Object {
        @{ name = Clean-Text $_.Model; capacity = Positive-Number $_.Size; media = $null; bus = Clean-Text $_.InterfaceType }
    })
}

$monitorParameters = @(Read-Cim WmiMonitorBasicDisplayParams 'root/wmi')
$monitorModes = @(Read-Cim WmiMonitorListedSupportedSourceModes 'root/wmi')
$displays = @(Read-Cim WmiMonitorID 'root/wmi' | Where-Object Active | ForEach-Object {
    $monitor = $_
    $size = $monitorParameters | Where-Object InstanceName -eq $monitor.InstanceName | Select-Object -First 1
    $modes = $monitorModes | Where-Object InstanceName -eq $monitor.InstanceName | Select-Object -First 1
    $mode = $null
    if ($modes -and $modes.PreferredMonitorSourceModeIndex -ge 0 -and $modes.PreferredMonitorSourceModeIndex -lt $modes.MonitorSourceModes.Count) {
        $mode = $modes.MonitorSourceModes[$modes.PreferredMonitorSourceModeIndex]
    }
    $diagonal = $null
    if ($size.MaxHorizontalImageSize -gt 0 -and $size.MaxVerticalImageSize -gt 0) {
        $diagonal = [Math]::Round([Math]::Sqrt([Math]::Pow($size.MaxHorizontalImageSize, 2) + [Math]::Pow($size.MaxVerticalImageSize, 2)) / 2.54, 1)
    }
    $refresh = $null
    if ($mode.VerticalRefreshRateNumerator -gt 0 -and $mode.VerticalRefreshRateDenominator -gt 0) {
        $refresh = [Math]::Round($mode.VerticalRefreshRateNumerator / $mode.VerticalRefreshRateDenominator, 2)
    }
    @{
        name = Monitor-Text $monitor.UserFriendlyName
        manufacturer = Monitor-Text $monitor.ManufacturerName
        diagonal = $diagonal
        width = Positive-Number $mode.HorizontalActivePixels
        height = Positive-Number $mode.VerticalActivePixels
        refreshHz = $refresh
    }
})

$batteryDesign = @(Read-Cim BatteryStaticData 'root/wmi')
$batteryFull = @(Read-Cim BatteryFullChargedCapacity 'root/wmi')
$batteries = @(Read-Cim Win32_Battery | ForEach-Object {
    @{
        name = Clean-Text $_.Name
        designMWh = Positive-Number $_.DesignCapacity
    }
})
# Match WMI capacity records only when there is a single installed battery.
if ($batteries.Count -eq 1) {
    if ($batteryDesign.Count -eq 1) { $batteries[0].designMWh = Positive-Number $batteryDesign[0].DesignedCapacity }
    if ($batteryFull.Count -eq 1) { $batteries[0].fullMWh = Positive-Number $batteryFull[0].FullChargedCapacity }
}

$releaseDate = $null
if ($bios.ReleaseDate) { $releaseDate = $bios.ReleaseDate.ToString('yyyy-MM-dd') }
$installed = 0L
foreach ($entry in $memory) { $installed += $entry.capacity }
@{
    system = @{
        manufacturer = Clean-Text $computer.Manufacturer
        model = Clean-Text $computer.Model
        family = Clean-Text $computer.SystemFamily
        os = Clean-Text $os.Caption
        architecture = Clean-Text $os.OSArchitecture
        build = Clean-Text $os.BuildNumber
        board = Clean-Text $board.Product
        bios = Clean-Text $bios.SMBIOSBIOSVersion
        biosDate = $releaseDate
    }
    processors = $processors
    memory = @{
        installed = Positive-Number $installed
        usable = Positive-Number $computer.TotalPhysicalMemory
        devices = $memory
    }
    graphics = $graphics
    storage = $storage
    displays = $displays
    batteries = $batteries
} | ConvertTo-Json -Depth 7 -Compress
