# bringup-hold.ps1 -Hwnd <n> -Secs <s> [-Fg] - keeps a window brought up by need.ps1 topmost for a while, then always drops topmost.
# Stops early when: the window is gone, the user had it in front and then left it, or a game starts. Log: kotone\bringup.log
param([long]$Hwnd = 0, [double]$Secs = 20, [switch]$Fg, [string]$Tag = 'need')
$ErrorActionPreference = 'SilentlyContinue'
$ktDir = if ($env:KOTONE_HOME) { $env:KOTONE_HOME } else { Split-Path -Parent $PSScriptRoot }
$stageUrl = if ($env:KOTONE_STAGE_URL) { $env:KOTONE_STAGE_URL.TrimEnd('/') } else { 'http://127.0.0.1:8768' }
. "$PSScriptRoot\bringw.ps1"
function Log($m) { Add-Content "$ktDir\bringup.log" ((Get-Date).ToString('HH:mm:ss ') + $m) }
$h = [IntPtr]$Hwnd; if ($Hwnd -eq 0 -or -not [BringW]::IsWindow($h)) { exit 0 }
$t0 = Get-Date; $wasFg = $false; $why = "$Secs s"   # -Fg is only logged; the user "had it" = in front 3 s+ after our push
try {
  while (((Get-Date) - $t0).TotalSeconds -lt $Secs) {
    Start-Sleep -Milliseconds 500
    if (-not [BringW]::IsWindow($h)) { $why = 'window closed'; break }
    if ([BringW]::IsFg($h)) { if (((Get-Date) - $t0).TotalSeconds -ge 3) { $wasFg = $true } } elseif ($wasFg) { $why = 'the user left it'; break }
    if (BU-Game $stageUrl) { $why = 'game started'; break }
  }
} finally { if ([BringW]::IsWindow($h)) { [BringW]::Unpin($h) }; Log "$Tag topmost off ($why) hwnd=$Hwnd" }
