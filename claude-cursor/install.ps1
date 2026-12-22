<#
  Claude Cursor installer (Windows).
  Creates a .venv here, installs the packages, registers the MCP server for Claude Code (all projects),
  installs the skill, and (with -Startup) starts the overlay when you log in.

    powershell -ExecutionPolicy Bypass -File claude-cursor\install.ps1 [-Startup] [-DesktopApp]

  -DesktopApp also adds the server to the Claude desktop app (claude_desktop_config.json; restart the app).
#>
param([switch]$Startup, [switch]$DesktopApp, [string]$Python, [switch]$NoStart)   # -Python: the python.exe to build .venv with; -NoStart: the Claude Animus watchdog starts it
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$py = 'python'; if (Get-Command py -ErrorAction SilentlyContinue) { $py = 'py' }
if (-not (Test-Path "$here\.venv\Scripts\python.exe")) {
  if ($Python) { & $Python -m venv "$here\.venv" }
  elseif ($py -eq 'py') { & py -3 -m venv "$here\.venv" } else { & python -m venv "$here\.venv" }
}
$vpy = "$here\.venv\Scripts\python.exe"
& $vpy -m pip install -q --upgrade pip
& $vpy -m pip install -q -r "$here\requirements.txt"
Write-Host "Packages installed."

if (Get-Command claude -ErrorAction SilentlyContinue) {
  # Windows PowerShell 5.1 turns claude's stderr into an error under Stop: a first-time remove (nothing to remove) ended the script before the add.
  $ErrorActionPreference = 'Continue'
  & claude mcp remove claude-cursor -s user 2>&1 | Out-Null
  & claude mcp add --scope user claude-cursor -- $vpy "$here\claude_cursor_mcp.py" 2>&1 | Out-Host
  $ok = ($LASTEXITCODE -eq 0)
  $ErrorActionPreference = 'Stop'
  if (-not $ok) { throw 'claude mcp add claude-cursor failed' }
} else { Write-Host "Claude Code CLI not found: add the MCP server yourself: $vpy $here\claude_cursor_mcp.py" }

$skill = Join-Path $env:USERPROFILE '.claude\skills\claude-cursor'
New-Item -ItemType Directory -Force $skill | Out-Null
Copy-Item "$here\skill\SKILL.md" $skill -Force
Write-Host "Skill installed to $skill"

if ($DesktopApp) {
  $cfg = Join-Path $env:APPDATA 'Claude\claude_desktop_config.json'
  if (Test-Path $cfg) { Copy-Item $cfg "$cfg.bak" -Force; $j = Get-Content $cfg -Raw | ConvertFrom-Json } else { $j = [pscustomobject]@{} }
  if (-not $j.PSObject.Properties['mcpServers']) { $j | Add-Member mcpServers ([pscustomobject]@{}) }
  $j.mcpServers | Add-Member -Force 'claude-cursor' ([pscustomobject]@{ command = $vpy; args = @("$here\claude_cursor_mcp.py") })
  $j | ConvertTo-Json -Depth 20 | Set-Content $cfg -Encoding utf8
  Write-Host "Added to the Claude desktop app. Restart the app to load it."
}

if ($Startup) {
  $ws = New-Object -ComObject WScript.Shell
  $l = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Claude Cursor.lnk'))
  $l.TargetPath = "$here\.venv\Scripts\pythonw.exe"; $l.Arguments = "`"$here\claude_cursor.py`""; $l.WorkingDirectory = $here; $l.Save()
  Write-Host "Starts at login."
}
if (-not $NoStart) {
  Start-Process "$here\.venv\Scripts\pythonw.exe" -ArgumentList "`"$here\claude_cursor.py`"" -WorkingDirectory $here
  Write-Host "Claude Cursor is running. Ctrl+Alt+End pauses it."
}
