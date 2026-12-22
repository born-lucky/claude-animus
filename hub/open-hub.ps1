# Opens Animus (the tray icon's "Open Animus"). -Options opens it on Anima's settings.
param([switch]$Options)
$root = Split-Path -Parent $PSScriptRoot
$start = Join-Path $root 'showcase\start.ps1'
if ($Options) { & $start -Open -Section anima } else { & $start -Open }
