# Start menu "Anima Studio" (opens the window) and a Startup entry that starts the server hidden.
param([switch]$Startup)
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$ws = New-Object -ComObject WScript.Shell
$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$lnk = $ws.CreateShortcut("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Anima Studio.lnk")
$lnk.TargetPath = $ps; $lnk.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$here\open-studio.ps1`""
$lnk.WorkingDirectory = $here; $lnk.WindowStyle = 7; $lnk.Save()
if ($Startup) {
  $s = $ws.CreateShortcut("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Anima Studio server.lnk")
  $s.TargetPath = $ps; $s.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$here\start-studio.ps1`""
  $s.WorkingDirectory = $here; $s.WindowStyle = 7; $s.Save()
}
"Shortcuts made."
