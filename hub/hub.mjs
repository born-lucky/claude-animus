// Kotone hub: one ongoing conversation with Kotone (a local Claude Code session on the user's own login),
// shown in a small chat panel at http://127.0.0.1:8770. From it the user can read and message their other chats.
import './home.mjs'   // must stay first: sets KOTONE_HOME before the other modules load
import http from 'node:http'
import { spawn, execSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync, existsSync, statSync, openSync, readSync, fstatSync, closeSync, watchFile, renameSync } from 'node:fs'
import { listChats, readChat, sendTo, brief, watchStates } from './chats.mjs'
import { createNotifier } from './notify.mjs'
import * as studio from './studio.mjs'
import * as cmds from './commands.mjs'
import { createRescue, looksLikeCommand } from './rescue.mjs'   // RESCUE-1   // INSTANT-1 instant command lane
const HOME = process.env.USERPROFILE, KHOME = process.env.KOTONE_HOME, DIR = import.meta.dirname, PORT = +process.env.KOTONE_HUB_PORT || 8770
const BRIDGE = process.env.KOTONE_BRIDGE_URL || 'http://127.0.0.1:8765', STAGE = process.env.KOTONE_STAGE_URL || 'http://127.0.0.1:8768', LISTEN = process.env.KOTONE_LISTEN_URL || 'http://127.0.0.1:8769'
const FAKE = process.env.KOTONE_HUB_FAKE === '1'   // sandbox seam: canned replies, never spawns claude
const log = (...a) => { try { appendFileSync(DIR + '/hub.log', new Date().toLocaleTimeString() + ' ' + a.join(' ') + '\n') } catch {} }
process.on('uncaughtException', e => log('uncaught', (e && e.stack) || e))
process.on('unhandledRejection', e => log('unhandled', (e && e.stack) || e))
const STATE = DIR + '/state.json', HIST = DIR + '/history.jsonl', ORIGINS = existsSync(KHOME + '/logs/origins.log') || !existsSync(KHOME + '/origins.log') ? KHOME + '/logs/origins.log' : KHOME + '/origins.log'
let state = { sid: '', speak: true, model: 'sonnet' }
// Her name (settings.json assistant.name, default Anima). Read fresh each time: the user can change it in Options.
export function assistantName() {
  try { const n = JSON.parse(readFileSync(KHOME + '/settings.json', 'utf8').replace(/^\uFEFF/, '')).assistant.name; if (typeof n === 'string' && /^[A-Za-z]{3,16}$/.test(n.trim())) return n.trim() } catch {}
  return 'Anima'
}
const OWN_NAMES = ['Kotone', 'Anima']   // every name her own lines were ever logged under
try { state = { ...state, ...JSON.parse(readFileSync(STATE, 'utf8')) } } catch {}
const save = () => { try { writeFileSync(STATE, JSON.stringify(state, null, 1)) } catch (e) { log('save err', e.message) } }

// TOOLS-1: the MCP config for her PC tools, written next to this file with this machine's node and paths.
function pcToolsConfig() {
  const f = DIR + '/pc-tools.json'
  const j = { mcpServers: { 'anima-pc': { command: process.execPath, args: [DIR + '/pc-tools.mjs'] } } }
  try { writeFileSync(f, JSON.stringify(j, null, 1)) } catch (e) { log('pc-tools.json', e.message) }
  return f
}

export function claudeExe() {
  try {
    const cmd = execSync('where claude.cmd', { encoding: 'utf8' }).split(/\r?\n/)[0].trim()
    const exe = cmd.replace(/claude\.cmd$/i, 'node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe')
    if (existsSync(exe)) return exe
  } catch {}
  return 'claude'
}
const EXE = FAKE ? 'fake' : claudeExe()

// Bytes [from, to) of a file as text. With from > 0 the first (cut) line is dropped.
function slice(p, from, to) {
  const fd = openSync(p, 'r')
  try {
    const size = fstatSync(fd).size; to = Math.min(to == null ? size : to, size); from = Math.max(0, Math.min(from, to))
    const b = Buffer.alloc(to - from); readSync(fd, b, 0, b.length, from)
    const t = b.toString('utf8'); return from > 0 ? t.slice(t.indexOf('\n') + 1) : t
  } finally { closeSync(fd) }
}
// Whole file while it is small, only the last megabyte once it has grown.
const TAIL = 1_000_000
const tailText = p => { const size = statSync(p).size; return slice(p, size > TAIL ? size - TAIL : 0, size) }

