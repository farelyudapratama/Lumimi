# Sampel I/O logis Windows untuk Lumimi dan proses turunannya.
# Penghitung ini termasuk pipa dan jaringan. Gunakan ETW untuk tulis disk.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][int]$RootPid,
  [ValidateSet("idle","pet","chat","stream","assistant")][string]$Scenario="idle",
  [ValidateRange(1,86400)][int]$Seconds=3600,
  [ValidateRange(1,60)][int]$Interval=10
)
$ErrorActionPreference="Stop"
# Angka sistem mencakup semua proses di komputer, jangan diatribusikan ke Lumimi.
function Get-LumimiHostDiskCounter {
  try {
    $counter=Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" -ErrorAction Stop
    if ($null -ne $counter.DiskWriteBytesPersec) {return [decimal]$counter.DiskWriteBytesPersec}
  } catch {return $null}
}
$systemStart=Get-LumimiHostDiskCounter
$marks=@()
$clock=[Diagnostics.Stopwatch]::StartNew()
$first=Get-Date
$known=@{}
$gone=0
$last=@{}
$count=0
$startId=$null
$complete=$false
do {
  if ($count -gt 0) {
    $delay=[Math]::Min([double]$Interval,[Math]::Max(0.1,$Seconds-$clock.Elapsed.TotalSeconds))
    Start-Sleep -Milliseconds ([math]::Ceiling($delay*1000))
  }
  $all=Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate,WriteTransferCount
  $root=$all | Where-Object ProcessId -EQ $RootPid | Select-Object -First 1
  if (!$root -or $root.Name -ne "Lumimi.exe") {
    if ($count -eq 0) {throw "PID Lumimi tidak ditemukan"}
    break
  }
  if ($count -eq 0) { $startId=$root.CreationDate }
  if ($startId -ne $root.CreationDate) {break}
  $tree=@{}
  $tree[$RootPid]=$root
  for($level=0;$level -lt 32;$level++){
    $n=$tree.Count
    foreach($child in $all) {
      $parent=$tree[[int]$child.ParentProcessId]
      if($null -ne $parent -and $child.CreationDate -ge $parent.CreationDate) {
        $tree[[int]$child.ProcessId]=$child
      }
    }
    if($tree.Count -eq $n){break}
  }
  $current=@{}
  foreach($row in $tree.Values) {
    $key="$($row.ProcessId)-$($row.CreationDate.Ticks)"
    $current[$key]=$true
    if(!$known.ContainsKey($key)) {
      $baseline=if ($count -gt 0 -and $row.CreationDate -gt $first) {0} else {[decimal]$row.WriteTransferCount}
      $known[$key]=[pscustomobject]@{name=$row.Name;pid=$row.ProcessId;baseline=$baseline;bytes=0}
    }
    $item=$known[$key]
    $item.bytes=[math]::Max([decimal]0,([decimal]$row.WriteTransferCount-$item.baseline))
  }
  foreach ($key in $last.Keys){if(!$current.ContainsKey($key)){$gone++}}
  $last=$current
  $count++
  $complete=$clock.Elapsed.TotalSeconds -ge $Seconds
  if ($clock.Elapsed.TotalSeconds -ge (900*($marks.Count+1))) {
    $marks+=[pscustomobject]@{seconds=[int]$clock.Elapsed.TotalSeconds;logical=($known.Values|Measure-Object -Property bytes -Sum).Sum}
  }
}while(!$complete)
$clock.Stop()
$systemEnd=Get-LumimiHostDiskCounter
$systemBytes=$null
if ($null -ne $systemStart -and $null -ne $systemEnd -and $systemEnd -ge $systemStart) {
  $systemBytes=$systemEnd-$systemStart
}
[pscustomobject]@{
  systemDiskBytes=$systemBytes;quarterHourMarks=$marks
  scenario=$Scenario;start=$first.ToString("o");durationSeconds=[math]::Round($clock.Elapsed.TotalSeconds,2)
  complete=$complete;samples=$count;logicalOnly=$true;exitedOrLost=$gone
  total=($known.Values|Measure-Object -Property bytes -Sum).Sum
  processes=@($known.Values | Select-Object name,pid,bytes)
} | ConvertTo-Json -Depth 4 -Compress
