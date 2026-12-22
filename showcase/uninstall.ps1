# Removes Animus Showcase's shortcuts and Claude Code hook and stops it. Your saved outputs (media\) are left alone.
$d = $PSScriptRoot
& "$d\stop.ps1" | Out-Null
$sm = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
Remove-Item "$sm\Animus.lnk", "$sm\Startup\Animus.lnk", "$sm\Animus Showcase.lnk", "$sm\Startup\Animus Showcase.lnk" -ErrorAction SilentlyContinue
$sf = "$env:USERPROFILE\.claude\settings.json"
if (Test-Path $sf) {
  $s = Get-Content $sf -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($s.hooks -and $s.hooks.PostToolUse) {
    $s.hooks.PostToolUse = @($s.hooks.PostToolUse | Where-Object { -not ($_.hooks | Where-Object { $_.command -like '*claude-hook.mjs*' -and $_.command -like '*showcase*' }) })
    $s | ConvertTo-Json -Depth 20 | Set-Content $sf -Encoding UTF8
  }
}
"Animus removed (media folder kept)."
