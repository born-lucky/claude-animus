<#
  needscan.ps1 - the bring-upper's safety net. Dot-sourced by watchdog.ps1 (Invoke-NeedScan each pass, ~20 s).
  Reads the Claude app's sidebar through UI Automation. Every project button there says "<name>, N thread(s) waiting on you"
  when a cloud thread is blocked on the user. When that count goes UP (or a project still waits after RemindMin minutes),
  it opens that project in the app (UIA Invoke on the sidebar button, which only navigates) and calls
  bringup.ps1 -Chat "<project>" so the app comes to the MAIN monitor, in front and topmost.
  Never during a full-screen game (stage /game must answer 0), never with kotone\bringup.off or settings bringup.enabled=false,
  never while the user typed in the last 4 s. Skip list: kotone\bringup-skip.txt (one project name per line).
  Test: powershell -File needscan.ps1 -Plan   (prints what it sees and would do, changes nothing)
#>
param([switch]$Plan)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
if (-not ('NeedScanIdle' -as [type])) { Add-Type @'
using System; using System.Runtime.InteropServices;
public static class NeedScanIdle {
  [StructLayout(LayoutKind.Sequential)] struct LII { public uint cb; public uint t; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII p);
  public static uint IdleMs() { var l = new LII(); l.cb = (uint)Marshal.SizeOf(l); GetLastInputInfo(ref l); return (uint)Environment.TickCount - l.t; }
}
'@ }
$script:NsDir = $PSScriptRoot   # the Anima folder (needscan.ps1 lives next to bringup.ps1)
$script:NsLast = @{}      # project -> @{ n = count; at = time brought up }
$script:NsRemindMin = 10
$script:NsAny = $null
$script:NsSeeded = $false

function NsLog($m) { if ($Plan) { "PLAN $m" } else { Add-Content (Join-Path $script:NsDir 'bringup.log') ((Get-Date).ToString('HH:mm:ss ') + "needscan: $m") } }

function Get-WaitingProjects {
  # Three signals in the Claude app (names read live Dec 18):
  #   sidebar project button  "<project>, N threads waiting on you"
  #   session link            "<session title> Awaiting input Cloud"   (cloud/Code sessions waiting on the user)
  #   open project page       button "Waiting on you (dot) N"              (the sidebar then says "<project>, Running")
  $A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
  $out = @()
  foreach ($p in (Get-Process claude -ErrorAction SilentlyContinue | ? { $_.MainWindowHandle -ne 0 })) {
    $w = $A::FromHandle($p.MainWindowHandle)
    $title = ($p.MainWindowTitle -replace '\s+\S\s+Claude$', '')
    foreach ($e in $w.FindAll($T::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
      $n = $e.Current.Name; if (-not $n) { continue }
      $ct = $e.Current.ControlType.ProgrammaticName
      if ($ct -eq 'ControlType.Button' -and $n -match '^(?<name>.+), (?<n>\d+) threads? waiting on you$') { $out += [pscustomobject]@{ name = $Matches.name; n = [int]$Matches.n; el = $e } }
      elseif ($ct -eq 'ControlType.Hyperlink' -and $n -match '^(?<name>.+) Awaiting input( Cloud)?$') { $out += [pscustomobject]@{ name = $Matches.name; n = 1; el = $e; session = $true } }
      elseif ($ct -eq 'ControlType.Button' -and $n -match '^Waiting on you . (?<n>\d+)$') { $out += [pscustomobject]@{ name = $title; n = [int]$Matches.n; el = $null } }
    }
  }
  $out | sort name -Unique
}

# PROMPTSCAN (Dec 21, the user 9:26 AM: "every time something needs approval... bring it to my awareness"). Finds approval prompts
# INSIDE the Claude app that make no "waiting on you" mark (folder/computer access "Allow Claude to work in ...", tool permission
# "Allow once / Always allow", MCP connects): a visible Allow/Approve/Grant/Connect button (never "Always ...") with a Deny-type
# button beside it. Each one gets the sit-rep card with Approve / Deny / Open it / Later. The card presses nothing by itself:
# only the user's own click on Approve does (ClaudePointer checks it). Card closes when the prompt is gone.
$script:NsPrompts = @{}   # id -> @{ at = shown; times = n }
function Get-AppPrompts {
  $A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
  $walk = New-Object System.Windows.Automation.TreeWalker([System.Windows.Automation.Condition]::TrueCondition)
  $isBtn = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
  $out = @()
  foreach ($p in (Get-Process claude -ErrorAction SilentlyContinue | ? { $_.MainWindowHandle -ne 0 -and "$($_.Path)" -notmatch 'node_modules|\\\.local\\' })) {
    $w = $A::FromHandle($p.MainWindowHandle)
    foreach ($b in $w.FindAll($T::Descendants, $isBtn)) {
      $bn = "$($b.Current.Name)"
      if ($bn -notmatch '^(Allow|Approve|Grant|Connect)\b' -or $bn -match '^Always' -or $b.Current.IsOffscreen) { continue }
      # walk up to the prompt's box: the first ancestor that also holds a Deny-type button; its name is the question
      $box = $walk.GetParent($b); $q = ''; $chat = ''; $ok = $false
      for ($i = 0; $i -lt 5 -and $box; $i++) {
        $names = @($box.FindAll($T::Descendants, $isBtn) | % { "$($_.Current.Name)" })
        if (-not $ok -and ($names | ? { $_ -match '^(Deny|Decline|Don.t allow|Reject|Cancel|No)\b' })) { $ok = $true }
        if (-not $q -and "$($box.Current.Name)".Length -gt 8) { $q = "$($box.Current.Name)" }
        elseif ($q -and -not $chat -and "$($box.Current.Name)".Length -gt 3 -and "$($box.Current.Name)" -ne 'Threads') { $chat = "$($box.Current.Name)" }
        if ($ok -and $q -and $chat) { break }
        $box = $walk.GetParent($box)
      }
      if (-not $ok) { continue }
      if (-not $q) { $q = "$bn" }
      $out += [pscustomobject]@{ id = 'prompt-' + [Math]::Abs("$q|$($p.MainWindowHandle)".GetHashCode()); q = $q; chat = $chat; btn = $bn; hwnd = [long]$p.MainWindowHandle }
    }
  }
  $out | sort id -Unique
}
function Invoke-PromptScan {
  $prompts = @(Get-AppPrompts)
  $ids = @($prompts | % id)
  foreach ($k in @($script:NsPrompts.Keys)) { if ($ids -notcontains $k) { $script:NsPrompts.Remove($k); if (-not $Plan) { try { Invoke-RestMethod "http://127.0.0.1:8767/done?id=$([uri]::EscapeDataString($k))" -TimeoutSec 2 | Out-Null } catch {} }; NsLog "prompt gone: $k" } }
  foreach ($pr in $prompts) {
    $prev = $script:NsPrompts[$pr.id]
    if ($prev -and (((Get-Date) - $prev.at).TotalMinutes -lt 10 -or $prev.times -ge 3)) { continue }
    $title = ($pr.q -split '(?<=\?)\s', 2)[0]; if ($title.Length -gt 90) { $title = $title.Substring(0, 87) + '...' }
    $sub = (($pr.q -split '(?<=\?)\s', 2) | select -Skip 1 -First 1); if (-not $sub) { $sub = "The Claude app is waiting for you to press $($pr.btn) or Deny." }
    if ($pr.chat) { $sub = "For: $($pr.chat). $sub" }
    if ($sub.Length -gt 200) { $sub = $sub.Substring(0, 197) + '...' }
    NsLog "prompt in the Claude app: $title ($($pr.chat)) -> sit-rep card"
    if ($Plan) { continue }
    $script:NsPrompts[$pr.id] = @{ at = Get-Date; times = $(if ($prev) { $prev.times + 1 } else { 1 }) }
    $e = { param($x) [uri]::EscapeDataString("$x") }
    $steps = "Why you: only you can grant this in the Claude app.|Approve: the cursor presses $($pr.btn) for you, once.|Deny says no. Open it to look first."
    $q = 'id=' + (& $e $pr.id) + '&hwnd=' + $pr.hwnd + '&actions=' + (& $e 'approve|deny|open|later') + '&open=' + (& $e $(if ($pr.chat) { "claude:$($pr.chat)" } else { '' })) +
         '&title=' + (& $e $title) + '&chat=' + (& $e ("$($pr.chat)" + $(if ($pr.chat) { ' - ' } else { '' }) + 'Claude app')) + '&sub=' + (& $e $sub) + '&steps=' + (& $e $steps) + '&secs=600'
    try { Invoke-RestMethod "http://127.0.0.1:8767/need?$q" -TimeoutSec 2 | Out-Null }
    catch { Start-Process (Join-Path $script:NsDir 'ClaudePointer.exe'); Start-Sleep 1; try { Invoke-RestMethod "http://127.0.0.1:8767/need?$q" -TimeoutSec 2 | Out-Null } catch {} }
    break   # one card at a time
  }
}

function Invoke-NeedScan {
  try {
    if (Test-Path (Join-Path $script:NsDir 'bringup.off')) { return }
    $set = $null; try { $set = Get-Content (Join-Path $script:NsDir 'settings.json') -Raw | ConvertFrom-Json } catch {}
    if ($set -and $set.bringup -and $set.bringup.enabled -eq $false) { return }
    $gp = ''; try { $r0 = Invoke-WebRequest 'http://127.0.0.1:8768/game' -UseBasicParsing -TimeoutSec 2; $gp = $r0.Content; if ($gp -is [byte[]]) { $gp = [Text.Encoding]::ASCII.GetString($gp) }; $gp = "$gp".Trim() } catch {}
    if ($gp -eq '0') { try { Invoke-PromptScan } catch { NsLog "promptscan: $_" } }
    $skip = @(); $sf = Join-Path $script:NsDir 'bringup-skip.txt'; if (Test-Path $sf) { $skip = @(Get-Content $sf | % { $_.Trim() } | ? { $_ }) }
    $waiting = @(Get-WaitingProjects | ? { $skip -notcontains $_.name })
    $names = @($waiting | % name)
    if (-not $Plan) { try { ConvertTo-Json -Compress -InputObject @($waiting | % { [pscustomobject]@{ name = $_.name; n = $_.n } }) | Set-Content (Join-Path $script:NsDir 'needs.json') -Encoding utf8 } catch {} }   # the task card's 'also waiting' list
    # First pass: sessions already waiting when the scan starts are treated as seen (often old, abandoned ones); projects still come up.
    if (-not $script:NsSeeded) { $script:NsSeeded = $true; foreach ($w in $waiting) { if ($w.session) { $script:NsLast[$w.name] = @{ n = $w.n; at = Get-Date; times = 2 }; if ($Plan) { NsLog "already waiting at start, kept quiet: $($w.name)" } } } }
    foreach ($k in @($script:NsLast.Keys)) { if ($names -notcontains $k) { $script:NsLast.Remove($k) } }   # cleared
    if ($Plan) { $waiting | % { NsLog "sees: $($_.name) ($($_.n))" } }
    if (-not $waiting) { if ($Plan) { NsLog 'nothing waiting' }; return }
    # Each waiting item comes up at most twice (when it appears or its count rises, then once more after RemindMin), then stays
    # quiet until it clears: old abandoned chats can't nag forever. At most one bring-up every 2 minutes overall.
    if ($script:NsAny -and ((Get-Date) - $script:NsAny).TotalSeconds -lt 120) { return }
    $due = $null
    foreach ($w in $waiting) {
      $prev = $script:NsLast[$w.name]
      if (-not $prev -or $w.n -gt $prev.n -or ($prev.times -lt 2 -and ((Get-Date) - $prev.at).TotalMinutes -ge $script:NsRemindMin)) { $due = $w; break }
    }
    if (-not $due) { return }
    $g = ''; try { $r = Invoke-WebRequest 'http://127.0.0.1:8768/game' -UseBasicParsing -TimeoutSec 2; $g = $r.Content; if ($g -is [byte[]]) { $g = [Text.Encoding]::ASCII.GetString($g) }; $g = "$g".Trim() } catch {}
    if ($g -ne '0') { if ($Plan) { NsLog "game or stage down (/game='$g'): held" }; return }
    $idle = [NeedScanIdle]::IdleMs()
    if ($idle -lt 4000) { if ($Plan) { NsLog "user typing ($idle ms idle): wait" }; return }
    NsLog "$($due.name): $($due.n) waiting on you -> open it + bring up"
    if ($Plan) { return }
    $prev = $script:NsLast[$due.name]; $times = if ($prev -and $due.n -le $prev.n) { $prev.times + 1 } else { 1 }
    $script:NsLast[$due.name] = @{ n = $due.n; at = Get-Date; times = $times }; $script:NsAny = Get-Date
    # CARDMODE (Dec 21): bringup.mode "card" (default) opens nothing; the sit-rep card's Open it button does it on your click.
    $force = ($set -and $set.bringup -and "$($set.bringup.mode)" -eq 'force')
    if ($force -and $due.el) { try { $ip = $due.el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern); $ip.Invoke() } catch { NsLog "could not open it: $_" }; Start-Sleep -Milliseconds 600 }
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$($script:NsDir)\bringup.ps1`" -Chat `"$($due.name)`" -Open `"claude:$($due.name)`""
  } catch { NsLog "error: $_" }
}

if ($MyInvocation.InvocationName -ne '.') { $script:NsLast = @{}; Invoke-NeedScan }
