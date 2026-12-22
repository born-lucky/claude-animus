<#
  Claude Animus installer (Windows 10/11, no admin needed): Anima (voice + avatar) and the Animus app. Safe to run again: every step checks first.

    powershell -ExecutionPolicy Bypass -File .\install.ps1

  Options:
    -AiriPath <path to airi.exe>  use this AIRI install instead of searching for it
    -InstallAiri                  download and run the latest AIRI installer without asking
    -NoAiri                       skip AIRI entirely (use the Anima avatar app in avatar-app\ instead)
    -NoStartup                    do not start Anima at login
    -NoHook                       do not add the Claude Code hooks
    -NoListen                     skip the speech-to-text packages (no voice replies; saves about 400 MB)
    -NoLaunch                     do not start everything at the end
    -NoAnimus                     skip the Animus app window (Anima still speaks replies)
#>
param(
  [string]$AiriPath,
  [switch]$InstallAiri,
  [switch]$NoAiri,
  [switch]$NoStartup,
  [switch]$NoHook,
  [switch]$NoListen,
  [switch]$NoLaunch,
  [switch]$NoAnimus
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Root = $PSScriptRoot
Set-Location $Root

function Step($m) { Write-Host "`n==> $m" -ForegroundColor Magenta }
function Ok($m)   { Write-Host "    OK  $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    !!  $m" -ForegroundColor Yellow }
function Fail($m) { Write-Host "    XX  $m" -ForegroundColor Red; exit 1 }

Write-Host @"

  Claude Animus
  -------------
  Installing into: $Root
"@ -ForegroundColor Cyan

# ---------------------------------------------------------------- 1. prerequisites
Step 'Checking Node.js, Python and Claude Code'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail 'Node.js 20+ not found. Install it: winget install OpenJS.NodeJS.LTS  (then open a new terminal)' }
$nv = (& node -v).TrimStart('v'); if ([int]($nv.Split('.')[0]) -lt 20) { Fail "Node.js $nv is too old; need 20+." }
Ok "Node.js $nv"

$py = $null
foreach ($c in @(@('py', '-3'), @('python'), @('python3'))) {
  $cmd = Get-Command $c[0] -ErrorAction SilentlyContinue
  if (-not $cmd -or $cmd.Source -like '*WindowsApps*') { continue }
  $pyArgs = @($c | Select-Object -Skip 1)
  try { $ver = & $c[0] @pyArgs -c 'import sys;print("%d.%d" % sys.version_info[:2])' 2>$null } catch { continue }
  if ($ver -and [version]$ver -ge [version]'3.10' -and [version]$ver -lt [version]'3.14') { $py = $c; break }
}
if (-not $py) { Fail 'Python 3.10 - 3.13 not found. Install it: winget install Python.Python.3.12  (then open a new terminal)' }
Ok "Python $ver ($($py -join ' '))"

if (Get-Command claude -ErrorAction SilentlyContinue) { Ok 'Claude Code found' }
else { Warn 'Claude Code (claude) not on PATH. Install it from https://claude.com/claude-code - Anima speaks its replies.' }

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { Fail '.NET Framework 4 C# compiler not found (it ships with Windows 10/11).' }
Ok 'C# compiler (.NET Framework 4)'

# ---------------------------------------------------------------- 2. AIRI
Step 'Looking for AIRI (the VTuber app, github.com/moeru-ai/airi)'
function Find-Airi {
  $cands = @(
    "$env:LOCALAPPDATA\Programs\airi\airi.exe", "$env:LOCALAPPDATA\Programs\AIRI\AIRI.exe",
    "$env:ProgramFiles\AIRI\airi.exe", "$env:ProgramFiles\airi\airi.exe")
  foreach ($p in $cands) { if (Test-Path $p) { return (Resolve-Path $p).Path } }
  $sh = New-Object -ComObject WScript.Shell
  $menus = @("$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs")
  foreach ($m in $menus) {
    foreach ($lnk in @(Get-ChildItem $m -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -match '^AIRI' })) {
      $t = $sh.CreateShortcut($lnk.FullName).TargetPath; if ($t -and (Test-Path $t) -and $t -match 'airi\.exe$') { return $t } }
  }
  $found = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter 'airi.exe' -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return $found.FullName }
  return $null
}
if ($AiriPath) { if (-not (Test-Path $AiriPath)) { Fail "AIRI not found at $AiriPath" } } else { $AiriPath = Find-Airi }
if ($NoAiri) { Ok 'Skipping AIRI (-NoAiri): the Anima avatar app in avatar-app\ shows her instead' }
elseif (-not $AiriPath) {
  Warn 'AIRI is not installed.'
  $go = $InstallAiri
  if (-not $go) { $go = (Read-Host '    Download and run the latest AIRI installer from GitHub now? [Y/n]') -notmatch '^[nN]' }
  if ($go) {
    try {
      $rel = Invoke-RestMethod 'https://api.github.com/repos/moeru-ai/airi/releases/latest' -Headers @{ 'User-Agent' = 'kotone-installer' }
      $asset = $rel.assets | Where-Object { $_.name -match '\.exe$' -and $_.name -match 'win|setup' -and $_.name -notmatch 'arm64' } | Select-Object -First 1
      if (-not $asset) { throw 'no Windows .exe asset in the latest release' }
      $dl = Join-Path $env:TEMP $asset.name
      Write-Host "    Downloading $($asset.name) ($([math]::Round($asset.size/1MB)) MB)..."
      Invoke-WebRequest $asset.browser_download_url -OutFile $dl
      Write-Host '    Running the AIRI installer - finish it, then come back here.'
      Start-Process $dl -Wait
      $AiriPath = Find-Airi
    } catch { Warn "Automatic AIRI download failed: $_" }
  }
  if (-not $AiriPath) {
    Warn 'Install AIRI from https://github.com/moeru-ai/airi/releases (Windows setup .exe), then run install.ps1 again.'
    Warn 'Continuing with everything else.'
  }
}
if ($AiriPath) { Ok "AIRI: $AiriPath" }

