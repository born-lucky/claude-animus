<#
  nightly.ps1 - the lessons job. Runs from the scheduled task "Animus lessons" (03:30 daily).
  Skips when the inbox has no lesson lines. Runs Claude Code headless with only file tools, then posts the
  summary and any skill-edit proposals to the Animus feed. Log: lessons\nightly.log
  Apply a proposal: open it, then ask any Claude chat "apply lesson proposal <file>".
#>
param([string]$Learnings = (Join-Path $env:USERPROFILE 'LEARNINGS.md'))
$ErrorActionPreference = 'Continue'
$L = $PSScriptRoot
$Root = Split-Path $PSScriptRoot
$log = Join-Path $L 'nightly.log'
function Log($m){ "$(Get-Date -f 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log }
$inbox = Join-Path $L 'inbox.md'
$n = @(Get-Content $inbox -ErrorAction SilentlyContinue | ? { $_ -match '^- 20' }).Count
if ($n -eq 0) { Log 'inbox empty, nothing to do'; exit 0 }
New-Item -ItemType Directory -Force (Join-Path $L 'proposals') | Out-Null
$claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $claude) { $claude = Join-Path $env:USERPROFILE 'scoop\apps\nodejs\current\bin\claude.cmd' }
$before = @(Get-ChildItem (Join-Path $L 'proposals') -File | % FullName)
Log "running on $n lesson lines"
$prompt = (Get-Content (Join-Path $L 'nightly-prompt.md') -Raw).Replace('{{LEARNINGS}}', $Learnings).Replace('{{ROOT}}', $Root).Replace('{{HOME}}', $env:USERPROFILE)
if (-not (Test-Path $Learnings)) { '# Learnings' | Set-Content $Learnings -Encoding utf8 }
Push-Location $L
$out = $prompt | & $claude -p --model claude-opus-5-5 --permission-mode acceptEdits --allowedTools 'Read,Write,Edit,Glob,Grep' `
  --add-dir (Join-Path $env:USERPROFILE '.claude\skills') --add-dir (Split-Path $Learnings) 2>&1 | Out-String
Pop-Location
Log ("claude: " + $out.Trim().Replace("`r`n", ' '))
$new = @(Get-ChildItem (Join-Path $L 'proposals') -File | ? { $before -notcontains $_.FullName })
try {
  $note = $out.Trim(); if ($new) { $note += " Proposals: " + (($new | % Name) -join ', ') + ". Say 'apply lesson proposal <name>' in any chat to apply one." }
  $body = @{ text = $note; title = 'Tonight''s lessons'; from = 'Lessons job' } | ConvertTo-Json -Compress
  Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8774/api/show' -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 5 | Out-Null
  foreach ($f in $new) { $b = @{ path = $f.FullName; title = "Skill fix: $($f.BaseName)"; from = 'Lessons job' } | ConvertTo-Json -Compress; Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8774/api/show' -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($b)) -TimeoutSec 5 | Out-Null }
} catch { Log "feed post failed: $_" }
