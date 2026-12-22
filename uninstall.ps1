<#
  Removes what install.ps1 set up: the Claude Code hooks, the shortcuts, running Kotone
  processes, and (with -Purge) the downloaded/compiled files inside this folder.
  AIRI itself is left installed - remove it from Windows Settings > Apps if you want.

    powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 [-Purge]
#>
param([switch]$Purge)
$ErrorActionPreference = 'Continue'
$Root = $PSScriptRoot
function Ok($m) { Write-Host "    OK  $m" -ForegroundColor Green }

Write-Host "`n==> Removing the Claude Code hooks" -ForegroundColor Magenta
if (Get-Command node -ErrorAction SilentlyContinue) { & node (Join-Path $Root 'tools\hook-setup.mjs') uninstall }
else { Write-Host '    Node.js not found - remove the claude-hook.mjs and bringup.ps1 entries from ~/.claude/settings.json by hand.' }

Write-Host "`n==> Stopping Kotone" -ForegroundColor Magenta
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*watchdog.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*bridge.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*voice_server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*listen_server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-Process KotoneStage, KotoneWatch, ClaudePointer -ErrorAction SilentlyContinue | Stop-Process -Force
$duck = Join-Path $Root 'bin\Duck.exe'
if ((Test-Path $duck) -and (Test-Path (Join-Path $env:TEMP 'kotone-duck-state.txt'))) { & $duck up; Ok 'app volumes restored' }
Ok 'processes stopped'

Write-Host "`n==> Removing shortcuts" -ForegroundColor Magenta
$startup = [Environment]::GetFolderPath('Startup'); $programs = [Environment]::GetFolderPath('Programs')
foreach ($l in @((Join-Path $startup 'Kotone.lnk'), (Join-Path $startup 'Kotone AIRI.lnk'), (Join-Path $programs 'Kotone AIRI.lnk'))) {
  if (Test-Path $l) { Remove-Item $l -Force; Ok "removed $l" }
}

if ($Purge) {
  Write-Host "`n==> Deleting installed files in $Root" -ForegroundColor Magenta
  foreach ($d in 'node_modules', '.venv', 'bin', 'logs', 'samples') { $p = Join-Path $Root $d; if (Test-Path $p) { Remove-Item $p -Recurse -Force; Ok "deleted $d" } }
  Get-ChildItem (Join-Path $Root 'models') -File -Exclude 'README.md' -ErrorAction SilentlyContinue | Remove-Item -Force
  Ok 'deleted model files'
}

Write-Host @"

Done. Kotone is uninstalled.
In AIRI you may want to switch Settings > Modules > Consciousness / Speech back to your own providers.
Your settings.json backups are next to it: ~/.claude/settings.json.kotone-backup-*
"@ -ForegroundColor Cyan
