<#
  bringup.ps1 - runs from Claude Code hooks (PermissionRequest / Notification) for EVERY local Claude chat, and from the hub
  (hub/notify.mjs, -Chat/-Link/-Cli) when any chat, cloud ones too, starts to need the user.
  BRINGUP-1 (Dec 18): the chat's window goes to the MAIN monitor (primary, settings bringup.monitor), maximized, in front and
  TOPMOST, held until the chat stops waiting / the user had it and left it / bringup.topmostSecs (20 s), then topmost is always removed.
  Points at the Allow button when UI Automation finds the real one (Claude app). Nothing here presses a button and nothing here
  speaks (Heard speaks for the hook; the hub's notify speaks for -Chat). All local, no model call. Log: kotone\bringup.log
  Off: settings.json bringup.enabled=false, or the file kotone\bringup.off. Cloud/hub path also needs bringup.cloud (default true).
  Rules: game in front -> nothing moves, no pointer ("game: held"). Unknown hook session -> nothing moves.
         Known session without a window (background worker) -> Anima Studio, brought up the same way, if it runs.
  Test:  '{"hook_event_name":"PermissionRequest","session_id":"<id>","tool_name":"Bash"}' | powershell -File bringup.ps1 -Plan
         powershell -File bringup.ps1 -Chat "title" [-Link claude://...] [-Cli <sid>] [-Plan]
         -Plan prints ONE JSON line with what it would do and changes nothing. -Plan -PlanOut <file> hands off like the real hook.
  Seams (all absent on the real PC): KOTONE_HOME, KOTONE_STAGE_URL, KOTONE_POINTER_URL, KOTONE_SESSIONS_DIR, ANIMA_STUDIO_URL,
         ANIMA_STUDIO_DIR, KOTONE_BRINGUP_TEST_HWND (plan AND real mode: that window is used and every window search is skipped).
#>
param([switch]$Test, [switch]$Plan, [string]$Json = '', [string]$PlanOut = '', [string]$Chat = '', [string]$Link = '', [string]$Cli = '', [string]$Open = '')
$ErrorActionPreference = 'SilentlyContinue'
$ktDir       = if ($env:KOTONE_HOME)         { $env:KOTONE_HOME }                       else { Split-Path -Parent $PSScriptRoot }   # the install folder
$stageUrl    = if ($env:KOTONE_STAGE_URL)    { $env:KOTONE_STAGE_URL.TrimEnd('/') }     else { 'http://127.0.0.1:8768' }
$pointerUrl  = if ($env:KOTONE_POINTER_URL)  { $env:KOTONE_POINTER_URL.TrimEnd('/') }   else { 'http://127.0.0.1:8767' }
$sessionsDir = if ($env:KOTONE_SESSIONS_DIR) { $env:KOTONE_SESSIONS_DIR }               else { "$env:USERPROFILE\.claude\sessions" }
$studioUrl   = if ($env:ANIMA_STUDIO_URL)    { $env:ANIMA_STUDIO_URL.TrimEnd('/') }     else { 'http://127.0.0.1:8772' }
$studioDir   = if ($env:ANIMA_STUDIO_DIR)    { $env:ANIMA_STUDIO_DIR }                  else { "$env:USERPROFILE\Apps\AnimaStudio" }
$testHwnd    = "$env:KOTONE_BRINGUP_TEST_HWND"
$hubMode = [bool]($Chat -or $Link -or $Cli)
$planLog = New-Object System.Collections.ArrayList
function Log($m){ if ($Plan) { [void]$planLog.Add("$m"); return }; Add-Content "$ktDir\bringup.log" ((Get-Date).ToString('HH:mm:ss ') + $m) }
function Hit($u){
  try { Invoke-RestMethod $u -TimeoutSec 2 | Out-Null }
  catch { if (-not $env:KOTONE_POINTER_URL) { $cp = if (Test-Path "$ktDir\bin\ClaudePointer.exe") { "$ktDir\bin\ClaudePointer.exe" } else { "$ktDir\ClaudePointer.exe" }; Start-Process $cp; Start-Sleep 1; try { Invoke-RestMethod $u -TimeoutSec 2 | Out-Null } catch {} } }
}
# Step 1 (the hook itself): save the event and hand off to a hidden copy, so the chat never waits on this script.
# The hub path is already started hidden and detached, so it runs right here.
if ($hubMode) { $d = [pscustomobject]@{ hook_event_name = 'HubNeed'; session_id = $(if ($Cli) { $Cli } else { 'hub-' + [Math]::Abs("$Chat|$Link".GetHashCode()) }) } }
else {
  if (-not $Json) {
    $raw = [Console]::In.ReadToEnd(); $i0 = $raw.IndexOf('{'); if ($i0 -lt 0) { Log "bad input"; exit 0 }
    $tmp = "$env:TEMP\kotone-bu-" + [guid]::NewGuid().ToString('N') + ".json"
    [IO.File]::WriteAllText($tmp, $raw.Substring($i0)); $env:KOTONE_ENTRY = $env:CLAUDE_CODE_ENTRYPOINT
    if ($Plan -and -not $PlanOut) { $Json = $tmp }     # plain -Plan: work it out right here and print it
    else {
      $handArgs = @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',"`"$PSCommandPath`"",'-Json',"`"$tmp`"")
      if ($Test) { $handArgs += '-Test' }
      if ($Plan) { $handArgs += @('-Plan','-PlanOut',"`"$PlanOut`"") }
      Start-Process powershell -ArgumentList $handArgs -WindowStyle Hidden; exit 0
    }
  }
  try { $d = Get-Content $Json -Raw | ConvertFrom-Json; Remove-Item $Json } catch { Log "bad input"; exit 0 }
}
$ev = "$($d.hook_event_name)"; $sid = "$($d.session_id)"
. "$PSScriptRoot\bringw.ps1"
$cfg = BU-Config $ktDir
# CARDMODE (Dec 21, the user: "a sit rep ... I click approve ... instead of it forcing it on our screen"). settings bringup.mode:
# "card" (default) = nothing is moved or pinned; a glass sit-rep card with Approve / Deny / Open it / Later. "force" = the old bring-up.
$cardMode = $true; try { $bm = "$(((Get-Content "$ktDir\settings.json" -Raw | ConvertFrom-Json).bringup).mode)"; if ($bm -eq 'force') { $cardMode = $false } } catch {}

# ---- the plan record (also what the real run follows) ----
$planRec = [ordered]@{ plan = $true; event = $ev; sid = $sid; kind = ''; name = ''; game = $false; action = ''; reason = ''
  enabled = $cfg.enabled; off = $cfg.off; topmost = $cfg.topmost; topmostSecs = $cfg.topmostSecs; mon = $null
  window = $null; monitor = $null; wouldMove = $null; pointer = $null; studio = 'not asked'; say = ''; log = $null }
function EndPlan($action, $reason){
  if (-not $Plan) { return }
  $planRec.action = $action; $planRec.reason = $reason; $planRec.log = @($planLog)
  $line = ($planRec | ConvertTo-Json -Compress -Depth 5)
  if ($PlanOut) { [IO.File]::WriteAllText($PlanOut, $line, (New-Object Text.UTF8Encoding $false)) } else { [Console]::Out.WriteLine($line) }
}

if ($ev -eq 'Notification' -and "$($d.notification_type)" -notmatch 'permission|elicitation') { EndPlan 'skip' 'notification is not a permission'; exit 0 }
if (-not $hubMode -and $env:KOTONE_ENTRY -eq 'sdk-cli') { EndPlan 'skip' 'helper session (sdk-cli)'; exit 0 }   # background helper sessions never need the user
# one bring-up per chat every 2 s (PermissionRequest and Notification can both fire)
$stamp = "$env:TEMP\kotone-bringup-$sid.txt"
$age = if (Test-Path $stamp) { ((Get-Date) - (Get-Item $stamp).LastWriteTime).TotalSeconds } else { 9999 }
if ($age -lt 2) { EndPlan 'skip' 'same chat asked under 2 s ago'; exit 0 }
# the permission event already brought the chat up; its notification twin follows a few seconds later
if ($ev -eq 'Notification' -and $age -lt 30 -and (Get-Content $stamp) -like 'PermissionRequest*') { EndPlan 'skip' 'twin of a permission event'; exit 0 }
# the hub noticed a need the hook already brought up
if ($hubMode -and $age -lt 30) { EndPlan 'skip' 'the hook brought this chat up under 30 s ago'; exit 0 }
$mine = "$ev " + [guid]::NewGuid().ToString('N'); if (-not $Plan) { Set-Content $stamp $mine }

# ---- which chat is it ----
$sess = $null; $sfile = $null
if ($sid -and $sid -notlike 'hub-*') { foreach ($sessFile in Get-ChildItem "$sessionsDir\*.json") { try { $sj = Get-Content $sessFile.FullName -Raw | ConvertFrom-Json } catch { continue }; if ($sj.sessionId -eq $sid) { $sess = $sj; $sfile = $sessFile.FullName } } }
$name = "$($sess.name)"; $kind = if ($sess.entrypoint -eq 'claude-desktop') { 'app' } elseif ($sess) { 'terminal' } elseif ($hubMode -and $Link) { 'cloud' } elseif ($hubMode) { 'hub' } else { 'unknown' }
if ($hubMode -and $Chat) { if (-not $name) { $name = $Chat } }
$link = if ($hubMode -and $Link -match '^claude://claude\.ai/code/[A-Za-z0-9_\-]+$') { $Link } else { '' }
if ($kind -eq 'app' -and $sess.hostSessionId) {
  $appFile = Get-ChildItem "$env:APPDATA\Claude\claude-code-sessions" -Recurse -Filter "$($sess.hostSessionId).json" | Select-Object -First 1
  if ($appFile) { try { $appRec = Get-Content $appFile.FullName -Raw | ConvertFrom-Json; if ($appRec.title) { $name = "$($appRec.title)" }
    $cse = "$($appRec.remoteControlSpawn.ccrSessionId)"; if (-not $cse) { $cse = "$(@($appRec.bridgeSessionIds)[-1])" }
    if ($cse) { $link = 'claude://claude.ai/code/' + ($cse -replace '^cse_','session_') } } catch {} }
}
$what = if ($hubMode) { 'Needs you' } elseif ($d.tool_name -eq 'AskUserQuestion') { 'Answer a question' } elseif ($d.tool_name) { "Press Allow ($($d.tool_name))" } elseif ($d.message) { "$($d.message)" } else { 'Press Allow' }
$need = "$what" + $(if ($name) { " in `"$name`"" } else { '' }) + $(if ($kind -eq 'terminal') { ' (terminal)' } elseif ($kind -eq 'app') { ' (Claude app)' } elseif ($kind -eq 'cloud') { ' (cloud)' } else { '' })
# What Anima says. Heard (fast.py) speaks it from the same hook; the hub's notify speaks its own line. This only mirrors it for the log.
$say = ''
if ($ev -eq 'PermissionRequest') {
  if ($d.tool_name -eq 'AskUserQuestion') { $say = 'Quick question.' }
  else {
    $say = 'Press Allow.'
    $desc = (("$($d.tool_input.description)" -replace '\s+', ' ').Trim()).TrimEnd('.')
    if ($desc.Length -ge 3 -and $desc.Length -le 60 -and $desc -cmatch "^[A-Za-z][A-Za-z0-9 ,'\-]*$") {
      $first = if ($desc.Substring(1,1) -cmatch '[a-z ]') { $desc.Substring(0,1).ToLower() } else { $desc.Substring(0,1) }
      $say = "Press Allow to $first$($desc.Substring(1))."
    }
  }
}
$planRec.kind = $kind; $planRec.name = $name; $planRec.say = $say
Log "$ev sid=$sid kind=$kind name=$name link=$link tool=$($d.tool_name)"

# ---- game rule: nothing moves, nothing shows. Anima still says it (voice only). ----
if (BU-Game $stageUrl) { $planRec.game = $true; Log "game: held  Anima: $say  ($need)"; EndPlan 'game-held' 'full-screen game in front: voice only'; exit 0 }
# ---- off switch: settings bringup.enabled=false or kotone\bringup.off. Before any window call. ----
if (-not $cfg.enabled) { Log "off ($($cfg.off)): nothing moves  ($need)"; EndPlan 'off' $cfg.off; exit 0 }
if ($hubMode -and -not $cfg.cloud) { Log "off (bringup.cloud=false): nothing moves  ($need)"; EndPlan 'off' 'bringup.cloud=false'; exit 0 }
# ---- unknown session: never move a window on a guess ----
if ($kind -eq 'unknown') { Log "unknown session: speak only  Anima: $say"; EndPlan 'speak-only' 'unknown session id'; exit 0 }

# ---- window calls ----
if (-not ('BuW' -as [type])) { Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class BuW {
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll")] static extern bool AttachConsole(int p);
  [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
  // The window that hosts a process's console. state: 0 = could not ask, 1 = asked, it has no visible window, 2 = found.
  public static IntPtr ConsoleOf(int pid, out int state){
    state = 0; FreeConsole(); if (!AttachConsole(pid)) { AttachConsole(-1); return IntPtr.Zero; }
    IntPtr c = GetConsoleWindow(); FreeConsole(); AttachConsole(-1); state = 1; if (c == IntPtr.Zero) return c;
    IntPtr r = GetAncestor(c, 3); if (r != IntPtr.Zero && r != c && IsWindowVisible(r)) { state = 2; return r; }
    if (IsWindowVisible(c)) { state = 2; return c; } return IntPtr.Zero; }
}
'@ }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$uiaElement = [System.Windows.Automation.AutomationElement]; $uiaDeep = [System.Windows.Automation.TreeScope]::Descendants
function FindAllow($winHandle){
  try { $uiaRoot = $uiaElement::FromHandle($winHandle)
    foreach ($btn in $uiaRoot.FindAll($uiaDeep, (New-Object System.Windows.Automation.PropertyCondition($uiaElement::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)))) {
      if ($btn.Current.Name -match '^(Allow|Yes|Approve)' -and -not $btn.Current.IsOffscreen) { $btnRect = $btn.Current.BoundingRectangle; if ($btnRect.Width -gt 0) { return @([int]($btnRect.X + $btnRect.Width / 2), [int]($btnRect.Y + $btnRect.Height / 2), [int]$btnRect.Width, [int]$btnRect.Height, (($btn.Current.Name -split '\s')[0])) } } } } catch {}
  return $null }
# The Claude desktop app's window (never a CLI claude.exe).
function ClaudeAppWin { $p = Get-Process claude | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and "$($_.Path)" -notmatch 'node_modules|\\\.local\\' } | Select-Object -First 1; if ($p) { $p.MainWindowHandle } else { [IntPtr]::Zero } }
# The Animus app window (hub chat list + Anima Studio live there), else a Studio Edge app window.
function AnimusWin { $p = Get-Process AnimaShowcase | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if (-not $p) { $p = Get-Process msedge | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -match 'Anima Studio|Animus' } | Select-Object -First 1 }
  if ($p) { $p.MainWindowHandle } else { [IntPtr]::Zero } }

# ---- find the chat's own window (never somebody else's) ----
$hwnd = [IntPtr]::Zero; $foundBy = ''
if ($testHwnd) { $hwnd = [IntPtr][long]$testHwnd; $foundBy = 'test seam'; if (-not [BringW]::IsWindow($hwnd)) { $hwnd = [IntPtr]::Zero } }   # tests: no search at all
elseif ($kind -eq 'terminal') {
  $sessPid = [int]$sess.pid; $conState = 0
  $interactive = (-not "$($sess.kind)") -or ("$($sess.kind)" -eq 'interactive')
  if ($sessPid -gt 4 -and (Get-Process -Id $sessPid)) {
    # 1) ask the chat's own console which window hosts it (works for any terminal, named chat or not)
    try { $hwnd = [BuW]::ConsoleOf($sessPid, [ref]$conState); if ($hwnd -ne [IntPtr]::Zero) { $foundBy = 'console'; Log "window by console: $hwnd" } } catch { Log "con: $_" }
    # 2) Windows Terminal: one process owns every window, and each window's title is the chat's name
    if ($hwnd -eq [IntPtr]::Zero -and $name -and $interactive) { try {
      foreach ($wtWin in $uiaElement::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, (New-Object System.Windows.Automation.PropertyCondition($uiaElement::ClassNameProperty, 'CASCADIA_HOSTING_WINDOW_CLASS')))) {
        if ($wtWin.Current.Name -like "*$name*") { $hwnd = [IntPtr]$wtWin.Current.NativeWindowHandle; $foundBy = 'title'; Log "window by title"; break } }
    } catch { Log "wt: $_" } }
    # 3) only when the console could not be asked: walk up through shells to a terminal window. Stops at anything
    #    that is not a shell or terminal, so a background worker never borrows its launcher's window.
    if ($hwnd -eq [IntPtr]::Zero -and $conState -eq 0 -and $interactive) {
      $termNames = @('WindowsTerminal','cmd','powershell','pwsh','conhost','OpenConsole','bash','mintty','Code','Cursor','alacritty','wezterm-gui','Hyper','Tabby')
      $passNames = $termNames + @('node','claude','bun','sh')
      $walkPid = $sessPid
      for ($step = 0; $step -lt 8 -and $walkPid -gt 4; $step++) {
        $walkProc = Get-Process -Id $walkPid; if (-not $walkProc) { break }
        if ($passNames -notcontains $walkProc.ProcessName) { Log "parent walk stopped at $($walkProc.ProcessName)"; break }
        if ($termNames -contains $walkProc.ProcessName -and $walkProc.MainWindowHandle -ne 0 -and [BuW]::IsWindowVisible($walkProc.MainWindowHandle)) { $hwnd = $walkProc.MainWindowHandle; $foundBy = 'parent terminal'; break }
        $walkPid = [int](Get-CimInstance Win32_Process -Filter "ProcessId=$walkPid").ParentProcessId
      }
    }
    if ($hwnd -eq [IntPtr]::Zero) { Log "no window: console state=$conState interactive=$interactive (background worker)" }
  } else { Log "no window: the session's process is gone" }
} elseif ($kind -eq 'app' -or $kind -eq 'cloud') {
  if ($link -and -not $Plan -and -not $cardMode) { Start-Process $link; Start-Sleep -Milliseconds 900 }   # opens that chat in the Claude app
  $hwnd = ClaudeAppWin; if ($hwnd -ne [IntPtr]::Zero) { $foundBy = 'Claude app' }
  elseif ($kind -eq 'cloud') { $hwnd = AnimusWin; if ($hwnd -ne [IntPtr]::Zero) { $foundBy = 'Animus (no Claude app window)' } }
} elseif ($kind -eq 'hub') {
  $hwnd = AnimusWin; if ($hwnd -ne [IntPtr]::Zero) { $foundBy = 'Animus' }
}

# ---- CARDMODE: show the sit-rep card and wait. Nothing moves; Approve acts only on your own click on the card. ----
if ($cardMode) {
  $isAllow = ($ev -eq 'PermissionRequest' -and $d.tool_name -ne 'AskUserQuestion')
  $cSub = ''
  if ($isAllow) {
    $cmd = "$($d.tool_input.command)"; if (-not $cmd) { $cmd = "$($d.tool_input.file_path)" }; if (-not $cmd) { $cmd = "$($d.tool_input.url)" }
    $cmd = (($cmd -split "`n")[0] -replace '\s+', ' ').Trim(); if ($cmd.Length -gt 110) { $cmd = $cmd.Substring(0, 107) + '...' }
    $dsc = ("$($d.tool_input.description)" -replace '\s+', ' ').Trim()
    $cSub = if ($dsc) { "$dsc" + $(if ($cmd) { ": $cmd" } else { '' }) } elseif ($cmd) { "$cmd" } else { '' }
  } elseif ($d.message) { $cSub = "$($d.message)" } elseif ($hubMode) { $cSub = 'A card or question is waiting for you in this chat.' }
  # Dec 21 (the user: "tell me what this is for and why it needs me, very briefly"): plain-words title, the chat's task as the reason.
  $tn = "$($d.tool_name)"; $ti = $d.tool_input
  $plain = if (-not $isAllow) { '' }
    elseif ($tn -match '^(Bash|PowerShell)$') { 'Run a command on your PC' }
    elseif ($tn -match '^(Edit|Write|MultiEdit|NotebookEdit)$') { 'Change a file: ' + [IO.Path]::GetFileName("$($ti.file_path)$($ti.notebook_path)") }
    elseif ($tn -eq 'WebFetch') { 'Open a web page: ' + $(try { ([uri]"$($ti.url)").Host } catch { "$($ti.url)" }) }
    elseif ($tn -eq 'WebSearch') { 'Search the web: ' + "$($ti.query)" }
    elseif ($tn -match '^mcp__(.+?)__(.+)$') { 'Use ' + ($Matches[1] -replace '[-_]', ' ') + ': ' + ($Matches[2] -replace '_', ' ') }
    else { "Use $tn" }
  if ($plain) { $what = $plain }
  $forWhat = if ($name) { "For: $name. " } else { '' }
  $cSub = $forWhat + $cSub
  if ($cSub.Length -gt 220) { $cSub = $cSub.Substring(0, 217) + '...' }
  $cWhere = if ($kind -eq 'terminal') { 'terminal' } elseif ($kind -eq 'app') { 'Claude app' } elseif ($kind -eq 'cloud') { 'cloud chat' } else { 'Claude app' }
  $cActs = if ($isAllow -and ($kind -eq 'app' -or $kind -eq 'terminal')) { 'approve|deny|open|later' } else { 'open|later' }
  $cAsk = if ($hubMode -and $name) { $name } else { '' }   # ClaudePointer fetches the question in the background and shows its own answer card
  $cPid = if ($kind -eq 'terminal' -and $isAllow -and $sess.pid) { [int]$sess.pid } else { 0 }
  $cOpen = if ($link) { "link:$link" } elseif ($Open) { $Open } elseif ($kind -eq 'hub' -and $name) { "claude:$name" } else { '' }
  $askQ = if ($d.tool_name -eq 'AskUserQuestion') { @($d.tool_input.questions)[0] } else { $null }
  $cSteps = if ($isAllow -and $kind -eq 'app') { @('Why you: Claude asks before anything that is not already allowed.', 'Approve: our cursor presses Allow for you, once.', 'Deny stops it. Open it to look first.') }
    elseif ($kind -eq 'terminal' -and $isAllow) { @('Why you: Claude Code asks before anything that is not already allowed.', 'Approve: the terminal gets a Yes, once.', 'Deny says no. Open it to look first.') }
    elseif ($kind -eq 'terminal' -and -not $askQ) { @('Open it brings the terminal up.', 'Answer there.', 'Later hides this for 10 minutes.') }
    elseif ($askQ) { @(@($askQ.options) | % { "$($_.label)" + $(if ($_.description) { ": $($_.description)" } else { '' }) } | ? { $_ } | select -First 5 | % { $_ -replace '\|', '/' }) + @('Open it to pick one.') }
    elseif ($hubMode) { @() }
    else { @('Open it goes straight to the chat.', 'Read the card or question waiting there.', 'Pick or reply. Nothing is chosen for you.') }
  $cAlso = @(); try { $nj = Get-Content "$ktDir\needs.json" -Raw | ConvertFrom-Json; $cAlso = @($nj | ? { $_.name -and $_.name -ne $name } | % { if ($_.n -gt 1) { "$($_.name) ($($_.n))" } else { "$($_.name)" } }) } catch {}
  $cTitle = $what -replace ' \(AskUserQuestion\)', ''; if ($askQ -and $askQ.question) { $cTitle = "$($askQ.question)" }
  if ($hubMode -and $name) { $cTitle = "$name is waiting on your answer"; $cSub = '' }
  $hold = 600
  $cq = 'id=' + [uri]::EscapeDataString($sid) + '&hwnd=' + [long]$hwnd + '&pid=' + $cPid + '&actions=' + [uri]::EscapeDataString($cActs) + '&ask=' + [uri]::EscapeDataString($cAsk) + '&open=' + [uri]::EscapeDataString($cOpen) +
        '&title=' + [uri]::EscapeDataString($cTitle) + '&chat=' + [uri]::EscapeDataString("$name" + $(if ($name) { ' - ' } else { '' }) + $cWhere) + '&sub=' + [uri]::EscapeDataString($cSub) +
        '&steps=' + [uri]::EscapeDataString(($cSteps -join '|')) + '&also=' + [uri]::EscapeDataString(($cAlso | select -First 4) -join '|') + '&secs=' + $hold
  if ($Plan) { $planRec.card = [ordered]@{ actions = $cActs; open = $cOpen; hwnd = [long]$hwnd; title = $cTitle; steps = $cSteps }; EndPlan 'card' 'sit-rep card, nothing moves'; exit 0 }
  Hit "$pointerUrl/need?$cq"; Log "sit-rep card: $need  actions=$cActs open=$cOpen hwnd=$hwnd"
  $why = 'timeout'; $t0 = Get-Date
  try {
    while (((Get-Date) - $t0).TotalSeconds -lt $hold) {
      Start-Sleep 2
      if ((Get-Content $stamp) -ne $mine) { $why = 'handed over'; break }
      if (-not $hubMode -and $sfile) { if (-not (Test-Path $sfile)) { $why = 'session ended'; break }; try { if ("$((Get-Content $sfile -Raw | ConvertFrom-Json).status)" -ne 'waiting') { $why = 'chat moved on'; break } } catch {} }
      if (BU-Game $stageUrl) { $why = 'game started'; break }
      try { $la = Invoke-RestMethod "$pointerUrl/last" -TimeoutSec 2; if ($la -is [string]) { $la = if ($la) { $la | ConvertFrom-Json } else { $null } }; if ($la.id -eq $sid -and $la.result -eq 'ok' -and $la.action -ne 'later' -and ([datetime]$la.at) -gt $t0) { $why = "the user pressed $($la.action)"; if ($la.action -ne 'open') { break } } } catch {}
    }
  } finally { if ($why -ne 'handed over') { Hit "$pointerUrl/done?id=$([uri]::EscapeDataString($sid))" }; Log "sit-rep card closed: $why sid=$sid" }
  exit 0
}

# ---- no window: Anima Studio shows a background worker's card, brought up the same way; otherwise nothing moves ----
if ($hwnd -eq [IntPtr]::Zero) {
  if ($kind -eq 'terminal') {
    $studioUp = $false
    try { $null = Invoke-RestMethod "$studioUrl/api/summary" -Headers @{ 'x-anima' = '1' } -TimeoutSec 1 -ErrorAction Stop; $studioUp = $true } catch {}
    $planRec.studio = if ($studioUp) { 'up' } else { 'down' }
    if ($studioUp -and (Test-Path "$studioDir\open-studio.ps1")) {
      if ($Plan) { Log "no window: would open Anima Studio on $($cfg.monitor) and bring it up"; EndPlan 'studio' "no window: open Anima Studio on $($cfg.monitor), in front"; exit 0 }
      Start-Process powershell -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',"`"$studioDir\open-studio.ps1`"",'-Monitor',$cfg.monitor) -WindowStyle Hidden
      for ($w = 0; $w -lt 12 -and $hwnd -eq [IntPtr]::Zero; $w++) { Start-Sleep -Milliseconds 500; $hwnd = AnimusWin }
      if ($hwnd -eq [IntPtr]::Zero) { Log "no window found: Anima Studio opened, its window not found  ($need)  hwnd=0"; exit 0 }
      $foundBy = 'Anima Studio'; Log "no window: Anima Studio opened, bringing it up"
    }
  }
  if ($hwnd -eq [IntPtr]::Zero) { Log "no window found: nothing moves  Anima: $say  ($need)  hwnd=0"; EndPlan 'speak-only' 'no window for this session'; exit 0 }
}

$scr = BU-Screen $cfg.monitor; $area = $scr.WorkingArea
$winRect = New-Object BwR; [BringW]::GetWindowRect($hwnd, [ref]$winRect) | Out-Null
if ($Plan) {
  $moveW = [Math]::Min($winRect.r - $winRect.l, $area.Width); $moveH = [Math]::Min($winRect.b - $winRect.t, $area.Height)
  $canMax = [BringW]::CanMaximize($hwnd)
  $planRec.window = [ordered]@{ found = $true; hwnd = [long]$hwnd; by = $foundBy; rect = @($winRect.l, $winRect.t, $winRect.r, $winRect.b); maximized = [BringW]::IsMaximized($hwnd); canMaximize = $canMax }
  $planRec.mon = ($scr.DeviceName -replace '^\\\\\.\\', '')
  $planRec.monitor = [ordered]@{ x = $area.X; y = $area.Y; w = $area.Width; h = $area.Height }
  $planRec.wouldMove = [ordered]@{ x = [int]($area.X + ($area.Width - $moveW) / 2); y = [int]($area.Y + ($area.Height - $moveH) / 2); w = [int]$moveW; h = [int]$moveH; thenMaximize = ($canMax -and $cfg.maximize); front = $true; topmostSecs = $(if ($cfg.topmost) { $cfg.topmostSecs } else { 0 }) }
  if ($kind -ne 'terminal' -and $cfg.point) { $planPoint = FindAllow $hwnd; if ($null -ne $planPoint) { $planRec.pointer = [ordered]@{ x = $planPoint[0]; y = $planPoint[1]; label = 'Click here' } } }
  EndPlan 'bring' "window to $($planRec.mon), in front, topmost"; exit 0
}

# ---- bring it up: main monitor, maximized (centred if it cannot), in front, topmost ----
if (BU-Game $stageUrl) { Log "game: held (started just now)  ($need)"; exit 0 }   # re-check right before anything moves
$res = BU-Bring $hwnd $cfg
try {
  if ($kind -eq 'terminal' -and $name -and -not $testHwnd) {   # pick the right terminal tab
    $uiaRoot2 = $uiaElement::FromHandle($hwnd)
    $tabItems = $uiaRoot2.FindAll($uiaDeep, (New-Object System.Windows.Automation.PropertyCondition($uiaElement::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)))
    foreach ($tabItem in $tabItems) { if ($tabItem.Current.Name -like "*$name*") { $selPattern = $null; if ($tabItem.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selPattern)) { $selPattern.Select(); Log "tab selected" } } }
  }
} catch { Log "uia: $_" }
# the Claude app can un-maximize itself while it opens the chat, so check once more
if ($cfg.maximize -and [BringW]::CanMaximize($hwnd) -and -not [BringW]::IsMaximized($hwnd)) { [BringW]::ShowWindow($hwnd, 3) | Out-Null; Start-Sleep -Milliseconds 300; Log "maximized again" }
$fgNote = if ($res.fg) { '' } else { ' (foreground refused, taskbar flash only' + $(if ($res.topmost) { '; still topmost)' } else { ')' }) }
$monNote = if ($res.mon -ne $res.want) { " WANTED $($res.want)" } else { '' }
Log "brought up: $need  Anima: $say  hwnd=$hwnd by=$foundBy mon=$($res.mon)$monNote fg=$($res.fg) topmost=$(if ($res.topmost) { "$($cfg.topmostSecs)s" } else { 'no' })$fgNote"

# ---- TASKCARD (Dec 21): the glass task card at the top of the main monitor: what to do, what it is, steps, what else waits.
$cardSub = ''
if ($ev -eq 'PermissionRequest' -and $d.tool_name -ne 'AskUserQuestion') {
  $cmd = "$($d.tool_input.command)"; if (-not $cmd) { $cmd = "$($d.tool_input.file_path)" }; if (-not $cmd) { $cmd = "$($d.tool_input.url)" }
  $cmd = (($cmd -split "`n")[0] -replace '\s+', ' ').Trim(); if ($cmd.Length -gt 110) { $cmd = $cmd.Substring(0, 107) + '...' }
  $dsc = ("$($d.tool_input.description)" -replace '\s+', ' ').Trim()
  $cardSub = if ($dsc) { "$dsc" + $(if ($cmd) { "  ($cmd)" } else { '' }) } elseif ($cmd) { "Wants to run: $cmd" } else { "Wants to use $($d.tool_name)" }
} elseif ($d.message) { $cardSub = "$($d.message)" }
$where = if ($kind -eq 'terminal') { 'terminal' } elseif ($kind -eq 'app') { 'Claude app' } elseif ($kind -eq 'cloud') { 'cloud chat' } else { 'Animus' }
$cardSteps = if ($hubMode) { @('The chat is open on your main monitor.', 'Find the card or question that is waiting.', 'Pick an option or reply. Nothing is chosen for you.') }
  elseif ($d.tool_name -eq 'AskUserQuestion') { @('The chat is open on your main monitor.', 'Read the question.', 'Pick an answer in the chat.') }
  elseif ($kind -eq 'terminal') { @('The terminal is open on your main monitor.', 'Read what it wants to do.', 'Press 1 (Yes) or Esc (No) in the terminal.') }
  else { @('The chat is open on your main monitor.', 'Read what it wants to do.', 'Click Allow to let it, or Deny.') }
$alsoList = @(); try { $nj = Get-Content "$ktDir\needs.json" -Raw | ConvertFrom-Json; $alsoList = @($nj | ? { $_.name -and $_.name -ne $name } | % { if ($_.n -gt 1) { "$($_.name) ($($_.n))" } else { "$($_.name)" } }) } catch {}
$cardTitle = $what -replace ' \(AskUserQuestion\)', ''
$qs = 'title=' + [uri]::EscapeDataString($cardTitle) + '&chat=' + [uri]::EscapeDataString("$name" + $(if ($name) { ' - ' } else { '' }) + $where) + '&sub=' + [uri]::EscapeDataString($cardSub) +
      '&steps=' + [uri]::EscapeDataString(($cardSteps -join '|')) + '&also=' + [uri]::EscapeDataString(($alsoList | select -First 4) -join '|') + '&secs=' + ([int]$cfg.topmostSecs + 8)
if ($cfg.point) { Hit "$pointerUrl/need?$qs"; Log "task card shown" }
# ---- hold: topmost until the chat stops waiting / the Allow button is gone / the user had it and left it / topmostSecs.
#      Point at the real Allow button (Claude app) while it is there. topmost is ALWAYS removed (finally). ----
$pinned = [bool]$res.topmost; $wasFg = $false; $t0 = Get-Date   # wasFg: the user has had it in front (3 s+ after our own push), so leaving it means seen; $why = 'done'; $pointedEver = $false
$pointAt = $null; if ($cfg.point -and $kind -ne 'terminal' -and -not $testHwnd) { Start-Sleep -Milliseconds 500; $pointAt = FindAllow $hwnd }
$hadButton = $null -ne $pointAt
$pointLabel = [uri]::EscapeDataString($(if ($pointAt -and $pointAt.Count -ge 5 -and $pointAt[4]) { "Click $($pointAt[4])" } else { 'Click here' }))
if ($hadButton) { Hit "$pointerUrl/point?x=$($pointAt[0])&y=$($pointAt[1])&w=$($pointAt[2])&h=$($pointAt[3])&secs=4&label=$pointLabel"; $pointedEver = $true; Log "pointing at the button $($pointAt[0]),$($pointAt[1])" }
try {
  for ($tick = 0; $tick -lt 90 -and ($pinned -or $null -ne $pointAt); $tick++) {
    Start-Sleep 1
    if (-not [BringW]::IsWindow($hwnd)) { $why = 'window closed'; break }
    if ((Get-Content $stamp) -ne $mine) { $why = 'handed over'; Log "handed over sid=$sid"; break }
    if (-not $hubMode -and $sfile -and $tick -ge 2) { if (-not (Test-Path $sfile)) { $why = 'session ended'; break }; try { $sessNow = Get-Content $sfile -Raw | ConvertFrom-Json; if ("$($sessNow.status)" -ne 'waiting') { $why = 'chat moved on'; break } } catch {} }
    if ($tick % 2 -eq 1 -and (BU-Game $stageUrl)) { $why = 'game started'; Log "game: topmost and pointer dropped"; break }
    if ($pinned) {
      if ([BringW]::IsFg($hwnd)) { if (((Get-Date) - $t0).TotalSeconds -ge 3) { $wasFg = $true } }
      elseif ($wasFg) { [BringW]::Unpin($hwnd); $pinned = $false; Log "topmost off: the user left it after $([int]((Get-Date) - $t0).TotalSeconds) s sid=$sid" }
      if ($pinned -and ((Get-Date) - $t0).TotalSeconds -ge $cfg.topmostSecs) { [BringW]::Unpin($hwnd); $pinned = $false; Log "topmost off: $($cfg.topmostSecs) s up sid=$sid" }
    }
    if ($null -ne $pointAt) {
      $pointAt = FindAllow $hwnd
      if ($null -eq $pointAt) { Hit "$pointerUrl/hide"; Log "pointer cleared sid=$sid"; if ($hadButton) { $why = 'Allow button gone'; break } }   # the button is gone: stop pointing, drop topmost
      else { Hit "$pointerUrl/point?x=$($pointAt[0])&y=$($pointAt[1])&w=$($pointAt[2])&h=$($pointAt[3])&secs=4&label=$pointLabel" }   # follows the button if it moves
    }
  }
} finally {
  if ($pinned -and [BringW]::IsWindow($hwnd)) { [BringW]::Unpin($hwnd); Log "topmost off: $why sid=$sid" }
  if ($pointedEver -and $null -ne $pointAt) { Hit "$pointerUrl/hide"; Log "pointer cleared sid=$sid" }
  if ($cfg.point) { Hit "$pointerUrl/done" }
}
exit 0
