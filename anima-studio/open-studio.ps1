# Opens the Studio window (Edge app window). Does nothing while a full-screen game is in front.
param([string]$Monitor = 'left')
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
try { if ((Invoke-RestMethod 'http://127.0.0.1:8768/game' -TimeoutSec 1) -eq 1) { return } } catch {}
& "$here\start-studio.ps1"
for ($i = 0; $i -lt 20; $i++) { try { $null = Invoke-RestMethod 'http://127.0.0.1:8772/api/health' -TimeoutSec 1; break } catch { Start-Sleep -Milliseconds 300 } }
Add-Type -AssemblyName System.Windows.Forms
$screens = [System.Windows.Forms.Screen]::AllScreens | Sort-Object { $_.Bounds.X }
$s = if ($Monitor -eq 'left') { $screens[0] } else { [System.Windows.Forms.Screen]::PrimaryScreen }
$w = [Math]::Min(1280, $s.WorkingArea.Width - 80); $h = [Math]::Min(820, $s.WorkingArea.Height - 80)
$x = $s.WorkingArea.X + [int](($s.WorkingArea.Width - $w) / 2); $y = $s.WorkingArea.Y + [int](($s.WorkingArea.Height - $h) / 2)
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$profile = Join-Path $here 'edge-profile'
Start-Process $edge -ArgumentList "--app=http://127.0.0.1:8772/", "--user-data-dir=`"$profile`"", "--window-position=$x,$y", "--window-size=$w,$h", '--no-first-run'
