# Removes the Claude Cursor MCP server, skill and login shortcut, and stops the overlay.
$here = $PSScriptRoot
try { & "$here\.venv\Scripts\python.exe" "$here\cc.py" quit | Out-Null } catch {}
if (Get-Command claude -ErrorAction SilentlyContinue) { claude mcp remove claude-cursor -s user 2>$null | Out-Null }
Remove-Item -Recurse -Force (Join-Path $env:USERPROFILE '.claude\skills\claude-cursor') -ErrorAction SilentlyContinue
Remove-Item -Force (Join-Path ([Environment]::GetFolderPath('Startup')) 'Claude Cursor.lnk') -ErrorAction SilentlyContinue
Write-Host "Removed. (If you used -DesktopApp, delete the claude-cursor entry from claude_desktop_config.json.)"
