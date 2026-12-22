# Claude Animus watchdog: keeps the bridge (:8765), voice server (:8766), KotoneStage (:8768), the pointer (:8767),
# the chat brain (:8770), the listening server (:8769, only when its packages are installed) and, with anima.on,
# Anima's avatar app and the Anima spot alive. One copy runs at a time (the Start menu "Anima" shortcut starts it too).
# Started hidden at login by bin\AnimaStart.exe watchdog. Log: logs\watchdog.log
$root = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $root 'logs'; New-Item -ItemType Directory -Force $logs | Out-Null
$log = Join-Path $logs 'watchdog.log'
$duckState = Join-Path $env:TEMP 'kotone-duck-state.txt'
function Log($m){ "$(Get-Date -f 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log }
function Up($port){ [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }
function RestartBridge($why){
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*bridge.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 1; Start-Process "$root\bin\AnimaStart.exe" 'bridge'; Log "bridge restarted: $why"; Start-Sleep 10
}
$one = New-Object System.Threading.Mutex($false, 'Local\ClaudeAnimusWatchdog'); if (-not $one.WaitOne(0)) { exit }   # already running
$animaOn = { Test-Path (Join-Path $root 'anima.on') }
$avatarExe = Join-Path $root 'avatar-app\node_modules\electron\dist\electron.exe'
function AvatarUp { [bool](Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like "*$root\avatar-app*" -and $_.CommandLine -notlike '*--type=*' }) }
$lastAiri = $null; $airiFalseSince = $null
Log "watchdog started"
while ($true) {
  try {
    $airi = if (& $animaOn) { $null } else { Get-Process airi -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1 }   # with anima.on no external VTuber app is involved
    $airiStart = if ($airi) { $airi.StartTime } else { $null }
    # AIRI restarted -> its plugin channel is new, so reconnect the bridge.
    if ($airiStart -and $lastAiri -and $airiStart -ne $lastAiri) { Start-Sleep 15; RestartBridge "AIRI restarted"; $lastAiri = $airiStart; continue }
    $lastAiri = $airiStart
    if (-not (Up 8765)) { RestartBridge "port 8765 down" }
    elseif ($airi) {
      $st = $null; try { $st = Invoke-RestMethod http://127.0.0.1:8765/status -TimeoutSec 3 } catch {}
      if ($st -and -not $st.airi) { if (-not $airiFalseSince) { $airiFalseSince = Get-Date } elseif (((Get-Date) - $airiFalseSince).TotalSeconds -gt 45) { RestartBridge "bridge lost AIRI link"; $airiFalseSince = $null } } else { $airiFalseSince = $null }
    }
    if (-not (Up 8766)) { Start-Process "$root\bin\AnimaStart.exe" 'voice'; Log "voice server started"; Start-Sleep 20 }
    if (& $animaOn) {
      # Anima's own avatar app speaks the lines and stands on the glass box; the Anima spot gives the box its place.
      $spot = Join-Path $root 'bin\AnimaSpot.exe'
      if ((Test-Path $spot) -and -not (Get-Process AnimaSpot -ErrorAction SilentlyContinue)) { Start-Process $spot; Log "Anima spot started" }
      if ((Test-Path $avatarExe) -and -not (AvatarUp)) { Start-Process $avatarExe "`"$root\avatar-app`"" -WorkingDirectory (Join-Path $root 'avatar-app'); Log "Anima avatar app started" }
    }
    $stage = Join-Path $root 'bin\KotoneStage.exe'
    if ((Test-Path $stage) -and -not (Get-Process KotoneStage -ErrorAction SilentlyContinue)) { Start-Process $stage -WorkingDirectory $root; Log "stage started" }
    $watch = Join-Path $root 'bin\KotoneWatch.exe'
    $readAll = $false; try { $readAll = ((Get-Content (Join-Path $root 'settings.json') -Raw | ConvertFrom-Json).assistant.readEveryMessage -eq $true) } catch {}   # reading every chat aloud is a setting, off by default
    if ($readAll -and (Test-Path $watch) -and -not (Get-Process KotoneWatch -ErrorAction SilentlyContinue)) { Start-Process $watch -WorkingDirectory $root; Log "chat reader started" }
    elseif (-not $readAll) { Get-Process KotoneWatch -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $watch } | Stop-Process -Force -ErrorAction SilentlyContinue }
    # Claude Cursor (claude-cursor\, set up by install.ps1): Claude's own pointers for every chat.
    $ccPy = Join-Path $root 'claude-cursor\.venv\Scripts\pythonw.exe'
    if ((Test-Path $ccPy) -and -not (Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like "*$root\claude-cursor\claude_cursor.py*" })) { Start-Process $ccPy "`"$root\claude-cursor\claude_cursor.py`"" -WorkingDirectory (Join-Path $root 'claude-cursor'); Log "Claude Cursor started" }
    $pointer = Join-Path $root 'bin\ClaudePointer.exe'
    if ((Test-Path $pointer) -and -not (Get-Process ClaudePointer -ErrorAction SilentlyContinue)) { Start-Process $pointer; Log "pointer started" }
    # Anima's chat brain (hub\hub.mjs, port 8770): the Talk chat in Animus and her instant commands. Needs Claude Code signed in.
    $hub = Join-Path $root 'hub\hub.mjs'
    if ((Test-Path $hub) -and -not (Up 8770)) { Start-Process -WindowStyle Hidden node "`"$hub`"" -WorkingDirectory (Join-Path $root 'hub'); Log "chat hub started"; Start-Sleep 3 }
    $pyw = Join-Path $root '.venv\Scripts\pythonw.exe'
    if ((Test-Path (Join-Path $root '.venv\Lib\site-packages\faster_whisper')) -and -not (Up 8769)) { Start-Process $pyw "`"$(Join-Path $root 'listen_server.py')`"" -WorkingDirectory $root; Log "listen server started"; Start-Sleep 5 }
    $ds = Get-Item $duckState -ErrorAction SilentlyContinue
    if ($ds -and ((Get-Date) - $ds.LastWriteTime).TotalSeconds -gt 90) { Start-Process (Join-Path $root 'bin\Duck.exe') "up" -WindowStyle Hidden; Log "volume restored after stuck duck" }
  } catch { Log "error: $_" }
  Start-Sleep 20
}
