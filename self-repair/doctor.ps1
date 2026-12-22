<#
  doctor.ps1 - one health check for Anima, Animus and the Claude tools on this PC.
  Report only by default. -Fix: stop older duplicates of a service (keeps the copy that owns the port,
  else the newest) and start what is down with the same start scripts the watchdog uses.
  -Json: one JSON line. Does nothing to processes while a full-screen game runs or deploy.lock exists.
  Exit code: 0 all green, 1 something red.
#>
param([switch]$Fix, [switch]$Json, [string]$Root)
$ErrorActionPreference = 'SilentlyContinue'
# The Anima folder: -Root, else the folder this script sits in (or its parent) when it holds bridge.mjs, else %USERPROFILE%\kotone.
$dir = if ($Root) { $Root } elseif (Test-Path (Join-Path $PSScriptRoot 'bridge.mjs')) { $PSScriptRoot } elseif (Test-Path (Join-Path (Split-Path $PSScriptRoot) 'bridge.mjs')) { Split-Path $PSScriptRoot } else { Join-Path $env:USERPROFILE 'kotone' }
$apps = Join-Path $env:USERPROFILE 'Apps'

function Listening($port) { [bool](Get-NetTCPConnection -LocalPort $port -State Listen) }
function PortOwner($port) { (Get-NetTCPConnection -LocalPort $port -State Listen | select -First 1).OwningProcess }
function HttpOk($url) { try { $r = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2; return $r.StatusCode -lt 500 } catch { return $false } }
function Procs($exe, $text) { @(Get-CimInstance Win32_Process -Filter "Name like '$exe'" | ? { $_.CommandLine -like "*$text*" -and $_.CommandLine -notlike '*\swarm\*' -and $_.CommandLine -notlike '*--dragtest*' }) }

$game = ''
try { $r = Invoke-WebRequest 'http://127.0.0.1:8768/game' -UseBasicParsing -TimeoutSec 2; $c = $r.Content; if ($c -is [byte[]]) { $c = [Text.Encoding]::ASCII.GetString($c) }; $game = "$c".Trim() } catch {}
$inGame = ($game -eq '1')
$locked = Test-Path (Join-Path $dir 'deploy.lock')

