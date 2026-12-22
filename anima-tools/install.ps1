<#
.SYNOPSIS
  Registers the anima-tools MCP server with Claude Code (user scope) and, with -DesktopApp,
  with the Claude desktop app.
.EXAMPLE
  .\install.ps1
  .\install.ps1 -DesktopApp
#>
param([switch]$DesktopApp)
$ErrorActionPreference = 'Stop'

$here   = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $here 'anima-tools.mjs'
if (-not (Test-Path -LiteralPath $script)) { throw "anima-tools.mjs not found next to install.ps1" }
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) { throw "node is not on PATH. Install Node.js 18 or newer first." }
$node = $nodeCmd.Source

# Claude Code (user scope)
$claude = Get-Command claude -ErrorAction SilentlyContinue
if (-not $claude) {
  Write-Warning "claude CLI not found on PATH; skipped Claude Code registration."
} else {
  $ErrorActionPreference = 'Continue'   # claude's stderr must not abort the script
  $null = & claude mcp get anima-tools 2>&1
  $registered = ($LASTEXITCODE -eq 0)
  $ErrorActionPreference = 'Stop'
  $ErrorActionPreference = 'Continue'; $cur = (& claude mcp get anima-tools 2>&1 | Out-String); $ErrorActionPreference = 'Stop'
  if ($registered -and -not ($cur -like "*$script*")) {
    # registered from another folder (an older install): point it at this one
    $ErrorActionPreference = 'Continue'; & claude mcp remove --scope user anima-tools 2>&1 | Out-Null; $ErrorActionPreference = 'Stop'; $registered = $false
  }
  if ($registered) {
    Write-Output "Claude Code: anima-tools already registered (skipped)."
  } else {
    $ErrorActionPreference = 'Continue'
    & claude mcp add --scope user anima-tools -- node $script
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw "claude mcp add failed (exit $LASTEXITCODE)" }
    Write-Output "Claude Code: anima-tools registered (user scope)."
  }
}

# Claude desktop app
if ($DesktopApp) {
  $config = Join-Path $env:APPDATA 'Claude\claude_desktop_config.json'
  & $node (Join-Path $here 'desktop-config.mjs') add $config $script
  if ($LASTEXITCODE -ne 0) { throw "could not update $config" }
  Write-Output "Desktop app: restart the Claude desktop app yourself to load anima-tools."
}