// ---- events to the panel (server-sent events) ----
const clients = new Set()
const emit = ev => { const s = 'data: ' + JSON.stringify(ev) + '\n\n'; for (const r of clients) { try { r.write(s) } catch { clients.delete(r) } } }
const remember = m => { try { appendFileSync(HIST, JSON.stringify({ ...m, at: Date.now() }) + '\n') } catch {} }
function history(n = 80) {
  const out = []
  try { for (const l of tailText(HIST).split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)) } catch {} } } catch {}
  return out.slice(-n)
}

// ---- what other chats said out loud since Kotone last looked (origins.log) ----
// Position is a byte offset; it resets if the log is ever trimmed. Lines the pop-up policy held back ("shown":false) were not said aloud.
let heardPos = 0
try { heardPos = statSync(ORIGINS).size } catch {}
function heardSince() {
  try {
    const size = statSync(ORIGINS).size, out = []
    if (size < heardPos) heardPos = 0
    if (size === heardPos) return ''
    // Start one byte early (on the previous line break) so the first new line is kept whole.
    const from = Math.max(heardPos, size - 200_000), raw = slice(ORIGINS, from > heardPos ? from : Math.max(0, from - 1), size)
    heardPos = size
    for (const line of raw.split('\n')) {
      const m = line.match(/^(\S+ [AP]M) (\{.*?\}) :: (.*)$/); if (!m) continue
      let o = {}; try { o = JSON.parse(m[2]) } catch {}
      if (OWN_NAMES.includes(o.name) || o.name === assistantName() || o.link === 'kotone-hub' || o.shown === false) continue
      const l = `[heard] ${m[1]} ${o.name || o.folder || 'a chat'}: ${m[3].slice(0, 90)}`
      if (out[out.length - 1] !== l) out.push(l)
    }
    return out.slice(-5).join('\n')
  } catch { return '' }
}

// ---- small http helpers for the bridge and the stage ----
const get = (url, ms) => new Promise(res => {
  const r = http.get(url, { timeout: ms }, x => { let b = ''; x.on('data', d => b += d); x.on('end', () => res(x.statusCode === 200 ? b : null)) })
  r.on('timeout', () => r.destroy()); r.on('error', () => res(null))
})
const post = (url, o, ms = 3000) => new Promise(res => {
  const r = http.request(url, { method: 'POST', timeout: ms, headers: { 'Content-Type': 'application/json' } }, x => { x.resume(); x.on('end', () => res(x.statusCode)) })
  r.on('timeout', () => r.destroy()); r.on('error', e => res('error ' + e.message)); r.end(JSON.stringify(o))
})
// Thinking chip above Kotone's head: only while she is up on the stage. "off" goes out only if "on" did.
let thinkSent = false
function think(on) {
  if (!on) { if (thinkSent) { thinkSent = false; post(BRIDGE + '/think', { on: false }).then(c => log('think off', c)) } return }
  get(STAGE + '/state', 400).then(s => {
    if (s == null || s.trim() === 'hidden' || !busy || thinkSent) return
    thinkSent = true; post(BRIDGE + '/think', { on: true }).then(c => log('think on', c))
  })
}

