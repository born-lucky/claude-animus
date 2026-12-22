# Registers the "Animus lessons" scheduled task (daily 03:30, only when logged on, hidden window).
$ps = Join-Path $PSScriptRoot 'nightly.ps1'
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ps`""
$t = New-ScheduledTaskTrigger -Daily -At 3:30am
$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Animus lessons' -Action $a -Trigger $t -Settings $s -Description 'Turns lessons from Claude sessions into LEARNINGS lines and skill-edit proposals.' -Force | Out-Null
'registered'
