<#
  Stops every Claude Animus program that runs from one install folder (and only from that folder):
  the watchdog, bridge, voice and listening servers, chat brain, stage, chat reader, pointer, Anima spot,
  the Anima avatar app, and an external VTuber app an older version started with its debugging port.
  Used by install.ps1 (this install and an older one it replaces) and uninstall.ps1.

    powershell -ExecutionPolicy Bypass -File scripts\stop-install.ps1 -Root <install folder>
#>
param([Parameter(Mandatory)][string]$Root, [switch]$Quiet, [switch]$OldVtuber)
$ErrorActionPreference = 'SilentlyContinue'
$r = (Resolve-Path $Root).Path.TrimEnd('\')
$under = { param($s) $s -and ($s.IndexOf($r + '\', [StringComparison]::OrdinalIgnoreCase) -ge 0) }
$names = 'powershell.exe', 'wscript.exe', 'cmd.exe', 'node.exe', 'python.exe', 'pythonw.exe', 'electron.exe', 'KotoneStage.exe', 'KotoneWatch.exe', 'ClaudePointer.exe', 'AnimaSpot.exe', 'AnimaStart.exe', 'Duck.exe', 'AnimaShowcase.exe', 'airi.exe'
$n = 0
# Up to 1.3.0's first builds the bridge was started as plain "node bridge.mjs", which does not say from which folder.
# Its log file tells: while that bridge runs, nobody else can open the log for themselves alone.
$bridgeHere = $false; $blog = Join-Path $r 'logs\bridge.log'
if (Test-Path $blog) { try { [IO.File]::Open($blog, 'Open', 'ReadWrite', 'None').Close() } catch { $bridgeHere = $true } }
foreach ($p in @(Get-CimInstance Win32_Process)) {
  if ($p.ProcessId -eq $PID -or $names -notcontains $p.Name) { continue }   # only our kinds of program: an editor with a file of this folder open is left alone
  if ($p.CommandLine -match 'install\.ps1|Install Claude Animus\.cmd|stop-install\.ps1') { continue }   # never the installer (or uninstaller) that is running this
  $hit = (& $under $p.ExecutablePath) -or (& $under $p.CommandLine)
  if (-not $hit -and $bridgeHere -and $p.Name -in 'node.exe', 'cmd.exe' -and $p.CommandLine -match '\bnode(\.exe)?"?\s+bridge\.mjs') { $hit = $true }
  # Older versions started an external VTuber app with --remote-debugging-port=9229 from a shortcut; close that copy too.
  if (-not $hit -and $OldVtuber -and $p.Name -eq 'airi.exe' -and $p.CommandLine -like '*--remote-debugging-port=9229*') { $hit = $true }
  if ($hit) { Stop-Process -Id $p.ProcessId -Force; $n++ }
}
$duck = Join-Path $r 'bin\Duck.exe'
if ((Test-Path $duck) -and (Test-Path (Join-Path $env:TEMP 'kotone-duck-state.txt'))) { & $duck up }
if (-not $Quiet) { Write-Host "    OK  stopped $n program(s) running from $r" -ForegroundColor Green }