// ---- the Kotone agent: one long-lived claude process, resumed if it ever stops ----
let agent = null, busy = false, partial = '', queue = [], startedAt = 0, restartWhenIdle = false, agentName = ''
// persona.md is written for the default name; another name replaces it where she is told who she is.
const persona = name => { const t = readFileSync(DIR + '/persona.md', 'utf8'); return name === 'Anima' ? t : t.replace(/^You are Anima\b/, 'You are ' + name) }
let fakeT = null, fakeI = null
function setBusy(b) { busy = b; emit({ type: 'busy', busy: b }); think(b) }
const next = () => { if (!busy && queue.length) ask(queue.shift()) }
// The process behind the current answer went away: clear "busy", say so once, carry on with anything queued.
function lost(why) {
  if (!busy) return
  log('lost answer', why); partial = ''
  emit({ type: 'error', text: 'Lost my train of thought, try again?' }); setBusy(false)
  setTimeout(next, 400)
}
function startAgent() {
  agentName = assistantName()
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--model', ({ sonnet: 'claude-sonnet-5-6' })[state.model] || state.model,   // TOOLS-1
    '--system-prompt', persona(agentName),
    '--tools', 'Bash', 'PowerShell', 'Read', '--strict-mcp-config', '--mcp-config', pcToolsConfig(),   // TOOLS-1
    '--setting-sources', 'project', '--disable-slash-commands',
    '--allowedTools', 'mcp__anima-pc',   // TOOLS-1
    'Bash(node chats.mjs *)', 'Bash(echo *)', 'Bash(cat *)', 'PowerShell(node chats.mjs *)', 'PowerShell(Get-Content *)', 'Bash(node cursor.mjs *)', 'PowerShell(node cursor.mjs *)', 'Read(./cursor-shot.png)', 'Bash(node studio.mjs *)', 'PowerShell(node studio.mjs *)',
    '--permission-mode', 'dontAsk', '-n', agentName]
  if (state.sid) args.push('--resume', state.sid)
  log('agent start', state.sid || '(new)')
  const a = spawn(EXE, args, { cwd: DIR, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, KOTONE_HUB: '1' } })
  agent = a; startedAt = Date.now(); restartWhenIdle = false
  let buf = ''
  a.stdout.on('data', d => {
    if (agent !== a) return
    buf += d; let i
    while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) { try { onLine(l) } catch (e) { log('line err', e.message) } } }
    if (buf.length > 8e6) buf = ''
  })
  a.stderr.on('data', d => log('agent err', String(d).slice(0, 300)))
  a.stdin.on('error', e => log('agent stdin', e.message))
  // Only the current process may change state: one killed for "new chat" or a model change exits later and must not touch its successor.
  const gone = (code, why) => {
    if (agent !== a) return
    log('agent exit', code, why || ''); agent = null
    // A resume that fails (old session gone) starts fresh next time.
    if (code && state.sid && Date.now() - startedAt < 8000) { state.sid = ''; save() }
    lost('agent exit ' + code)
  }
  a.on('error', e => gone(-1, e.message))
  a.on('exit', code => gone(code))
}
function stopAgent() { const a = agent; agent = null; if (a) { try { a.kill() } catch {} } }
function onLine(l) {
  let j; try { j = JSON.parse(l) } catch { return }
  if (j.type === 'system' && j.subtype === 'init' && j.session_id && j.session_id !== state.sid) { state.sid = j.session_id; save() }
  if (j.type === 'stream_event') {
    const e = j.event || {}
    if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') { partial += e.delta.text; emit({ type: 'delta', text: e.delta.text }) }
    if (e.type === 'content_block_start' && e.content_block && e.content_block.type === 'tool_use') emit({ type: 'tool', name: e.content_block.name })
    if (e.type === 'message_start' && partial) { partial += '\n\n'; emit({ type: 'delta', text: '\n\n' }) }
  }
  if (j.type === 'assistant') for (const b of (j.message && j.message.content) || []) if (b.type === 'tool_use') {
    const cmd = String((b.input && (b.input.command || '')) || '')
    const m = cmd.match(/chats\.mjs (brief|list|read|send)\s*(?:"([^"]+)")?/)
    if (m) emit({ type: 'tool', name: m[1] === 'brief' ? 'list' : m[1], target: m[2] || '' })
  }
  if (j.type === 'result') {
    const text = String(j.result || partial || '').trim(); partial = ''
    remember({ role: 'kotone', text }); emit({ type: 'done', text }); setBusy(false)
    log('turn', (j.total_cost_usd || 0).toFixed(4), j.duration_ms + 'ms')
    if (state.speak && text) speak(text)
    if (restartWhenIdle && !queue.length) stopAgent()   // a model change asked for while she was answering
    next()
  }
}
// Sandbox seam (KOTONE_HUB_FAKE=1): no claude process, no tokens. A canned two-sentence reply through the same event stream.
function fakeAsk(text, held) {
  partial = ''; if (!held) setBusy(true)
  const reply = 'Sandbox ' + assistantName() + ' heard: ' + String(text).replace(/\s+/g, ' ').slice(0, 60) + '. This is a canned reply, no model was used.'
  fakeT = setTimeout(() => {
    const parts = reply.match(/\S+\s*/g) || []; let i = 0
    fakeI = setInterval(() => {
      if (i < parts.length) { emit({ type: 'delta', text: parts[i++] }); return }
      clearInterval(fakeI); fakeI = null
      remember({ role: 'kotone', text: reply }); emit({ type: 'done', text: reply }); setBusy(false)
      if (state.speak) speak(reply)
      next()
    }, 40)
  }, 600)
}
const fakeStop = () => { clearTimeout(fakeT); clearInterval(fakeI); fakeT = fakeI = null }
// ---- Anima Studio: words about workers or projects are answered by the Studio's own router (no model, no tokens) ----
// A sandbox hub (KOTONE_HUB_FAKE=1) never reaches the real Studio or its real folder: there the link is on only with the test seams set.
const STUDIO_ASK = !FAKE || !!process.env.ANIMA_STUDIO_URL, STUDIO_CFG = !FAKE || !!process.env.ANIMA_STUDIO_DIR
let turn = 0   // "new chat" bumps it: a Studio answer for an older turn is dropped
// A finished answer of hers that did not come from the agent, through the same path as one that did.
function reply(text) {
  remember({ role: 'kotone', text }); emit({ type: 'delta', text }); emit({ type: 'done', text }); setBusy(false)
  if (state.speak && text) speak(text)
  next()
}
function ask(text) {
  if (busy) { queue.push(text); return }   // one answer at a time, in the order asked
  if (!STUDIO_ASK || !studio.wants(text)) return toAgent(text)   // local word check only; the Studio is not asked
  partial = ''; setBusy(true); const mine = turn, live = () => mine === turn && busy
  studio.voice(text).then(async r => {
    if (!live()) return
    if (!r || r.action === 'unknown') return toAgent(text, true)   // not for the Studio, or it is away: normal handling, nothing said about it
    let say = r.say
    if (r.action === 'open') {
      const o = STUDIO_CFG ? await studio.open() : { ok: false, why: 'sandbox' }; log('studio open', o.ok ? 'ok' : o.why); if (!live()) return
      if (!o.ok) say = o.why === 'game' ? "I'll open it after your game." : "Couldn't open the studio."
    }
    log('studio', r.action); reply(say || 'Done.')
  }).catch(e => { log('studio err', e && e.message); if (live()) toAgent(text, true) })
}
// Shared display name: the hub's assistant.name wins. Written into the Studio's config.json at start and after a rename.
let studioName = ''
function syncStudioName() {
  const n = assistantName(); if (!STUDIO_CFG || n === studioName) return
  const r = studio.syncName(n); if (r.ok || r.why === 'absent') studioName = n
  if (r.changed) log('studio name', n); else if (!r.ok && r.why !== 'absent') log('studio name err', r.why)
}
// held = "busy" is already on (the Studio was asked first).
function toAgent(text, held) {
  if (FAKE) return fakeAsk(text, held)
  try {
    if (agent && agentName !== assistantName()) stopAgent()   // renamed in Options: the next answer starts with the new name
    if (!agent) startAgent()
    partial = ''; if (!held) setBusy(true)
    const heard = heardSince()
    const rule = state.messaging === 'ask' ? '[setting: ask the user and wait for a yes before sending anything to another chat]\n' : ''
    const music = (() => { try { return cmds.musicNote() } catch { return '' } })()   // MUSICCTX-1
    const content = rule + music + (heard ? heard + '\n\n' : '') + text
    agent.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n')
  } catch (e) { log('ask err', e.message); busy = true; stopAgent(); lost('ask failed') }
}
// INSTANT-1 instant commands: a hit is done here, without the agent. null = not a command, the agent answers as before.
// Only this PC's own programs (no Origin header) and local pages may run commands, never a website open in a browser.
const ownPage = req => { const o = req.headers.origin; return !o || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(o) }
const rescue = FAKE ? null : createRescue({ exe: EXE, log })   // RESCUE-1
async function instant(t) {
  let r = null; try { r = await cmds.handle(t) } catch (e) { log('cmd err', e && e.message) }
  if (!r && rescue && looksLikeCommand(t)) { try { const c = await rescue.ask(t); if (c) { log('rescue', JSON.stringify(t).slice(0, 80), '->', c); r = await cmds.handle(c) } } catch (e) { log('rescue err', e && e.message) } }   // RESCUE-1
  if (!r) return null
  log('cmd', r.intent, (r.ms || 0) + 'ms', r.how || '')
  const text = r.say || ''
  if (text) remember({ role: 'kotone', text, via: 'cmd' })
  emit({ type: 'cmd', intent: r.intent, text })
  if (text && state.speak) speak(text)
  return r
}
function speak(text) {
  const body = JSON.stringify({ text, source: { entry: 'cloud-chat', cwd: 'cloud:' + assistantName() + '|kotone-hub' } })
  const r = http.request(BRIDGE + '/say', { method: 'POST', headers: { 'Content-Type': 'application/json' } }, res => res.resume())
  r.on('error', e => log('speak err', e.message)); r.end(body)
}
// ---- updates by herself: a chat that starts to need you, a chat that finishes (notify.mjs; no model, no tokens) ----
// Every 20 s the chat states are compared with the last look (hub/notify-state.json, so a restart repeats nothing; the first start only
// notes where things stand). "Needs you" goes out with force (always pops up) and that chat as its source, so the SENT FROM tab names it and
// the reply button answers it. "Is done" goes out without force: the pop-up policy keeps it quiet when that chat is on screen.
// In a game everything waits and one line follows afterwards. Settings: updates.needsYou, updates.finished (both on by default).
const NOTIFY = DIR + '/notify-state.json'
const postJson = (url, o, ms = 6000) => new Promise(res => {
  const r = http.request(url, { method: 'POST', timeout: ms, headers: { 'Content-Type': 'application/json' } }, x => { let b = ''; x.on('data', d => b += d); x.on('end', () => { let j = null; try { j = JSON.parse(b) } catch {} res({ code: x.statusCode, body: j }) }) })
  r.on('timeout', () => r.destroy()); r.on('error', e => res({ code: 0, error: e.message })); r.end(JSON.stringify(o))
})
// ---- BRINGUP-1: a chat that starts to need you is also brought up: its window (terminal, or the Claude app opened by its claude://
// link, else the Animus window) goes to the main monitor, in front, topmost for a while (bringup.ps1 -Chat/-Link/-Cli does the window
// work and keeps the game rule). Here: settings bringup.enabled / bringup.cloud, the kotone\bringup.off file, and at most once per chat
// every 3 min. Nothing is spoken here (notify already said the line).
const readSettings = () => { try { return JSON.parse(readFileSync(KHOME + '/settings.json', 'utf8').replace(/^\uFEFF/, '')) } catch { return null } }
const BRING_EVERY = 180e3, bringAt = new Map()
function bringChat(c) {
  const b = (readSettings() || {}).bringup || {}
  const who = c.hub ? 'hub (' + c.count + ' chats)' : String(c.title || c.id)
  if (b.enabled === false || b.cloud === false || existsSync(KHOME + '/bringup.off')) { log('bring off:', who); return false }
  const key = c.hub ? '@hub' : String(c.id), t = Date.now()
  if (t - (bringAt.get(key) || 0) < BRING_EVERY) { log('bring skipped (under 3 min):', who); return false }
  bringAt.set(key, t); for (const [k, v] of bringAt) if (t - v > BRING_EVERY) bringAt.delete(k)
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', (existsSync(KHOME + '/scripts/bringup.ps1') ? KHOME + '\\scripts\\bringup.ps1' : KHOME + '\\bringup.ps1'), '-Chat', c.hub ? 'Chats' : (String(c.title || 'chat').replace(/["`$\r\n]/g, ' ').slice(0, 80).trim() || 'chat')]
  if (!c.hub && /^session_[A-Za-z0-9_-]+$/.test(String(c.cloud || ''))) args.push('-Link', 'claude://claude.ai/code/' + c.cloud)
  if (!c.hub && /^[0-9a-f-]{36}$/i.test(String(c.cli || ''))) args.push('-Cli', c.cli)
  if (FAKE || process.env.KOTONE_BRING_DRY === '1') { log('bring (dry):', args.slice(7).join(' ')); return true }
  try { const p = spawn('powershell.exe', args, { detached: true, windowsHide: true, stdio: 'ignore' }); p.on('error', e => log('bring err', e.message)); p.unref(); log('bring:', args.slice(7).join(' ')) } catch (e) { log('bring err', e && e.message) }
  return true
}
// The bridge (settings.mjs) rewrites settings.json on every Options save; a bridge started before BRINGUP-1 drops the "bringup" block.
// Keep the last block seen and put it back if a save dropped it.
let bringupLast = (readSettings() || {}).bringup || null
function keepBringup() {
  const s = readSettings(); if (!s) return
  if (s.bringup && typeof s.bringup === 'object') { bringupLast = s.bringup; return }
  if (!bringupLast) return
  try { s.bringup = bringupLast; const f = KHOME + '/settings.json', tmp = f + '.hub.tmp'; writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n'); renameSync(tmp, f); log('bringup block restored in settings.json') } catch (e) { log('bringup restore err', e && e.message) }
}
function setBringup(patch) {
  const s = readSettings(); if (!s) throw fail(500, 'settings.json unreadable')
  s.bringup = { enabled: true, monitor: 'primary', topmost: true, topmostSecs: 20, maximize: true, cloud: true, point: true, ...(s.bringup || {}), ...patch }
  const f = KHOME + '/settings.json', tmp = f + '.hub.tmp'; writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n'); renameSync(tmp, f); bringupLast = s.bringup
  return s.bringup
}
const prefsOut = () => { const b = (readSettings() || {}).bringup || {}; return { speak: state.speak, model: state.model, messaging: state.messaging || 'all', bringup: b.enabled !== false, bringupMonitor: String(b.monitor || 'primary'), bringupOffFile: existsSync(KHOME + '/bringup.off') } }
const notifier = createNotifier({
  bring: bringChat,
  states: watchStates, now: Date.now, log, name: assistantName,
  // Her own chat and the hub itself never count.
  own: c => OWN_NAMES.includes(c.title) || c.title === assistantName() || c.id === 'kotone-hub' || /[\\/]kotone[\\/]hub[\\/]?$/i.test(String(c.cwd || '')),
  settings: () => { try { return JSON.parse(readFileSync(KHOME + '/settings.json', 'utf8').replace(/^\uFEFF/, '')).updates || {} } catch { return {} } },
  game: async () => { const g = await get(STAGE + '/game', 400); return g != null && g.trim() === '1' },
  say: async b => { const r = await postJson(BRIDGE + '/say', b); const sent = r.code === 200 && r.body && r.body.queued !== false; if (sent) { const t = String((b && b.text) || '').trim(); if (t) { remember({ role: 'kotone', text: t, via: 'update' }); emit({ type: 'cmd', intent: 'update', text: t }) } }   /* WITH-1: in her chat too */
    return sent ? { ok: true, shown: r.body.shown, why: r.body.why } : { ok: false } },
  load: () => { try { return JSON.parse(readFileSync(NOTIFY, 'utf8')) } catch { return null } },
  store: o => { const tmp = NOTIFY + '.tmp'; writeFileSync(tmp, JSON.stringify(o)); try { renameSync(tmp, NOTIFY) } catch { writeFileSync(NOTIFY, JSON.stringify(o)) } },
})
const NOTIFY_MS = Math.max(1000, +process.env.KOTONE_NOTIFY_MS || 20000)   // test seam: a sandbox may look more often
function startNotifier() {
  const look = () => { try { const r = notifier.tick(); if (r && r.baseline) log('notify baseline', Object.keys(notifier.state().chats).length, 'chats') } catch (e) { log('notify tick err', e && e.message) } }
  setTimeout(look, Math.min(5000, NOTIFY_MS)); setInterval(look, NOTIFY_MS)
  setInterval(() => { notifier.pump().catch(e => log('notify pump err', e && e.message)) }, Math.min(2000, NOTIFY_MS))
}
const listen = path => new Promise(res => {
  http.get(LISTEN + path, { timeout: 70000 }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { res(JSON.parse(b)) } catch { res({ text: '', reason: b || 'error' }) } }) })
    .on('error', e => res({ text: '', reason: 'mic offline' }))
})

