<#
  Claude Animus installer (Windows 10/11, no admin needed): Anima (her own avatar app, voice and ears) and the Animus app.
  Safe to run again, and it updates an older install: every step checks first.

    powershell -ExecutionPolicy Bypass -File .\install.ps1

  Options:
    -NoStartup   do not start Anima at login
    -NoHook      do not add the Claude Code hooks
    -NoListen    skip the speech-to-text packages (no voice replies; saves about 400 MB)
    -NoLaunch    do not start everything at the end
    -NoAnimus    skip the Animus app window (Anima still speaks replies)
    -NoCursor    skip Claude Cursor (Claude's own pointers) and Anima's tools in your Claude chats
#>
param(
  [switch]$NoStartup,
  [switch]$NoHook,
  [switch]$NoListen,
  [switch]$NoLaunch,
  [switch]$NoAnimus,
  [switch]$NoCursor,   # skip Claude Cursor and Anima's tools for Claude chats
  [switch]$NoAiri   # accepted for older shortcuts and prompts; it changes nothing (there is only one setup now)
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
function RefreshPath { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function Get-Winget { Get-Command winget -ErrorAction SilentlyContinue }
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node -and (Get-Winget)) {
  Warn 'Node.js is not installed. Installing it with winget (Windows may ask you to allow it)...'
  & winget install --id OpenJS.NodeJS.LTS -e --source winget --silent --accept-package-agreements --accept-source-agreements | Out-Host
  RefreshPath; $node = Get-Command node -ErrorAction SilentlyContinue
}
if (-not $node) { Fail 'Node.js 20+ is needed. Install it from https://nodejs.org (LTS), then double-click Install Claude Animus again.' }
$nv = (& node -v).TrimStart('v'); if ([int]($nv.Split('.')[0]) -lt 20) { Fail "Node.js $nv is too old; need 20+." }
Ok "Node.js $nv"

$py = $null
foreach ($c in @(@('py', '-3'), @('python'), @('python3'))) {
  $cmd = Get-Command $c[0] -ErrorAction SilentlyContinue
  if (-not $cmd -or $cmd.Source -like '*WindowsApps*') { continue }
  $pyArgs = @($c | Select-Object -Skip 1)
  try { $ver = & $c[0] @pyArgs -c "import sys;print('%d.%d' % sys.version_info[:2])" 2>$null } catch { continue }
  if ($ver -and [version]$ver -ge [version]'3.10' -and [version]$ver -lt [version]'3.14') { $py = $c; break }
}
function Find-Py {
  foreach ($c in @(@('py', '-3.12'), @('py', '-3'), @('python'), @('python3'))) {
    $cmd = Get-Command $c[0] -ErrorAction SilentlyContinue
    if (-not $cmd -or $cmd.Source -like '*WindowsApps*') { continue }
    $pyArgs = @($c | Select-Object -Skip 1)
    try { $v = & $c[0] @pyArgs -c "import sys;print('%d.%d' % sys.version_info[:2])" 2>$null } catch { continue }
    if ($v -and [version]$v -ge [version]'3.10' -and [version]$v -lt [version]'3.14') { $script:ver = $v; return ,$c }
  }
  return $null
}
if (-not $py) { $py = Find-Py }
if (-not $py -and (Get-Winget)) {
  Warn 'Python 3.10 - 3.13 is not installed. Installing Python 3.12 for this user with winget...'
  & winget install --id Python.Python.3.12 -e --source winget --silent --scope user --accept-package-agreements --accept-source-agreements | Out-Host
  RefreshPath; $py = Find-Py
}
if (-not $py) { Fail 'Python 3.12 is needed. Install it from https://www.python.org/downloads/ (tick "Add python.exe to PATH"), then double-click Install Claude Animus again.' }
Ok "Python $ver ($($py -join ' '))"

if (Get-Command claude -ErrorAction SilentlyContinue) { Ok 'Claude Code found' }
else { Warn 'Claude Code (claude) not on PATH. Install it from https://claude.com/claude-code - Anima speaks its replies.' }

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { Fail '.NET Framework 4 C# compiler not found (it ships with Windows 10/11).' }
Ok 'C# compiler (.NET Framework 4)'

# ---------------------------------------------------------------- 2. an older install
# Older versions ran their programs from another folder (or this one) and started an external VTuber app at login.
# Stop what runs from this folder and from the folder the login shortcut points at, and remove the old shortcuts.
Step 'Looking for an older Claude Animus install'
$sh = New-Object -ComObject WScript.Shell
$startup = [Environment]::GetFolderPath('Startup')
$programs = [Environment]::GetFolderPath('Programs')
$stopper = Join-Path $Root 'scripts\stop-install.ps1'
$oldRoot = $null
foreach ($n in 'Claude Animus.lnk', 'Kotone.lnk') {
  $p = Join-Path $startup $n; if (-not (Test-Path $p)) { continue }
  $a = $sh.CreateShortcut($p).Arguments
  $tp = $sh.CreateShortcut($p).TargetPath
  if ($a -match '"([^"]+)\\scripts\\start-watchdog\.vbs"' -or $tp -match '^(.+)\\bin\\AnimaStart\.exe$') { $cand = $Matches[1]
    # Only a folder that really is a Claude Animus install (it has install.ps1 next to bridge.mjs) is touched.
    if ((Test-Path (Join-Path $cand 'install.ps1')) -and (Test-Path (Join-Path $cand 'bridge.mjs'))) { if ($cand.TrimEnd('\') -ne $Root.TrimEnd('\')) { $oldRoot = $cand } }
  }
}
& $stopper -Root $Root -Quiet -OldVtuber
if ($oldRoot) {
  & $stopper -Root $oldRoot -Quiet; Ok "older install in $oldRoot stopped (its files are left there; delete that folder when you like)"
  # Keep the user's settings, voice and speech style, and an imported avatar.
  foreach ($f in 'settings.json', 'voice.json', 'style.json') { $src = Join-Path $oldRoot $f; if (Test-Path $src) { Copy-Item $src (Join-Path $Root $f) -Force } }
  $oldAv = Join-Path $oldRoot 'avatar'; Get-ChildItem $oldAv -Filter *.vrm -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'Kotone.vrm' } | Copy-Item -Destination (Join-Path $Root 'avatar') -Force
  Ok 'settings, voice and imported avatars copied from the older install'
}
$gone = 0
foreach ($p in @((Join-Path $startup 'Kotone AIRI.lnk'), (Join-Path $programs 'Kotone AIRI.lnk'), (Join-Path $startup 'Anima.lnk'))) { if (Test-Path $p) { Remove-Item $p -Force; $gone++ } }
if ($gone) { Ok "removed $gone old shortcut(s): Anima now runs on her own avatar app" } else { Ok 'nothing old to switch over' }

# ---------------------------------------------------------------- 3. Node packages
Step 'Installing Node packages (npm install)'
& npm install --no-audit --no-fund --loglevel=error
if ($LASTEXITCODE) { Fail 'npm install failed' }
$oldLib = Join-Path $Root 'node_modules\@proj-airi'; if (Test-Path $oldLib) { Remove-Item $oldLib -Recurse -Force -ErrorAction SilentlyContinue }   # left by versions up to 1.2.0, no longer used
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
if (-not (Test-Path "$env:WINDIR\System32\msvcp140.dll")) {
  # The voice needs Microsoft's Visual C++ runtime, which a new Windows may not have. Keep a private copy in .venv (no admin needed)
  # and load it before anything else.
  & $venvPy -m pip install --disable-pip-version-check -q msvc-runtime
  if ($LASTEXITCODE) { Fail 'could not add the Visual C++ runtime for the voice (see above)' }
  [IO.File]::WriteAllText((Join-Path $Root '.venv\Lib\site-packages\sitecustomize.py'), @'
import ctypes, os, sys
for _n in ("vcruntime140", "vcruntime140_1", "msvcp140", "msvcp140_1", "msvcp140_2", "concrt140", "vcomp140"):
    _p = os.path.join(sys.prefix, "Scripts", _n + ".dll")
    if os.path.exists(_p):
        try: ctypes.WinDLL(_p)
        except OSError: pass
'@)
  Ok 'Visual C++ runtime added for the voice'
}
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
Step 'Compiling the glass box, chat reader, pointer, Anima spot and volume helper'
$bin = Join-Path $Root 'bin'; New-Item -ItemType Directory -Force $bin | Out-Null
Start-Sleep -Milliseconds 300   # step 2 stopped this folder's programs, so the files are free
$wpf = Join-Path (Split-Path $csc) 'WPF'
& $csc /nologo /warn:0 /target:winexe /out:"$bin\KotoneStage.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:System.Management.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" (Join-Path $Root 'native\KotoneStage.cs')
if ($LASTEXITCODE) { Fail 'KotoneStage.cs did not compile' }
& $csc /nologo /warn:0 /target:winexe /out:"$bin\KotoneWatch.exe" /r:System.Core.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" (Join-Path $Root 'native\KotoneWatch.cs')
if ($LASTEXITCODE) { Fail 'KotoneWatch.cs did not compile' }
& $csc /nologo /warn:0 /target:winexe /out:"$bin\Duck.exe" (Join-Path $Root 'native\Duck.cs')
if ($LASTEXITCODE) { Fail 'Duck.cs did not compile' }
& $csc /nologo /warn:0 /target:winexe /out:"$bin\AnimaSpot.exe" /r:System.Windows.Forms.dll (Join-Path $Root 'native\AnimaSpot.cs')
if ($LASTEXITCODE) { Fail 'AnimaSpot.cs did not compile' }
& $csc /nologo /warn:0 /target:winexe /out:"$bin\AnimaStart.exe" (Join-Path $Root 'native\AnimaStart.cs')
if ($LASTEXITCODE) { Fail 'AnimaStart.cs did not compile' }
& $csc /nologo /warn:0 /target:winexe /out:"$bin\ClaudePointer.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" (Join-Path $Root 'native\ClaudePointer.cs') (Join-Path $Root 'native\AskWindow.cs') (Join-Path $Root 'native\AskCard.cs')
if ($LASTEXITCODE) { Fail 'ClaudePointer.cs did not compile' }
Ok 'bin\KotoneStage.exe, bin\KotoneWatch.exe, bin\ClaudePointer.exe, bin\AnimaSpot.exe, bin\Duck.exe'

# ---------------------------------------------------------------- 5b. Anima avatar app
Step 'Setting up Anima, her avatar app (avatar-app, npm install)'
Push-Location (Join-Path $Root 'avatar-app')
& npm install --no-audit --no-fund --loglevel=error
$npmOk = -not $LASTEXITCODE
Pop-Location
$AvatarExe = Join-Path $Root 'avatar-app\node_modules\electron\dist\electron.exe'
if ($npmOk -and -not (Test-Path $AvatarExe)) {
  # With Node.js 26 the electron package's own unpacking stops halfway without an error, and npm 12 may not run it at all: fetch and unpack it here.
  $el = Join-Path $Root 'avatar-app\node_modules\electron'
  $ev = (Get-Content (Join-Path $el 'package.json') -Raw | ConvertFrom-Json).version
  $zn = "electron-v$ev-win32-x64.zip"; $zf = Join-Path $env:TEMP $zn
  Write-Host "    Downloading $zn ..."
  Invoke-WebRequest "https://github.com/electron/electron/releases/download/v$ev/$zn" -OutFile $zf -UseBasicParsing
  $want = (Get-Content (Join-Path $el 'checksums.json') -Raw | ConvertFrom-Json).$zn
  $sha = [Security.Cryptography.SHA256]::Create(); $fs = [IO.File]::OpenRead($zf)
  $got = ([BitConverter]::ToString($sha.ComputeHash($fs)) -replace '-', ''); $fs.Close()
  if ($got -ne $want) { Fail "The download of $zn is damaged. Run the installer again." }
  if (Test-Path "$el\dist") { Remove-Item "$el\dist" -Recurse -Force }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zf, "$el\dist")
  [IO.File]::WriteAllText("$el\path.txt", 'electron.exe'); Remove-Item $zf -Force
}
if (-not ($npmOk -and (Test-Path $AvatarExe))) { Fail 'The avatar app did not install (npm install in avatar-app failed; see above).' }
# anima.on: the bridge sends her lines to the avatar app and the watchdog keeps it and the Anima spot running.
Set-Content (Join-Path $Root 'anima.on') 'Anima runs on her own avatar app (avatar-app).' -Encoding ASCII
$cfgFile = Join-Path $Root 'anima.json'
$cfg = $null; if (Test-Path $cfgFile) { try { $cfg = Get-Content $cfgFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch {} }
if (-not $cfg) { $cfg = [pscustomobject]@{} }
# live = she takes Claude's replies; voiceOnly + avatar = the glass box (KotoneStage) owns the box and the wake word, she stands on it and speaks.
foreach ($kv in @(@('mode', 'live'), @('port', 8778), @('voiceOnly', $true), @('avatar', $true), @('wake', $false), @('hidden', $false))) {
  $cfg | Add-Member -NotePropertyName $kv[0] -NotePropertyValue $kv[1] -Force }
[IO.File]::WriteAllText($cfgFile, ($cfg | ConvertTo-Json -Depth 5))
Ok 'Anima is set up (your own avatar: tray icon > Import avatar, or node avatar-app\import-avatar.js <file.vrm>)'

# ---------------------------------------------------------------- 6. shortcuts
Step 'Creating shortcuts'
function Link($path, $target, $arguments, $dir, $desc, $icon) {
  $l = $sh.CreateShortcut($path); $l.TargetPath = $target; $l.Arguments = $arguments; $l.WorkingDirectory = $dir; $l.Description = $desc; if ($icon) { $l.IconLocation = $icon }; $l.Save()
}
$animaIcon = Join-Path $Root 'avatar-app\icon.ico'
Link (Join-Path $programs 'Anima.lnk') "$Root\bin\AnimaStart.exe" 'watchdog' $Root 'Start Anima (voice, ears, glass box and avatar)' $animaIcon
Ok 'Start Menu: Anima'
if (-not $NoStartup) {
  $old = Join-Path $startup 'Kotone.lnk'
  if ((Test-Path $old) -and $sh.CreateShortcut($old).Arguments -match 'start-watchdog\.vbs' -and ($oldRoot -or $sh.CreateShortcut($old).Arguments -like "*$Root*")) { Remove-Item $old -Force }
  Link (Join-Path $startup 'Claude Animus.lnk') "$Root\bin\AnimaStart.exe" 'watchdog' $Root 'Starts Anima at login' $animaIcon
  Ok 'Startup: Anima starts at login'
}

# ---------------------------------------------------------------- 7. Claude Code hook
if (-not $NoHook) {
  Step 'Adding the Claude Code hooks (~/.claude/settings.json, backed up first)'
  & node (Join-Path $Root 'tools\hook-setup.mjs') install
  if ($LASTEXITCODE) { Warn 'Hooks not added. Add them by hand - see README "Manual setup".' }
}

# ---------------------------------------------------------------- 7b. Claude Cursor and Anima's tools
if (-not $NoCursor) {
  Step "Adding Claude Cursor and Anima's tools to Claude Code"
  try {
    $basePy = (& $venvPy -c "import sys;print(sys._base_executable)").Trim()
    & (Join-Path $Root 'claude-cursor\install.ps1') -Python $basePy -NoStart | Out-Host
    Ok 'Claude Cursor: every Claude chat gets its own pointer (the watchdog keeps it running; Ctrl+Alt+End pauses it)'
  } catch { Warn "Claude Cursor not set up: $($_.Exception.Message). Run claude-cursor\install.ps1 later." }
  try { & (Join-Path $Root 'anima-tools\install.ps1') | Out-Host; Ok "Anima's tools: Claude chats can speak, ask for you, show results and use the cursor" }
  catch { Warn "Anima's tools not added: $($_.Exception.Message). Run anima-tools\install.ps1 later." }
}

# ---------------------------------------------------------------- 8. launch
if (-not $NoLaunch) {
  Step 'Starting Anima'
  Start-Process "$Root\bin\AnimaStart.exe" 'watchdog'
  Ok 'starting: the voice, glass box and Anima come up within about 30 s'
}

# ---------------------------------------------------------------- 9. Animus app
if (-not $NoAnimus) {
  Step 'Installing the Animus app (Start menu: Animus)'
  $a = @{}; if ($NoHook) { $a.NoHook = $true }; if ($NoStartup) { $a.NoStartup = $true }
  try { & (Join-Path $Root 'showcase\install.ps1') @a; Ok 'Animus installed' }
  catch { Warn "Animus not installed: $($_.Exception.Message). Run showcase\install.ps1 later." }
}

# ---------------------------------------------------------------- 10. done
Write-Host @"

==> Anima is installed.

  Test her:      powershell -File "$Root\say.ps1" "Hi! It's me, Anima!"
  Or just talk to Claude Code: every reply is spoken.
  Your own avatar: tray icon > Import avatar (.vrm), or  node "$Root\avatar-app\import-avatar.js" "<file.vrm>"
  Settings (voice, monitor, talk keys, wake word, game mode):  http://127.0.0.1:8765/settings  or the tray icon.
  Animus (the app): Start menu > Animus.   Start Anima again later: Start menu > Anima.

"@ -ForegroundColor Cyan
Write-Host 'Done!' -ForegroundColor Green
