# Removes Anima Studio (keeps every project's .anima folder).
$dst = Join-Path $env:USERPROFILE 'Apps\AnimaStudio'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*AnimaStudio\studio.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Remove-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Anima Studio.lnk", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Anima Studio server.lnk" -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:USERPROFILE '.claude\skills\get-ready-for-it') -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item $dst -Recurse -Force -ErrorAction SilentlyContinue
"Anima Studio removed. Project .anima folders were kept."