# ---------------------------------------------------------------- 3. Node packages
Step 'Installing Node packages (npm install)'
& npm install --no-audit --no-fund --loglevel=error
if ($LASTEXITCODE) { Fail 'npm install failed' }
Ok 'node_modules ready'

# ---------------------------------------------------------------- 4. Python voice server
Step 'Setting up the voice server (Kokoro TTS in .venv)'
$venvPy = Join-Path $Root '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) {
  $pyArgs = @($py | Select-Object -Skip 1)
  & $py[0] @pyArgs -m venv (Join-Path $Root '.venv'); if ($LASTEXITCODE) { Fail 'could not create .venv' }
}
& $venvPy -m pip install --disable-pip-version-check -q --upgrade pip
$req = Join-Path $Root 'requirements.txt'
if ($NoListen) { $req2 = Join-Path $env:TEMP 'kotone-requirements.txt'; Get-Content $req | Where-Object { $_ -notmatch '^(faster-whisper|sounddevice)' } | Set-Content $req2; $req = $req2 }
& $venvPy -m pip install --disable-pip-version-check -q -r $req
if ($LASTEXITCODE) { Fail 'pip install failed (see above)' }
Ok 'Python packages installed'

$models = Join-Path $Root 'models'; New-Item -ItemType Directory -Force $models | Out-Null
$base = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0'
foreach ($f in 'kokoro-v1.0.onnx', 'voices-v1.0.bin') {
  $dst = Join-Path $models $f
  if ((Test-Path $dst) -and (Get-Item $dst).Length -gt 1MB) { Ok "$f already downloaded"; continue }
  Write-Host "    Downloading $f ..."
  Invoke-WebRequest "$base/$f" -OutFile "$dst.part"; Move-Item -Force "$dst.part" $dst
  Ok $f
}

$popup = Join-Path $Root 'sounds\popup.wav'
if (-not (Test-Path $popup)) { & $venvPy (Join-Path $Root 'tools\make_popup.py') | Out-Null; Ok 'pop-up chime generated' } else { Ok 'pop-up chime present' }

# ---------------------------------------------------------------- 5. native helpers
Step 'Compiling KotoneStage.exe, KotoneWatch.exe, ClaudePointer.exe and Duck.exe'
$bin = Join-Path $Root 'bin'; New-Item -ItemType Directory -Force $bin | Out-Null
Get-Process KotoneStage, KotoneWatch, ClaudePointer -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300
$wpf = Join-Path (Split-Path $csc) 'WPF'
& $csc /nologo /nowarn:0108 /target:winexe /out:"$bin\KotoneStage.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:System.Management.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" (Join-Path $Root 'native\KotoneStage.cs')
if ($LASTEXITCODE) { Fail 'KotoneStage.cs did not compile' }
& $csc /nologo /target:winexe /out:"$bin\KotoneWatch.exe" /r:System.Core.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" (Join-Path $Root 'native\KotoneWatch.cs')
if ($LASTEXITCODE) { Fail 'KotoneWatch.cs did not compile' }
& $csc /nologo /target:winexe /out:"$bin\Duck.exe" (Join-Path $Root 'native\Duck.cs')
if ($LASTEXITCODE) { Fail 'Duck.cs did not compile' }
& $csc /nologo /target:winexe /out:"$bin\ClaudePointer.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" (Join-Path $Root 'native\ClaudePointer.cs') (Join-Path $Root 'native\AskWindow.cs') (Join-Path $Root 'native\AskCard.cs')
if ($LASTEXITCODE) { Fail 'ClaudePointer.cs did not compile' }
Ok 'bin\KotoneStage.exe, bin\KotoneWatch.exe, bin\ClaudePointer.exe, bin\Duck.exe'

# ---------------------------------------------------------------- 5b. Anima avatar app (with -NoAiri)
$AvatarExe = $null
if ($NoAiri) {
  Step 'Setting up the Anima avatar app (avatar-app, npm install)'
  Push-Location (Join-Path $Root 'avatar-app')
  & npm install --no-audit --no-fund --loglevel=error
  $npmOk = -not $LASTEXITCODE
  Pop-Location
  $exe = Join-Path $Root 'avatar-app\node_modules\electron\dist\electron.exe'
  if ($npmOk -and (Test-Path $exe)) { $AvatarExe = $exe; Ok 'avatar app ready (import your own avatar: node avatar-app\import-avatar.js <file.vrm>)' }
  else { Warn 'avatar app npm install failed: run npm install in avatar-app by hand, then start it with npm start' }
}

