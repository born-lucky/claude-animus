<#
  Show something in Anima Showcase.
    .\show.ps1 C:\renders\trailer.mp4 -Title "Trailer v2" -From "Video thread" -Note "Final cut, 32 s"
    .\show.ps1 -Url https://example.com/page -Title "Live demo"
  -Link: a link back to the chat that made it (the "Go to the chat" button opens it).
#>
param([Parameter(Position = 0)][string]$Path, [string]$Url, [string]$Text, [string]$Title, [string]$From, [string]$Note, [string]$Link, [string]$Say, [switch]$Quiet)
$body = @{ title = $Title; from = $From; note = $Note; link = $Link; say = $Say; quiet = [bool]$Quiet }
if ($Path) { $body.path = (Resolve-Path -LiteralPath $Path).Path } elseif ($Url) { $body.url = $Url } elseif ($Text) { $body.text = $Text } else { throw 'Give a file path, -Url or -Text' }
try {
  $r = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8774/api/show' -ContentType 'application/json; charset=utf-8' `
    -Body ([Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))) -TimeoutSec 5
  "shown $($r.id)"
} catch {
  # server not running: drop it in the inbox, it is picked up on the next start
  if ($Path) {
    $inbox = Join-Path $PSScriptRoot 'inbox'; New-Item -ItemType Directory -Force $inbox | Out-Null
    $dest = Join-Path $inbox (Split-Path $Path -Leaf); Copy-Item -LiteralPath $Path $dest -Force
    @{ title = $Title; from = $From; note = $Note; link = $Link; say = $Say } | ConvertTo-Json | Set-Content "$dest.json" -Encoding UTF8
    "queued in inbox (showcase is not running)"
  } else { throw "Anima Showcase is not running: $_" }
}
