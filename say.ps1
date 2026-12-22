param([Parameter(Mandatory)][string]$Text, [string]$From = "", [string]$Link = "", [int]$Port = 8765)
# Make Kotone say anything:  .\say.ps1 "Hello! Build finished."
# Posts the text to the local Kotone bridge, exactly like the Claude Code hook does.
# -From names the chat that is speaking (shown in the "SENT FROM" tag). -Link is that chat's claude:// link
# (claude://claude.ai/code/session_<id>), which lets a voice or typed reply go straight back to it.
$o = @{ text = $Text }
if ($From -or $Link) { $o.source = @{ entry = 'cloud-chat'; cwd = "cloud:$From|$Link" } }
$body = $o | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$Port/say" -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 3 | Out-Null
