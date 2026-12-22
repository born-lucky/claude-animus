<#
.SYNOPSIS
  Removes the anima-tools MCP server from Claude Code (user scope) and from the Claude desktop app config.
#>
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

$claude = Get-Command claude -ErrorAction SilentlyContinue
if ($claude) {
  $ErrorActionPreference = 'Continue'   # claude's stderr must not abort the script
  $null = & claude mcp get anima-tools 2>&1
  $registered = ($LASTEXITCODE -eq 0)
  $ErrorActionPreference = 'Stop'
  if ($registered) {
    $ErrorActionPreference = 'Continue'
    & claude mcp remove --scope user anima-tools
    $ErrorActionPreference = 'Stop'
    Write-Output "Claude Code: anima-tools removed."
  } else { Write-Output "Claude Code: anima-tools was not registered." }
} else { Write-Warning "claude CLI not found on PATH; skipped Claude Code." }

$config = Join-Path $env:APPDATA 'Claude\claude_desktop_config.json'
if (Test-Path -LiteralPath $config) {
  $node = (Get-Command node -ErrorAction Stop).Source
  & $node (Join-Path $here 'desktop-config.mjs') remove $config
  if ($LASTEXITCODE -ne 0) { throw "could not update $config" }
}