// ---- http ----
const json = (res, code, o) => { try { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)) } catch {} }
const fail = (status, message) => Object.assign(new Error(message), { status })
// Request body as a JSON object. Over 1 MB -> 413 (the rest is read and thrown away), not JSON -> 400.
const MAXBODY = 1_000_000
const body = req => new Promise((ok, bad) => {
  const chunks = []; let n = 0
  req.on('data', c => { n += c.length; if (n > MAXBODY) { chunks.length = 0; if (n > 64e6) req.destroy() } else chunks.push(c) })
  req.on('error', () => bad(fail(400, 'request aborted')))
  req.on('end', () => {
    if (n > MAXBODY) return bad(fail(413, 'body too large'))
    const s = Buffer.concat(chunks).toString('utf8').trim(); if (!s) return ok({})
    let j; try { j = JSON.parse(s) } catch { return bad(fail(400, 'body is not JSON')) }
    if (!j || typeof j !== 'object' || Array.isArray(j)) return bad(fail(400, 'body must be a JSON object'))
    ok(j)
  })
})
// Static files. UI files are never cached, so an edit shows on the next load.
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', ico: 'image/x-icon', md: 'text/markdown; charset=utf-8', wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg' }
function file(res, path, cache = 'no-store, must-revalidate') {
  let data; try { data = readFileSync(path) } catch { return false }
  res.writeHead(200, { 'Content-Type': TYPES[path.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Cache-Control': cache }); res.end(data); return true
}
// Build id: newest change time of the UI files. The page reloads itself when it changes.
const BUILD_FILES = ['hub.html', 'hub.js', 'options.js', 'options.css', 'hub.mjs']
const build = () => { let m = 0; for (const f of BUILD_FILES) { try { m = Math.max(m, statSync(DIR + '/' + f).mtimeMs) } catch {} } return String(Math.round(m)) }
const ICON = '<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" sizes="256x256" href="/anima.png">'
function page() {
  let h = String(readFileSync(DIR + '/hub.html'))
  h = h.replace('<script src="/hub.js">', '<script>window.KOTONE=' + JSON.stringify({ bridge: BRIDGE, stage: STAGE, listen: LISTEN, hub: 'http://127.0.0.1:' + PORT, build: build(), name: assistantName() }) + '</script><script src="/hub.js">')
  if (!/<link[^>]+rel=["']?(shortcut )?icon/i.test(h)) h = /<\/head>/i.test(h) ? h.replace(/<\/head>/i, ICON + '</head>') : ICON + h
  return h
}
const VIEWS = ['chat', 'options', 'chats', 'talk']
const server = http.createServer(async (req, res) => {
  let p = '?'
  try {
    const u = new URL(req.url, 'http://x'); p = u.pathname
    if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': TYPES.html, 'Cache-Control': 'no-store, must-revalidate' }); return res.end(page()) }
    if (p === '/hub.js' || p === '/options.js' || p === '/options.css') { if (file(res, DIR + p)) return }
    if (p === '/favicon.ico') { if (file(res, DIR + '/anima.ico', 'no-cache')) return }
    if (p === '/anima.png' || p === '/kotone.png') { if (file(res, DIR + p, 'no-cache') || file(res, DIR + '/anima.png', 'no-cache')) return }
    if (p === '/sounds/CREDITS.md') { if (file(res, KHOME + p, 'no-cache')) return }
    if (/^\/sounds\/[\w-]+\.(wav|ogg|mp3)$/.test(p)) { if (file(res, KHOME + p, 'max-age=60')) return }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
      res.write('data: ' + JSON.stringify({ type: 'busy', busy }) + '\n\n')
      clients.add(res); req.on('close', () => clients.delete(res)); return
    }
    if (p === '/api/ping') return json(res, 200, { ok: true, build: build() })
    if (p === '/api/state') return json(res, 200, { busy, speak: state.speak, model: state.model, queued: queue.length })
    if (p === '/api/history') return json(res, 200, history(+u.searchParams.get('n') || 80))
    if (p === '/api/chats') return json(res, 200, listChats(+u.searchParams.get('n') || 30))
    if (p === '/api/brief') return json(res, 200, brief())   // needs-you / active / recent, each { id, title, ago, status, needs, doing, preview, canSend }, plus counts
    if (p === '/api/updates') return json(res, 200, { watching: Object.keys(notifier.state().chats).length, waiting: notifier.pending().map(x => ({ kind: x.kind, title: x.title })) })   // what the watcher still has to say
    if (p === '/api/chat') return json(res, 200, readChat(u.searchParams.get('id'), +u.searchParams.get('n') || 20))
    if (req.method === 'POST' && p === '/api/say') {
      const b = await body(req); const t = String(b.text || '').trim(); if (!t) return json(res, 400, { ok: false, error: 'no text' })
      const via = String(b.via || 'type').slice(0, 20)
      remember({ role: 'me', text: t, via }); emit({ type: 'user', text: t, via })
      const q = b.by || !ownPage(req) ? null : await instant(t)   // INSTANT-1
      if (q) return json(res, 200, { ok: true, instant: true, intent: q.intent, say: q.say || '', ms: q.ms })
      const queued = busy; ask(t); return json(res, 200, { ok: true, queued })
    }
    if (p === '/api/commands/test') { return json(res, 200, { match: cmds.match(u.searchParams.get('text') || '') }) }   // INSTANT-1
    if (req.method === 'POST' && p === '/api/send') {   // straight to another chat, no AI in between
      const b = await body(req); const text = String(b.text || '').trim(); if (!text) return json(res, 400, { ok: false, error: 'no text' })
      const r = await sendTo(String(b.id || ''), text)
      remember({ role: 'sent', text, chat: r.chat || b.id, ok: r.ok }); emit({ type: 'sent', ...r, text })
      return json(res, 200, r)
    }
    // Ask the open window to show a view (open-hub.ps1 -Options). Page event: { type:'ui', view }.
    if (req.method === 'POST' && p === '/api/ui') {
      const b = await body(req); if (!VIEWS.includes(b.view)) return json(res, 400, { ok: false, error: 'unknown view' })
      emit({ type: 'ui', view: b.view }); return json(res, 200, { ok: true, windows: clients.size })
    }
    if (p === '/api/prefs' && req.method === 'GET') return json(res, 200, prefsOut())
    if (p === '/api/prefs' && req.method === 'POST') {
      const b = await body(req)
      if (typeof b.speak === 'boolean') state.speak = b.speak
      if (['all', 'ask'].includes(b.messaging)) state.messaging = b.messaging
      if (['haiku', 'sonnet', 'opus'].includes(b.model) && b.model !== state.model) { state.model = b.model; if (agent) { if (busy) restartWhenIdle = true; else stopAgent() } }
      const bp = {}; if (typeof b.bringup === 'boolean') bp.enabled = b.bringup; if (/^(primary|left|right|DISPLAY\d{1,2})$/i.test(String(b.bringupMonitor || ''))) bp.monitor = b.bringupMonitor
      if (Object.keys(bp).length) setBringup(bp)
      save(); return json(res, 200, prefsOut())
    }
    if (req.method === 'POST' && p === '/api/speak') { const b = await body(req); state.speak = !!b.on; save(); return json(res, 200, { speak: state.speak }) }
    if (req.method === 'POST' && p === '/api/new') {
      turn++; stopAgent(); fakeStop(); queue = []; partial = ''; if (busy) setBusy(false)
      state.sid = ''; save(); remember({ role: 'divider' }); emit({ type: 'divider' }); return json(res, 200, { ok: true })
    }
    if (p === '/api/mic') return json(res, 200, await listen('/talk?wait=7&max=45'))
    if (p === '/api/mic/partial') {
      const t = await get(LISTEN + '/talk/partial' + u.search, 1000)
      let j = null; try { j = t == null ? null : JSON.parse(t) } catch {}
      return j && typeof j === 'object' ? json(res, 200, j) : json(res, 502, { ok: false, error: 'mic offline' })
    }
    if (p === '/api/mic/stop') return json(res, 200, await listen('/talk/stop').then(() => ({ ok: true })))
    if (p === '/api/mic/cancel') return json(res, 200, await listen('/cancel').then(() => ({ ok: true })))
    // Sandbox only: the answering process "dies" in the middle of an answer.
    if (FAKE && req.method === 'POST' && p === '/api/test/die') { const was = busy; fakeStop(); lost('test hook'); return json(res, 200, { ok: true, wasBusy: was }) }
  } catch (e) {
    if (e && e.status) return json(res, e.status, { ok: false, error: e.message })
    log('http err', p, e && e.message); return json(res, 500, { ok: false, error: String(e && e.message) })
  }
  res.statusCode = 404; res.end()
})
// A second copy must never linger: if the port is taken, leave.
server.on('error', e => { log('server err', e.message); if (e.code === 'EADDRINUSE') process.exit(1) })
server.listen(PORT, '127.0.0.1', () => {
  log('hub on', PORT, 'claude', EXE)
  syncStudioName(); watchFile(KHOME + '/settings.json', { interval: 2000 }, () => { syncStudioName(); keepBringup() })
  startNotifier()
  cmds.startReminders(t => { remember({ role: 'kotone', text: t, via: 'reminder' }); emit({ type: 'cmd', intent: 'reminder', text: t }); speak(t) }); cmds.startApps().catch(() => {}); if (rescue) setTimeout(() => rescue.warm(), 3000)   // INSTANT-1
})
