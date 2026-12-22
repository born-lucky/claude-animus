# Starts the Anima Studio server hidden (no window, returns at once). Safe to run twice.
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
try { $null = Invoke-RestMethod -Uri 'http://127.0.0.1:8772/api/health' -TimeoutSec 2; return } catch {}
$node = (Get-Command node -ErrorAction Stop).Source
$cmd = "cmd /c `"`"$node`" `"$here\studio.mjs`" > `"$here\studio.log`" 2>&1`""
(New-Object -ComObject WScript.Shell).Run($cmd, 0, $false) | Out-Null
