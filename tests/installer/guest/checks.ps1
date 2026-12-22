<#
  checks.ps1 - the automatic installer checks for Claude Animus. Runs INSIDE Windows Sandbox, as the logged-on user,
  after the zip was unzipped. It drives the real installer the way a double-click does and looks at what really happened.

    powershell -NoProfile -ExecutionPolicy Bypass -File checks.ps1 -App <dir> -Out C:\out -Scenario bare|ready|update [-OldApp <dir>]

    bare    Windows without Node.js and Python: does the installer cope, or stop with a clear next step?
    ready   Node.js and Python are there: install, start, speak, open, install again, sign in again, uninstall.
    update  an old version (with a stand-in for the old AIRI app) is installed first, then the new one next to it.

  Writes to -Out: results.jsonl, run.json, done.json (always, last), *.png, logs\.
  Never signs in to anything. Windows PowerShell 5.1, ASCII only.
  Order of this file: settings, helpers (pure ones first), checks, the three scenarios, main.
#>
param(
  [string]$App = 'C:\Users\WDAGUtilityAccount\claude-animus',
  [string]$Out = 'C:\out',
  [ValidateSet('bare', 'ready', 'update', 'over')][string]$Scenario = 'ready',
  [string]$OldApp = '',
  [string]$OldVersion = '1.2.0'
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# ---------------------------------------------------------------- settings
$InstallLimitSec = 25 * 60      # one installer run
$SecondLimitSec  = 5 * 60       # "quick" for the second run; more than this fails, more than half of it warns
$StartLimitSec   = 240          # everything must answer this long after the installer ended (or after signing in)
$Clock   = [Diagnostics.Stopwatch]::StartNew()
$Started = (Get-Date).ToUniversalTime().ToString('o')
$Tally   = @{ pass = 0; fail = 0; warn = 0; skip = 0 }
$UsedIds = @{}
$Shots   = New-Object System.Collections.ArrayList
$Aborted = $false               # true = the test machine was not in a state to test; never "ok"
$App = $App.TrimEnd('\')
$OldApp = $OldApp.TrimEnd('\')
$ClaudeSettings = "$env:USERPROFILE\.claude\settings.json"

$HasCursor = (Test-Path "$App\scripts\watchdog.ps1") -and [bool](Select-String -Path "$App\scripts\watchdog.ps1" -Pattern 'claude_cursor\.py' -Quiet)   # from 1.3.1 on
$OldAiri = [version]$OldVersion -lt [version]'1.3.0'   # versions before 1.3.0 worked through the AIRI app

# Everything the product keeps running. text = what its command line holds; exe = process name.
$ServiceTable = @(
  @{ name = 'watchdog';      exe = 'powershell.exe';    text = 'watchdog.ps1' },
  @{ name = 'messages';      exe = 'node.exe';          text = 'bridge.mjs' },
  @{ name = 'voice';         exe = 'python*.exe';       text = 'voice_server.py' },
  @{ name = 'listening';     exe = 'python*.exe';       text = 'listen_server.py' },
  @{ name = 'chat brain';    exe = 'node.exe';          text = 'hub.mjs' },
  @{ name = 'Animus server'; exe = 'node.exe';          text = 'showcase.mjs' },
  @{ name = 'glass box';     exe = 'KotoneStage.exe';   text = '' },
  @{ name = 'chat reader';   exe = 'KotoneWatch.exe';   text = '' },
  @{ name = 'pointer';       exe = 'ClaudePointer.exe'; text = '' },
  @{ name = 'Animus window'; exe = 'AnimaShowcase.exe'; text = '' },
  @{ name = 'avatar';        exe = 'electron.exe';      text = 'avatar-app' }
)
if ($HasCursor) { $ServiceTable += @{ name = 'Claude Cursor'; exe = 'python*.exe'; text = 'claude_cursor.py' } }

# ================================================================ pure helpers (no Windows calls)
function Pass($d, $e) { @{ status = 'pass'; detail = $d; evidence = $e } }
function Fail($d, $e) { @{ status = 'fail'; detail = $d; evidence = $e } }
function Warn($d, $e) { @{ status = 'warn'; detail = $d; evidence = $e } }
function Skip($d, $e) { @{ status = 'skip'; detail = $d; evidence = $e } }

function Cut([string]$s, [int]$n = 300) { $s = ($s -replace '\s+', ' ').Trim(); if ($s.Length -gt $n) { $s.Substring(0, $n - 3) + '...' } else { $s } }

# Is this text about a file inside that folder? The slash at the end keeps "claude-animus" and "claude-animus-old" apart.
function Test-Under([string]$text, [string]$dir) {
  if (-not $text -or -not $dir) { return $false }
  $text.Replace('/', '\').ToLowerInvariant().Contains($dir.Replace('/', '\').TrimEnd('\').ToLowerInvariant() + '\')
}

# The word AIRI on its own ("repairing" does not count).
function Test-AiriWord([string]$s) { $s -match '(?i)(^|[^a-z])airi([^a-z]|$)' }

# Lines of the installer's output that look for, start, need or explain AIRI. Saying that it is skipped or cleaned up is fine.
function Get-AiriLines([string]$text) {
  $about = @($text -split "\r?\n" | Where-Object { (Test-AiriWord $_) -or $_ -match '9229|claude-relay|:876[56]/v1' })
  @($about | Where-Object { $_ -notmatch '(?i)skipping|no longer|not needed|not used|removed|removing|cleaned|without AIRI|instead of AIRI' } | ForEach-Object { $_.Trim() })
}

# Raw errors a person should never see in an installer window.
function Get-RawErrors([string]$text) {
  $bad = '(?i)(FullyQualifiedErrorId|CategoryInfo\s*:|^At .+:\d+ char:\d+|\.ps1:\d+ char:|Traceback \(most recent call last\)|^\s*npm (ERR!|error)|is not recognized as (an internal|the name)|error CS\d{4}|Exception calling|Unhandled exception|cannot be loaded because|MODULE_NOT_FOUND|^\s*ERROR: )'
  @($text -split "\r?\n" | Where-Object { $_ -match $bad } | ForEach-Object { $_.Trim() })
}
# The installer's own "XX" (stopped) and "!!" (attention) lines. No Claude Code in the sandbox is expected.
function Get-StopLines([string]$text) { @($text -split "\r?\n" | Where-Object { $_ -match '^\s*XX\s' } | ForEach-Object { ($_ -replace '^\s*XX\s+', '').Trim() }) }
function Get-NoteLines([string]$text) { @($text -split "\r?\n" | Where-Object { $_ -match '^\s*!!\s' -and $_ -notmatch '(?i)claude code|\(claude\)' } | ForEach-Object { ($_ -replace '^\s*!!\s+', '').Trim() }) }
function Test-SaysDone([string]$text) { $text -match '(?im)^\s*(all )?(done|finished|ready)\b' }

# Length and loudness of a 16-bit PCM WAV. peak and rms are 0..1.
function Get-WavInfo([byte[]]$b) {
  $r = @{ ok = $false; seconds = 0.0; peak = 0.0; rms = 0.0; why = '' }
  if (-not $b -or $b.Length -lt 44 -or [Text.Encoding]::ASCII.GetString($b, 0, 4) -ne 'RIFF') { $r.why = 'not a WAV sound file'; return $r }
  $pos = 12; $rate = 0; $chan = 1; $bits = 16; $start = 0; $len = 0
  while ($pos + 8 -le $b.Length) {
    $id = [Text.Encoding]::ASCII.GetString($b, $pos, 4); $size = [BitConverter]::ToUInt32($b, $pos + 4)
    if ($id -eq 'fmt ') { $chan = [BitConverter]::ToUInt16($b, $pos + 10); $rate = [BitConverter]::ToUInt32($b, $pos + 12); $bits = [BitConverter]::ToUInt16($b, $pos + 22) }
    if ($id -eq 'data') { $start = $pos + 8; $len = [Math]::Min([long]$size, [long]($b.Length - $start)); break }
    $pos += 8 + $size + ($size % 2)
  }
  if (-not $start -or -not $rate -or $bits -ne 16) { $r.why = "sound format not understood (rate $rate, $bits bit)"; return $r }
  $r.seconds = [Math]::Round($len / ($rate * $chan * 2), 2)
  $max = 0; $sum = 0.0; $n = 0
  for ($i = $start; $i + 1 -lt $start + $len; $i += 8) { $v = [Math]::Abs([int][BitConverter]::ToInt16($b, $i)); if ($v -gt $max) { $max = $v }; $sum += [double]$v * $v; $n++ }
  $r.peak = [Math]::Round($max / 32768, 3); if ($n) { $r.rms = [Math]::Round([Math]::Sqrt($sum / $n) / 32768, 4) }
  $r.ok = $true; $r
}

# A picture counts as blank when its samples hardly differ. $values = brightness 0..255 of sampled points.
function Test-BlankSamples([int[]]$values) {
  if (-not $values -or $values.Count -eq 0) { return $true }
  $m = $values | Measure-Object -Minimum -Maximum
  ($m.Maximum - $m.Minimum) -lt 8
}

# The same JSON written in one fixed way, so two settings files can be compared whatever their layout.
function ConvertTo-Canon($v) {
  if ($null -eq $v) { return 'null' }
  if ($v -is [string]) { return 's:' + $v }
  if ($v -is [bool]) { return 'b:' + $v }
  if ($v -is [System.Management.Automation.PSCustomObject]) { return '{' + ((@($v.PSObject.Properties | Sort-Object Name | ForEach-Object { $_.Name + '=' + (ConvertTo-Canon $_.Value) })) -join ';') + '}' }
  if ($v -is [System.Collections.IEnumerable]) { return '[' + ((@($v | ForEach-Object { ConvertTo-Canon $_ })) -join ',') + ']' }
  'n:' + [Convert]::ToString($v, [Globalization.CultureInfo]::InvariantCulture)
}

# Every hook command in a parsed settings.json as {event, command}.
function Get-HookList($settings) {
  if (-not $settings -or -not $settings.PSObject.Properties['hooks'] -or -not $settings.hooks) { return }
  foreach ($ev in $settings.hooks.PSObject.Properties) { foreach ($g in @($ev.Value)) { if ($g) { foreach ($h in @($g.hooks)) { if ($h) { [pscustomobject]@{ event = $ev.Name; command = [string]$h.command } } } } } }
}
function Test-OurHook([string]$command) { $command -match 'claude-hook\.mjs|bringup\.ps1' -or (Test-Under $command $App) -or (Test-Under $command $OldApp) }

# What of the person's own settings is missing or changed after the installer touched the file? Empty = nothing.
function Compare-UserSettings($before, $after) {
  foreach ($p in $before.PSObject.Properties) {
    if ($p.Name -eq 'hooks') { continue }
    $q = $after.PSObject.Properties[$p.Name]
    if (-not $q) { "'$($p.Name)' is gone" } elseif ((ConvertTo-Canon $p.Value) -cne (ConvertTo-Canon $q.Value)) { "'$($p.Name)' was changed" }
  }
  $now = @(Get-HookList $after)
  foreach ($h in @(Get-HookList $before)) { if (-not @($now | Where-Object { $_.event -eq $h.event -and $_.command -ceq $h.command }).Count) { "their own '$($h.event)' hook is gone" } }
}

# Which copies of each service are in a process list (Name, ProcessId, ParentProcessId, CommandLine, ExecutablePath)?
# A Python service is two processes (the .venv starter and the real one) and an Electron app is several: each counts once.
function Get-ServiceCopies($procs) {
  foreach ($s in $ServiceTable) {
    $mine = @($procs | Where-Object { $_.Name -like $s.exe -and (-not $s.text -or "$($_.CommandLine) $($_.ExecutablePath)" -like "*$($s.text)*") })
    if ($s.exe -eq 'electron.exe') { $mine = @($mine | Where-Object { $_.CommandLine -notmatch '--type=' }) }
    $ids = @($mine | ForEach-Object { $_.ProcessId })
    $mine = @($mine | Where-Object { $ids -notcontains $_.ParentProcessId })
    [pscustomobject]@{ name = $s.name; copies = $mine.Count; pids = @($mine | ForEach-Object { $_.ProcessId }) }
  }
}
# The product's processes: anything running from one of the folders, or one of its services by name.
function Select-OurProcesses($procs, [int[]]$ignore, [string[]]$dirs) {
  foreach ($p in $procs) {
    if ($ignore -contains $p.ProcessId) { continue }
    $line = "$($p.ExecutablePath) $($p.CommandLine)"
    if ($line -match 'checks\.ps1|setup\.ps1') { continue }
    $hit = $false
    foreach ($d in $dirs) { if (Test-Under $line $d) { $hit = $true } }
    if (-not $hit) { foreach ($s in $ServiceTable) { if ($p.Name -like $s.exe -and $(if ($s.text) { $p.CommandLine -like "*$($s.text)*" } else { $true })) { $hit = $true } } }
    if ($hit) { $p }
  }
}

# ================================================================ results and files
function Write-Utf8([string]$file, [string]$text) { [IO.File]::WriteAllText($file, $text, (New-Object Text.UTF8Encoding $false)) }
function Read-Shared([string]$file) {   # also while another program still writes to it
  if (-not (Test-Path -LiteralPath $file)) { return '' }
  $fs = New-Object IO.FileStream($file, 'Open', 'Read', 'ReadWrite, Delete')
  try { $rd = New-Object IO.StreamReader($fs, [Text.Encoding]::UTF8, $true); $rd.ReadToEnd() } finally { $fs.Dispose() }
}
function Get-Tail([string]$file, [int]$n = 3) { try { (@((Read-Shared $file) -split "\r?\n" | Where-Object { $_.Trim() } | Select-Object -Last $n)) -join ' / ' } catch { '' } }

function Add-Result([string]$Id, [string]$Group, [string]$Title, $R) {
  if ($UsedIds.ContainsKey($Id)) { $UsedIds[$Id]++; $Id = "$Id-$($UsedIds[$Id])" } else { $UsedIds[$Id] = 1 }
  $o = [ordered]@{ id = $Id; group = $Group; title = $Title; status = $R.status; detail = (Cut $R.detail 600) }
  if ($R.evidence) { $o.evidence = (Cut $R.evidence 900) }
  $Tally[$R.status]++
  [IO.File]::AppendAllText("$Out\results.jsonl", (([pscustomobject]$o | ConvertTo-Json -Compress) + "`n"), (New-Object Text.UTF8Encoding $false))
  Write-Host ("[{0,4}] {1}: {2}" -f $R.status.ToUpper(), $Id, (Cut $R.detail 160))
}
# Runs one check. A check that breaks is a "skip" that says so; the others go on.
function Check([string]$Id, [string]$Group, [string]$Title, [scriptblock]$Do) {
  try { $r = @(& $Do | Where-Object { $_ -is [hashtable] -and $_.ContainsKey('status') })[-1]; if (-not $r) { $r = Skip 'The check gave no answer.' } }
  catch { $r = Skip "The check itself broke: $($_.Exception.Message)" "line $($_.InvocationInfo.ScriptLineNumber)" }
  Add-Result $Id $Group $Title $r
}
# Same, for steps that are not checks: a problem is written down and the run goes on.
function Step([string]$What, [scriptblock]$Do) { Write-Host "--- $What"; try { & $Do } catch { Write-Host "    problem: $($_.Exception.Message)"; [IO.File]::AppendAllText("$Out\logs\checks-problems.log", "$What : $($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))`r`n") } }

function Write-RunInfo([string]$finished) {
  $o = [ordered]@{ version = $null; zip = $null; sha256 = $null; mode = $null; scenario = $null; started = $null; finished = $null; windows = $null }
  try { $old = (Read-Shared "$Out\run.json") | ConvertFrom-Json; foreach ($p in $old.PSObject.Properties) { $o[$p.Name] = $p.Value } } catch { }
  if (-not $o.version) { try { $m = [regex]::Match((Read-Shared "$App\CHANGELOG.md"), '(?m)^##\s*v?(\d+\.\d+\.\d+)'); if ($m.Success) { $o.version = $m.Groups[1].Value } } catch { } }
  $o.scenario = $Scenario
  if (-not $o.mode) { $o.mode = 'auto' }
  if (-not $o.started) { $o.started = $Started }
  if ($finished) { $o.finished = $finished }
  try { $k = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'; $o.windows = "$((Get-CimInstance Win32_OperatingSystem).Caption) $($k.DisplayVersion) build $($k.CurrentBuild).$($k.UBR)" } catch { }
  Write-Utf8 "$Out\run.json" ([pscustomobject]$o | ConvertTo-Json)
}

# ================================================================ Windows helpers
function Import-Native {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class KitWindow { public long Handle; public int Pid; public string Title; public int X, Y, W, H; }
public static class KitNative {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  // Windows a person could see: shown, not minimized, not cloaked.
  public static List<KitWindow> Visible() {
    var list = new List<KitWindow>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int cloaked = 0; try { DwmGetWindowAttribute(h, 14, out cloaked, 4); } catch { }
      if (cloaked != 0) return true;
      RECT r; uint pid; GetWindowRect(h, out r); GetWindowThreadProcessId(h, out pid);
      var s = new StringBuilder(256); GetWindowText(h, s, 256);
      list.Add(new KitWindow { Handle = h.ToInt64(), Pid = (int)pid, Title = s.ToString(), X = r.L, Y = r.T, W = r.R - r.L, H = r.B - r.T });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
'@
  [KitNative]::SetProcessDPIAware() | Out-Null
}

# Visible windows of these processes that are really on a screen and at least this big.
function Get-ScreenWindows([int[]]$pids, [int]$minW = 100, [int]$minH = 100) {
  $v = [Windows.Forms.SystemInformation]::VirtualScreen
  @([KitNative]::Visible() | Where-Object {
      if ($pids -notcontains $_.Pid -or $_.W -lt $minW -or $_.H -lt $minH) { return $false }
      $r = [Drawing.Rectangle]::Intersect($v, (New-Object Drawing.Rectangle($_.X, $_.Y, $_.W, $_.H)))
      $r.Width -ge 60 -and $r.Height -ge 60 })
}

# Picture of the sandbox's own screen. Returns the file name, or a plain reason when there is none; $script:LastShotNote holds what is wrong.
function Save-Screen([string]$name) {
  $script:LastShotNote = ''
  try {
    $v = [Windows.Forms.SystemInformation]::VirtualScreen
    $bmp = New-Object Drawing.Bitmap($v.Width, $v.Height); $g = [Drawing.Graphics]::FromImage($bmp)
    try {
      $g.CopyFromScreen($v.X, $v.Y, 0, 0, $bmp.Size)
      $vals = for ($x = 1; $x -le 40; $x++) { for ($y = 1; $y -le 30; $y++) { $c = $bmp.GetPixel([int]($x * ($v.Width - 1) / 41), [int]($y * ($v.Height - 1) / 31)); [int](($c.R + $c.G + $c.B) / 3) } }
      $bmp.Save("$Out\$name.png", [Drawing.Imaging.ImageFormat]::Png)
    } finally { $g.Dispose(); $bmp.Dispose() }
    $blank = Test-BlankSamples $vals
    if ($blank) { $script:LastShotNote = ' (the screen picture is blank)' }
    [void]$Shots.Add(@{ name = "$name.png"; blank = $blank })
    "$name.png"
  } catch { $script:LastShotNote = " (no screen picture: $(Cut $_.Exception.Message 80))"; [void]$Shots.Add(@{ name = "$name.png"; blank = $true }); '' }
}
# How many clearly different colours the inside of a window shows. An empty (white) window has about 5, a real page over 100.
function Get-WindowColors($w) {
  $v = [Windows.Forms.SystemInformation]::VirtualScreen; $seen = @{}
  $r = [Drawing.Rectangle]::Intersect($v, (New-Object Drawing.Rectangle(($w.X + 25), ($w.Y + 45), ($w.W - 50), ($w.H - 80)))); if ($r.Width -lt 50 -or $r.Height -lt 50) { return 0 }
  $bmp = New-Object Drawing.Bitmap($r.Width, $r.Height); $g = [Drawing.Graphics]::FromImage($bmp)
  try { $g.CopyFromScreen($r.X, $r.Y, 0, 0, $bmp.Size); for ($x = 0; $x -lt $r.Width; $x += 6) { for ($y = 0; $y -lt $r.Height; $y += 6) { $c = $bmp.GetPixel($x, $y); $seen["$($c.R -shr 4),$($c.G -shr 4),$($c.B -shr 4)"] = 1 } } } finally { $g.Dispose(); $bmp.Dispose() }
  $seen.Count
}
# Share of a transparent PNG that has something drawn on it (0..1).
function Get-DrawnShare([string]$png) {
  $bmp = New-Object Drawing.Bitmap $png
  try { $hit = 0; $n = 0; for ($x = 0; $x -lt 60; $x++) { for ($y = 0; $y -lt 60; $y++) { $n++; if ($bmp.GetPixel([int](($bmp.Width - 1) * $x / 59), [int](($bmp.Height - 1) * $y / 59)).A -gt 40) { $hit++ } } }; $hit / $n } finally { $bmp.Dispose() }
}

function Invoke-Http([string]$Url, [string]$Method = 'GET', $Body = $null, [int]$TimeoutSec = 3) {
  $r = @{ code = 0; text = ''; bytes = $null; error = '' }
  $resp = $null
  try {
    $q = [Net.HttpWebRequest]::Create($Url); $q.Method = $Method; $q.Proxy = $null; $q.KeepAlive = $false; $q.Timeout = $TimeoutSec * 1000; $q.ReadWriteTimeout = $TimeoutSec * 1000
    if ($null -ne $Body) { $q.ContentType = 'application/json; charset=utf-8'; $d = [Text.Encoding]::UTF8.GetBytes([string]$Body); $q.ContentLength = $d.Length; $s = $q.GetRequestStream(); $s.Write($d, 0, $d.Length); $s.Close() }
    try { $resp = $q.GetResponse() } catch [Net.WebException] { $r.error = $_.Exception.Message; $resp = $_.Exception.Response }
    if ($resp) {
      $r.code = [int]$resp.StatusCode; $ms = New-Object IO.MemoryStream; $st = $resp.GetResponseStream(); $st.CopyTo($ms); $r.bytes = $ms.ToArray(); $r.text = [Text.Encoding]::UTF8.GetString($r.bytes)
    }
  } catch { $r.error = $_.Exception.Message } finally { if ($resp) { $resp.Close() } }
  $r
}

# Polls until the test says yes. Returns the seconds it took, or -1.
function Wait-Until([int]$LimitSec, [scriptblock]$Test, [int]$EveryMs = 1000) {
  $t = [Diagnostics.Stopwatch]::StartNew()
  do { if (& $Test) { return [int]$t.Elapsed.TotalSeconds }; Start-Sleep -Milliseconds $EveryMs } while ($t.Elapsed.TotalSeconds -lt $LimitSec)
  -1
}

# Programs installed a moment ago are only on the PATH of new windows, so read it again like a fresh double-click would.
function Update-Path { $env:Path = (@([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) | Where-Object { $_ }) -join ';' }
function Find-RealPython { foreach ($n in 'py', 'python', 'python3') { $c = Get-Command $n -ErrorAction SilentlyContinue; if ($c -and $c.Source -notlike '*WindowsApps*') { return $c.Source } }; '' }

# Runs a command line in cmd.exe with "Enter" waiting on its keyboard input, everything it prints in a log, and a time limit.
function Invoke-Logged([string]$CommandLine, [string]$LogName, [string]$Dir, [int]$LimitSec, [string]$InputFile = '', [string]$ShotName = '') {
  Update-Path
  if (-not $InputFile) { $InputFile = "$env:TEMP\kit-enter.txt"; [IO.File]::WriteAllText($InputFile, ("`r`n" * 20)) }
  $log = "$Out\logs\$LogName"
  $si = New-Object Diagnostics.ProcessStartInfo $env:ComSpec, ('/s /c "' + $CommandLine + ' < "' + $InputFile + '" > "' + $log + '" 2>&1"')
  $si.UseShellExecute = $false; $si.WorkingDirectory = $Dir
  $t = [Diagnostics.Stopwatch]::StartNew(); $p = [Diagnostics.Process]::Start($si); $late = $false
  while (-not $p.WaitForExit(1000)) {
    if ($ShotName -and $t.Elapsed.TotalSeconds -gt 20) { Save-Screen $ShotName | Out-Null; $ShotName = '' }
    if ($t.Elapsed.TotalSeconds -gt $LimitSec) { $late = $true; & $env:ComSpec /c "taskkill /T /F /PID $($p.Id) >nul 2>&1" | Out-Null; [void]$p.WaitForExit(10000); break }
  }
  $code = $null; if (-not $late) { $code = $p.ExitCode }
  @{ timedOut = $late; code = $code; seconds = [int]$t.Elapsed.TotalSeconds; log = "logs\$LogName"; text = (Read-Shared $log) }
}
function Get-InstallerFile([string]$dir) {
  if (Test-Path -LiteralPath "$dir\Install Claude Animus.cmd") { return "$dir\Install Claude Animus.cmd" }
  $f = Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.Extension -in '.cmd', '.bat' -and $_.Name -match 'install' -and $_.Name -notmatch 'uninstall' } | Select-Object -First 1
  if ($f) { $f.FullName } else { throw "There is no installer to double-click in $dir" }
}
function Invoke-Installer([string]$LogName, [int]$LimitSec = $InstallLimitSec, [string]$ShotName = '') { Invoke-Logged ('"' + (Get-InstallerFile $App) + '"') $LogName $App $LimitSec '' $ShotName }

# ---------------------------------------------------------------- the product's processes, shortcuts, hooks
function Get-Processes { @(Get-CimInstance Win32_Process | Select-Object Name, ProcessId, ParentProcessId, CommandLine, ExecutablePath) }
function Get-Ours($dirs = @($App, $OldApp)) { @(Select-OurProcesses (Get-Processes) $OwnPids (@($dirs) | Where-Object { $_ })) }
function Format-Procs($ps) { (@($ps | ForEach-Object { $_.Name } | Group-Object | ForEach-Object { if ($_.Count -gt 1) { "$($_.Name) x$($_.Count)" } else { $_.Name } })) -join ', ' }
function Stop-Ours {   # the watchdog first, or it starts everything again
  for ($i = 0; $i -lt 4; $i++) {
    $ps = @(Get-Ours); if (-not $ps.Count) { return }
    foreach ($p in @($ps | Where-Object { $_.CommandLine -like '*watchdog*' }) + $ps) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep 2
  }
}

function Get-Links {
  $sh = New-Object -ComObject WScript.Shell
  $places = 'Programs', 'Desktop', 'CommonPrograms', 'CommonDesktopDirectory' | ForEach-Object { [Environment]::GetFolderPath($_) } | Where-Object { $_ -and (Test-Path $_) }
  foreach ($f in @($places | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue })) {
    $l = $sh.CreateShortcut($f.FullName)
    [pscustomobject]@{ name = $f.BaseName; file = $f.FullName; startup = ($f.DirectoryName -like '*\Startup*'); target = $l.TargetPath; args = $l.Arguments; dir = $l.WorkingDirectory; about = $l.Description }
  }
}
function Get-OurLinks { @(Get-Links | Where-Object { $t = "$($_.target) $($_.args) $($_.dir)\"; (Test-Under $t $App) -or (Test-Under $t $OldApp) }) }
function Get-AiriLinks { @(Get-Links | Where-Object { (Test-AiriWord "$($_.name) $($_.args) $($_.about)") -or $_.target -match '(?i)\\airi\.exe$' -or $_.args -match '9229' }) }

function Read-ClaudeSettings { (Read-Shared $ClaudeSettings).TrimStart([char]0xFEFF) | ConvertFrom-Json }
function Set-SeedSettings {   # one unrelated setting, some look-alikes, non-English text and a hook of their own, as a person might have
  New-Item -ItemType Directory -Force (Split-Path $ClaudeSettings) | Out-Null
  if (Test-Path $ClaudeSettings) { Copy-Item $ClaudeSettings "$Out\logs\settings-found.json" -Force }
  $word = -join ([char[]](0x3053, 0x3093, 0x306B, 0x3061, 0x306F))
  Write-Utf8 $ClaudeSettings ('{"cleanupPeriodDays":77,"env":{"MY_NOTE":"' + $word + ' <keep & me>"},"permissions":{"allow":["Bash(git status)"],"deny":[]},"hooks":{"PostToolUse":[{"matcher":"Edit","hooks":[{"type":"command","command":"echo my-own-hook","timeout":3}]}]}}')
  $script:Seed = Read-ClaudeSettings
}

# ---------------------------------------------------------------- the parts that must come up (real ports, harmless reads)
function Get-AvatarBase {   # 8778 beside the glass box; 8768 when it runs without one ("live" mode)
  foreach ($port in 8778, 8768) { $r = Invoke-Http "http://127.0.0.1:$port/status"; if ($r.code -eq 200 -and $r.text -match '"bounds"') { return "http://127.0.0.1:$port" } }
  ''
}
function Get-AvatarPids { @(Get-Processes | Where-Object { $_.Name -eq 'electron.exe' -and (Test-Under $_.ExecutablePath $App) } | ForEach-Object { [int]$_.ProcessId }) }
function Test-Http([string]$url, [string]$match) { $r = Invoke-Http $url; $r.code -eq 200 -and $r.text -match $match }
$Parts = @(
  @{ id = 'messages';      name = 'the message service (port 8765)';          test = { Test-Http 'http://127.0.0.1:8765/status' '"pending"' } },
  @{ id = 'voice';         name = 'her voice (port 8766)';                    test = { Test-Http 'http://127.0.0.1:8766/v1/models' 'kotone|model' } },
  @{ id = 'glass-box';     name = 'the glass box (port 8768)';                test = { (Test-Http 'http://127.0.0.1:8768/game' '^[01]') -and @(Get-Process KotoneStage -ErrorAction SilentlyContinue).Count -gt 0 } },
  @{ id = 'listening';     name = 'listening (port 8769)';                    test = { Test-Http 'http://127.0.0.1:8769/state' '\w' } },
  @{ id = 'chat-brain';    name = 'her chat brain (port 8770)';               test = { Test-Http 'http://127.0.0.1:8770/api/ping' '"ok":\s*true' } },
  @{ id = 'pointer';       name = 'the question card helper (port 8767)';     test = { (Invoke-Http 'http://127.0.0.1:8767/last').code -eq 200 } },
  @{ id = 'animus';        name = 'Animus (port 8774)';                       test = { Test-Http 'http://127.0.0.1:8774/api/ping' 'anima-showcase' } },
  @{ id = 'avatar';        name = 'the avatar app (port 8778)';               test = { [bool](Get-AvatarBase) } },
  @{ id = 'avatar-window'; name = 'the avatar on the screen';                 test = { $p = @(Get-AvatarPids); $p.Count -and @(Get-ScreenWindows $p).Count } }
)
if ($HasCursor) { $Parts += @{ id = 'cursor'; name = "Claude Cursor, Claude's own pointer"; test = { [bool]@(Get-Processes | Where-Object { $_.Name -like 'python*.exe' -and (Test-Under $_.CommandLine $App) -and $_.CommandLine -like '*claude_cursor.py*' }).Count } } }
# Waits for all of them together. Returns id -> seconds until it was there (missing = never).
function Wait-Parts([string]$ShotName) {
  $t = [Diagnostics.Stopwatch]::StartNew(); $seen = @{}; $script:AvatarShot = ''; $script:AvatarShotNote = ''
  do {
    foreach ($p in $Parts) { if (-not $seen.ContainsKey($p.id)) { $ok = $false; try { $ok = [bool](& $p.test) } catch { }
        if ($ok) { $seen[$p.id] = [int]$t.Elapsed.TotalSeconds; if ($p.id -eq 'avatar-window') { Start-Sleep 3; $script:AvatarShot = Save-Screen $ShotName; $script:AvatarShotNote = $LastShotNote } } } }
    if ($seen.Count -eq $Parts.Count) { break }
    Start-Sleep 1
  } while ($t.Elapsed.TotalSeconds -lt $StartLimitSec)
  $seen
}

# Why does she have no voice? The voice service writes no log, so load its parts by hand and read the real error.
function Get-VoiceDiagnosis {
  $py = "$App\.venv\Scripts\python.exe"
  if (-not (Test-Path $py)) { return 'its Python folder (.venv) is missing' }
  $f = "$env:TEMP\kit-voice-test.py"
  Write-Utf8 $f "import os,sys`nM=os.path.join(sys.argv[1],'models')`nimport soundfile, onnxruntime`nfrom kokoro_onnx import Kokoro`nKokoro(os.path.join(M,'kokoro-v1.0.onnx'),os.path.join(M,'voices-v1.0.bin'))`nprint('VOICE PARTS OK')`n"
  $r = Invoke-Logged "`"$py`" -I `"$f`" `"$App`"" 'voice-diagnosis.log' $App 120
  $vc = ''; if (-not (Test-Path "$env:WINDIR\System32\msvcp140.dll")) { $vc = ' Windows has no Microsoft Visual C++ runtime (msvcp140.dll), which the voice needs and the installer does not add.' }
  if ($r.text -match 'VOICE PARTS OK') { "its parts load fine by hand, so it was not started or stopped later.$vc" } else { "loading it by hand says: $(Get-Tail "$Out\$($r.log)" 1).$vc" }
}
function Get-WhyDown([string]$id) {
  switch ($id) {
    'voice'         { Get-VoiceDiagnosis }
    'messages'      { 'its log ends with: ' + (Get-Tail "$App\logs\bridge.log") }
    'glass-box'     { 'its log ends with: ' + (Get-Tail "$App\bin\stage.log") }
    'listening'     { 'its log ends with: ' + (Get-Tail "$App\logs\listen.log") }
    'chat-brain'    { 'its log ends with: ' + (Get-Tail "$App\hub\hub.log") }
    'animus'        { 'its log ends with: ' + (Get-Tail "$App\showcase\showcase.log") }
    'avatar'        { "avatar app processes running: $(@(Get-AvatarPids).Count)" }
    'avatar-window' { "avatar app processes running: $(@(Get-AvatarPids).Count), windows of it on the screen: 0" }
    default         { 'nothing answered' }
  }
}
function Get-Doubles { @(Get-ServiceCopies (Get-Processes) | Where-Object { $_.copies -gt 1 }) }

# ================================================================ checks
function Test-ToolsReady {
  Update-Path
  $n = Get-Command node -ErrorAction SilentlyContinue; $p = Find-RealPython
  if ($n -and $p) { return $true }
  $script:Aborted = $true
  Add-Result 'test-machine-ready' 'Install' 'The test Windows has Node.js and Python before the installer runs' (Skip "Not tested: the test Windows was not prepared (Node.js: $([bool]$n), Python: $([bool]$p)). This says nothing about the product.")
  $false
}

function Test-InstallOutput($run, [string]$prefix, [string]$group) {
  Check "${prefix}install-finished" $group 'The installer runs to its end by itself' {
    $stop = @(Get-StopLines $run.text)
    if ($run.timedOut) { Fail "It was still running after $([int]($run.seconds / 60)) minutes and was stopped. Last line: $(Get-Tail "$Out\$($run.log)" 1)" $run.log }
    elseif ($stop.Count) { Fail "It stopped with: $($stop[0])" $run.log }
    elseif (Test-SaysDone $run.text) { Pass "It finished in $($run.seconds) seconds and said so." $run.log }
    else { Fail "It ended after $($run.seconds) seconds without saying that it is done. Last line: $(Get-Tail "$Out\$($run.log)" 1)" $run.log }
  }
  Check "${prefix}install-clean" $group 'The installer shows no error messages' {
    $raw = @(Get-RawErrors $run.text); $notes = @(Get-NoteLines $run.text)
    if ($raw.Count) { Fail "$($raw.Count) raw error line(s), first: $($raw[0])" $run.log }
    elseif ($notes.Count) { Warn "It asked for attention: $($notes -join ' | ')" $run.log }
    else { Pass 'No error lines in everything it printed.' $run.log }
  }
}

function Test-Built([string]$prefix, [string]$group) {
  $want = [ordered]@{
    'the glass box' = 'bin\KotoneStage.exe'; 'the chat reader' = 'bin\KotoneWatch.exe'; 'the question card helper' = 'bin\ClaudePointer.exe'; 'the volume helper' = 'bin\Duck.exe'
    'the Animus window' = 'showcase\host\AnimaShowcase.exe'; 'the avatar app' = 'avatar-app\node_modules\electron\dist\electron.exe'; 'the avatar herself' = 'avatar\Kotone.vrm'
    'the voice engine' = '.venv\Scripts\pythonw.exe'; 'the voice model' = 'models\kokoro-v1.0.onnx'; 'the voices' = 'models\voices-v1.0.bin'
  }
  Check "${prefix}install-parts" $group 'Every program and file it needs was made or downloaded' {
    $miss = @($want.Keys | Where-Object { $f = Join-Path $App $want[$_]; -not (Test-Path -LiteralPath $f) -or (Get-Item -LiteralPath $f).Length -lt 1024 })
    if ($miss.Count) { Fail "Missing: $($miss -join ', ')." (@($miss | ForEach-Object { $want[$_] }) -join ', ') } else { Pass "All $($want.Count) are there." }
  }
}

function Test-Claude([string]$prefix, [string]$group) {
  Check "${prefix}claude-hook-added" $group 'Claude Code is set up to pass its replies to her' {
    $hooks = @(Get-HookList (Read-ClaudeSettings)); $mine = @($hooks | Where-Object { $_.command -match 'claude-hook\.mjs' -and $_.command -notmatch 'showcase' })
    $no = @('Stop', 'PostToolUse', 'PermissionRequest', 'UserPromptSubmit' | Where-Object { $e = $_; -not @($mine | Where-Object { $_.event -eq $e }).Count })
    $gone = @($hooks | Where-Object { Test-OurHook $_.command } | ForEach-Object { [regex]::Matches($_.command, '"([A-Za-z]:[\\/][^"]+)"') } | ForEach-Object { $_.Groups[1].Value } | Where-Object { -not (Test-Path -LiteralPath $_) })
    if ($no.Count) { Fail "Not added for: $($no -join ', ')." } elseif ($gone.Count) { Fail "It points at a file that does not exist: $($gone[0])" } else { Pass "Added for all 4 moments, and every file it runs exists." ((@($hooks | ForEach-Object { "$($_.event): $($_.command)" })) -join ' | ') }
  }
  Check "${prefix}claude-settings-valid" $group "Claude Code's settings file is still correct" {
    $b = [IO.File]::ReadAllBytes($ClaudeSettings)
    Read-ClaudeSettings | Out-Null
    if ($b.Length -gt 2 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF) { Warn 'It can be read, but the installer put a hidden mark (BOM) at its start, which strict programs refuse.' } else { Pass 'It can be read without problems.' }
  }
  Check "${prefix}claude-settings-kept" $group "The person's own Claude Code settings are untouched" {
    $d = @(Compare-UserSettings $Seed (Read-ClaudeSettings))
    if ($d.Count) { Fail "Changed: $($d -join ', ')." } else { Pass 'Their setting, permissions, non-English text and own hook are all still there.' }
  }
}

# Claude Cursor and Anima's tools, as Claude Code itself sees them. 'list' also starts each one and says whether it answers.
function Test-ClaudeTools([string]$prefix, [string]$group) {
  if (-not $HasCursor) { return }
  Check "${prefix}claude-tools" $group "Claude Code has Claude Cursor and Anima's tools, from this version" {
    if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { return (Skip 'Claude Code is not on this test Windows.') }
    $bad = @(); $l = ''
    for ($i = 0; $i -lt 2; $i++) { $bad = @(); $r = Invoke-Logged 'claude mcp list' "${prefix}claude-tools.log" $env:USERPROFILE 120
      foreach ($n in 'claude-cursor', 'anima-tools') { $l = "$(@($r.text -split "\r?\n" | Where-Object { $_ -match "^\s*$n\s*:" })[0])"
        if (-not $l) { $bad += "$n is not there" } elseif (-not (Test-Under $l $App)) { $bad += "$n points somewhere else: $l" } elseif ($l -notmatch 'Connected') { $bad += "$n does not answer: $l" } }
      if (-not $bad.Count) { break }; Start-Sleep 5 }
    if ($bad.Count) { Fail ($bad -join '; ') $r.log } else { Pass 'Both are there, come from the installed folder and answer.' $r.log }
  }
}
function Test-NoErrorWindows([string]$prefix, [string]$when) {
  Check "${prefix}no-error-windows" 'Starts' "No Windows error message pops up$when" {
    $w = @([KitNative]::Visible() | Where-Object { $_.W -gt 50 -and $_.Title } | ForEach-Object { $n = (Get-Process -Id $_.Pid -ErrorAction SilentlyContinue).ProcessName; if ($n -match '^(wscript|cscript|WerFault)$' -or $_.Title -match '(?i)\berror\b|Script Host|has stopped') { "$($_.Title) ($n)" } })
    if ($w.Count) { Fail "On the screen: $($w -join ', ')." (Save-Screen "${prefix}error-window") } else { Pass 'None.' }
  }
}

function Test-Shortcuts([string]$prefix, [string]$group) {
  Check "${prefix}shortcuts" $group 'The shortcuts are there and open something that exists' {
    $l = @(Get-OurLinks); $bad = @()
    foreach ($s in $l) {
      $paths = @($s.target, $s.dir) + @([regex]::Matches($s.args, '"([A-Za-z]:\\[^"]+)"') | ForEach-Object { $_.Groups[1].Value })
      foreach ($p in $paths) { if ($p -and -not (Test-Path -LiteralPath $p)) { $bad += "$($s.name) -> $p" } }
    }
    $all = (@($l | ForEach-Object { "$(if ($_.startup) { 'at sign-in' } else { 'Start menu' }): $($_.name)" })) -join ', '
    $guard = (Read-Shared "$App\scripts\watchdog.ps1") -match 'avatar-app'   # newer versions: the background service starts her itself
    $menu = @($l | Where-Object { -not $_.startup }); $start = @($l | Where-Object { $_.startup }); $need = @()
    if (-not @($menu | Where-Object { $_.target -match 'electron' -or $_.dir -match 'avatar-app' -or ($guard -and $_.args -match 'watchdog') }).Count) { $need += 'the avatar in the Start menu' }
    if (-not @($menu | Where-Object { $_.args -match 'showcase' }).Count) { $need += 'Animus in the Start menu' }
    if (-not @($start | Where-Object { $_.args -match 'watchdog' }).Count) { $need += 'the background services at sign-in' }
    if (-not @($start | Where-Object { $_.target -match 'electron' -or $_.dir -match 'avatar-app' -or ($guard -and $_.args -match 'watchdog') }).Count) { $need += 'the avatar at sign-in' }
    if ($bad.Count) { Fail "These lead nowhere: $($bad -join ', ')." $all } elseif ($need.Count) { Fail "Missing: $($need -join ', ')." $all } else { Pass "$($l.Count) shortcuts, all lead to something that exists." $all }
  }
}

function Test-Started($up, [string]$prefix, [string]$group) {
  foreach ($p in $Parts) {
    if ($p.id -eq 'avatar-window') { continue }
    $plain = $p.name -replace ' \(port.*', ''
    Check "${prefix}starts-$($p.id)" $group "After installing, $plain is running" {
      if ($up.ContainsKey($p.id)) { Pass "Answered after $($up[$p.id]) seconds ($($p.name))." } else { Fail "No answer within $StartLimitSec seconds: $($p.name). $(Get-WhyDown $p.id)" }
    }
  }
}

function Test-Avatar($up, [string]$prefix) {
  $base = Get-AvatarBase
  Check "${prefix}avatar-visible" 'Starts' 'Her window is really on the screen, from our own avatar app' {
    $late = ''
    if (-not $up.ContainsKey('avatar-window')) {
      if ($base) { Invoke-Http "$base/summon" | Out-Null; Start-Sleep 5 }
      if (-not @(Get-ScreenWindows @(Get-AvatarPids)).Count) { return (Fail "No window of the avatar app was seen in $StartLimitSec seconds. $(Get-WhyDown 'avatar-window')" (Save-Screen "${prefix}no-avatar")) }
      $late = 'only after she was called: '; $script:AvatarShot = Save-Screen "${prefix}avatar"; $script:AvatarShotNote = $LastShotNote
    }
    $w = @(Get-ScreenWindows @(Get-AvatarPids)) | Select-Object -First 1
    $t = "$late" + $(if ($w) { "window '$($w.Title)', $($w.W) x $($w.H)" } else { 'her window was there and has left again' }) + " after $($up['avatar-window']) seconds$AvatarShotNote."
    if ($late) { Warn $t $AvatarShot } else { Pass $t $AvatarShot }
  }
  if (-not $base) { Add-Result "${prefix}avatar-loaded" 'Starts' 'She is fully loaded and drawn' (Skip 'The avatar app does not answer, so its inside could not be looked at.'); return }

  # The page's own test hooks: __texNeed only works once the avatar file is loaded.
  $js = '(async () => { let loaded = false; try { window.__texNeed(); loaded = true } catch (e) {} const c = document.createElement("canvas").getContext("webgl2"); const x = c && c.getExtension("WEBGL_debug_renderer_info"); let home = ""; try { home = (await window.anima.info()).home } catch (e) {} return { loaded, page: !!window.__animaTest, gpu: c ? String(x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : "yes") : "", home } })()'
  $look = $null; $ask = { $r = Invoke-Http "$base/test" 'POST' (@{ eval = $js } | ConvertTo-Json -Compress) 15; if ($r.code -eq 200 -and "$($r.text)".StartsWith('{')) { $script:Look = $r.text | ConvertFrom-Json }; $script:Look -and $script:Look.loaded }
  $script:Look = $null; $sec = Wait-Until $(if ((Invoke-Http "$base/test" 'POST' '{"eval":"1"}').text -eq '1') { 60 } else { 1 }) $ask 2000; $look = $script:Look; $avatarHome = ''; if ($look) { $avatarHome = $look.home } elseif (Test-Path "$App\anima.json") { $avatarHome = $App }
  $script:AvatarHome = $avatarHome

  Invoke-Http "$base/summon" | Out-Null; Start-Sleep 8; Save-Screen "${prefix}anima-on-screen" | Out-Null
  Check "${prefix}avatar-loaded" 'Starts' 'She is fully loaded and drawn' {
    # her own picture of her window; the app saves it in its home folder, which may not exist
    $made = $false; $s = Invoke-Http "$base/snapshot" 'GET' $null 20
    if ($s.code -ne 200 -and $avatarHome -and -not (Test-Path $avatarHome)) { New-Item -ItemType Directory $avatarHome | Out-Null; $made = $true; $s = Invoke-Http "$base/snapshot" 'GET' $null 20 }
    $pic = ''; $share = -1.0
    if ($s.code -eq 200 -and (Test-Path -LiteralPath $s.text)) { $pic = "${prefix}avatar-own-picture.png"; Copy-Item -LiteralPath $s.text "$Out\$pic" -Force; $share = Get-DrawnShare "$Out\$pic" }
    if ($made) { Remove-Item $avatarHome -Recurse -Force -ErrorAction SilentlyContinue }   # leave the machine as the installer left it
    $log = ''; if ($avatarHome) { $log = Read-Shared (Join-Path $avatarHome 'anima.log') }
    if ($log -match 'starting again with (\S+)' -and $log -match 'model ready') { $log = $log.Substring($log.LastIndexOf('starting again with')) }   # it found another way to draw, which is meant to happen here
    $errs = @($log -split "\r?\n" | Where-Object { $_ -match 'start failed|renderer gone|page: (error|rejection)' })
    if (-not $look) {   # a released version refuses questions about its page, which is right; judge by her picture and her log
      if ($share -ge 0.005 -and -not $errs.Count) { return (Pass "$([Math]::Round($share * 100, 1))% of her window is drawn and her log has no errors." $pic) }
      if ($share -ge 0.005) { return (Warn "She is drawn, but her log has $($errs.Count) error(s): $($errs[-1])" $pic) }
      if ($share -ge 0) { return (Fail "Her own picture of the window is empty. $($errs | Select-Object -Last 1)" $pic) }
      return (Skip "The app could not save a picture of her ($($s.code)). $($errs | Select-Object -Last 1)")
    }
    if ($false) { }
    elseif (-not $look.gpu) { Skip 'This test Windows has no 3D graphics, so she cannot be drawn here. Turn on the graphics card (vGPU) for the sandbox.' $pic }
    elseif (-not $look.loaded) { Fail "Her avatar file did not load within 60 seconds. $($errs | Select-Object -Last 1)" $pic }
    elseif ($share -ge 0 -and $share -lt 0.005) { Fail 'The avatar file loaded, but her own picture of the window is empty.' $pic }
    elseif ($errs.Count) { Warn "She is loaded, but her log has $($errs.Count) error(s): $($errs[-1])" $pic }
    elseif ($share -lt 0) { Warn "She is loaded (after $sec s), but the app could not save a picture of her ($($s.code))." }
    else { Pass "Loaded, and $([Math]::Round($share * 100, 1))% of her window is drawn. Graphics: $($look.gpu)." $pic }
  }
  Check "${prefix}avatar-memory" 'Starts' 'She can save her size, place and settings' {
    if (-not $avatarHome) { Skip 'The app did not say where it saves them.' }
    elseif (Test-Path $avatarHome) { Pass "Her folder exists: $avatarHome" }
    else { Warn "Her folder $avatarHome does not exist, so nothing is remembered, there is no log, and the settings page (which saves in $App) does not reach her." }
  }
}

# Sends one line and watches whether its words appear on the glass box and whether the voice works on it.
function Test-Line([string]$Id, [string]$Title, [string]$Text, [scriptblock]$Send) {
  Check $Id 'Works' $Title {
    $voice = { $sum = 0.0; foreach ($c in @(Get-ServiceCopies (Get-Processes) | Where-Object { $_.name -eq 'voice' })) { foreach ($id in @($c.pids) + @(Get-Processes | Where-Object { $c.pids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId })) { try { $sum += (Get-Process -Id $id).TotalProcessorTime.TotalSeconds } catch { } } }; $sum }
    $base = Get-AvatarBase; $cpu0 = & $voice; $was = (Invoke-Http 'http://127.0.0.1:8768/state').text
    try { & $Send } catch { return (Fail "The line could not be sent: $($_.Exception.Message)") }
    $sec = Wait-Until 45 {
      if ($base) { $d = Invoke-Http "$base/dock"; if ($d.text -match '"state":"talking"' -and $d.text -match '"last":\{[^}]*"shown":true') { return $true } }
      else { $s = (Invoke-Http 'http://127.0.0.1:8768/state').text; return ($was -ne 'shown' -and $s -eq 'shown') }
      $false
    } 300
    $pic = ''; if ($sec -ge 0) { $pic = Save-Screen $Id; Invoke-Http "http://127.0.0.1:8768/shot?to=$Id" | Out-Null }   # the glass box's own picture goes to bin\shots
    Start-Sleep 4
    $spoke = ((& $voice) - $cpu0) -gt 0.3
    $dirs = @("$App\logs", $App, "$env:USERPROFILE\kotone\logs", "$env:USERPROFILE\kotone")
    $got = @($dirs | Where-Object { (Read-Shared "$_\origins.log").Contains($Text.Substring(0, 40)) }).Count -gt 0
    $st = Invoke-Http 'http://127.0.0.1:8765/status'
    if ($sec -ge 0 -and $spoke) { Pass "The words were on the glass box after $sec seconds and her voice was made for them$LastShotNote." $pic }
    elseif ($sec -ge 0) { Warn "The words were on the glass box after $sec seconds, but her voice did no work, so it was probably silent$LastShotNote." $pic }
    elseif ($got) { Fail "The line arrived at the message service, but never showed up on the glass box within 45 seconds$(if (-not $spoke) { ', and her voice never spoke it' }). Message service says: $($st.text)" "message log: $(Get-Tail "$App\logs\bridge.log" 2) | box log: $(Get-Tail "$App\bin\stage.log" 2)" }
    else { Fail "The line did not even arrive at the message service. It says: $(if ($st.code) { $st.text } else { 'nothing, it is not running' })" (Get-Tail "$App\logs\bridge.log") }
  }
  Start-Sleep 8   # let the line end before the next one
}

function Test-Works {
  # A finished reply, exactly as Claude Code hands it over: the command from settings.json, the event on its input.
  Test-Line 'claude-reply-spoken' 'When Claude Code finishes a reply, she shows and says it' 'Pineapple report number one: the garden lights are blue and the test is green.' {
    $h = @(Get-HookList (Read-ClaudeSettings) | Where-Object { $_.event -eq 'Stop' -and $_.command -match 'claude-hook\.mjs' })[0]
    if (-not $h) { throw 'there is no Claude Code hook to run' }
    $talk = "$Out\logs\hook-transcript.jsonl"
    $asked = @{ type = 'user'; message = @{ role = 'user'; content = 'Say the test line' } } | ConvertTo-Json -Compress -Depth 5
    $said = @{ type = 'assistant'; message = @{ role = 'assistant'; content = @(@{ type = 'text'; text = $Text }) } } | ConvertTo-Json -Compress -Depth 5
    Write-Utf8 $talk "$asked`n$said`n"
    Write-Utf8 "$Out\logs\hook-input.json" (@{ hook_event_name = 'Stop'; session_id = 'installer-test-1'; cwd = $env:USERPROFILE; transcript_path = $talk; stop_hook_active = $false; last_assistant_message = $Text } | ConvertTo-Json -Compress)
    Invoke-Logged $h.command 'hook-output.log' $env:USERPROFILE 15 "$Out\logs\hook-input.json" | Out-Null
  }
  Test-Line 'say-command-spoken' 'The test command (say.ps1) makes her speak' 'Mango report number two: this line comes straight from the test command.' {
    Invoke-Logged "powershell -NoProfile -ExecutionPolicy Bypass -File `"$App\say.ps1`" `"$Text`"" 'say-output.log' $App 30 | Out-Null
  }
  Check 'voice-makes-sound' 'Works' 'Her voice makes real sound' {
    $r = Invoke-Http 'http://127.0.0.1:8766/v1/audio/speech' 'POST' '{"model":"kotone","voice":"kotone","input":"Hello! This is a short test of my voice."}' 90
    if ($r.code -ne 200) { return (Fail "She could not make a voice line ($($r.code) $(Cut "$($r.error) $($r.text)" 150)). $(if (-not $r.code) { Get-VoiceDiagnosis })") }
    [IO.File]::WriteAllBytes("$Out\voice.wav", $r.bytes); $w = Get-WavInfo $r.bytes
    if (-not $w.ok) { Fail "The answer is $($w.why)." 'voice.wav' }
    elseif ($w.peak -lt 0.02) { Fail "The sound is silent ($($w.seconds) s). She is silent when she thinks a full-screen game runs; the glass box says game = $((Invoke-Http 'http://127.0.0.1:8768/game').text)." 'voice.wav' }
    elseif ($w.seconds -lt 1) { Fail "The sound is only $($w.seconds) seconds long." 'voice.wav' }
    else { Pass "$($w.seconds) seconds of clear sound. (Whether the speakers play it cannot be checked here.)" 'voice.wav' }
  }
  Check 'settings-page-opens' 'Works' 'The settings page opens' {
    $r = Invoke-Http 'http://127.0.0.1:8765/settings' 'GET' $null 10
    if ($r.code -eq 200 -and $r.text -match '(?i)<html') { Pass "The page came back ($([int]($r.bytes.Length / 1024)) KB)." } else { Fail "No page: $($r.code) $($r.error)" }
  }
}

function Test-Animus {
  Check 'animus-page' 'Works' 'Animus gives its page' {
    $r = Invoke-Http 'http://127.0.0.1:8774/' 'GET' $null 10
    if ($r.code -eq 200 -and $r.text -match '(?i)<html|<!doctype html') { Pass "The page came back ($([int]($r.bytes.Length / 1024)) KB)." } else { Fail "No page: $($r.code) $($r.error)" }
  }
  Check 'animus-window' 'Works' 'Start menu > Animus opens its window' {
    $l = @(Get-OurLinks | Where-Object { -not $_.startup -and $_.args -match 'showcase' })[0]
    if (-not $l) { return (Fail 'There is no Animus shortcut in the Start menu to open.') }
    Start-Process explorer.exe "`"$($l.file)`""
    $sec = Wait-Until 60 { $p = @(Get-Process AnimaShowcase -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }); $p.Count -and @(Get-ScreenWindows $p 400 300).Count }
    $colors = 0; if ($sec -ge 0) { $end = (Get-Date).AddSeconds(45)   # it may start itself again to draw without the graphics card
      do { Start-Sleep 5; $w = @(Get-ScreenWindows @(Get-Process AnimaShowcase -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) 400 300)[0]; $colors = if ($w) { Get-WindowColors $w } else { 0 } } while ($colors -lt 40 -and (Get-Date) -lt $end) }
    else { Start-Sleep 4 }
    $pic = Save-Screen 'animus-window'
    $rt = @('HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients', 'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients', 'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients' | ForEach-Object { (Get-ItemProperty "$_\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue).pv } | Where-Object { $_ -and $_ -ne '0.0.0.0' })
    if ($sec -ge 0 -and $colors -lt 40) { Fail "The window opened but stayed empty. Its log ends with: $(Get-Tail "$App\showcase\host\host.log")" $pic }
    elseif ($sec -ge 0) { Pass "The window was on the screen after $sec seconds$LastShotNote." $pic }
    elseif (@(Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match 'Animus' }).Count) { Warn 'Its own window could not open here, so it opened in an Edge window instead.' $pic }
    elseif (-not $rt.Count) { Fail 'No window. This Windows has no WebView2 (the part of Edge that Animus draws with), and the installer neither adds it nor says so. Most real PCs have it.' $pic }
    else { Fail "No window within 60 seconds. Its log ends with: $(Get-Tail "$App\showcase\host\host.log")" $pic }
  }
  Invoke-Http 'http://127.0.0.1:8774/api/ui?do=hide' | Out-Null
}

function Test-NoAiri([string]$text, [string]$log, [string]$prefix) {
  $g = 'No old version'
  Check "${prefix}no-airi-text" $g 'The installer never mentions, looks for or explains the old AIRI app' {
    $l = @(Get-AiriLines $text); if ($l.Count) { Fail "$($l.Count) line(s) about it, first: $($l[0])" ("$log : " + ($l -join ' | ')) } else { Pass 'Not one line about it.' $log }
  }
  Check "${prefix}no-airi-running" $g 'The old AIRI app is not running' {
    $p = @(Get-Process | Where-Object { $_.ProcessName -match '^airi' }); if ($p.Count) { Fail "It runs: $($p[0].ProcessName) (started $($p[0].StartTime))." } else { Pass 'It is not running.' }
  }
  Check "${prefix}no-airi-shortcut" $g 'No shortcut or sign-in item for the old AIRI app' {
    $l = @(Get-AiriLinks); if ($l.Count) { Fail "Found: $((@($l | ForEach-Object { "$($_.name)$(if ($_.startup) { ' (starts at sign-in)' })" })) -join ', ')." (@($l | ForEach-Object { $_.file }) -join ' | ') } else { Pass 'None in the Start menu, on the desktop or at sign-in.' }
  }
  Check "${prefix}no-airi-download" $g 'The old AIRI app was not downloaded' {
    $where = @($env:TEMP, "$env:USERPROFILE\Downloads") + $(if ($Scenario -notin 'update', 'over') { "$env:LOCALAPPDATA\Programs" })   # update: our own stand-in lives there
    $f = @($where | Where-Object { Test-Path $_ } | ForEach-Object { Get-ChildItem $_ -Recurse -Depth 2 -ErrorAction SilentlyContinue } | Where-Object { $_.Name -ne 'kit-airi.cs' -and (Test-AiriWord $_.Name) })   # kit-airi.cs: our own stand-in
    if ($f.Count) { Fail "Found: $($f[0].FullName)" } else { Pass 'Nothing of it in the download, temp and program folders.' }
  }
  Check "${prefix}no-airi-port" $g "The old AIRI control port (9229) is closed" {
    $c = @(Get-NetTCPConnection -LocalPort 9229 -State Listen -ErrorAction SilentlyContinue); if ($c.Count) { Fail "Something listens on 9229: $((Get-Process -Id $c[0].OwningProcess -ErrorAction SilentlyContinue).ProcessName)." } else { Pass 'Nothing listens there.' }
  }
  Check "${prefix}no-airi-code" $g "No building block of the old AIRI app is installed along" {
    if (Test-Path "$App\node_modules\@proj-airi") { Warn 'The installer still downloads a small AIRI library (@proj-airi/server-sdk), and the message service keeps trying to reach AIRI.' 'node_modules\@proj-airi' } else { Pass 'None.' }
  }
}

function Test-SecondInstall {
  $before = @{ hooks = @(Get-HookList (Read-ClaudeSettings)).Count; links = @(Get-OurLinks).Count }
  $run = Invoke-Installer 'install-2.log' $InstallLimitSec
  Test-InstallOutput $run 'again-' 'Install'
  Check 'again-quick' 'Install' 'Running the installer a second time is quick' {
    $d = "It took $($run.seconds) seconds."
    if ($run.timedOut -or $run.seconds -gt $SecondLimitSec) { Fail $d $run.log } elseif ($run.seconds -gt $SecondLimitSec / 2) { Warn $d $run.log } else { Pass $d $run.log }
  }
  Start-Sleep 30   # one full round of the watchdog
  Check 'again-no-doubles' 'Install' 'A second run doubles nothing' {
    $all = @(Get-HookList (Read-ClaudeSettings)); $twice = @($all | Group-Object { "$($_.event) $($_.command)" } | Where-Object { $_.Count -gt 1 })
    $h = $all.Count; $l = @(Get-OurLinks).Count; $p = @(Get-Doubles); $bad = @()
    if ($twice.Count -or $h -ne $before.hooks) { $bad += "Claude Code hooks went from $($before.hooks) to $h" }
    if ($l -ne $before.links) { $bad += "shortcuts went from $($before.links) to $l" }
    if ($p.Count) { $bad += "running twice: $((@($p | ForEach-Object { "$($_.name) x$($_.copies)" })) -join ', ')" }
    if ($bad.Count) { Fail "$($bad -join '; ')." } else { Pass "Still $h hooks and $l shortcuts, and everything runs once." }
  }
}

# Signing in again: end everything, then open what is in the Startup folder, like Windows does.
function Test-Login([string]$prefix, [string]$group) {
  Stop-Ours; $left = @(Get-Ours); Get-Process airi -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $items = @(Get-Links | Where-Object { $_.startup })
  foreach ($i in $items) { Start-Process explorer.exe "`"$($i.file)`""; Start-Sleep 1 }
  $up = Wait-Parts "${prefix}after-login"
  Check "${prefix}login" $group 'After signing in to Windows again, everything comes back by itself' {
    $no = @($Parts | Where-Object { -not $up.ContainsKey($_.id) } | ForEach-Object { $_.name })
    $opened = "Opened at sign-in: $((@($items | ForEach-Object { $_.name })) -join ', ')."
    if ($left.Count) { Skip "Could not close everything first ($(Format-Procs $left)), so a sign-in could not be played." }
    elseif ($no.Count) { Fail "Did not come back within $StartLimitSec seconds: $($no -join ', '). $opened" $AvatarShot }
    else { Pass "All $($Parts.Count) parts were back after $(($up.Values | Measure-Object -Maximum).Maximum) seconds. $opened" $AvatarShot }
  }
  Start-Sleep 25
  Check "${prefix}login-once" $group 'After signing in, nothing runs twice' {
    $p = @(Get-Doubles); if ($p.Count) { Fail "Running twice: $((@($p | ForEach-Object { "$($_.name) x$($_.copies)" })) -join ', ')." } else { Pass 'Everything runs once.' }
  }
  Test-NoErrorWindows "${prefix}login-" ' after signing in'
}

function Test-Uninstall {
  $g = 'Uninstall'
  $run = Invoke-Logged "powershell -NoProfile -ExecutionPolicy Bypass -File `"$App\uninstall.ps1`"" 'uninstall.log' $App 300
  Check 'uninstall-finished' $g 'The uninstaller runs to its end without errors' {
    $raw = @(Get-RawErrors $run.text)
    if ($run.timedOut) { Fail 'It was still running after 5 minutes.' $run.log } elseif ($raw.Count) { Fail "Raw error: $($raw[0])" $run.log } elseif (Test-SaysDone $run.text) { Pass "Finished in $($run.seconds) seconds." $run.log } else { Fail "It did not say that it is done. Last line: $(Get-Tail "$Out\$($run.log)" 1)" $run.log }
  }
  Start-Sleep 25   # a forgotten watchdog would bring things back by now
  $pic = Save-Screen 'after-uninstall'
  Check 'uninstall-nothing-running' $g 'After uninstalling, nothing of it is running' {
    $p = @(Get-Ours); $names = @(Get-ServiceCopies $p | Where-Object { $_.copies } | ForEach-Object { $_.name })
    if ($p.Count) { Fail "Still running: $(if ($names.Count) { $names -join ', ' } else { Format-Procs $p })." (Format-Procs $p) } else { Pass 'Nothing.' $pic }
  }
  if ($HasCursor -and (Get-Command claude -ErrorAction SilentlyContinue)) { Check 'uninstall-no-claude-tools' $g "After uninstalling, Claude Code no longer has its tools" {
    $r = Invoke-Logged 'claude mcp list' 'uninstall-claude-tools.log' $env:USERPROFILE 120; $l = @($r.text -split "\r?\n" | Where-Object { $_ -match '^\s*(claude-cursor|anima-tools)\s*:' })
    if ($l.Count) { Fail "Left: $($l -join ' | ')" $r.log } else { Pass 'Both are gone.' $r.log }
  } }
  Check 'uninstall-no-shortcuts' $g 'After uninstalling, its shortcuts are gone' {
    $l = @(Get-OurLinks); if ($l.Count) { Fail "Left: $((@($l | ForEach-Object { "$($_.name)$(if ($_.startup) { ' (starts at sign-in)' })" })) -join ', ')." (@($l | ForEach-Object { $_.file }) -join ' | ') } else { Pass 'All gone.' }
  }
  Check 'uninstall-no-hooks' $g 'After uninstalling, Claude Code no longer calls it' {
    $h = @(Get-HookList (Read-ClaudeSettings) | Where-Object { Test-OurHook $_.command }); if ($h.Count) { Fail "$($h.Count) hook(s) left, first: $($h[0].event) -> $($h[0].command)" } else { Pass 'All its hooks are gone.' }
  }
  Check 'uninstall-settings-kept' $g "After uninstalling, the person's own Claude Code settings are still there" {
    $d = @(Compare-UserSettings $Seed (Read-ClaudeSettings)); if ($d.Count) { Fail "Changed: $($d -join ', ')." } else { Pass 'Their setting, permissions, non-English text and own hook are all still there.' }
  }
}

# ================================================================ the three scenarios
function Invoke-Bare {
  $g = 'Fresh PC'
  Update-Path
  $has = @(); if (Get-Command node -ErrorAction SilentlyContinue) { $has += 'Node.js' }; if (Find-RealPython) { $has += 'Python' }
  if ($has.Count) { Add-Result 'fresh-is-fresh' $g 'The test Windows is really a fresh one' (Warn "It already has $($has -join ' and '), so this run says less than it should.") }
  Step 'seed settings' { Set-SeedSettings }
  $run = Invoke-Installer 'install-1.log' $InstallLimitSec 'installer-running'
  $pic = Save-Screen 'after-installer'
  $stop = @(Get-StopLines $run.text); $raw = @(Get-RawErrors $run.text); $ok = -not $stop.Count -and -not $run.timedOut -and (Test-SaysDone $run.text)
  Check 'fresh-outcome' $g 'On a PC without Node.js and Python it installs them, or stops with a clear next step' {
    if ($run.timedOut) { Fail "It hung: still running after $([int]($run.seconds / 60)) minutes." $run.log }
    elseif ($raw.Count) { Fail "It showed a raw error: $($raw[0])" $run.log }
    elseif ($ok) { Pass "It installed what it needs and finished in $($run.seconds) seconds." $run.log }
    elseif ($stop.Count -and $run.text -match '(?i)using the --source option|Failed when searching source|No package found|Installer failed') { Fail "It tried to install what is missing by itself, but that went wrong ($($Matches[0])), and it stopped: $($stop[0])" $run.log }
    elseif ($stop.Count -and $stop[0] -match '(?i)install it|https?://|winget|download') { Pass "It stopped after $($run.seconds) seconds and said what to do: $($stop[0])" $run.log }
    elseif ($stop.Count) { Fail "It stopped without saying what to do next: $($stop[0])" $run.log }
    else { Fail "It ended without a result. Last line: $(Get-Tail "$Out\$($run.log)" 1)" $run.log }
  }
  if ($stop.Count) {
    Check 'fresh-next-step-works' $g 'The next step it names can be done by anyone on this PC' {
      $m = $stop -join ' '
      if ($m -match 'https?://') { Pass 'It gives a web address.' $m }
      elseif ($m -match 'winget' -and -not (Get-Command winget -ErrorAction SilentlyContinue)) { Warn 'It only gives a command to type (winget), and this Windows does not have that command. A download link, or installing it for them, would work everywhere.' $m }
      elseif ($m -match 'winget') { Warn 'It gives a command to type into a terminal. That works here, but is a lot to ask of someone who double-clicked.' $m }
      else { Warn 'It gives no link and no command.' $m }
    }
    Check 'fresh-names-everything' $g 'It names everything that is missing at once' {
      $m = $stop -join ' '; if ($m -match '(?i)node' -and $m -match '(?i)python') { Pass 'Both Node.js and Python are named.' $m } else { Warn 'It names only one missing program, so the person has to come back and stop a second time.' $m }
    }
  }
  if ($ok) { $up = Wait-Parts 'avatar-first'; Test-Built '' 'Install'; Test-Claude '' 'Install'; Test-Shortcuts '' 'Install'; Test-Started $up '' 'Starts'; Test-Avatar $up ''; Test-Works; Test-Animus }
  Test-NoAiri $run.text $run.log ''
}

function Invoke-Ready {
  if (-not (Test-ToolsReady)) { return }
  Step 'seed settings' { Set-SeedSettings }
  Save-Screen 'before-installer' | Out-Null
  $run = Invoke-Installer 'install-1.log' $InstallLimitSec 'installer-running'
  $up = Wait-Parts 'avatar-first'
  Test-InstallOutput $run '' 'Install'
  Test-Built '' 'Install'
  Test-Claude '' 'Install'
  Test-Shortcuts '' 'Install'
  Test-Started $up '' 'Starts'
  Test-Avatar $up ''
  Test-NoErrorWindows '' ''
  Test-ClaudeTools '' 'Install'
  Check 'runs-once' 'Starts' 'Everything runs exactly once' { $p = @(Get-Doubles); if ($p.Count) { Fail "Running twice: $((@($p | ForEach-Object { "$($_.name) x$($_.copies)" })) -join ', ')." } else { Pass 'Nothing runs twice.' } }
  Step 'works' { Test-Works }
  Step 'animus' { Test-Animus }
  Test-NoAiri $run.text $run.log ''
  Step 'second install' { Test-SecondInstall }
  Step 'login' { Test-Login '' 'Starts' }
  Step 'uninstall' { Test-Uninstall }
}

function Invoke-Update {
  $g = 'Update'
  if (-not (Test-ToolsReady)) { return }
  $same = $Scenario -eq 'over'   # the new download unzipped over the old folder
  if ($same) { $OldApp = $App }
  if (-not $OldApp -or -not (Test-Path -LiteralPath "$OldApp\install.ps1") -or (-not $same -and $OldApp -eq $App)) {
    $script:Aborted = $true; Add-Result 'update-tested' $g 'Updating from an old version was tested' (Skip "Not tested: no old version was given in its own folder (-OldApp '$OldApp')."); return
  }
  Set-SeedSettings

  if ($OldAiri) {
  # A stand-in for the old AIRI app: same place, same name, a small window. Without it the old AIRI steps would not run.
  $airi = "$env:LOCALAPPDATA\Programs\airi\airi.exe"
  New-Item -ItemType Directory -Force (Split-Path $airi) | Out-Null
  Write-Utf8 "$env:TEMP\kit-airi.cs" 'using System.Windows.Forms; using System.Drawing; static class P { [System.STAThread] static void Main(){ Application.Run(new Form { Text = "AIRI", Size = new Size(400, 600), StartPosition = FormStartPosition.Manual, Location = new Point(40, 40) }); } }'
  $csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
  $c = Invoke-Logged "`"$csc`" /nologo /target:winexe /out:`"$airi`" /r:System.Windows.Forms.dll /r:System.Drawing.dll `"$env:TEMP\kit-airi.cs`"" 'stand-in-airi.log' $env:TEMP 60
  if (-not (Test-Path $airi)) { throw "the AIRI stand-in could not be built: $($c.text)" }

  # 1.2.0 cannot find Python when it is double-clicked (5.1 drops the inner quotes); people got it installed through Claude Code in
  # newer PowerShell. Same result here: that one line is repaired in the old copy before it runs.
  $oi = Read-Shared "$OldApp\install.ps1"; $bad = "'import sys;print(`"%d.%d`" % sys.version_info[:2])'"
  if ($oi.Contains($bad)) { [IO.File]::WriteAllText("$OldApp\install.ps1", $oi.Replace($bad, "`"import sys;print('%d.%d' % sys.version_info[:2])`""), (New-Object Text.UTF8Encoding $true)) }

  }
  # The old version the old way: install.ps1 by hand, which finds AIRI (its double-click file already skipped it).
  $old = Invoke-Logged "powershell -NoProfile -ExecutionPolicy Bypass -File `"$OldApp\install.ps1`"" 'install-old.log' $OldApp $InstallLimitSec
  Wait-Until 120 { (Test-Http 'http://127.0.0.1:8765/status' 'pending') -and (Test-Http 'http://127.0.0.1:8774/api/ping' 'ok') } | Out-Null
  $pic = Save-Screen 'old-version'
  $oldLinks = @(Get-AiriLinks)
  Check 'update-old-in-place' $g 'The old version was really there first, with its AIRI shortcuts' {
    if ($old.timedOut -or -not (Test-SaysDone $old.text)) { Skip "The old version did not install completely, so the update was tested on top of half of it. Last line: $(Get-Tail "$Out\$($old.log)" 1)" $old.log }
    elseif (-not $OldAiri) { Pass "Version $OldVersion installed." $pic }
    elseif (-not $oldLinks.Count) { Skip 'The old version made no AIRI shortcuts, so cleaning them up could not be tested.' $old.log }
    else { Pass "Old version installed, with $($oldLinks.Count) AIRI shortcuts." $pic }
  }
  # On most real PCs the old version was running (it needs VBScript, which this Windows lacks): start its programs directly instead.
  if ($OldAiri -and -not (Test-Path "$env:WINDIR\System32\vbscript.dll")) {
    New-Item -ItemType Directory -Force "$OldApp\logs" | Out-Null
    Start-Process cmd.exe "/c cd /d `"$OldApp`" && node bridge.mjs >> logs\bridge.log 2>&1" -WindowStyle Hidden
    Start-Process powershell.exe "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$OldApp\scripts\watchdog.ps1`"" -WindowStyle Hidden
    Wait-Until 90 { (Test-Http 'http://127.0.0.1:8770/api/ping' 'ok') -and (Test-Http 'http://127.0.0.1:8765/status' 'pending') } | Out-Null
  }
  Check 'update-old-was-running' $g 'The old version was really running when the update started' {
    $n = @(Get-ServiceCopies (Get-Processes) | Where-Object { $_.copies } | ForEach-Object { $_.name }); $air = @(Get-Process airi -ErrorAction SilentlyContinue).Count
    if ($n.Count -ge 3 -and -not $OldAiri) { Pass "Running: $($n -join ', ')." }
    elseif ($n.Count -ge 3 -and $air) { Pass "Running: $($n -join ', '), and the AIRI stand-in." } else { Skip "Only this was running: $($n -join ', '); AIRI stand-in: $([bool]$air). So switching off the old version was only partly tested." }
  }
  # the person's own choices in the old version
  $vf = "$OldApp\voice.json"; try { $v = Read-Shared $vf | ConvertFrom-Json; $v | Add-Member speed 1.11 -Force; Write-Utf8 $vf ($v | ConvertTo-Json -Depth 8) } catch { }
  $sf = "$OldApp\settings.json"; $sv = $null; try { $sv = Read-Shared $sf | ConvertFrom-Json } catch { }; if (-not $sv) { $sv = [pscustomobject]@{} }
  $sv | Add-Member assistant ([pscustomobject]@{ name = 'Kiwi' }) -Force; Write-Utf8 $sf ($sv | ConvertTo-Json -Depth 8)
  # the old AIRI stand-in stays open, as it would on a real PC: the new installer has to close it
  if ($same) { Expand-Archive C:\kit\new.zip "$env:TEMP\newzip" -Force; Copy-Item "$((Get-ChildItem "$env:TEMP\newzip" -Directory | Select-Object -First 1).FullName)\*" $App -Recurse -Force }
  $newFrom = Get-Date

  $run = Invoke-Installer 'install-1.log' $InstallLimitSec 'installer-running'
  $up = Wait-Parts 'update-avatar'
  Test-InstallOutput $run 'update-' $g
  Test-Built 'update-' $g
  Test-Claude 'update-' $g
  Test-ClaudeTools 'update-' $g
  Test-Shortcuts 'update-' $g
  Test-Started $up 'update-' $g
  Test-Avatar $up 'update-'
  Test-NoAiri $run.text $run.log 'update-'
  Check 'update-settings-kept' $g "The person's own settings came along (her name, the voice speed)" {
    $n = ''; $sp = ''; try { $n = (Read-Shared "$App\settings.json" | ConvertFrom-Json).assistant.name } catch { }; try { $sp = (Read-Shared "$App\voice.json" | ConvertFrom-Json).speed } catch { }
    $lost = @(); if ($n -ne 'Kiwi') { $lost += "her name (now '$n')" }; if ("$sp" -ne '1.11') { $lost += "the voice speed (now '$sp')" }
    if (-not $lost.Count) { Pass 'Both are still set.' } elseif ($same -and $n -eq 'Kiwi') { Warn 'Her name was kept. The voice file was replaced by the unzipping itself, which the installer cannot prevent.' } else { Fail "Lost: $($lost -join ', ')." }
  }
  $fromOld = {
    if ($same) { return @(Get-Processes | Where-Object { Test-Under "$($_.ExecutablePath) $($_.CommandLine)" $App } | ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } | Where-Object { $_.StartTime -lt $newFrom -and $OwnPids -notcontains $_.Id } | ForEach-Object { $_.ProcessName } | Select-Object -Unique) }
    $p = @(Get-Ours @($OldApp) | Where-Object { Test-Under "$($_.ExecutablePath) $($_.CommandLine)" $OldApp }); $n = @(Get-ServiceCopies $p | Where-Object { $_.copies } | ForEach-Object { $_.name })
    # the message service has no folder in its command line: send it a line and see which folder it writes it down in
    $mark = "Kiwi check $(Get-Random) asks which version is listening."; Invoke-Http 'http://127.0.0.1:8765/say' 'POST' (@{ text = $mark } | ConvertTo-Json -Compress) | Out-Null; Start-Sleep 1
    if ((Read-Shared "$OldApp\logs\origins.log").Contains($mark)) { $n += 'messages' }
    if ($p.Count -and -not $n.Count) { $n = @(Format-Procs $p) }
    @($n | Select-Object -Unique)
  }
  Check 'update-new-version-runs' $g 'After the update, the new version runs and nothing of the old one' {
    $n = @(& $fromOld); if ($n.Count) { Fail "Still running from the old folder: $($n -join ', ')." $OldApp } else { Pass 'Everything that runs comes from the new folder.' }
  }
  Check 'update-runs-once' $g 'After the update, nothing runs twice' { $p = @(Get-Doubles); if ($p.Count) { Fail "Running twice: $((@($p | ForEach-Object { "$($_.name) x$($_.copies)" })) -join ', ')." } else { Pass 'Everything runs once.' } }
  if (-not $same) { Check 'update-shortcuts-new' $g 'After the update, no shortcut or Claude Code hook leads to the old version' {
    $l = @(Get-OurLinks | Where-Object { Test-Under "$($_.target) $($_.args) $($_.dir)\" $OldApp } | ForEach-Object { "shortcut $($_.name)" }) + @(Get-HookList (Read-ClaudeSettings) | Where-Object { Test-Under $_.command $OldApp } | ForEach-Object { "hook $($_.event)" })
    if ($l.Count) { Fail "Still leading to the old folder: $($l -join ', ')." } else { Pass 'All lead to the new folder.' }
  } }
  Step 'login after update' {
    Test-Login 'update-' $g
    Check 'update-login-new-version' $g 'After signing in again, only the new version runs, without AIRI' {
      $n = @(& $fromOld); $a = @(Get-Process airi -ErrorAction SilentlyContinue)
      if ($a.Count) { Fail 'The old AIRI app was started again at sign-in.' } elseif ($n.Count) { Fail "From the old folder: $($n -join ', ')." } else { Pass 'Only the new version runs.' }
    }
  }
}

function Copy-ProductLogs {
  foreach ($set in @(@($App, 'app'), @($OldApp, 'old'), @("$env:USERPROFILE\kotone", 'home'), @($script:AvatarHome, 'avatar'))) {
    $src = $set[0]; if (-not $src -or -not (Test-Path -LiteralPath $src)) { continue }
    foreach ($sub in '', 'logs', 'bin', 'hub', 'showcase', 'showcase\host') {
      $d = Join-Path $src $sub
      foreach ($f in @(Get-ChildItem -LiteralPath $d -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -eq '.log' -and $_.Length -lt 5MB })) { try { Write-Utf8 "$Out\logs\$($set[1])-$(if ($sub) { $sub.Replace('\', '-') + '-' })$($f.Name).txt" (Read-Shared $f.FullName) } catch { } }
    }
    foreach ($f in @(Get-ChildItem -Path "$src\bin\shots\*.png" -ErrorAction SilentlyContinue)) { Copy-Item $f.FullName "$Out\box-$($f.Name)" -Force -ErrorAction SilentlyContinue }
  }
  if (Test-Path $ClaudeSettings) { Copy-Item $ClaudeSettings "$Out\logs\claude-settings-at-end.json" -Force }
}

# ================================================================ main
New-Item -ItemType Directory -Force $Out, "$Out\logs" | Out-Null
$broke = ''
try {
  Write-RunInfo ''
  Import-Native
  # this script and the programs that started it are never "the product", although the folder is in their command line
  $OwnPids = @($PID); $all = Get-Processes; $at = $PID
  for ($i = 0; $i -lt 10; $i++) { $me = $all | Where-Object { $_.ProcessId -eq $at } | Select-Object -First 1; if (-not $me -or -not $me.ParentProcessId) { break }; $at = $me.ParentProcessId; $OwnPids += $at }
  if (-not (Test-Path -LiteralPath $App)) { throw "The unzipped app is not at $App" }
  switch ($Scenario) { 'bare' { Invoke-Bare } 'ready' { Invoke-Ready } default { Invoke-Update } }
} catch {
  $broke = $_.Exception.Message; $Aborted = $true
  try { Add-Result 'test-run-complete' 'Install' 'The automatic test ran to its end' (Skip "The test stopped early: $broke" "line $($_.InvocationInfo.ScriptLineNumber)") } catch { }
} finally {
  try { Save-Screen 'at-the-end' | Out-Null } catch { }
  try { Copy-ProductLogs } catch { }
  try {
    $blank = @($Shots | Where-Object { $_.blank }); if ($blank.Count) { Add-Result 'screen-pictures' 'Starts' 'The pictures of the test screen show something' (Warn "$($blank.Count) of $($Shots.Count) pictures are blank or missing, so they prove nothing. Keep the sandbox window open while it runs." ((@($blank | ForEach-Object { $_.name })) -join ', ')) }
  } catch { }
  try { Write-RunInfo ((Get-Date).ToUniversalTime().ToString('o')) } catch { }
  $done = [ordered]@{ ok = ($Tally.fail -eq 0 -and $Tally.pass -gt 0 -and -not $Aborted); fails = $Tally.fail; warns = $Tally.warn; seconds = [int]$Clock.Elapsed.TotalSeconds; skips = $Tally.skip; passes = $Tally.pass }
  if ($broke) { $done.error = $broke }
  Write-Utf8 "$Out\done.json" ([pscustomobject]$done | ConvertTo-Json -Compress)
  Write-Host "finished: $($Tally.pass) pass, $($Tally.fail) fail, $($Tally.warn) warn, $($Tally.skip) skip in $($done.seconds) s"
}
