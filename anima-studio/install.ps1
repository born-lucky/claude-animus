# Installs Anima Studio for this Windows user:
#   %USERPROFILE%\Apps\AnimaStudio (server + window), the get-ready-for-it skill for Claude Code,
#   a Start menu shortcut "Anima Studio", and (with -Startup) starts the server hidden at sign-in.
param([switch]$Startup, [string]$Roots = '')
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $MyInvocation.MyCommand.Path
$dst = Join-Path $env:USERPROFILE 'Apps\AnimaStudio'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js 20+ is needed (https://nodejs.org).' }
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { throw 'Claude Code is needed (https://claude.com/claude-code).' }
New-Item -ItemType Directory -Force (Join-Path $dst 'ui') | Out-Null
Copy-Item "$src\studio.mjs", "$src\start-studio.ps1", "$src\open-studio.ps1", "$src\make-shortcuts.ps1", "$src\uninstall.ps1" $dst -Force
Copy-Item "$src\ui\index.html" (Join-Path $dst 'ui') -Force
$cfg = Join-Path $dst 'config.json'
if (-not (Test-Path $cfg)) {
  $r = if ($Roots) { $Roots -split ';' } else { @('D:\Projects', "$env:USERPROFILE\Projects", "$env:USERPROFILE\source\repos") | Where-Object { Test-Path $_ } | Select-Object -First 1 }
  $say = ''; try { $null = Invoke-WebRequest 'http://127.0.0.1:8765/status' -UseBasicParsing -TimeoutSec 1; $say = 'http://127.0.0.1:8765/say' } catch {}
  [ordered]@{ port = 8772; animaName = 'Anima'; roots = @($r); maxWorkersGlobal = 4; gameProbe = 'http://127.0.0.1:8768/game'; sayUrl = $say; claudePath = '' } |
    ConvertTo-Json | Set-Content $cfg -Encoding UTF8
}
$skill = Join-Path $env:USERPROFILE '.claude\skills\get-ready-for-it'
New-Item -ItemType Directory -Force $skill | Out-Null
Copy-Item "$src\skill\get-ready-for-it\SKILL.md" $skill -Force
& (Join-Path $dst 'make-shortcuts.ps1') -Startup:$Startup | Out-Null
# restart the server so the new files load
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*AnimaStudio\studio.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
& (Join-Path $dst 'start-studio.ps1')
"Anima Studio installed. Open it from the Start menu, or say 'get ready for it' in any project."
