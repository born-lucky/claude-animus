<#
  sign.ps1 - "sign here" on the pop-up card. Shows the page and a box to draw in; when the user presses Sign it, that drawing is
  placed on a copy of this one document and deleted. It is never kept or used again. Prints one JSON line: {"result","file","why"}.
    powershell -File sign.ps1 -File C:\docs\lease.pdf -Spot 0.55,0.82,0.3,0.06 [-Page 3] [-Chat "Lease review"] [-Title "Sign the lease"]
  -Spot: x,y,w,h as fractions of the page from its top left. PDF, PNG or JPG. The signed copy is <name>-signed next to the original.
  Needs Python with pypdfium2 and pillow (KOTONE_PYTHON, else the .venv next to this folder, else python).
#>
param([Parameter(Mandatory)][string]$File, [Parameter(Mandatory)][string]$Spot, [int]$Page = 1, [string]$Chat = '', [string]$Title = '', [int]$Secs = 600)
$ErrorActionPreference = 'Stop'
$url = if ($env:KOTONE_POINTER_URL) { $env:KOTONE_POINTER_URL.TrimEnd('/') } else { 'http://127.0.0.1:8767' }
function Out-Result($r, $f, $w) { [pscustomobject]@{ result = $r; file = $f; why = $w } | ConvertTo-Json -Compress; exit $(if ($r -eq 'ok') { 0 } else { 1 }) }
if ($Spot -notmatch '^[\d.]+(,[\d.]+){3}$') { Out-Result 'fail' '' 'Spot must be x,y,w,h' }
$doc = Get-Item -LiteralPath $File; if ($doc.Extension -notmatch '^\.(pdf|png|jpe?g)$') { Out-Result 'fail' '' 'only PDF, PNG and JPG can be signed' }
$py = @($env:KOTONE_PYTHON, "$PSScriptRoot\sign-venv\Scripts\python.exe", "$PSScriptRoot\.venv\Scripts\python.exe", "$PSScriptRoot\..\.venv\Scripts\python.exe") | ? { $_ -and (Test-Path $_) } | select -First 1; if (-not $py) { $py = 'python' }
$id = 'sign-' + [guid]::NewGuid().ToString('N'); $dir = New-Item -ItemType Directory (Join-Path $env:TEMP "animus-$id")
$preview = "$dir\page.png"; $sig = "$dir\signature.png"; $before = (Get-FileHash -LiteralPath $doc.FullName).Hash
try {
  $ErrorActionPreference = 'Continue'
  $m = & $py "$PSScriptRoot\sign.py" preview $doc.FullName $Page $Spot $preview 2>&1; if ($LASTEXITCODE) { Out-Result 'fail' '' "$(@($m)[-1])" }
  if (-not $Title) { $Title = "Sign $($doc.Name)" }; $e = { param($x) [uri]::EscapeDataString("$x") }
  $from = "$Chat" + $(if ($Chat) { ' - ' } else { '' }) + "$($doc.Name), page $Page"
  try { Invoke-RestMethod "$url/sign?id=$id&title=$(& $e $Title)&chat=$(& $e $from)&preview=$(& $e $preview)&out=$(& $e $sig)" -TimeoutSec 5 -ErrorAction Stop | Out-Null } catch { Out-Result 'held' '' 'a game is in front, or another signature is being asked for; try again later' }
  $t0 = Get-Date; $res = ''
  while (-not $res -and ((Get-Date) - $t0).TotalSeconds -lt $Secs) { Start-Sleep 1; try { $la = Invoke-RestMethod "$url/last" -TimeoutSec 2; if ($la.id -eq $id) { $res = "$($la.result)" } } catch {} }
  if ($res -ne 'ok') { Out-Result $(if ($res) { 'declined' } else { 'timeout' }) '' 'not signed' }
  if ((Get-FileHash -LiteralPath $doc.FullName).Hash -ne $before) { Out-Result 'fail' '' 'the document changed while the card was up, so it was not signed' }
  $out = Join-Path $doc.DirectoryName ($doc.BaseName + '-signed' + $doc.Extension); for ($i = 2; Test-Path -LiteralPath $out; $i++) { $out = Join-Path $doc.DirectoryName ($doc.BaseName + "-signed-$i" + $doc.Extension) }
  $m = & $py "$PSScriptRoot\sign.py" stamp $doc.FullName $Page $Spot $sig $out 2>&1; if ($LASTEXITCODE) { Out-Result 'fail' '' "$(@($m)[-1])" }
  Out-Result 'ok' $out ''
} finally { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
