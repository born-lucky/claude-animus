<#
  Installs Animus (the one app: Feed, Saved, Gallery, Changes, Studio, Anima) for the current Windows user.
  - builds the glass window (host\AnimaShowcase.exe) with the .NET Framework compiler that ships with Windows
  - adds a Claude Code hook so images, videos, pages and PDFs Claude makes pop up by themselves
  - adds Start menu + Startup shortcuts named "Animus", then starts it
  Run:  powershell -ExecutionPolicy Bypass -File install.ps1      (add -NoHook to skip the Claude Code hook)
#>
param([switch]$NoHook, [switch]$NoStartup)
$ErrorActionPreference = 'Stop'
$d = $PSScriptRoot
"Animus -> $d"

# 0. The WebView2 runtime draws the Animus window. Most Windows 10/11 PCs have it; a very clean one may not.
$wvId = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
function Test-WebView2 {
  foreach ($k in "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$wvId", "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$wvId", "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$wvId") {
    $v = (Get-ItemProperty $k -ErrorAction SilentlyContinue).pv; if (-not $v -or $v -eq '0.0.0.0') { continue }
    # the list can name a runtime whose files are gone, so look for the program itself
    foreach ($b in ${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA) { if (Test-Path "$b\Microsoft\EdgeWebView\Application\$v\msedgewebview2.exe") { return $true } }
  }
  return $false
}
if (-not (Test-WebView2)) {
  "adding Microsoft's WebView2 runtime (the Animus window needs it; this can take a minute or two)"
  $setup = Join-Path $env:TEMP 'MicrosoftEdgeWebview2Setup.exe'
  try {
    Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $setup -UseBasicParsing
    $sig = Get-AuthenticodeSignature $setup
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw 'the download is not signed by Microsoft' }
    Start-Process $setup '/silent /install' -Wait
  } catch { "could not add it: $($_.Exception.Message)" }
  if (Test-WebView2) { 'WebView2 runtime added' } else { 'It could not be added, so Animus will open in an Edge window instead. To get its own window: https://developer.microsoft.com/microsoft-edge/webview2' }
}

# 1. WebView2 SDK dlls
$lib = "$d\host\lib"; New-Item -ItemType Directory -Force $lib | Out-Null
if (-not (Test-Path "$lib\Microsoft.Web.WebView2.WinForms.dll")) {
  "fetching the WebView2 SDK from nuget.org"
  $tmp = Join-Path $env:TEMP "wv2-$(Get-Random)"; New-Item -ItemType Directory -Force $tmp | Out-Null
  Invoke-WebRequest 'https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2' -OutFile "$tmp\wv2.zip" -UseBasicParsing
  Expand-Archive "$tmp\wv2.zip" "$tmp\x" -Force
  Copy-Item "$tmp\x\lib\net462\Microsoft.Web.WebView2.Core.dll", "$tmp\x\lib\net462\Microsoft.Web.WebView2.WinForms.dll", "$tmp\x\runtimes\win-x64\native\WebView2Loader.dll" $lib -Force
  Remove-Item $tmp -Recurse -Force
}

# 2. build the window
if (Test-Path "$d\ui\anima.ico") { Copy-Item "$d\ui\anima.ico" "$d\host\anima.ico" -Force }
Get-Process AnimaShowcase -ErrorAction SilentlyContinue | Stop-Process -Force
& "$d\host\build.ps1"

# 3. Claude Code hook (PostToolUse on Write and Bash); backs up settings.json first
if (-not $NoHook) {
  $sf = "$env:USERPROFILE\.claude\settings.json"
  $s = if (Test-Path $sf) { Get-Content $sf -Raw -Encoding UTF8 | ConvertFrom-Json } else { [pscustomobject]@{} }
  $raw = if (Test-Path $sf) { Get-Content $sf -Raw -Encoding UTF8 } else { '' }
  if ($raw -notmatch 'anima-showcase|showcase[\\/]+tools[\\/]+claude-hook') {
    if (Test-Path $sf) { Copy-Item $sf "$sf.before-showcase.bak" -Force }
    if (-not $s.PSObject.Properties['hooks']) { $s | Add-Member hooks ([pscustomobject]@{}) }
    if (-not $s.hooks.PSObject.Properties['PostToolUse']) { $s.hooks | Add-Member PostToolUse @() }
    $cmd = 'node "' + ("$d\tools\claude-hook.mjs" -replace '\\', '/') + '"'
    $entry = [pscustomobject]@{ matcher = 'Write|Bash'; hooks = @([pscustomobject]@{ type = 'command'; command = $cmd; timeout = 5; async = $true }) }
    $s.hooks.PostToolUse = @($s.hooks.PostToolUse) + $entry
    New-Item -ItemType Directory -Force (Split-Path $sf) | Out-Null
    [IO.File]::WriteAllText($sf, ($s | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding $false))   # no hidden mark (BOM) at the start: strict programs refuse it
    "Claude Code hook added (backup: settings.json.before-showcase.bak)"
  } else {
    if ([IO.File]::ReadAllBytes($sf)[0] -eq 0xEF) { [IO.File]::WriteAllText($sf, $raw, (New-Object Text.UTF8Encoding $false)) }   # versions up to 1.2.0 left a hidden mark (BOM) here
    "Claude Code hook already there"
  }
}

# 4. shortcuts
$ws = New-Object -ComObject WScript.Shell
$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$mk = {
  param($lnk, $arg)
  $l = $ws.CreateShortcut($lnk); $l.TargetPath = $ps
  $l.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$d\start.ps1`" $arg"
  $l.WorkingDirectory = $d; $l.WindowStyle = 7
  if (Test-Path "$d\host\anima.ico") { $l.IconLocation = "$d\host\anima.ico" }
  $l.Save()
}
$programs = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
# shortcuts from older versions of this app (other apps' shortcuts are left alone)
foreach ($old in 'Animus Showcase', 'Anima Showcase') {
  Remove-Item "$programs\$old.lnk", "$programs\Startup\$old.lnk" -Force -ErrorAction SilentlyContinue
}
& $mk "$programs\Animus.lnk" '-Open'
if (-not $NoStartup) { & $mk "$programs\Startup\Animus.lnk" '' }

# 5. start
& "$d\start.ps1"
"done. Open it from Start > Animus. Show anything: .\show.ps1 <file>"
