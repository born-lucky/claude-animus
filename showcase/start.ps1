# Starts Animus (server + window). Safe to run again: it only starts what is not running.
# Used by the Startup shortcut. Add -Open to also open the app window,
# or -Section feed|saved|gallery|changes|usage|studio|anima|notes|agents|mind to open it on that section.
# An open from here is the owner's own launch (the Start menu shortcut), so this script may bring the app to the front;
# the window itself never takes focus for opens asked for by the page or the server, and no keys are ever faked.
# -Glass acrylic|blur|tint|off picks the window glass (default acrylic; read when the window starts).
param(
  [switch]$Open,
  [ValidateSet('', 'feed', 'saved', 'gallery', 'changes', 'usage', 'studio', 'anima', 'notes', 'agents', 'mind', 'board', 'history')][string]$Section = '',
  [ValidateSet('', 'acrylic', 'blur', 'tint', 'off')][string]$Glass = ''
)
$d = $PSScriptRoot
try { Invoke-RestMethod 'http://127.0.0.1:8774/api/ping' -TimeoutSec 2 | Out-Null } catch {
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { throw 'Node.js is needed (https://nodejs.org)' }
  Start-Process -WindowStyle Hidden $node -ArgumentList "`"$d\showcase.mjs`"" -WorkingDirectory $d
  for ($i = 0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 200; try { Invoke-RestMethod 'http://127.0.0.1:8774/api/ping' -TimeoutSec 1 | Out-Null; break } catch {} }
}
$exe = "$d\host\AnimaShowcase.exe"
# which monitor the card and the app use: showcase.json "monitor" = primary | left | right | <index> (default primary, the middle one)
$mon = 'primary'; try { $c = Get-Content "$d\showcase.json" -Raw | ConvertFrom-Json; if ($c.monitor) { $mon = [string]$c.monitor } } catch {}
# transparency effects off in Windows would make acrylic solid, so use the always-on blur glass then
if (-not $Glass) { $tr = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction SilentlyContinue).EnableTransparency; if ($tr -ne 1) { $Glass = 'blur' } }
$glassArg = if ($Glass) { " --glass=$Glass" } else { '' }
$running = Get-Process AnimaShowcase -ErrorAction SilentlyContinue
if (-not $running) {
  # fresh start: with -Open/-Section the first start itself opens the app (the page opens on #open=<section>),
  # and the server keeps an open asked for before the page connects, so no second start is needed
  $first = if ($Open -or $Section) { $s = if ($Section) { $Section } else { 'feed' }; " --section=$s" } else { '' }
  Start-Process $exe -ArgumentList "--monitor=$mon$first$glassArg"
  if ($Open -or $Section) { $q = if ($Section) { "&section=$Section" } else { '' }; try { Invoke-RestMethod "http://127.0.0.1:8774/api/ui?do=open$q" -TimeoutSec 2 | Out-Null } catch {}; return }
}
if (($Open -or $Section) -and $running) {
  # ask the page through the server (works even when window messages are filtered); fall back to a second start
  $q = if ($Section) { "&section=$Section" } else { '' }
  $opened = $false
  # this script was started by the owner, so it may pass the foreground on: let the app window take it
  try {
    if (-not ('Animus.Fg' -as [type])) { Add-Type -Namespace Animus -Name Fg -MemberDefinition '[DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);' }
    [Animus.Fg]::AllowSetForegroundWindow($running[0].Id) | Out-Null
  } catch {}
  try { Invoke-RestMethod "http://127.0.0.1:8774/api/ui?do=open$q" -TimeoutSec 2 | Out-Null; $opened = $true } catch {}
  if ($opened) {
    # the owner launched this, so this script (started by the shell) may hand them the app: once the stage is on screen,
    # bring it to the front. The peek card (no-activate style) and the hidden window (off screen) are never touched.
    try {
      if (-not ('Animus.Front' -as [type])) {
        Add-Type -Namespace Animus -Name Front -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
public struct RECT { public int Left, Top, Right, Bottom; }
'@
      }
      $id = $running[0].Id
      for ($i = 0; $i -lt 20; $i++) {
        $h = (Get-Process -Id $id -ErrorAction Stop).MainWindowHandle
        if ($h -ne [IntPtr]::Zero) {
          $r = New-Object 'Animus.Front+RECT'
          $noAct = ([Animus.Front]::GetWindowLong($h, -20) -band 0x08000000) -ne 0
          if ([Animus.Front]::GetWindowRect($h, [ref]$r) -and $r.Left -gt -30000 -and -not $noAct) { [Animus.Front]::SetForegroundWindow($h) | Out-Null; break }
        }
        Start-Sleep -Milliseconds 150
      }
    } catch {}
    return
  }
}
if ($Open -or $Section) {
  # a second start = "open the app" (the running window is told which section, if any)
  if (-not $running) { Start-Sleep 2 }
  if ($Section) { Start-Process $exe -ArgumentList "--section=$Section$glassArg" } elseif ($Glass) { Start-Process $exe -ArgumentList $glassArg.Trim() } else { Start-Process $exe }
}