# ---------------------------------------------------------------- 6. shortcuts
Step 'Creating shortcuts'
$sh = New-Object -ComObject WScript.Shell
$startup = [Environment]::GetFolderPath('Startup')
$programs = [Environment]::GetFolderPath('Programs')
function Link($path, $target, $arguments, $dir, $desc) {
  $l = $sh.CreateShortcut($path); $l.TargetPath = $target; $l.Arguments = $arguments; $l.WorkingDirectory = $dir; $l.Description = $desc; $l.Save()
}
if ($AiriPath) {
  $airiArgs = '--remote-debugging-port=9229'
  Link (Join-Path $programs 'Kotone AIRI.lnk') $AiriPath $airiArgs (Split-Path $AiriPath) 'AIRI with the DevTools port Kotone needs'
  Ok "Start Menu: Kotone AIRI (AIRI with $airiArgs)"
}
if ($AvatarExe) {
  Link (Join-Path $programs 'Anima.lnk') $AvatarExe '.' (Join-Path $Root 'avatar-app') 'Anima, the avatar on the glass box'
  Ok 'Start Menu: Anima'
}
if (-not $NoStartup) {
  Link (Join-Path $startup 'Kotone.lnk') "$env:WINDIR\System32\wscript.exe" "`"$Root\scripts\start-watchdog.vbs`"" $Root 'Kotone bridge, voice and stage'
  Ok 'Startup: Kotone (bridge + voice + stage watchdog)'
  if ($AiriPath) { Copy-Item (Join-Path $programs 'Kotone AIRI.lnk') (Join-Path $startup 'Kotone AIRI.lnk') -Force; Ok 'Startup: Kotone AIRI' }
  if ($AvatarExe) { Copy-Item (Join-Path $programs 'Anima.lnk') (Join-Path $startup 'Anima.lnk') -Force; Ok 'Startup: Anima' }
}

# ---------------------------------------------------------------- 7. Claude Code hook
if (-not $NoHook) {
  Step 'Adding the Claude Code hooks (~/.claude/settings.json, backed up first)'
  & node (Join-Path $Root 'tools\hook-setup.mjs') install
  if ($LASTEXITCODE) { Warn 'Hooks not added. Add them by hand - see README "Manual setup".' }
}

# ---------------------------------------------------------------- 8. launch
if (-not $NoLaunch) {
  Step 'Starting Anima'
  if (-not (Get-Process airi -ErrorAction SilentlyContinue) -and $AiriPath) {
    # Launch through the shortcut: starting airi.exe straight from PowerShell can crash it with EPIPE.
    Start-Process explorer.exe "`"$(Join-Path $programs 'Kotone AIRI.lnk')`""
    Ok 'AIRI starting'
  }
  if ($AvatarExe -and -not (Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $AvatarExe })) {
    Start-Process explorer.exe "`"$(Join-Path $programs 'Anima.lnk')`""; Ok 'Anima avatar starting'
  }
  $running = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*watchdog.ps1*' }
  if (-not $running) { Start-Process wscript.exe "`"$Root\scripts\start-watchdog.vbs`""; Ok 'watchdog started (bridge, voice, stage come up within ~30 s)' }
  else { Ok 'watchdog already running' }
}

# ---------------------------------------------------------------- 9. Animus app
if (-not $NoAnimus) {
  Step 'Installing the Animus app (Start menu: Animus)'
  $a = @{}; if ($NoHook) { $a.NoHook = $true }; if ($NoStartup) { $a.NoStartup = $true }
  try { & (Join-Path $Root 'showcase\install.ps1') @a; Ok 'Animus installed' }
  catch { Warn "Animus not installed: $($_.Exception.Message). Run showcase\install.ps1 later." }
}

# ---------------------------------------------------------------- 10. AIRI settings
Write-Host @"

==> Last step: point AIRI at Anima (one time, in AIRI's Settings)

  1. Settings > Providers > Chat > OpenAI Compatible
       Base URL : http://127.0.0.1:8765/v1/
       API key  : local
  2. Settings > Modules > Consciousness
       Provider : OpenAI Compatible      Model : claude-relay
  3. Settings > Providers > Speech > OpenAI Compatible
       Base URL : http://127.0.0.1:8766/v1/
       API key  : local
  4. Settings > Modules > Speech
       Provider : OpenAI Compatible      Model : kotone      Voice : kotone
  5. Settings > Models > import  $Root\avatar\Kotone.vrm  and select it.

  Then test:   powershell -File "$Root\say.ps1" "Hi! It's me, Anima!"
  Or just talk to Claude Code - every reply is spoken.
  Settings (voice, monitor, talk keys, wake word, game mode):  http://127.0.0.1:8765/settings  or the tray icon.
  Animus (the app): Start menu > Animus.

"@ -ForegroundColor Cyan
Write-Host 'Done!' -ForegroundColor Green
