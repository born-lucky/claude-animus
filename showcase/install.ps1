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

# 1. WebView2 SDK dlls (the runtime itself ships with Windows 10/11 + Edge)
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
    $s | ConvertTo-Json -Depth 20 | Set-Content $sf -Encoding UTF8
    "Claude Code hook added (backup: settings.json.before-showcase.bak)"
  } else { "Claude Code hook already there" }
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
