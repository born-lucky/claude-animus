# bringw.ps1 - dot-source this: . "$ktDir\bringw.ps1"   (BRINGUP-1, Dec 18)
# Settings (kotone\settings.json, block "bringup", read fresh on every call; missing keys use these defaults):
#   enabled true | monitor "primary" ("primary" | "left" | "right" | "DISPLAY2") | topmost true | topmostSecs 20 | maximize true | cloud true | point true
# Off switches: bringup.enabled=false, or the file kotone\bringup.off (works even when the JSON is broken).
if (-not ('BringW' -as [type])) { Add-Type -TypeDefinition (Get-Content (Join-Path $PSScriptRoot 'BringW.cs') -Raw) }
[BringW]::SetProcessDPIAware() | Out-Null
Add-Type -AssemblyName System.Windows.Forms

function BU-Config([string]$home_) {
  $c = [ordered]@{ enabled = $true; monitor = 'primary'; topmost = $true; topmostSecs = 20; maximize = $true; cloud = $true; point = $true; off = '' }
  if (Test-Path (Join-Path $home_ 'bringup.off')) { $c.enabled = $false; $c.off = 'bringup.off file' }
  try {
    $j = (Get-Content (Join-Path $home_ 'settings.json') -Raw | ConvertFrom-Json).bringup
    if ($j) {
      foreach ($k in 'enabled', 'topmost', 'maximize', 'cloud', 'point') { if ($j.$k -is [bool] -and -not ($k -eq 'enabled' -and $c.off)) { $c[$k] = $j.$k } }
      if ("$($j.monitor)") { $c.monitor = "$($j.monitor)" }
      $s = $j.topmostSecs -as [double]; if ($s) { $c.topmostSecs = [Math]::Max(1, [Math]::Min(120, $s)) }
    }
  } catch {}
  if (-not $c.enabled -and -not $c.off) { $c.off = 'settings bringup.enabled=false' }
  [pscustomobject]$c
}

# Which monitor. $screens can be a fake list (objects with DeviceName, Primary, Bounds.X, WorkingArea) for tests.
function BU-Screen([string]$monitor, $screens = $null) {
  if (-not $screens) { $screens = [System.Windows.Forms.Screen]::AllScreens }
  $screens = @($screens); $prim = $screens | Where-Object { $_.Primary } | Select-Object -First 1; if (-not $prim) { $prim = $screens[0] }
  $m = "$monitor".Trim()
  if ($m -eq 'left')  { return ($screens | Sort-Object { $_.Bounds.X } | Select-Object -First 1) }
  if ($m -eq 'right') { return ($screens | Sort-Object { $_.Bounds.X } | Select-Object -Last 1) }
  if ($m -and $m -ne 'primary') { $hit = $screens | Where-Object { ($_.DeviceName -replace '^\\\\\.\\', '') -ieq ($m -replace '^\\\\\.\\', '') } | Select-Object -First 1; if ($hit) { return $hit } }
  return $prim
}
function BU-MonName($hwnd) { try { ([System.Windows.Forms.Screen]::FromHandle($hwnd)).DeviceName -replace '^\\\\\.\\', '' } catch { '?' } }

# Move to the chosen monitor, front, topmost (when cfg.topmost). Returns the truth afterwards.
function BU-Bring($hwnd, $cfg) {
  $scr = BU-Screen $cfg.monitor; $a = $scr.WorkingArea
  [BringW]::Place($hwnd, $a.X, $a.Y, $a.Width, $a.Height, [bool]$cfg.maximize)
  $fg = [BringW]::Force($hwnd, [bool]$cfg.topmost)
  $r = New-Object BwR; [BringW]::GetWindowRect($hwnd, [ref]$r) | Out-Null
  [pscustomobject]@{ fg = $fg; mon = (BU-MonName $hwnd); want = ($scr.DeviceName -replace '^\\\\\.\\', ''); topmost = [BringW]::IsTopmost($hwnd); rect = @($r.l, $r.t, $r.r, $r.b) }
}
function BU-Game([string]$stageUrl = 'http://127.0.0.1:8768') {
  try { $g = Invoke-RestMethod "$stageUrl/game" -TimeoutSec 1 -ErrorAction Stop; if ($g -is [byte[]]) { $g = [Text.Encoding]::UTF8.GetString($g) }; return ("$g".Trim() -eq '1') } catch { return $false }
}
