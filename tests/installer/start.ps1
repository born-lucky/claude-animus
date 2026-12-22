<#
  Tests a Claude Animus download in Windows Sandbox: a clean, throwaway Windows, separate from this PC.
    -Mode try    opens it on screen for a person. Closing the window erases everything in it.
    -Mode auto   runs every check out of sight (static, bare, ready, update, over, last) and writes runs\<time>\report.html.
                 Exit code 0 = ready to release, 1 = something must be fixed, 2 = a check did not finish.
  -Zip <file>    the build to test. Without it: try = the public release, auto = the newest among candidates\ and the public release.
#>
param(
  [ValidateSet('try', 'auto')][string]$Mode = 'try',
  [string]$Zip,
  [string]$Scenario = 'static,bare,ready,update,over,last',
  [string]$OldVersion = '1.2.0',
  [int]$MemoryMB = 6144,
  [int]$LimitMin = 75,
  [string]$VGpu = 'Enable',
  [switch]$OpenReport
)
# Started from PowerShell 7, Windows PowerShell inherits a module path it cannot use.
$env:PSModulePath = "$([Environment]::GetEnvironmentVariable('PSModulePath', 'Machine'));$env:ProgramFiles\WindowsPowerShell\Modules"
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Kit = $PSScriptRoot; $Cache = "$Kit\cache"; $Repo = 'born-lucky/claude-animus'
New-Item -ItemType Directory -Force $Cache, "$Kit\candidates", "$Kit\runs" | Out-Null
function Say($m) { Write-Host "$(Get-Date -f HH:mm:ss)  $m" }
function Stop-With($m) { Write-Host "`n  $m`n" -ForegroundColor Yellow; exit 2 }
function Save-Json($file, $o) { [IO.File]::WriteAllText($file, ($o | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false)) }
function Get-SandboxProcs { @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'WindowsSandbox*' }) }
function Test-Game { try { "$((Invoke-WebRequest 'http://127.0.0.1:8768/game' -UseBasicParsing -TimeoutSec 3).Content)".Trim() -match '^1|:\s*1' } catch { [bool](Get-Process cs2 -ErrorAction SilentlyContinue) } }
function Get-Ver([string]$name) { if ($name -match '(\d+\.\d+\.\d+)') { [version]$Matches[1] } else { [version]'0.0.0' } }
function Fetch($url, $file) { if (-not (Test-Path $file)) { Say "downloading $(Split-Path $file -Leaf)"; Invoke-WebRequest $url -OutFile "$file.part" -UseBasicParsing; Move-Item "$file.part" $file -Force }; $file }
function Assert-Signed($file, $who) { $s = Get-AuthenticodeSignature $file; if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch $who) { Remove-Item $file -Force; Stop-With "$(Split-Path $file -Leaf) is not signed by its maker, so it was deleted. Run this again." } }

# ---- is it a good moment, and can this PC do it
if (Test-Game) { Stop-With 'A game is running, so nothing was started. Try again after the game.' }
if (-not (Test-Path "$env:WINDIR\System32\WindowsSandbox.exe")) { Stop-With 'Windows Sandbox is not turned on. Turn it on in "Turn Windows features on or off" (needs a restart).' }
if (Get-SandboxProcs | Where-Object Name -ne 'WindowsSandboxServer') { Stop-With 'A test Windows is already open. Close its window first, then start this again.' }
$needGB = if ($Mode -eq 'try') { 6 } else { 7 }
if ((Get-PSDrive C).Free -lt $needGB * 1GB) { Stop-With "Drive C has only $([math]::Round((Get-PSDrive C).Free / 1GB, 1)) GB free, so nothing was started. The test asks for $needGB GB free, so that it can never fill the drive. What it uses is given back afterwards." }
$freeMB = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB
if ($freeMB -lt $MemoryMB + 1500) { $MemoryMB = 4096 }
if ($freeMB -lt 5500) { Stop-With 'Not enough free memory for a test Windows right now. Close some programs and try again.' }

