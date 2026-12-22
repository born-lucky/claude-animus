# Removes the Claude Cursor MCP server, skill and login shortcut, and stops the overlay.
$here = $PSScriptRoot
$ErrorActionPreference = 'Continue'; try { & "$here\.venv\Scripts\python.exe" "$here\cc.py" quit *> $null } catch {}  # the overlay may already be closed
if (Get-Command claude -ErrorAction SilentlyContinue) { $ErrorActionPreference = 'Continue'; & claude mcp remove claude-cursor -s user 2>&1 | Out-Null }
Remove-Item -Recurse -Force (Join-Path $env:USERPROFILE '.claude\skills\claude-cursor') -ErrorAction SilentlyContinue
Remove-Item -Force (Join-Path ([Environment]::GetFolderPath('Startup')) 'Claude Cursor.lnk') -ErrorAction SilentlyContinue
Write-Host "Removed. (If you used -DesktopApp, delete the claude-cursor entry from claude_desktop_config.json.)"
