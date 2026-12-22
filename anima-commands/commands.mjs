// Anima instant commands: a local command lane that runs BEFORE the AI.
// "Hey Anima, play Blinding Lights on Spotify" / "pause" / "volume 30" / "open Discord" / "remind me to stretch in 20 minutes"
// are matched with plain patterns and run straight on Windows: no model call, no tokens, well under a second.
// Anything not matched returns null from match() and goes to the AI as before.
//
//   import * as cmds from './commands.mjs'
//   const m = cmds.match(text)            // { intent, ...slots } | null
//   if (m) { const r = await cmds.run(m) } // { ok, say }  say = the short line to speak/show
//   cmds.startReminders(say)               // fires due reminders through say(text)
//
// CLI (for tests):  node commands.mjs match "<text>" | run "<text>" | dry "<text>" | apps | reminders
// Seams: ANIMA_CMD_DRY=1 (run() describes the action, does nothing), KOTONE_HOME (reminders.json, commands.json),
//        KOTONE_STAGE_URL (stop words hush the box; game check).
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, renameSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import * as spotify from './spotify.mjs'

const KHOME = () => process.env.KOTONE_HOME || join(process.env.USERPROFILE || '.', 'kotone')
const STAGE = () => (process.env.KOTONE_STAGE_URL || 'http://127.0.0.1:8768').replace(/\/+$/, '')
const DRY = () => process.env.ANIMA_CMD_DRY === '1'

// ---------- settings (kotone\commands.json; every key optional) ----------
const DEFAULTS = {
  enabled: true,            // the whole lane; false = everything goes to the AI
  music: 'auto',            // 'auto' (Spotify when connected, else YouTube Music) | 'spotify-app' | 'spotify-web' | 'youtube-music' | 'youtube'
  confirmRisky: true,       // shut down / restart / sleep / sign out ask "are you sure?" first
  feedback: 'short',        // 'short' = two words, 'silent' = no line (chime only, the caller decides)
}
export function settings() {
  try { return { ...DEFAULTS, ...JSON.parse(readFileSync(join(KHOME(), 'commands.json'), 'utf8').replace(/^\uFEFF/, '')) } } catch { return { ...DEFAULTS } }
}

// ---------- text cleanup ----------
const NAMES = ['anima', 'kotone']
export function clean(text) {
  let t = String(text == null ? '' : text).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[“”"]/g, '').trim()
  // wake words and politeness around the command
  const nm = NAMES.join('|')
  t = t.replace(new RegExp('^(?:(?:hey|hi|ok|okay|yo)\\s+)?(?:' + nm + ')\\b[\\s,.!:;-]*', 'i'), '')
  t = t.replace(/^(?:hey|okay|ok)[\s,]+/, '')
  t = t.replace(/^(?:can you|could you|would you|will you|please|pls|just|go ahead and|i want you to|i'd like you to)\s+/g, '')
  t = t.replace(/^(?:can you|could you|please|just)\s+/g, '')
  t = t.replace(/[\s,]*(?:please|thanks|thank you|for me|now|right now)?[\s.!?]*$/g, '')
  t = t.replace(new RegExp('[\\s,]+(?:' + nm + ')$'), '')
  return t.replace(/\s+/g, ' ').trim()
}

// ---------- matching ----------
const NUM = { zero: 0, one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90, hundred: 100, half: 0.5 }
const num = s => { s = String(s || '').trim(); if (/^\d+(\.\d+)?$/.test(s)) return +s; return s in NUM ? NUM[s] : NaN }
const UNIT = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600 }
// "20 minutes", "an hour", "half an hour", "1 hour 30 minutes" -> seconds
export function duration(s) {
  s = String(s || '').replace(/half an hour/, '30 minutes').replace(/an hour and a half/, '90 minutes').replace(/a minute/, '1 minute')
  let total = 0, any = false
  for (const m of s.matchAll(/(\d+(?:\.\d+)?|[a-z]+(?: five)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|[smh])\b/g)) {
    const n = num(m[1]); if (isNaN(n)) continue
    total += n * UNIT[m[2]]; any = true
  }
  return any && total > 0 ? Math.round(total) : NaN
}
// "6", "6pm", "6:30", "6:30 pm", "18:00", "noon" -> next Date after now
export function clock(s, now = new Date()) {
  s = String(s || '').trim().replace(/\./g, '')
  if (s === 'noon') s = '12:00 pm'; if (s === 'midnight') s = '12:00 am'
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a m|p m)?$/); if (!m) return null
  let h = +m[1]; const mi = +(m[2] || 0); const ap = (m[3] || '').replace(' ', '')
  if (h > 23 || mi > 59) return null
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0
  const d = new Date(now); d.setSeconds(0, 0); d.setHours(h, mi)
  if (!ap && h <= 12) { // "at 6": the next 6 o'clock, morning or evening
    while (d <= now) d.setTime(d.getTime() + 12 * 3600e3)
  } else if (d <= now) d.setDate(d.getDate() + 1)
  return d
}

