$ErrorActionPreference='SilentlyContinue'
while ($true) {
 $cpu=$null
 foreach ($provider in 'LibreHardwareMonitor','OpenHardwareMonitor') {
  $sensors=Get-CimInstance -Namespace "root/$provider" -ClassName Sensor -Filter "SensorType='Temperature'" | Where-Object { $_.Identifier -match 'cpu' -and $_.Value -gt 0 }
  $cpu=($sensors | Where-Object Name -Match 'Package|Tctl|Tdie' | Select-Object -First 1).Value
  if (!$cpu) { $cpu=($sensors | Measure-Object Value -Maximum).Maximum }
  if ($cpu) {break}
 }
 $zone=(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation | Where-Object Name -Match 'THRM$' | Select-Object -First 1).Temperature
 if ($zone) {$zone=[math]::Round($zone-273.15,1)}
 @{cpuTemp=$cpu;zone=$zone} | ConvertTo-Json -Compress
 Start-Sleep 3
}