# name, port (0 = none), http probe, process exe filter, command-line text, start block
$svc = @(
  @{ n='Bridge'; port=8765; url='http://127.0.0.1:8765/status'; exe='node.exe';    cmd='bridge.mjs';        start={ if (Test-Path "$dir\bin\AnimaStart.exe") { Start-Process "$dir\bin\AnimaStart.exe" bridge } else { Start-Process wscript.exe "`"$dir\start-bridge.vbs`"" } } },
  @{ n='Voice';              port=8766; url='';                              exe='python%';     cmd='voice_server.py';   start={ if (Test-Path "$dir\bin\AnimaStart.exe") { Start-Process "$dir\bin\AnimaStart.exe" voice } else { Start-Process wscript.exe "`"$dir\start-voice.vbs`"" } } },
  @{ n='Stage (avatar)';     port=0;    url='http://127.0.0.1:8768/game';    exe='KotoneStage%';cmd='KotoneStage.exe';start={ Start-Process "$dir\KotoneStage.exe" } },
  @{ n='Listen (mic)';       port=8769; url='';                              exe='python%';     cmd='listen_server.py';  start={ Start-Process "$dir\listen-venv\Scripts\pythonw.exe" "`"$dir\listen_server.py`"" -WorkingDirectory $dir } },
  @{ n='Chat hub';           port=8770; url='http://127.0.0.1:8770/api/ping';exe='node.exe';    cmd='hub.mjs';           start={ Start-Process -WindowStyle Hidden node "`"$dir\hub\hub.mjs`"" -WorkingDirectory "$dir\hub" } },
  @{ n='Studio';             port=8772; url='';                              exe='node.exe';    cmd='studio.mjs';        start={ Start-Process -WindowStyle Hidden node "`"$apps\AnimaStudio\studio.mjs`"" -WorkingDirectory "$apps\AnimaStudio" } },
  @{ n='Animus server';      port=8774; url='http://127.0.0.1:8774/api/ping';exe='node.exe';    cmd='showcase.mjs';      start={ Start-Process -WindowStyle Hidden node "`"$dir\showcase\showcase.mjs`"" -WorkingDirectory "$dir\showcase" } },
  @{ n='Heard (speech)';     port=47821;url='';                              exe='python%';     cmd='';                  start={ Start-Process explorer.exe "`"$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Claude voice.lnk`"" } },
  @{ n='Claude Cursor';      port=47811;url='';                              exe='python%';     cmd='claude_cursor.py';  start={ Start-Process explorer.exe "`"$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Claude Cursor.lnk`"" } },
  @{ n='Claude pointer';     port=0;    url='';                              exe='ClaudePointer.exe'; cmd='ClaudePointer'; start={ Start-Process "$dir\ClaudePointer.exe" } },
  @{ n='Chat reader';        port=0;    url='';                              exe='KotoneWatch.exe';   cmd='KotoneWatch';   start={ Start-Process "$dir\KotoneWatch.exe" -WorkingDirectory $dir } }
)

$rows = @(); $actions = @()
foreach ($s in $svc) {
  $ps = @(if ($s.cmd) { Procs $s.exe $s.cmd })
  # a venv pythonw.exe is a launcher that starts the real interpreter as its child: count the pair once
  $par = @($ps | % { $_.ParentProcessId }); $ps = @($ps | ? { -not ($par -contains $_.ProcessId) })   # keep the real one (child)
  $up = if ($s.port) { Listening $s.port } elseif ($s.url) { HttpOk $s.url } else { $ps.Count -gt 0 }
  if ($up -and $s.url -and $s.port) { $up = HttpOk $s.url }
  $state = if (-not $up) { 'down' } elseif ($ps.Count -gt 1) { 'doubled' } else { 'ok' }
  $note = ''
  if ($s.n -eq 'Chat reader' -and $ps.Count) { $mb = [int]((Get-Process -Id $ps[0].ProcessId).WorkingSet64 / 1MB); $note = "$mb MB"; if ($mb -gt 800 -and $state -eq 'ok') { $state = 'heavy' } }
  if ($state -eq 'doubled' -and $Fix -and -not $inGame -and -not $locked) {
    $owner = if ($s.port) { PortOwner $s.port } else { 0 }
    $keep = if ($owner -and ($ps.ProcessId -contains $owner)) { $owner } else { ($ps | sort CreationDate -Descending | select -First 1).ProcessId }
    foreach ($p in $ps) { if ($p.ProcessId -ne $keep) { $lp = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"; if ($lp -and $lp.CommandLine -like "*$($s.cmd)*") { Stop-Process -Id $lp.ProcessId -Force }; Stop-Process -Id $p.ProcessId -Force; $actions += "stopped extra $($s.n) pid $($p.ProcessId)" } }
    $state = 'fixed'
  }
  if ($state -eq 'down' -and $Fix -and -not $inGame -and -not $locked) { & $s.start; $actions += "started $($s.n)"; $state = 'starting' }
  $rows += [pscustomobject]@{ service = $s.n; state = $state; copies = $ps.Count; note = $note }
}

# newest errors from the logs (last 30 min)
$since = (Get-Date).AddMinutes(-30); $errs = @()
foreach ($lf in 'bridge.log','stage.log','watchdog.log','listen.log','hub\hub.log','showcase\showcase.log') {
  $f = Join-Path $dir $lf
  if ((Test-Path $f) -and (Get-Item $f).LastWriteTime -gt $since) {
    Get-Content $f -Tail 40 | ? { $_ -match '(?i)\b(error|exception|crash|failed|EADDRINUSE)\b' } | select -Last 2 | % { $errs += "$lf : $($_.Substring(0,[Math]::Min(160,$_.Length)))" }
  }
}
$mem = Get-CimInstance Win32_OperatingSystem
$freeGb = [math]::Round($mem.FreePhysicalMemory / 1MB, 1)
$red = @($rows | ? { $_.state -in 'down','doubled','heavy' }).Count

if ($Json) {
  [pscustomobject]@{ ok = ($red -eq 0); game = $inGame; locked = $locked; freeGB = $freeGb; services = $rows; actions = $actions; errors = $errs } | ConvertTo-Json -Compress -Depth 4
} else {
  $rows | ft -AutoSize | Out-String -Width 160
  "Free memory: $freeGb GB   Game: $inGame   Deploy lock: $locked"
  if ($actions) { "Did:"; $actions | % { "  $_" } }
  if ($errs) { "Recent log errors:"; $errs | % { "  $_" } }
  if ($red -eq 0) { "ALL GREEN" } else { "$red RED" + $(if (-not $Fix) { ' (run with -Fix to repair)' } else { '' }) }
}
exit ([int]($red -gt 0))