const STOP = /^(?:stop|stop it|stop talking|shh+|shush|hush|quiet|be quiet|silence|never ?mind|nevermind|cancel|that's enough|enough|shut up)$/
const MEDIA = [
  [/^(?:pause|pause (?:the )?(?:music|song|it|spotify|video|playback))$/, 'pause'],
  [/^(?:resume|unpause|play|continue|resume (?:the )?(?:music|song|playback)|play (?:the )?music(?: again)?|keep playing)$/, 'play'],
  [/^(?:next|skip|next (?:song|track)|skip (?:this )?(?:song|track|this|it)?|play the next (?:song|track))$/, 'next'],
  [/^(?:previous|back|go back|last (?:song|track)|previous (?:song|track)|play the (?:previous|last) (?:song|track))$/, 'previous'],
]
// what her body can do: the avatar app plays it (GET <avatar>/motion?play=<tag or clip>)
const MOVES = [
  [/^(?:stop|quit|end) (?:dancing|the dance|waving|moving)$/, 'stop'],
  [/^(?:dance|dance again|start dancing|(?:do|show me|give me) (?:a|another|your|the|some) (?:little |cute |new )?(?:dance|dances|dance moves|moves)|let's dance|bust a move|dance (?:with|for) me)$/, 'dance'],
  [/^(?:wave|wave (?:at|to) me|give me a wave|do a wave)$/, 'wave'],
  [/^(?:wave (?:good ?bye|bye(?: ?bye)?)|say bye ?bye)$/, 'bye'],
  [/^(?:bow|take a bow|do a bow|give me a bow)$/, 'greet'],
]
// her dance clips (anima-app/motions and the optional local pack): [{ id, label }], read once
let dances = null
export function danceList() {
  if (dances) return dances
  dances = []
  for (const f of ['motions.json', join('local', 'motions.json')]) {
    try { const j = JSON.parse(readFileSync(join(KHOME(), existsSync(join(KHOME(), 'avatar-app')) ? 'avatar-app' : 'anima-app', 'motions', f), 'utf8')); for (const c of (Array.isArray(j) ? j : j.clips || [])) if ((c.tags || []).includes('dance')) dances.push({ id: c.id, label: c.label || c.id }) } catch {}
  }
  return dances
}
// "krump" / "hip hop" / "ballet jazz" -> one matching clip, picked at random; null if none
export function danceClip(name) {
  const w = String(name || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); if (!w) return null
  const hits = danceList().filter(c => (c.label + ' ' + c.id).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').includes(w))
  return hits.length ? hits[Math.floor(Math.random() * hits.length)] : null
}
const AVATAR = () => (process.env.KOTONE_AVATAR_URL || 'http://127.0.0.1:8778').replace(/\/+$/, '')
const APP_WORDS = '(?:the )?(?:app|application|program)?'

export function match(text) {
  const t = clean(text); if (!t) return null
  if (t.split(' ').length > 18) return null   // long sentences are conversation, not commands
  let m
  if (STOP.test(t)) return { intent: 'stop' }
  if (/^(?:yes|yeah|yep|do it|go ahead|confirm|sure)$/.test(t) && pending && Date.now() - pending.at < 30e3) return { intent: 'confirm' }
  if (/^(?:no|nope|don't|do not|cancel that)$/.test(t) && pending && Date.now() - pending.at < 30e3) return { intent: 'unconfirm' }
  for (const [re, action] of MEDIA) if (re.test(t)) return { intent: 'media', action }

  const tm = t.replace(/ (?:for|with) (?:me|us)$/, '')
  for (const [re, move] of MOVES) if (re.test(tm)) return { intent: 'move', move }
  // dance asks in many shapes: "can I see a little dance from you", "show me a dance", "do the krump dance" (DANCE-2)
  {
    const td = tm.replace(/^(?:also|and|oh|so|um|uh|okay|ok)[\s,]+/, '').replace(/^(?:can i see|could i see|may i see|let me see|i want to see|i wanna see|i'd like to see|show me|give me|do|can you do|could you do|let's see|i want)\s+/, '').replace(/\s+(?:from you|for me|for us|again)$/, '')
    if (/^(?:(?:a|an|the|another|your|some|one more)\s+)?(?:(?:little|cute|quick|short|new|fun|happy|silly|real)\s+)*dance(?:\s+moves?)?$/.test(td)) return { intent: 'move', move: 'dance' }
    if ((m = td.match(/^(?:(?:a|an|the|some|your)\s+)?([a-z-]+(?: [a-z-]+){0,2})\s+dance$/)) && !/\b(?:music|song|playlist|video)\b/.test(m[1])) { const c = danceClip(m[1]); return { intent: 'move', move: 'dance', clip: c ? c.id : '', style: c ? c.label.replace(/\s*dance.*$/i, '') : '' } }
  }

  // volume
  if ((m = t.match(/^(?:set (?:the )?)?volume (?:to |at )?(\d{1,3})(?: ?%| percent)?$/)) || (m = t.match(/^(?:set|turn) (?:the )?volume (?:to|at) (\d{1,3})(?: ?%| percent)?$/)))
    return { intent: 'volume', action: 'set', level: Math.min(100, +m[1]) }
  if (/^(?:mute|unmute|mute (?:the )?(?:sound|audio|volume|pc|computer)|unmute (?:the )?(?:sound|audio|volume)|toggle mute)$/.test(t)) return { intent: 'volume', action: 'mute' }
  if ((m = t.match(/^(?:turn (?:it|the volume|the sound|the music) up|volume up|louder|turn up (?:the )?(?:volume|sound|music)|raise (?:the )?volume|make it louder)( a lot| a little| a bit)?$/))) return { intent: 'volume', action: 'up', steps: m[1] === ' a lot' ? 10 : m[1] ? 2 : 5 }
  if ((m = t.match(/^(?:turn (?:it|the volume|the sound|the music) down|volume down|quieter|softer|turn down (?:the )?(?:volume|sound|music)|lower (?:the )?volume|make it quieter)( a lot| a little| a bit)?$/))) return { intent: 'volume', action: 'down', steps: m[1] === ' a lot' ? 10 : m[1] ? 2 : 5 }

  // music: "play X on spotify", "put on X", "play X by Y", "play some X", "open youtube music and play X"
  const APPS_ = '(spotify|youtube music|youtube|yt music)'
  let tp = t, wherePre = ''
  if ((m = tp.match(new RegExp('^(?:open|launch|go to|start|pull up|use)\\s+' + APPS_ + '\\s*(?:,|and|then|and then)\\s+(.+)$')))) { wherePre = m[1]; tp = m[2] }
  if ((m = tp.match(new RegExp('^(?:on|in)\\s+' + APPS_ + '[\\s,]+(.+)$')))) { wherePre = m[1]; tp = m[2] }
  // videos to watch: "find me a cute cat video", "open a video of puppies", "show me videos about black holes"
  {
    const tv = tp.replace(/(?:[.!?,;]\s*|\s+(?:and|then|and then)\s+)(?:open|play|put|show|start|pull)\s+(?:it|that|one)\b.*$/, '').replace(/[.!?]+$/, '').replace(/\s+(?:for me )?to watch$/, '').replace(/\s+(?:on|from) youtube$/, '')
    if ((m = tv.match(/^(?:find|show|get|open|pull up|put on|play|search for|look up|bring up)(?: me| us)?(?: up)?\s+(?:a |an |some |the |another )?(?:(?:youtube )?videos? (?:of|about|on|with)\s+(.+)|(.+?)\s+(?:youtube )?videos?)$/)))
      { const q = (m[1] || m[2] || '').replace(/^(?:a|an|some|the)\s+/, '').trim(); if (q && q.length <= 100) return { intent: 'video', query: q } }
  }
  if (/^(?:connect|link|set ?up|sign (?:in|into)|log ?in(?: to)?|hook up)\s+(?:my\s+)?spotify(?: account)?$/.test(t)) return { intent: 'spotify-setup' }
  // "what's playing" / "what song is this"
  if (/^(?:what(?:'s| is) (?:playing|this song|this track|this playlist|the song|the song playing|on)(?: (?:right )?now)?|what song is (?:this|playing|that)|what(?:'s| is) this|what am i (?:listening to|playing)|what playlist is (?:this|playing|on)|name (?:this|that) song)$/.test(t)) return { intent: 'nowplaying' }
  // playlists: "play my X playlist", "play the playlist X", "play X playlist on youtube music"
  if ((m = tp.match(new RegExp('^(?:play|put on|start|shuffle|listen to)\\s+(?:(?:my|the|a|some)\\s+)?(?:playlist(?: called| named)?\\s+(.+?)|(.+?)\\s+playlist)(?:\\s+(?:on|in|from)\\s+' + APPS_ + ')?$')))) {
    const q = (m[1] || m[2] || '').replace(/^(?:my|the)\s+/, '').trim()
    if (q && q.length <= 80) return { intent: 'music', kind: 'playlist', query: q, where: (m[3] || wherePre || '').replace(/^yt music$/, 'youtube music') }
  }
  if ((m = tp.match(new RegExp('^(?:play|put on|queue up|start playing|throw on|blast|listen to)\\s+(.+?)(?:\\s+(?:on|in|from|using)\\s+' + APPS_ + ')?$')))) {
    let q = m[1].replace(/^(?:the song|the track|me the song|me|some|the)\s+/, '').replace(/[\s,]+$/, '').trim()
    if (/^(?:music|the music|it|again|something|that)$/.test(q)) return wherePre ? { intent: 'open', name: wherePre } : { intent: 'media', action: 'play' }
    if (!q || q.length > 120) return null
    const w = (m[2] || wherePre || '').replace(/^yt music$/, 'youtube music')
    return { intent: 'music', query: q.replace(/,/g, ''), where: w }
  }


  // reminders and timers
  if ((m = t.match(/^(?:remind me|set a reminder|reminder)\s+(?:to\s+|that\s+|about\s+)?(.+?)\s+(in|at)\s+(.+)$/))) {
    const what = m[1].trim(); const when = m[2] === 'in' ? Date.now() + duration(m[3]) * 1e3 : (clock(m[3]) || {}).getTime?.()
    if (what && when && !isNaN(when)) return { intent: 'remind', what, at: when }
  }
  if ((m = t.match(/^(?:in|at)\s+(.+?)\s+remind me\s+(?:to\s+|that\s+|about\s+)?(.+)$/))) {
    const sec = duration(m[1]); const at = !isNaN(sec) ? Date.now() + sec * 1e3 : (clock(m[1]) || {}).getTime?.()
    if (at && !isNaN(at)) return { intent: 'remind', what: m[2].trim(), at }
  }
  if ((m = t.match(/^(?:set (?:a |an )?)?timer (?:for )?(.+)$/)) || (m = t.match(/^(?:set (?:a |an )?)?(.+?) timer$/))) {
    const sec = duration(m[1]); if (!isNaN(sec)) return { intent: 'remind', what: 'timer', at: Date.now() + sec * 1e3, timer: true }
  }
  if (/^(?:what are my reminders|list (?:my )?reminders|any reminders|what reminders do i have)$/.test(t)) return { intent: 'reminders' }
  if (/^(?:cancel|clear|delete) (?:all )?(?:my )?(?:reminders|timers|the timer|my timer)$/.test(t)) return { intent: 'reminders', clear: true }

  // time and date
  if (/^(?:what(?:'s| is) the time|what time is it|time|the time|tell me the time|what time it is)$/.test(t)) return { intent: 'time' }
  if (/^(?:what(?:'s| is) (?:the date|today's date|today)|what day is it|what is the day|the date|date)$/.test(t)) return { intent: 'date' }

  // web
  if ((m = t.match(/^(?:search|look up|google)\s+(?:youtube|on youtube)\s+for\s+(.+)$/)) || (m = t.match(/^(?:search )?youtube (?:for )?(.+)$/)) || (m = t.match(/^(?:search|look up|find)\s+(.+?)\s+on youtube$/)))
    return { intent: 'web', url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(m[1]), say: 'Searching YouTube.' }
  if ((m = t.match(/^(?:search(?: the web| google)?(?: for)?|google|look up)\s+(.+)$/)))
    return { intent: 'web', url: 'https://www.google.com/search?q=' + encodeURIComponent(m[1]), say: 'Searching.' }
  if ((m = t.match(/^(?:open|go to|pull up|bring up)\s+((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|ai|dev|gg|tv|app|co|me|edu|gov)(?:\/\S*)?)$/)))
    return { intent: 'web', url: /^https?:/.test(m[1]) ? m[1] : 'https://' + m[1], say: 'Opening it.' }

  // system
  if (/^(?:lock|lock (?:the |my )?(?:pc|computer|screen))$/.test(t)) return { intent: 'system', action: 'lock' }
  if (/^(?:take a screenshot|screenshot|snip|take a snip|screen ?shot)$/.test(t)) return { intent: 'system', action: 'snip' }
  if (/^(?:shut ?down|shut down (?:the |my )?(?:pc|computer)|turn off (?:the |my )?(?:pc|computer))$/.test(t)) return { intent: 'system', action: 'shutdown', risky: true }
  if (/^(?:restart|reboot|restart (?:the |my )?(?:pc|computer))$/.test(t)) return { intent: 'system', action: 'restart', risky: true }
  if (/^(?:go to sleep|sleep|put (?:the |my )?(?:pc|computer) to sleep)$/.test(t)) return { intent: 'system', action: 'sleep', risky: true }
  if (/^(?:show (?:the )?desktop|minimi[sz]e (?:all|everything)(?: windows)?)$/.test(t)) return { intent: 'system', action: 'desktop' }
  if (/^(?:empty (?:the )?recycle bin)$/.test(t)) return { intent: 'system', action: 'recycle', risky: true }

  // apps (last: "open X" where X is a Start-menu app or a known site)
  if ((m = t.match(new RegExp('^(?:open|launch|start|run|fire up|bring up|pull up|switch to|go to)\\s+' + APP_WORDS + '\\s*(.+?)(?:\\s+' + APP_WORDS + ')?$')))) {
    const name = m[1].replace(/\s+(?:app|application|program)$/, '').trim()
    if (name && name.split(' ').length <= 5) return { intent: 'open', name }
  }
  if ((m = t.match(/^(?:close|quit|exit|kill)\s+(?:the )?(.+?)(?:\s+(?:app|application|program|window))?$/))) {
    const name = m[1].trim(); if (name && name.split(' ').length <= 4 && !/^(?:it|this|that|everything|all)$/.test(name)) return { intent: 'close', name }
  }
  return null
}

// ---------- a long-lived PowerShell for actions (no 300 ms start per command) ----------
let ps = null, psQueue = Promise.resolve()
const PS_INIT = `
$ErrorActionPreference='SilentlyContinue'
Add-Type -Namespace AnimaCmd -Name K -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);'
function Key([byte]$k,[int]$n=1){ for($i=0;$i -lt $n;$i++){ [AnimaCmd.K]::keybd_event($k,0,0,[UIntPtr]::Zero); [AnimaCmd.K]::keybd_event($k,0,2,[UIntPtr]::Zero) } }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
function Tabs([string]$pat){ $A=[Windows.Automation.AutomationElement]; $wc=New-Object Windows.Automation.PropertyCondition($A::ClassNameProperty,'Chrome_WidgetWin_1'); $tc=New-Object Windows.Automation.PropertyCondition($A::ControlTypeProperty,[Windows.Automation.ControlType]::TabItem); $r=@(); foreach($w in $A::RootElement.FindAll([Windows.Automation.TreeScope]::Children,$wc)){ $pn=''; try{ $pn=(Get-Process -Id $w.Current.ProcessId).ProcessName }catch{}; if($pn -notmatch '^(msedge|chrome|brave)$'){ continue }; foreach($t in $w.FindAll([Windows.Automation.TreeScope]::Descendants,$tc)){ if($t.Current.Name -like $pat){ $r+=$t } } }; $r }
function CloseTabs($tabs){ $A=[Windows.Automation.AutomationElement]; $c=New-Object Windows.Automation.PropertyCondition($A::NameProperty,'Close tab'); $n=0; foreach($t in $tabs){ try{ $b=$t.FindFirst([Windows.Automation.TreeScope]::Descendants,$c); if($b){ $b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); $n++ } }catch{} }; $n }
`
function psRun(script, ms = 8000) {
  const job = psQueue.then(() => new Promise(res => {
    try {
      if (!ps || ps.exitCode !== null) {
        ps = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        ps.on('error', () => { ps = null }); ps.stderr.on('data', () => {})
        ps.stdin.write(PS_INIT.replace(/\r?\n/g, '\r\n') + '\r\n')
      }
      const tag = '__ANIMA_DONE_' + Math.random().toString(36).slice(2) + '__'
      let out = ''; const p = ps
      const end = v => { clearTimeout(timer); p.stdout.off('data', onData); res(v) }
      const onData = d => { out += d; const i = out.indexOf(tag); if (i >= 0) end(out.slice(0, i).trim()) }
      const timer = setTimeout(() => { try { p.kill() } catch {} ; ps = null; end(null) }, ms)
      p.stdout.on('data', onData)
      // one line per command keeps the stdin parser happy
      p.stdin.write(script.replace(/\r?\n/g, '; ') + '\r\nWrite-Output "' + tag + '"\r\n')
    } catch { res(null) }
  }))
  psQueue = job.catch(() => {})
  return job
}
// PowerShell also ends a '...' string at the curly single quotes, so those are doubled too; line breaks never reach it
export const psq = s => "'" + String(s).replace(/[\r\n]+/g, ' ').replace(/['\u2018-\u201b]/g, '$&$&') + "'"
const open = target => DRY() ? Promise.resolve('dry') : psRun('Start-Process ' + psq(target))

// ---------- helpers ----------
function post(url, ms = 800) {
  return new Promise(res => { try { const r = http.request(url, { method: 'POST', timeout: ms }, x => { x.resume(); res(true) }); r.on('error', () => res(false)); r.on('timeout', () => { r.destroy(); res(false) }); r.end() } catch { res(false) } })
}
const titleCase = s => s.replace(/\b\w/g, c => c.toUpperCase())

// Start-menu apps, cached 10 min: [{ name, id }]
let apps = null, appsAt = 0
export async function startApps() {
  if (!apps) { warmMusic(); setTimeout(() => installedGames().catch(() => {}), 0) }
  if (apps && Date.now() - appsAt < 600e3) return apps
  const out = await psRun("Get-StartApps | ForEach-Object { $_.Name + [char]9 + $_.AppID }", 15000)
  if (out) { apps = out.split(/\r?\n/).map(l => l.split('\t')).filter(a => a[0] && a[1]).map(([name, id]) => ({ name: name.trim(), id: id.trim() })); appsAt = Date.now() }
  return apps || []
}
const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const ALIAS = { 'vs code': 'visual studio code', vscode: 'visual studio code', 'file explorer': 'file explorer', explorer: 'file explorer', files: 'file explorer', settings: 'settings', terminal: 'terminal', cmd: 'command prompt', 'g hub': 'logitech g hub', ghub: 'logitech g hub', cs: 'counter-strike 2', cs2: 'counter-strike 2', 'counter strike': 'counter-strike 2', browser: 'microsoft edge', edge: 'microsoft edge', chrome: 'google chrome', calculator: 'calculator', notepad: 'notepad', claude: 'claude', animus: 'animus' }
const SITES = { youtube: 'https://www.youtube.com', 'youtube music': 'https://music.youtube.com', 'yt music': 'https://music.youtube.com', gmail: 'https://mail.google.com', 'google docs': 'https://docs.google.com', github: 'https://github.com', twitter: 'https://x.com', x: 'https://x.com', reddit: 'https://www.reddit.com', netflix: 'https://www.netflix.com', twitch: 'https://www.twitch.tv', chatgpt: 'https://chatgpt.com', 'google maps': 'https://maps.google.com', maps: 'https://maps.google.com', 'google calendar': 'https://calendar.google.com', calendar: 'https://calendar.google.com', 'spotify web': 'https://open.spotify.com', amazon: 'https://www.amazon.com', wikipedia: 'https://www.wikipedia.org' }
// installed games, found by herself on any PC: Steam (every library folder) and Epic. [{ name, url, kind }], cached 10 min
let games = null, gamesAt = 0
const STEAM_SKIP = /^(?:steamworks common redistributables|steam linux runtime|proton|steamvr|spacewar|steam controller configs|wallpaper engine)/i
export async function installedGames() {
  if (games && Date.now() - gamesAt < 600e3) return games
  const out = []
  try {
    let root = process.env.ANIMA_STEAM_DIR || ''
    if (!root && !DRY()) root = (await psRun("(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam').SteamPath", 4000)) || ''
    if (!root) root = 'C:/Program Files (x86)/Steam'
    const libs = new Set([root.replace(/\//g, '\\')])
    try { for (const m of readFileSync(join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) libs.add(m[1].replace(/\\\\/g, '\\')) } catch {}
    for (const lib of libs) {
      let files = []; try { files = readdirSync(join(lib, 'steamapps')).filter(f => /^appmanifest_\d+\.acf$/.test(f)) } catch {}
      for (const f of files) {
        try { const t = readFileSync(join(lib, 'steamapps', f), 'utf8'); const id = (t.match(/"appid"\s+"(\d+)"/) || [])[1], name = (t.match(/"name"\s+"([^"]+)"/) || [])[1]
          if (id && name && !STEAM_SKIP.test(name)) out.push({ name, url: 'steam://rungameid/' + id, kind: 'steam' }) } catch {}
      }
    }
  } catch {}
  try {
    const dir = process.env.ANIMA_EPIC_DIR || join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests')
    for (const f of readdirSync(dir).filter(f => f.endsWith('.item'))) {
      try { const j = JSON.parse(readFileSync(join(dir, f), 'utf8')); if (j.DisplayName && j.AppName && !(j.bIsApplication === false && j.bIsExecutable === false))
        out.push({ name: j.DisplayName, url: 'com.epicgames.launcher://apps/' + encodeURIComponent(j.CatalogNamespace + ':' + j.CatalogItemId + ':' + j.AppName) + '?action=launch&silent=true', kind: 'epic' }) } catch {}
    }
  } catch {}
  const seen = new Set(); games = out.filter(g => !seen.has(g.url) && seen.add(g.url)); gamesAt = Date.now(); return games
}
// how well a name fits an entry: 100 exact ... 20 loose; used for apps and games alike
const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8' }
const numfix = s => s.replace(/\b(ii|iii|iv|v|vi|vii|viii)\b/g, r => ROMAN[r]).replace(/\b(two|three|four|five)\b/g, w => ({ two: '2', three: '3', four: '4', five: '5' })[w])
export function fit(list, name) {
  const want = numfix(norm(ALIAS[norm(name)] || name)); if (!want) return { item: null, score: 0 }
  let best = null, score = 0
  for (const a of list) {
    const n = numfix(norm(a.name)); let s = 0
    if (n === want) s = 100
    else if (n.startsWith(want + ' ') || n.startsWith(want)) s = 80 - (n.length - want.length) * 0.5
    else if (n.split(' ').includes(want)) s = 60 - (n.length - want.length) * 0.3
    else if (want.length >= 4 && n.includes(want)) s = 40 - (n.length - want.length) * 0.3
    else if (want.split(' ').length > 1 && want.split(' ').every(w => n.includes(w))) s = 35
    if (/uninstall|readme|help|documentation|release notes|website/.test(n)) s -= 30
    if (/\b(?:editor|unreal engine|dedicated server|sdk|benchmark|demo)\b/.test(n) && !want.includes('editor') && !want.includes('demo')) s -= 45   // the game, not its tools
    if (s > score) { score = s; best = a }
  }
  return { item: score >= 20 ? best : null, score }
}
async function launchGame(g) {
  if (!DRY()) await open(g.url)
  return { ok: true, say: 'Starting ' + g.name + '.', game: g.name, how: g.kind }
}
export function bestApp(list, name) {
  const want = norm(ALIAS[norm(name)] || name); if (!want) return null
  let best = null, score = 0
  for (const a of list) {
    const n = norm(a.name); let s = 0
    if (n === want) s = 100
    else if (n.startsWith(want + ' ') || n.startsWith(want)) s = 80 - (n.length - want.length) * 0.5
    else if (n.split(' ').includes(want)) s = 60 - (n.length - want.length) * 0.3
    else if (want.length >= 4 && n.includes(want)) s = 40 - (n.length - want.length) * 0.3
    else if (want.split(' ').length > 1 && want.split(' ').every(w => n.includes(w))) s = 35
    if (/uninstall|readme|help|documentation|release notes|website/.test(n)) s -= 30
    if (s > score) { score = s; best = a }
  }
  return score >= 20 ? best : null
}

// ---------- music ----------
function spotifyInstalled() {
  const p = join(process.env.APPDATA || '', 'Spotify', 'Spotify.exe')
  if (existsSync(p)) return true
  return !!(apps || []).find(a => /^spotify$/i.test(a.name))
}
// "play X": with Spotify connected (spotify.mjs login, kotone\spotify.json) the Web API finds the track and starts it on
// the app or web player in about half a second. Not connected: Spotify's search page opens with the song (one click to play).
// The first YouTube result for free text: { id, title } (the results page carries it; about 0.8 s, no key).
export async function findVideo(q) {
  try {
    const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 4000)
    const r = await fetch('https://www.youtube.com/results?hl=en&search_query=' + encodeURIComponent(q), { signal: ac.signal, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'accept-language': 'en-US' } })
    const h = await r.text(); clearTimeout(tm)
    const m = h.match(/"videoRenderer":\{"videoId":"([\w-]{11})".{0,1500}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)+)"/)
    return m ? { id: m[1], title: JSON.parse('"' + m[2] + '"') } : null
  } catch { return null }
}
const shortTitle = t => String(t || '').replace(/\s*[([](?:official|lyric|lyrics|audio|video|4k|hd|mv|visualizer)[^)\]]*[)\]]/gi, '').replace(/\s+/g, ' ').trim().slice(0, 80)
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'accept-language': 'en-US' }
// The first YouTube playlist for free text: { list, title } (results page filtered to playlists)
export async function findPlaylist(q) {
  try {
    const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 4000)
    const r = await fetch('https://www.youtube.com/results?hl=en&sp=EgIQAw%253D%253D&search_query=' + encodeURIComponent(q), { signal: ac.signal, headers: UA })
    const h = await r.text(); clearTimeout(tm)
    let m = h.match(/"lockupViewModel":\{"contentImage".{0,3000}?"contentId":"((?:PL|OL|RD|VL)[\w-]+)".{0,800}?"title":\{"content":"((?:[^"\\]|\\.)+)"/)
      || h.match(/"playlistRenderer":\{"playlistId":"([\w-]+)","title":\{"simpleText":"((?:[^"\\]|\\.)+)"/)
    if (!m) { const c = h.match(/"contentId":"((?:PL|OL)[\w-]{10,})"/); m = c && [0, c[1], q] }
    return m ? { list: m[1], title: JSON.parse('"' + m[2] + '"') } : null
  } catch { return null }
}
// warm the connection to YouTube so the first "play" does not pay for DNS + TLS
export function warmMusic() { fetch('https://www.youtube.com/generate_204', { headers: UA }).then(r => r.arrayBuffer()).catch(() => {}) }
const found = new Map()   // query -> result, so a repeated request skips the search
async function lookup(q, kind) {
  const k = kind + ':' + q.toLowerCase(); if (found.has(k)) return found.get(k)
  const v = kind === 'playlist' ? await findPlaylist(q) : await findVideo(q)
  if (v) { found.set(k, v); if (found.size > 200) found.delete(found.keys().next().value) }
  return v
}
// what she last started (kotone\music.json): she knows the song or playlist without asking the browser
const MUS = () => join(KHOME(), 'music.json')
export function lastPlayed() { try { return JSON.parse(readFileSync(MUS(), 'utf8')) } catch { return null } }
const savePlayed = o => { if (DRY()) return; try { writeFileSync(MUS(), JSON.stringify({ ...o, at: Date.now() }, null, 1)) } catch {} }
// one line for her chat brain: "[music: you started the notcontained playlist on YouTube Music 12 min ago]\n", or ''
export function musicNote(now = Date.now()) {
  const l = lastPlayed(); if (!l || !l.at || now - l.at > 3 * 3600e3) return ''
  const mins = Math.max(1, Math.round((now - l.at) / 60e3))
  const what = l.kind === 'playlist' ? 'the ' + l.title + ' playlist' : '"' + l.title + '"'
  return '[music: I started ' + what + ' on ' + (l.where === 'youtube' ? 'YouTube' : 'YouTube Music') + ' ' + (mins < 60 ? mins + ' min' : Math.round(mins / 60) + ' h') + ' ago, asked as "' + l.query + '"]\n'
}
// Music tabs in Edge/Chrome, found by UI Automation (no focus, no keys). YouTube Music titles read
// "Song - Artist | YouTube Music"; a tab making sound adds "- Audio playing".
const MUSIC_TABS = "'*| YouTube Music*'"
const SOUND_TABS = "'* - YouTube - Audio playing*'"   // a YouTube video making sound would play over the new song
const tabTitle = n => String(n || '').replace(/\s*-\s*(?:Audio playing|Memory usage|Personal|Microsoft.?Edge).*$/i, '').trim()
async function playYouTube(q, music, kind = 'song') {
  const list = kind === 'playlist'
  // find the song while PowerShell notes the music tabs already open (both at once)
  const [v] = await Promise.all([lookup(q, list ? 'playlist' : 'video'), DRY() ? null : psRun('$old = @(Tabs ' + MUSIC_TABS + ') + @(Tabs ' + SOUND_TABS + '); $old.Count')])
  const base = music ? 'https://music.youtube.com' : 'https://www.youtube.com'
  if (!v) { await open(music ? base + '/search?q=' + encodeURIComponent(q) : base + '/results?search_query=' + encodeURIComponent(q)); return { ok: true, say: "Here's " + q + (music ? ' on YouTube Music.' : ' on YouTube.'), how: 'yt-search' } }
  await open(list ? base + '/playlist?list=' + v.list + '&autoplay=1' : base + '/watch?v=' + v.id)
  // one music tab: the old ones close once the new one is open (closing first could close the whole window)
  if (!DRY()) psRun('CloseTabs $old | Out-Null; $old = $null')
  const title = shortTitle(v.title)
  savePlayed({ kind, query: q, title, id: v.id || '', list: v.list || '', where: music ? 'youtube-music' : 'youtube' })
  return { ok: true, say: (list ? 'Playing the ' + title + ' playlist.' : 'Playing ' + title + '.'), how: music ? 'youtube-music' : 'youtube', video: v.id, list: v.list }
}
// "what's playing": the tab that is making sound (else any music tab), plus the playlist she started
async function nowPlaying() {
  const out = DRY() ? '' : await psRun("$t = @(Tabs " + MUSIC_TABS + ") + @(Tabs " + SOUND_TABS + "); ($t | Sort-Object { if($_.Current.Name -like '*Audio playing*'){0}else{1} } | Select -First 1).Current.Name")
  const last = lastPlayed()
  let song = tabTitle(out).replace(/\s*\|\s*YouTube Music$/i, '').replace(/\s+-\s+YouTube$/i, '')
  if (song) {
    // titles are "Song - Artist" on YouTube Music but often "Artist - Song" on uploads, so the title is read as it is
    const from = last && last.kind === 'playlist' && Date.now() - last.at < 6 * 3600e3 ? ', from the ' + last.title + ' playlist' : ''
    return { ok: true, say: "It's " + shortTitle(song) + from + '.', song }
  }
  if (last && Date.now() - last.at < 6 * 3600e3) return { ok: true, say: 'Nothing is playing now. Last I put on ' + (last.kind === 'playlist' ? 'the ' + last.title + ' playlist' : last.title) + '.' }
  return { ok: true, say: "Nothing's playing." }
}
// "play X": Spotify when it is connected (spotify.mjs login) or asked for by name; otherwise YouTube Music, which can always start the song.
async function playMusic(m) {
  const s = settings(); const asked = m.where || ''
  if (!asked && m.kind !== 'playlist' && !/\bby\b|\bsong\b|\bmusic\b|\balbum\b/.test(m.query)) {
    const g = fit(await installedGames(), m.query); if (g.item && g.score >= 70) return launchGame(g.item)   // "play counter strike" starts the game
  }
  let where = asked === 'youtube music' ? 'youtube-music' : asked === 'youtube' ? 'youtube' : asked === 'spotify' ? 'spotify' : s.music
  if (where === 'auto') where = spotify.configured() ? 'spotify' : 'youtube-music'
  if (where === 'youtube-music' || where === 'youtube' || m.kind === 'playlist') return playYouTube(m.query, where !== 'youtube', m.kind)
  await startApps(); const app = where === 'spotify-app' || (where === 'spotify' && spotifyInstalled())
  const player = () => open(app ? 'spotify:' : 'https://open.spotify.com')
  if (spotify.configured()) {
    if (DRY()) { const tr = await spotify.search(m.query); return { ok: !!tr, say: tr ? 'Playing ' + tr.name + ' by ' + tr.artist + '.' : '', how: 'api-dry' } }
    const r = await spotify.play(m.query, player)
    if (r.ok) return { ok: true, say: 'Playing ' + r.track.name + ' by ' + r.track.artist + '.', how: 'api', device: r.device }
    if (r.why === 'not found') return { ok: true, say: "I couldn't find " + m.query + ' on Spotify.', how: 'api' }
    if (/403/.test(r.why || '') && !asked) return playYouTube(m.query, true)   // no Premium: Spotify can't be started remotely, YouTube Music can
  }
  if (!spotify.configured() && !asked) return playYouTube(m.query, true)
  // Spotify asked for but not connected: its search page, one click from playing
  await open(app ? 'spotify:search:' + m.query : 'https://open.spotify.com/search/' + encodeURIComponent(m.query))
  return { ok: true, say: "Here's " + m.query + " on Spotify. Say connect Spotify and I can start songs myself.", how: 'search' }
}

// ---------- reminders (kotone\reminders.json, survive restarts) ----------
const REM = () => join(KHOME(), 'reminders.json')
const loadRem = () => { try { const a = JSON.parse(readFileSync(REM(), 'utf8')); return Array.isArray(a) ? a : [] } catch { return [] } }
const saveRem = a => { try { const f = REM(); writeFileSync(f + '.tmp', JSON.stringify(a, null, 1)); renameSync(f + '.tmp', f) } catch {} }
const when = at => { const d = new Date(at); const mins = Math.round((at - Date.now()) / 60e3); if (mins < 60) return mins <= 1 ? 'in a minute' : 'in ' + mins + ' minutes'; return 'at ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }
let remTimer = null
// say(text) speaks one line through the one-voice queue (the hub's speak). The stage already holds lines during games.
export function startReminders(say, everyMs = 5000) {
  if (remTimer) clearInterval(remTimer)
  remTimer = setInterval(() => {
    const all = loadRem(); const now = Date.now(); const due = all.filter(r => r.at <= now); if (!due.length) return
    saveRem(all.filter(r => r.at > now))
    for (const r of due) { try { say(r.timer ? "Time's up." : 'Reminder: ' + r.what + '.') } catch {} }
  }, everyMs)
  return () => clearInterval(remTimer)
}

// ---------- confirm-first actions ----------
let pending = null
const SYS = {
  lock: ['rundll32.exe user32.dll,LockWorkStation', 'Locking.'],
  snip: ['Start-Process ms-screenclip:', ''],
  desktop: ["(New-Object -ComObject Shell.Application).MinimizeAll()", 'Done.'],
  shutdown: ['shutdown.exe /s /t 5', 'Shutting down.'],
  restart: ['shutdown.exe /r /t 5', 'Restarting.'],
  sleep: ['rundll32.exe powrprof.dll,SetSuspendState 0,1,0', 'Going to sleep.'],
  recycle: ['Clear-RecycleBin -Force', 'Emptied.'],
}
const ASK = { shutdown: 'Shut down the PC?', restart: 'Restart the PC?', sleep: 'Put the PC to sleep?', recycle: 'Empty the recycle bin? It cannot be undone.' }

// ---------- run ----------
export async function run(m) {
  try {
    const dry = DRY()
    switch (m.intent) {
      case 'stop': if (!dry) await post(STAGE() + '/hush'); pending = null; return { ok: true, say: '' }
      case 'confirm': { const p = pending; pending = null; if (!p) return { ok: false, say: '' }; return run({ ...p.m, risky: false }) }
      case 'unconfirm': pending = null; return { ok: true, say: 'Okay, I won\'t.' }
      case 'media': {
        const k = { play: '0xB3', pause: '0xB3', next: '0xB0', previous: '0xB1' }[m.action]
        if (!dry) await psRun('Key ' + k)   // play and pause share Windows' one play/pause media key
        return { ok: true, say: { play: 'Playing.', pause: 'Paused.', next: 'Next.', previous: 'Back one.' }[m.action] }
      }
      case 'move': {
        const ok = dry || await post(AVATAR() + '/motion?' + (m.move === 'stop' ? 'stop=1' : 'play=' + encodeURIComponent(m.clip || m.move)))
        const said = m.move === 'dance' && m.style ? 'A little ' + m.style + ', watch!' : { stop: 'Okay!', dance: 'Watch this!', wave: 'Hi!', bye: 'Bye bye!', greet: 'Thank you!' }[m.move]
        return ok ? { ok: true, say: said } : { ok: true, say: "I can't move right now." }
      }
      case 'volume': {
        if (m.action === 'mute') { if (!dry) await psRun('Key 0xAD'); return { ok: true, say: '' } }
        if (m.action === 'set') { if (!dry) await psRun('Key 0xAE 50; Key 0xAF ' + Math.round(m.level / 2)); return { ok: true, say: 'Volume ' + m.level + '.' } }
        if (!dry) await psRun('Key ' + (m.action === 'up' ? '0xAF' : '0xAE') + ' ' + m.steps)
        return { ok: true, say: m.action === 'up' ? 'Louder.' : 'Quieter.' }
      }
      case 'music': return await playMusic(m)
      case 'nowplaying': return await nowPlaying()
      case 'spotify-setup': {
        if (dry) return { ok: true, say: 'Opening Spotify setup.' }
        const url = await spotify.setup()
        if (!url) return { ok: true, say: "Spotify setup is already open." }
        await open(url); return { ok: true, say: "I opened a short Spotify setup page. It takes about a minute." }
      }
      case 'video': {
        const v = await lookup(m.query, 'video')
        if (!v) { await open('https://www.youtube.com/results?search_query=' + encodeURIComponent(m.query)); return { ok: true, say: "Here are " + m.query + ' videos.' } }
        await open('https://www.youtube.com/watch?v=' + v.id)
        return { ok: true, say: "Here's " + shortTitle(v.title) + '.', video: v.id }
      }
      case 'remind': {
        const all = loadRem(); all.push({ what: m.what, at: m.at, timer: !!m.timer, made: Date.now() }); if (!dry) saveRem(all)
        return { ok: true, say: m.timer ? 'Timer set, ' + when(m.at).replace(/^in /, '') + '.' : "I'll remind you " + when(m.at) + '.' }
      }
      case 'reminders': {
        if (m.clear) { if (!dry) saveRem([]); return { ok: true, say: 'Cleared your reminders.' } }
        const all = loadRem().sort((a, b) => a.at - b.at)
        if (!all.length) return { ok: true, say: 'No reminders set.' }
        return { ok: true, say: 'You have ' + all.slice(0, 3).map(r => (r.timer ? 'a timer' : r.what) + ' ' + when(r.at)).join(', ') + (all.length > 3 ? ', and ' + (all.length - 3) + ' more.' : '.') }
      }
      case 'time': return { ok: true, say: "It's " + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.' }
      case 'date': return { ok: true, say: "It's " + new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }) + '.' }
      case 'web': await open(m.url); return { ok: true, say: m.say }
      case 'system': {
        if (m.risky && settings().confirmRisky) { pending = { m, at: Date.now() }; return { ok: true, say: ASK[m.action], ask: true } }
        if (!dry) await psRun(SYS[m.action][0]); return { ok: true, say: SYS[m.action][1] }
      }
      case 'open': {
        const n = norm(m.name)
        if (SITES[n] && !(n === 'youtube' && false)) { await open(SITES[n]); return { ok: true, say: 'Opening ' + titleCase(m.name) + '.' } }
        { const [ga, ap] = await Promise.all([installedGames(), startApps()]); const g = fit(ga, m.name), p = fit(ap, m.name)
          if (g.item && g.score >= 40 && g.score >= p.score) return await launchGame(g.item) }   // installed games (Steam, Epic) by name
        const a = bestApp(await startApps(), m.name)
        if (!a) { if (n === 'spotify') { await open('https://open.spotify.com'); return { ok: true, say: 'Opening Spotify.' } } return { ok: false, say: '' } }
        if (!dry) {
          // already running with a window: bring it forward instead of a second copy
          const exe = a.id.match(/([^\\]+)\.exe$/i)
          if (exe) {
            const r = await psRun(`$p=Get-Process -Name ${psq(exe[1])} | ? MainWindowHandle -ne 0 | Select -First 1; if($p){ (New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null; 'up' }`)
            if (r === 'up') return { ok: true, say: titleCase(a.name) + '.' }
          }
          await psRun('Start-Process ' + psq('shell:AppsFolder\\' + a.id))
        }
        return { ok: true, say: 'Opening ' + a.name + '.', app: a.name }
      }
      case 'close': {
        const want = norm(ALIAS[norm(m.name)] || m.name).replace(/ /g, '')
        const guard = /^(?:cs2|counterstrike2|steam|lghub|logitechghub|discord|explorer|fileexplorer|claude|edge|msedge|microsoftedge|browser)$/  // never closed by voice
        if (guard.test(want)) return { ok: true, say: "I'll leave that one open." }
        const out = dry ? 'dry' : await psRun(`$w=${psq(want)}; $p=Get-Process | ? { $_.MainWindowHandle -ne 0 -and $_.ProcessName -notmatch '^(msedge|msedgewebview2|claude|cs2|steam|steamwebhelper|lghub|discord|explorer|electron|KotoneStage|AnimaShowcase|WindowsTerminal|powershell|pwsh|cmd)$' -and (($_.ProcessName -replace '[^a-zA-Z0-9]','').ToLower() -like "*$w*" -or ($_.MainWindowTitle -replace '[^a-zA-Z0-9]','').ToLower() -like "*$w*") }; $n=0; foreach($x in $p){ if($x.CloseMainWindow()){ $n++ } }; $n`)
        if (out === '0' || out == null) return { ok: false, say: '' }
        return { ok: true, say: 'Closed.' }
      }
    }
  } catch (e) { return { ok: false, say: '', error: String(e && e.message || e) } }
  return { ok: false, say: '' }
}

// One call for the hub: null = not a command (send to the AI), else { ok, say, intent }.
// A matched command that could not be done (unknown app, nothing to close) also returns null, so the AI can try.
export async function handle(text) {
  if (!settings().enabled) return null
  const m = match(text); if (!m) return null
  const t0 = Date.now(); const r = await run(m)
  if (!r.ok && (m.intent === 'open' || m.intent === 'close')) return null
  return { ...r, intent: m.intent, ms: Date.now() - t0 }
}

// ---------- CLI ----------
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, ...rest] = process.argv.slice(2); const text = rest.join(' ')
  const out = o => { console.log(JSON.stringify(o)); if (ps) ps.kill(); process.exit(0) }
  if (cmd === 'match') out(match(text))
  else if (cmd === 'dry') { process.env.ANIMA_CMD_DRY = '1'; handle(text).then(out) }
  else if (cmd === 'run') handle(text).then(out)
  else if (cmd === 'apps') startApps().then(a => out(a.length))
  else if (cmd === 'reminders') out(loadRem())
  else if (cmd === 'track') spotify.search(text).then(out)
  else if (cmd === 'video') findVideo(text).then(out)
  else if (cmd === 'playlist') findPlaylist(text).then(out)
  else if (cmd === 'games') installedGames().then(g => out(g.map(x => x.kind + ': ' + x.name)))
  else { console.log('node commands.mjs match|dry|run|apps|reminders|track "<text>"'); process.exit(1) }
}
