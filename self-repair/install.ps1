<#
  Self-repair kit installer: skills that make every Claude Code chat use this assistant's tools on its own,
  a one-command health check, and an optional nightly lessons job.
  Safe to run again. No admin needed.
    -Root <folder>   the assistant's install folder (default: the repo folder above this one)
    -Lessons         also install the lessons hook and the 3:30 AM "Animus lessons" scheduled task
#>
param([string]$Root = (Split-Path $PSScriptRoot), [switch]$Lessons)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$claude = Join-Path $env:USERPROFILE '.claude'
$skills = Join-Path $claude 'skills'; $hooks = Join-Path $claude 'hooks'
New-Item -ItemType Directory -Force $skills, $hooks, (Join-Path $Root 'lessons') | Out-Null
function Fill($src, $dst) { (Get-Content $src -Raw).Replace('<anima folder>', $Root) | Set-Content $dst -Encoding utf8 }

# 1. Skills
Get-ChildItem (Join-Path $here 'skills') -Directory | ForEach-Object {
  $d = Join-Path $skills $_.Name; New-Item -ItemType Directory -Force $d | Out-Null
  Fill (Join-Path $_.FullName 'SKILL.md') (Join-Path $d 'SKILL.md'); "skill: $($_.Name)"
}
# 2. Health check next to the assistant
Copy-Item (Join-Path $here 'doctor.ps1'), (Join-Path $here 'needscan.ps1') $Root -Force; "doctor.ps1, needscan.ps1 -> $Root"
# 3. Session-start card + skill-router rules
Fill (Join-Path $here 'hooks\pc_tools_card.py') (Join-Path $hooks 'pc_tools_card.py')
$settings = Join-Path $claude 'settings.json'
if (-not (Test-Path $settings)) { '{}' | Set-Content $settings -Encoding utf8 }
Copy-Item $settings "$settings.before-selfrepair.bak" -Force
$py = @'
import json, sys, pathlib
p = pathlib.Path(sys.argv[1]); d = json.loads(p.read_text(encoding="utf-8-sig") or "{}")
def add(event, cmd):
    lst = d.setdefault("hooks", {}).setdefault(event, [])
    if not any(h.get("command") == cmd for e in lst for h in e.get("hooks", [])):
        lst.append({"matcher": "", "hooks": [{"type": "command", "command": cmd, "timeout": 5}]})
for a in sys.argv[2:]:
    ev, cmd = a.split("=", 1); add(ev, cmd)
p.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
'@
$pyf = Join-Path $env:TEMP 'selfrepair-settings.py'; $py | Set-Content $pyf -Encoding utf8
$hk = $hooks.Replace('\', '/')
$add = @("SessionStart=python -I $hk/pc_tools_card.py")
if (Test-Path (Join-Path $hooks 'skill_router.py')) { python -I (Join-Path $here 'hooks\router_rules_add.py') }
else { "no skill_router.py hook found: skipped router rules (the session card still lists the tools)" }
# 4. Optional lessons loop
if ($Lessons) {
  Fill (Join-Path $here 'hooks\lesson_catch.py') (Join-Path $hooks 'lesson_catch.py')
  $add += "UserPromptSubmit=python -I $hk/lesson_catch.py"
  Copy-Item (Join-Path $here 'lessons\*') (Join-Path $Root 'lessons') -Force
  $inbox = Join-Path $Root 'lessons\inbox.md'
  if (-not (Test-Path $inbox)) { "# Lessons inbox`nOne line each: - YYYY-MM-DD - what went wrong - the fix.`n" | Set-Content $inbox -Encoding utf8 }
  & (Join-Path $Root 'lessons\install-task.ps1')
}
python -I $pyf $settings @add
"done. Run: powershell -File `"$Root\doctor.ps1`""