# ---- which build
if (-not $Zip) {
  $local = if ($Mode -eq 'auto') { Get-ChildItem "$Kit\candidates\*.zip" -ErrorAction SilentlyContinue | Sort-Object { Get-Ver $_.Name }, LastWriteTime | Select-Object -Last 1 }
  $asset = $null; try { $asset = (Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/latest").assets | Where-Object { $_.name -like '*windows.zip' } | Select-Object -First 1 } catch { Say 'could not ask GitHub for the public release' }
  if ($asset -and (-not $local -or (Get-Ver $asset.name) -ge (Get-Ver $local.Name))) { $Zip = Fetch $asset.browser_download_url "$Cache\public-$($asset.name)" }
  elseif ($local) { $Zip = $local.FullName } else { Stop-With 'There is no build to test.' }
}
$Zip = (Resolve-Path $Zip).Path; $ver = "$(Get-Ver (Split-Path $Zip -Leaf))"; $sha = (Get-FileHash $Zip).Hash
Say "testing version $ver  ($(Split-Path $Zip -Leaf))"

# ---- things the test Windows needs, kept in cache\
$null = Fetch 'https://aka.ms/getwinget' "$Cache\winget.msixbundle"
$null = Fetch 'https://github.com/microsoft/winget-cli/releases/latest/download/DesktopAppInstaller_Dependencies.zip' "$Cache\winget-deps.zip"
if ($Mode -eq 'auto') {
  $lts = (Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts } | Select-Object -First 1
  if (-not (Test-Path "$Cache\node.msi")) { $null = Fetch "https://nodejs.org/dist/$($lts.version)/node-$($lts.version)-x64.msi" "$Cache\node.msi" }
  $null = Fetch 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe' "$Cache\python.exe"
  Assert-Signed "$Cache\node.msi" 'OpenJS'; Assert-Signed "$Cache\python.exe" 'Python Software Foundation'
  if ($Scenario -match 'last') {   # the version people have today
    $l = (Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/latest").assets | Where-Object { $_.name -like '*windows.zip' } | Select-Object -First 1
    $LastZip = Fetch $l.browser_download_url "$Cache\public-$($l.name)"
  }
  if ($Scenario -match 'update|over') { $null = Fetch "https://github.com/$Repo/releases/download/v$OldVersion/ClaudeAnimus-$OldVersion-windows.zip" "$Cache\old-$OldVersion.zip" }
}

$RunDir = "$Kit\runs\$(Get-Date -f 'yyyyMMdd-HHmmss')-$ver-$Mode"; New-Item -ItemType Directory -Force $RunDir | Out-Null

# Only the window is ended. The helper behind it then stops the test Windows, erases its disk (about 1 GB) and closes by itself;
# ending the helper too early leaves both behind.
function Stop-Sandbox($since) {
  $mine = @(Get-SandboxProcs | Where-Object { $_.StartTime -gt $since })
  $mine | Where-Object Name -ne 'WindowsSandboxServer' | Stop-Process -Force -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 30 -and (Get-Process WindowsSandboxServer -ErrorAction SilentlyContinue); $i++) { Start-Sleep 2 }
  $mine | Stop-Process -Force -ErrorAction SilentlyContinue
}
function Start-Sandbox([string]$name) {
  $out = "$RunDir\$name"; $in = "$RunDir\in-$name"; New-Item -ItemType Directory -Force $out, $in | Out-Null
  Copy-Item $Zip "$in\new.zip"; Copy-Item "$Kit\guest\*" $in -Recurse
  Copy-Item "$Cache\winget.msixbundle", "$Cache\winget-deps.zip" $in
  if ($name -ne 'try') { Copy-Item "$Cache\node.msi", "$Cache\python.exe" $in }
  if ($name -eq 'last') { Copy-Item $LastZip "$in\old.zip" }
  if ($name -in 'update', 'over') { Copy-Item "$Cache\old-$OldVersion.zip" "$in\old.zip" }
  Save-Json "$in\job.json" @{ scenario = $name; version = $ver; zip = (Split-Path $Zip -Leaf); sha256 = $sha; oldVersion = $(if ($name -eq 'last') { "$(Get-Ver (Split-Path $LastZip -Leaf))" } elseif ($name -in 'update', 'over') { $OldVersion } else { '' }) }
  $esc = { param($s) [Security.SecurityElement]::Escape($s) }
  $wsb = "$RunDir\$name.wsb"
  Set-Content $wsb -Encoding UTF8 @"
<Configuration>
  <VGpu>$VGpu</VGpu><Networking>Enable</Networking><AudioInput>Disable</AudioInput><VideoInput>Disable</VideoInput>
  <ClipboardRedirection>Disable</ClipboardRedirection><PrinterRedirection>Disable</PrinterRedirection><MemoryInMB>$MemoryMB</MemoryInMB>
  <MappedFolders>
    <MappedFolder><HostFolder>$(& $esc $in)</HostFolder><SandboxFolder>C:\kit</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder>
    <MappedFolder><HostFolder>$(& $esc $out)</HostFolder><SandboxFolder>C:\out</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>
  </MappedFolders>
  <LogonCommand><Command>cmd /c start "" $(if ($name -ne 'try') { '/min ' })powershell -NoProfile -ExecutionPolicy Bypass -File C:\kit\setup.ps1</Command></LogonCommand>
</Configuration>
"@
  if ($name -eq 'try') { Start-Process "$env:WINDIR\System32\WindowsSandbox.exe" "`"$wsb`"" } else { Start-Process "$env:WINDIR\System32\WindowsSandbox.exe" "`"$wsb`"" -WindowStyle Minimized }
}

if ($Mode -eq 'try') {
  Start-Sandbox 'try'
  Write-Host "`n  A window with a clean Windows opens now. It gets ready by itself for about a minute, then shows what to do."
  Write-Host "  Close that window when you are done. Everything in it is erased, and next time starts fresh.`n"
  Start-Sleep 12; exit 0
}

# ---- auto: keep the window out of the way. It must not be minimized, or Windows stops drawing it and the pictures are black.
Add-Type -Namespace Kit -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
'@
function Hide-Sandbox($front) {
  foreach ($p in Get-SandboxProcs) {
    $h = $p.MainWindowHandle; if ($h -eq [IntPtr]::Zero) { continue }
    if ([Kit.Win]::IsIconic($h)) { [void][Kit.Win]::ShowWindow($h, 4) }
    $x = [Kit.Win]::GetSystemMetrics(76) + [Kit.Win]::GetSystemMetrics(78) + 200
    [void][Kit.Win]::SetWindowPos($h, [IntPtr]1, $x, 0, 1400, 900, 0x10)   # bottom of the pile, past the last screen, no focus
    if ([Kit.Win]::GetForegroundWindow() -eq $h -and $front -ne [IntPtr]::Zero) { [void][Kit.Win]::SetForegroundWindow($front) }
  }
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source; if (-not $node) { Stop-With 'Node.js is needed on this PC to run the checks.' }
$list = @($Scenario -split '[,\s]+' | Where-Object { $_ })
foreach ($s in $list) {
  $out = "$RunDir\$s"; New-Item -ItemType Directory -Force $out | Out-Null
  if ($s -eq 'static') {
    Say 'checking the download itself'
    $a = @("$Kit\static\check-zip.mjs", $Zip, '--out', $out); if (Test-Path "$Kit\private-words.txt") { $a += '--private-words', "$Kit\private-words.txt" }
    $t = Get-Date; & $node @a | Out-Host; $code = $LASTEXITCODE
    Save-Json "$out\run.json" @{ version = $ver; zip = (Split-Path $Zip -Leaf); sha256 = $sha; mode = 'auto'; scenario = 'static'; started = $t.ToString('o'); finished = (Get-Date).ToString('o'); windows = [Environment]::OSVersion.VersionString }
    if ($code -le 1) { Save-Json "$out\done.json" @{ ok = $true; seconds = [int]((Get-Date) - $t).TotalSeconds } }
    continue
  }
  if (Test-Game) { Say "a game started, so '$s' was not run"; continue }
  if ((Get-PSDrive C).Free -lt $needGB * 1GB) { Say "drive C has less than $needGB GB free, so '$s' and the rest were not run"; break }
  Say "starting a clean Windows: $s"
  $low = $false; $cStart = (Get-PSDrive C).Free; $cMin = $cStart
  $front = [Kit.Win]::GetForegroundWindow(); $t = Get-Date; $again = $false
  Start-Sandbox $s
  while (-not (Test-Path "$out\done.json")) {
    $age = ((Get-Date) - $t).TotalSeconds
    if ($age -lt 90) { Hide-Sandbox $front; Start-Sleep -Milliseconds 400 } else { Start-Sleep 5; Hide-Sandbox ([IntPtr]::Zero) }
    if ($age -gt 240 -and -not (Test-Path "$out\setup.log")) {   # now and then the test Windows fails to open: close it and try once more
      if ($again) { Say "$s : the test Windows did not open, twice"; break }
      Say "$s : the test Windows did not open, trying once more"; $again = $true
      Stop-Sandbox $t; Start-Sleep 20
      Remove-Item "$RunDir\in-$s" -Recurse -Force -ErrorAction SilentlyContinue
      $t = Get-Date; Start-Sandbox $s; continue
    }
    if ($age -gt $LimitMin * 60) { Say "$s took too long"; break }
    if ($age -gt $(if (Test-Path "$out\setup.log") { 60 } else { 230 }) -and -not (Get-SandboxProcs | Where-Object Name -ne 'WindowsSandboxServer')) { Say "$s : the test Windows was closed early"; break }
    if (Test-Game) { Say "a game started, so '$s' was stopped"; break }
    $c = (Get-PSDrive C).Free; if ($c -lt $cMin) { $cMin = $c }
    if ($c -lt 3GB) { $low = $true; Say "drive C is down to $([math]::Round($c / 1GB, 1)) GB, so '$s' was stopped"; break }
  }
  # The test Windows shuts itself down. If it can't, end the session windows this script opened.
  for ($i = 0; $i -lt 30 -and (Get-SandboxProcs | Where-Object Name -ne 'WindowsSandboxServer'); $i++) { Start-Sleep 2 }
  Stop-Sandbox $t; Start-Sleep 8
  Remove-Item "$RunDir\in-$s" -Recurse -Force -ErrorAction SilentlyContinue
  Say "$s finished after $([int]((Get-Date) - $t).TotalMinutes) minutes (free on drive C: $([math]::Round($cStart / 1GB, 1)) GB before, $([math]::Round($cMin / 1GB, 1)) at the lowest, $([math]::Round((Get-PSDrive C).Free / 1GB, 1)) now)"
  if ($low) { Say 'the rest was not run, because drive C is short of space'; break }
  if (Get-SandboxProcs | Where-Object Name -ne 'WindowsSandboxServer') { Say 'the test Windows did not close, so the rest was not run'; break }
}
& $node "$Kit\report\make-report.mjs" $RunDir --expect ($list -join ',') | Out-Host; $code = $LASTEXITCODE
Say "report: $RunDir\report.html"
if ($OpenReport -and -not (Test-Game) -and (Test-Path "$RunDir\report.html")) { Start-Process "$RunDir\report.html" }
exit $code
