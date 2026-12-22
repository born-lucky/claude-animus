<#
  Removes what install.ps1 set up: the Claude Code hooks, the shortcuts, the programs running
  from this folder, and (with -Purge) the downloaded/compiled files inside this folder.

    powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 [-Purge]
#>
param([switch]$Purge)
$ErrorActionPreference = 'Continue'
$Root = $PSScriptRoot
function Ok($m) { Write-Host "    OK  $m" -ForegroundColor Green }

Write-Host "`n==> Removing the Claude Code hooks" -ForegroundColor Magenta
if (Get-Command node -ErrorAction SilentlyContinue) { & node (Join-Path $Root 'tools\hook-setup.mjs') uninstall }
else { Write-Host '    Node.js not found - remove the claude-hook.mjs and bringup.ps1 entries from ~/.claude/settings.json by hand.' }

Write-Host "`n==> Stopping Anima" -ForegroundColor Magenta
& (Join-Path $Root 'scripts\stop-install.ps1') -Root $Root
foreach ($u in 'claude-cursor\uninstall.ps1', 'anima-tools\uninstall.ps1') { $p = Join-Path $Root $u; if (Test-Path $p) { try { & $p | Out-Null } catch {} } }
Ok 'Claude Cursor and Anima''s tools removed from Claude Code'
$su = Join-Path $Root 'showcase\uninstall.ps1'; if (Test-Path $su) { try { & $su | Out-Null; Ok 'Animus removed (its shortcuts and hook)' } catch {} }

Write-Host "`n==> Removing shortcuts" -ForegroundColor Magenta
$startup = [Environment]::GetFolderPath('Startup'); $programs = [Environment]::GetFolderPath('Programs')
$sh = New-Object -ComObject WScript.Shell
foreach ($l in @((Join-Path $startup 'Claude Animus.lnk'), (Join-Path $startup 'Kotone.lnk'), (Join-Path $startup 'Anima.lnk'), (Join-Path $programs 'Anima.lnk'))) {
  # Only shortcuts that point into this folder.
  if ((Test-Path $l) -and (($sh.CreateShortcut($l).Arguments + $sh.CreateShortcut($l).TargetPath) -like "*$Root*")) { Remove-Item $l -Force; Ok "removed $l" }
}

if ($Purge) {
  Write-Host "`n==> Deleting installed files in $Root" -ForegroundColor Magenta
  foreach ($d in 'node_modules', 'avatar-app\node_modules', '.venv', 'bin', 'logs', 'samples') { $p = Join-Path $Root $d; if (Test-Path $p) { Remove-Item $p -Recurse -Force; Ok "deleted $d" } }
  Get-ChildItem (Join-Path $Root 'models') -File -Exclude 'README.md' -ErrorAction SilentlyContinue | Remove-Item -Force
  Ok 'deleted model files'
}

Write-Host @"

Done. Claude Animus is uninstalled.
Your settings.json backups are next to it: ~/.claude/settings.json.kotone-backup-*
"@ -ForegroundColor Cyan
