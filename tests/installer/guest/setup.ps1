# Runs at logon inside the throwaway Windows. Makes it look like an ordinary new PC, then starts the checks or hands over to the person.
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$job = Get-Content C:\kit\job.json -Raw | ConvertFrom-Json; $s = $job.scenario; $try = $s -eq 'try'; $asUpdate = $s -in 'update', 'last'
$App = "$env:USERPROFILE\claude-animus"; $log = 'C:\out\setup.log'
function Note($m) { "$(Get-Date -f HH:mm:ss) $m" | Add-Content $log; if ($try) { Write-Host "  $m" } }
function Save($f, $o) { [IO.File]::WriteAllText($f, ($o | ConvertTo-Json), (New-Object Text.UTF8Encoding $false)) }
if ($try) { $Host.UI.RawUI.WindowTitle = 'Getting ready'; Write-Host "`n  Getting this clean Windows ready. About a minute.`n" }
try {
  # Sandbox only: its app-control policy makes every installer crawl. An ordinary PC does not have this.
  try { Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' VerifiedAndReputablePolicyState 0 -Type DWord; '' | & CiTool.exe --refresh | Out-Null } catch { Note "policy: $_" }
  if (-not $try) {   # nothing may be heard on the owner's speakers
    Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMEnum {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IEnum { int a(); [PreserveSig] int GetDefaultAudioEndpoint(int f, int r, out IDev d); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDev { [PreserveSig] int Activate(ref Guid id, int c, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IVol { int a(); int b(); int c(); int d(); int e(); int f(); int g(); int h(); int i(); int j(); int k(); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, IntPtr c); }
public static class Quiet { public static int Mute() { IDev d; int r = ((IEnum)new MMEnum()).GetDefaultAudioEndpoint(0, 1, out d); if (r != 0) return r; var g = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A"); object o; r = d.Activate(ref g, 23, IntPtr.Zero, out o); if (r != 0) return r; return ((IVol)o).SetMute(true, IntPtr.Zero); } }
'@
    $m = -1; for ($i = 0; $i -lt 15 -and $m -ne 0; $i++) { $m = [Quiet]::Mute(); if ($m) { Start-Sleep 2 } }; Note "mute: $m"
    if ($m -ne 0) { Stop-Service Audiosrv -Force; Note 'sound service stopped instead' }
  }
  Note "this Windows: build $([Environment]::OSVersion.Version), VBScript $(Test-Path $env:WINDIR\System32\vbscript.dll), Visual C++ runtime $(Test-Path $env:WINDIR\System32\msvcp140.dll), graphics $(@(Get-CimInstance Win32_VideoController | ForEach-Object Name) -join ' + ')"
  if (-not $try) { (New-Object -ComObject WScript.Shell).SendKeys('{ESC}') }   # closes the Start menu, which hides the pictures
  # Sandbox only: its list of programs can name a WebView2 version that is not the one on its disk, so nothing that uses WebView2 opens.
  $wv = "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application"; $wvKey = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
  $have = (Get-ItemProperty $wvKey -ErrorAction SilentlyContinue).pv; $real = @(Get-ChildItem $wv -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path "$($_.FullName)\msedgewebview2.exe" })[0]
  if ($have -and $real -and $have -ne $real.Name) { Set-ItemProperty $wvKey pv $real.Name; $st = $wvKey -replace 'Clients', 'ClientState'; if (Test-Path $st) { Set-ItemProperty $st pv $real.Name; Set-ItemProperty $st EBWebView $real.FullName }; Note "WebView2 listed as $have, corrected to $($real.Name)" }
  Note 'unpacking the download'
  Add-Type -A System.IO.Compression.FileSystem
  function Unpack($zip, $to) { $t = "$env:TEMP\u$(Get-Random)"; [IO.Compression.ZipFile]::ExtractToDirectory($zip, $t); Move-Item (Get-ChildItem $t -Directory | Select-Object -First 1).FullName $to; Remove-Item $t -Recurse -Force }
  Unpack $(if ($s -eq 'over') { 'C:\kit\old.zip' } else { 'C:\kit\new.zip' }) $App
  if ($asUpdate) { Unpack 'C:\kit\old.zip' "$env:USERPROFILE\claude-animus-old" }
  if ($try -or $s -eq 'bare') {   # every ordinary Windows 11 has winget; the sandbox leaves it out
    Note 'adding the Windows package installer (winget)'
    try {
      Expand-Archive C:\kit\winget-deps.zip "$env:TEMP\deps" -Force
      Add-AppxPackage C:\kit\winget.msixbundle -DependencyPath @(Get-ChildItem "$env:TEMP\deps\x64" -File | ForEach-Object FullName)
      Note "winget: $(& "$env:LOCALAPPDATA\Microsoft\WindowsApps\winget.exe" --version)"
    } catch { Note "winget could not be added: $_" }
  } else {
    Note 'installing Node.js and Python'
    $p = Start-Process msiexec '/i C:\kit\node.msi /qn /norestart' -Wait -PassThru; Note "node: $($p.ExitCode)"
    $p = Start-Process C:\kit\python.exe '/quiet InstallAllUsers=0 PrependPath=1 Include_test=0' -Wait -PassThru; Note "python: $($p.ExitCode)"
  }
  $env:Path = "$([Environment]::GetEnvironmentVariable('Path', 'Machine'));$([Environment]::GetEnvironmentVariable('Path', 'User'))"
  if (-not $try -and $s -ne 'bare') {   # like a person who already uses Claude Code (not signed in)
    cmd /c 'npm install -g @anthropic-ai/claude-code >nul 2>&1'; Note "Claude Code: $(cmd /c 'claude --version 2>&1')"
  }
  if ($try) {
    Copy-Item C:\kit\speak.cmd "$env:USERPROFILE\Desktop\Make Anima speak.cmd"
    Start-Process explorer.exe "/select,`"$App\Install Claude Animus.cmd`""
    Clear-Host; $Host.UI.RawUI.WindowTitle = 'What to do'
    Write-Host @"

  This is a clean Windows with Claude Animus $($job.version) downloaded and unpacked.

  1. In the folder that just opened, double-click  Install Claude Animus
  2. Wait until it says Done. It downloads a lot, so give it 2 to 10 minutes.
  3. Anima should appear by herself, standing on her glass box.
  4. Double-click  Make Anima speak  on the desktop. She should say hello.
  5. Open  Animus  from the Start menu.

  When you are finished, close the whole Windows Sandbox window.
  Everything in here is erased, and the next test starts fresh.

"@
    try {   # the folder on top, this note below it, so both can be read
      Add-Type -Namespace Kit -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int t, bool r); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);'
      Add-Type -AssemblyName System.Windows.Forms; $a = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea; $half = [int]($a.Height * 0.58); Start-Sleep 3
      $f = [IntPtr]::Zero; foreach ($w in (New-Object -ComObject Shell.Application).Windows()) { $f = [IntPtr]$w.HWND; $view = $w.Document }
      if ($f -ne [IntPtr]::Zero) { [void][Kit.Win]::MoveWindow($f, 110, 0, $a.Width - 130, $half, $true); Start-Sleep 1; $view.SelectItem($view.Folder.ParseName('Install Claude Animus.cmd'), 1 + 4 + 8) }   # 8 = scroll to it
      $n = [Kit.Win]::FindWindow([NullString]::Value, 'What to do'); if ($n -ne [IntPtr]::Zero) { [void][Kit.Win]::MoveWindow($n, 110, $half, $a.Width - 130, $a.Height - $half, $true) }
    } catch { Note "windows not placed: $_" }
    try {   # proof for the test run's folder that this page came up
      Start-Sleep 4; Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [Windows.Forms.SystemInformation]::VirtualScreen
      $i = New-Object Drawing.Bitmap $b.Width, $b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save('C:\out\ready.png'); $i.Dispose()
    } catch { Note "no picture: $_" }
    Read-Host '  You can press Enter to hide this note' | Out-Null
  } elseif ($s -eq 'lab') {   # for finding causes: runs every C:\out\do-<n>.ps1 that is dropped in, writes do-<n>.txt
    $ErrorActionPreference = 'Continue'; Note 'lab ready'
    while ($true) {
      foreach ($f in @(Get-ChildItem C:\out\do-*.ps1 | Where-Object { -not (Test-Path "C:\out\$($_.BaseName).txt") })) {
        $r = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $f.FullName *>&1 | Out-String; [IO.File]::WriteAllText("C:\out\$($f.BaseName).txt", $r) }
      Start-Sleep 1
    }
  } else {
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\kit\checks.ps1', '-App', $App, '-Out', 'C:\out', '-Scenario', $(if ($asUpdate) { 'update' } else { $s }))
    if ($job.oldVersion) { $a += '-OldVersion', $job.oldVersion }
    if ($asUpdate) { $a += '-OldApp', "$env:USERPROFILE\claude-animus-old" }
    & powershell.exe @a *>> C:\out\checks.log
    Note "checks ended: $LASTEXITCODE"
    $r = if (Test-Path C:\out\run.json) { Get-Content C:\out\run.json -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
    foreach ($k in 'version', 'zip', 'sha256') { $r | Add-Member $k $job.$k -Force }; Save 'C:\out\run.json' $r
    if (-not (Test-Path C:\out\done.json)) { Save 'C:\out\done.json' @{ ok = $false; error = 'the checks stopped before the end' } }
    shutdown.exe /s /t 8   # closes this test Windows by itself
  }
} catch {
  Note "setup failed: $_"
  if ($try) { Write-Host "`n  Something went wrong while getting ready: $_`n  Close this window and start again." -ForegroundColor Yellow; Read-Host | Out-Null }
  else { Save 'C:\out\done.json' @{ ok = $false; error = "getting the test Windows ready failed: $_" }; shutdown.exe /s /t 8 }
}
