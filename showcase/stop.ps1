# Stops Anima Showcase (window + server).
Get-Process AnimaShowcase -ErrorAction SilentlyContinue | Stop-Process -Force
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*showcase.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
"stopped"
