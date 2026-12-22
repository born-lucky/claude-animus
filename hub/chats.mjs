// Kotone hub: the user's other Claude chats. Used by hub.mjs and by the assistant's own Bash tool.
//   node chats.mjs brief               compact "what's going on" digest: needs-you first, then active, then a count
//   node chats.mjs list [n]            recent chats (title, age, status, what it is doing, what it needs, last line it said, id)
//   node chats.mjs read <id|title> [n] last n messages of that chat
//   node chats.mjs send <id|title>     send stdin text into that chat (background, no window)
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync, appendFileSync, openSync, readSync, fstatSync, closeSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const HOME = process.env.USERPROFILE, APP = process.env.APPDATA
const KHOME = process.env.KOTONE_HOME || HOME + '/kotone'
const ORIG = () => existsSync(KHOME + '/logs/origins.log') ? KHOME + '/logs/origins.log' : KHOME + '/origins.log'
// Sandbox seam (KOTONE_HUB_FAKE=1): invented chats from hub/fake-sessions + known.fake.json, no real chat is read or messaged.
const FAKE = process.env.KOTONE_HUB_FAKE === '1'
const ROOT = FAKE ? KHOME + '/hub/fake-sessions' : APP + '/Claude/claude-code-sessions'
const HUBLOG = KHOME + '/hub/hub.log'
const log = (...a) => { try { appendFileSync(HUBLOG, new Date().toLocaleTimeString() + ' ' + a.join(' ') + '\n') } catch {} }

const cloudId = j => {
  let c = (j.remoteControlSpawn && j.remoteControlSpawn.ccrSessionId) || j.bridgeSessionIds || ''
  if (Array.isArray(c)) c = c[c.length - 1] || ''
  return c ? String(c).replace(/^cse_/, 'session_') : ''
}
const GENERIC = /^(remote control session|untitled|\(untitled\)|local session|new (chat|session)|\/)/i
const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export const ago = ms => {
  if (!ms) return ''
  const m = Math.round((Date.now() - ms) / 60000)
  return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'
}
// One short spoken-friendly line: no markdown, no code, cut at a word.
export const oneLine = (t, max = 140) => {
  let s = String(t || '').replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_#`>|]+/g, '').replace(/\s+/g, ' ').trim().replace(/^(you|hey),\s*/i, '')
  if (s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…'
  return s
}

// A line Anima said ABOUT a chat by herself (hub/notify.mjs: "<chat> needs you: ...", "<chat> is done: ..."). The bridge logs it under
// that chat's name, but it is not something the chat said: it is left out of previews and of the chat's messages.
export const isNotice = j => {
  const m = /^(.{1,60}?)(…?) (?:needs you: |is done[:.])/.exec(String((j && j.text) || '')), n = String((j && j.name) || '')
  return !!m && !!n && (m[2] ? n.replace(/\|/g, '/').startsWith(m[1]) : n.replace(/\|/g, '/') === m[1])
}

// ---- caches (matter inside the long-lived hub; a one-shot CLI run just fills them once) ----
const recCache = new Map()   // session json path -> { m: mtimeMs, r: slim record }
function sessionRecord(p) {
  const m = statSync(p).mtimeMs, hit = recCache.get(p)
  if (hit && hit.m === m) return hit.r
  let r = null
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'))
    if (j.sessionId && !j.isArchived) {
      const s = j.postTurnSummary || {}, last = (FAKE && j.fakeAgoMin != null) ? Date.now() - j.fakeAgoMin * 60000 : j.lastActivityAt || j.createdAt || 0
      const err = j.error && (!j.errorAt || j.errorAt >= last - 60000) ? 'Stopped: ' + oneLine(j.error, 90) : ''
      const needs = oneLine(s.needs_action || (s.status_category === 'blocked' ? s.status_detail : '') || err, 160)
      r = {
        id: j.sessionId, title: j.title || '(untitled)', cloud: cloudId(j), cli: j.cliSessionId || '', cwd: j.cwd || '', last,
        status: needs ? 'needs you' : s.status_category === 'review_ready' ? 'ready to review' : s.status_category === 'completed' ? 'done' : '',
        doing: oneLine(s.status_detail || '', 160), needs,
        turn: String(s.summarizes_uuid || j.postTurnSummaryFor || '') + (err ? ':e' + (j.errorAt || '') : ''),   // changes with every finished turn (notify.mjs)
        fromProject: !!(j.remoteControlSpawn && j.remoteControlSpawn.projectThreadChild),
      }
    }
  } catch {}
  recCache.set(p, { m, r })
  return r
}
const fileCache = new Map()  // text files by mtime (only the last megabyte of a big one)
function cachedText(p) {
  try {
    const m = statSync(p).mtimeMs, hit = fileCache.get(p)
    if (hit && hit.m === m) return hit
    const v = { m, raw: recent(p) }; fileCache.set(p, v); return v
  } catch { return { m: 0, raw: '' } }
}
// Last line of each chat that reached the bridge (spoken.jsonl), keyed by cloud session id and by normalised name.
// Lines the pop-up policy held back ("shown":false) were not said aloud, but they are still that chat's text, so they count here.
let spokenMemo = { m: -1, map: new Map() }
function spokenLast() {
  const f = cachedText(KHOME + '/spoken.jsonl')
  if (f.m === spokenMemo.m) return spokenMemo.map
  const map = new Map()
  for (const l of f.raw.split('\n')) {
    if (!l) continue
    let j; try { j = JSON.parse(l) } catch { continue }
    if (isNotice(j)) continue
    const v = { text: j.text || '', at: j.at || 0, aloud: j.shown !== false }, id = (String(j.link || '').match(/session_\w+/) || [])[0]
    if (id) map.set(id, v)
    if (j.name) map.set('n:' + norm(j.name), v)
  }
  spokenMemo = { m: f.m, map }
  return map
}

let allMemo = { at: 0, list: [] }
function allChats() {
  if (Date.now() - allMemo.at < 2000) return allMemo.list
  const out = []
  try {
    for (const x of readdirSync(ROOT)) for (const y of readdirSync(ROOT + '/' + x)) for (const f of readdirSync(ROOT + '/' + x + '/' + y)) {
      if (!f.endsWith('.json')) continue
      let r; try { r = sessionRecord(ROOT + '/' + x + '/' + y + '/' + f) } catch { continue }
      if (r) out.push({ ...r })
    }
  } catch {}
  // Live terminal chats (Claude Code CLI) that the app does not know about.
  if (!FAKE) try {
    const dir = HOME + '/.claude/sessions'
    const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
    for (const f of readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue
      let j; try { j = JSON.parse(readFileSync(dir + '/' + f, 'utf8')) } catch { continue }
      if (j.entrypoint !== 'cli' || !alive(j.pid) || out.some(o => o.cli === j.sessionId)) continue
      if (String(j.cwd || '').replace(/\\/g, '/').toLowerCase().endsWith('/hub')) continue
      const folder = String(j.cwd || '').split(/[\\/]/).pop()
      out.push({ id: 'cli_' + j.sessionId, title: j.name || ('Terminal: ' + folder), cloud: '', cli: j.sessionId, cwd: j.cwd || '', last: j.statusUpdatedAt || j.updatedAt || j.startedAt || 0, status: j.status === 'idle' ? 'idle' : j.status ? 'working' : '', doing: 'open terminal chat in ' + folder, needs: '', terminal: true, pid: j.pid })
    }
  } catch {}
  // Cloud chats (project threads etc.) that spoke through say.ps1 with a link, even if the app has no record of them.
  const spoken = spokenLast()
  try {
    const f = cachedText(ORIG()), seen = new Set(out.map(o => o.cloud).filter(Boolean))
    const lines = f.raw.trim().split('\n').reverse()
    lines.forEach((line, i) => {
      const m = line.match(/^\S+ [AP]M (\{.*?\}) :: /); if (!m) return
      let o; try { o = JSON.parse(m[1]) } catch { return }
      const link = String(o.link || ''), id = (link.match(/session_\w+/) || [])[0]
      const key = id || 'spoken:' + o.name
      if (seen.has(key) || !o.name || o.name === 'Kotone' || o.name === 'Anima' || link === 'kotone-hub' || (!id && out.some(x => x.title === o.name))) return
      seen.add(key)
      const sp = (id && spoken.get(id)) || spoken.get('n:' + norm(o.name))
      out.push({ id: key, title: o.name, cloud: id || '', cli: '', cwd: '', last: (sp && sp.at) || f.m - i * 60000, status: '', doing: '', needs: '', fromProject: true })
    })
  } catch {}
  // Chats saved by hand (hub/known.json: [{ "title": "...", "cloud": "session_..." }]), e.g. project chats that never pass a link.
  try {
    for (const k of JSON.parse(cachedText(KHOME + (FAKE ? '/hub/known.fake.json' : '/hub/known.json')).raw)) {
      const hit = out.find(o => o.title === k.title)
      if (hit) { if (!hit.cloud) { hit.cloud = k.cloud; hit.id = k.cloud } if (!hit.doing && k.note) hit.doing = k.note }
      else { const sp = spoken.get(k.cloud) || spoken.get('n:' + norm(k.title)); out.push({ id: k.cloud, title: k.title, cloud: k.cloud, cli: '', cwd: '', last: (sp && sp.at) || 0, status: '', doing: k.note || '', needs: '', fromProject: true }) }
    }
  } catch {}
  for (const c of out) c.canSend = !!c.cloud
  out.sort((a, b) => b.last - a.last)
  allMemo = { at: Date.now(), list: out }
  return out
}

// ---- transcripts on this PC ----
const pathCache = new Map()
function transcriptPath(cli, cwd) {
  if (!cli || FAKE) return ''
  if (pathCache.has(cli)) return pathCache.get(cli)
  const base = HOME + '/.claude/projects'
  let found = ''
  if (cwd) { const p = base + '/' + String(cwd).replace(/[^a-zA-Z0-9]/g, '-') + '/' + cli + '.jsonl'; if (existsSync(p)) found = p }
  if (!found) try { for (const d of readdirSync(base)) { const p = base + '/' + d + '/' + cli + '.jsonl'; if (existsSync(p)) { found = p; break } } } catch {}
  if (found) pathCache.set(cli, found)
  return found
}
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : ''
function tail(p, bytes) {
  const fd = openSync(p, 'r')
  try { const size = fstatSync(fd).size, n = Math.min(size, bytes), b = Buffer.alloc(n); readSync(fd, b, 0, n, size - n); return { text: b.toString('utf8'), whole: n === size } } finally { closeSync(fd) }
}
// Whole file while it is small, only the last megabyte (from a line start) once it has grown.
const BIG = 1_000_000
function recent(p) { const t = tail(p, BIG); return t.whole ? t.text : t.text.slice(t.text.indexOf('\n') + 1) }
const prevCache = new Map()  // transcript path -> { m, v }
function lastAssistant(p) {
  const m = statSync(p).mtimeMs, hit = prevCache.get(p)
  if (hit && hit.m === m) return hit.v
  let v = null
  for (const bytes of [160_000, 1_500_000]) {
    const t = tail(p, bytes), lines = t.text.split('\n'); if (!t.whole) lines.shift()
    for (let i = lines.length - 1; i >= 0 && !v; i--) {
      if (!lines[i] || !lines[i].includes('"assistant"')) continue
      let j; try { j = JSON.parse(lines[i]) } catch { continue }
      if (j.type !== 'assistant' || j.isSidechain || j.isMeta) continue
      const text = textOf(j.message && j.message.content).trim()
      if (text) v = { text, at: Date.parse(j.timestamp) || 0 }
    }
    if (v || t.whole) break
  }
  prevCache.set(p, { m, v })
  return v
}
// Last assistant line of a chat, one short line. Local transcript tail first, else what it last said out loud.
export function previewOf(c, max = 120) {
  try { const p = transcriptPath(c.cli, c.cwd); if (p) { const v = lastAssistant(p); if (v) return oneLine(v.text, max) } } catch {}
  const sp = (c.cloud && spokenLast().get(c.cloud)) || spokenLast().get('n:' + norm(c.title))
  return sp ? oneLine(sp.text, max) : ''
}
const decorate = c => ({ ...c, ago: ago(c.last), preview: previewOf(c) })

export function listChats(n = 25) { return allChats().slice(0, n).map(decorate) }

// The digest behind `node chats.mjs brief` and GET /api/brief.
const NEEDS_DAYS = 14, ACTIVE_HOURS = 6, RECENT_HOURS = 48
export function brief() {
  const all = allChats(), now = Date.now(), age = c => now - c.last
  const slim = c => { const d = decorate(c); return { id: d.id, title: d.title, ago: d.ago, status: d.status, needs: d.needs, doing: d.doing === d.needs ? '' : d.doing, preview: /^Stopped:/.test(d.needs) ? '' : d.preview, canSend: d.canSend } }
  const waiting = all.filter(c => c.needs)
  const needs = waiting.filter(c => age(c) < NEEDS_DAYS * 864e5)
  const active = all.filter(c => !c.needs && c.last && age(c) < ACTIVE_HOURS * 36e5)
  const recent = all.filter(c => !c.needs && c.last && age(c) >= ACTIVE_HOURS * 36e5 && age(c) < RECENT_HOURS * 36e5)
  const shown = Math.min(needs.length, 6) + Math.min(active.length, 8) + Math.min(recent.length, 4)
  return {
    at: now, total: all.length,
    counts: { needs: needs.length, active: active.length, recent: recent.length, rest: all.length - shown, olderWaiting: waiting.length - needs.length },
    needs: needs.slice(0, 6).map(slim), active: active.slice(0, 8).map(slim), recent: recent.slice(0, 4).map(slim),
  }
}
// Every chat with the state the hub's watcher (notify.mjs) compares between looks. Same rules as brief(): a chat that waits for the user
// "needs" them; "done" = its last turn ended finished or ready to review. key changes with each finished turn, so a second question or a
// second finish in the same chat counts as new. saidAt = when the chat itself last spoke aloud through Anima (0 = never or held back).
export function watchStates() {
  const now = Date.now(), sp = spokenLast()
  return allChats().map(c => {
    const said = (c.cloud && sp.get(c.cloud)) || sp.get('n:' + norm(c.title)) || null
    const state = c.needs ? 'needs' : (c.status === 'done' || c.status === 'ready to review') ? 'done'
      : c.terminal ? (c.status === 'working' ? 'active' : 'idle') : (c.last && now - c.last < ACTIVE_HOURS * 36e5 ? 'active' : 'idle')
    let doing = c.doing || ''
    if (state === 'done' && !doing) { try { doing = previewOf(c, 140) } catch {} }
    return { id: c.id, title: c.title, state, key: state === 'needs' ? (c.turn || '') + '|' + c.needs : state === 'done' ? (c.turn || '') + '|' + (c.doing || '') : '',
      needs: c.needs || '', doing, last: c.last || 0, cloud: c.cloud || '', cli: c.cli || '', cwd: c.cwd || '', terminal: !!c.terminal, saidAt: said && said.aloud ? said.at : 0 }
  })
}
export function briefText(b = brief()) {
  const row = (c, pv = true) => `- ${c.title} | ${c.ago || '?'}${c.needs ? ' | NEEDS YOU: ' + c.needs : ''}${c.needs ? '' : c.doing ? ' | ' + (c.status ? c.status + ': ' : '') + c.doing : c.status ? ' | ' + c.status : ''}${pv && c.preview ? ' | last said: "' + c.preview + '"' : ''}${c.canSend ? '' : ' | read only'}`
  const L = [`Your chats at ${new Date(b.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: ${b.counts.needs} need you, ${b.counts.active} active in the last ${ACTIVE_HOURS}h, ${b.total} in total. (ages: m, h, d ago)`]
  L.push(b.needs.length ? 'NEEDS YOU:' : 'NEEDS YOU: nothing.')
  for (const c of b.needs) L.push(row(c))
  if (b.active.length) { L.push(`ACTIVE (last ${ACTIVE_HOURS}h):`); for (const c of b.active) L.push(row(c)) }
  if (b.recent.length) { L.push('EARLIER (last 2 days):'); for (const c of b.recent) L.push(row(c, false)) }
  L.push(`REST: ${b.counts.rest} more chats not shown${b.counts.olderWaiting ? `, ${b.counts.olderWaiting} of them left on a question older than ${NEEDS_DAYS} days` : ''}. \`node chats.mjs list 40\` shows more.`)
  return L.join('\n')
}

// DEADCLOUD-1 (Dec 21): cloud sessions that answered "archived" are remembered and skipped, so a send by name
// goes to the live chat with that title instead of an old archived one.
const DEAD_P = KHOME + '/hub/dead-cloud.json'
let DEAD = null
const dead = () => { if (!DEAD) { try { DEAD = new Set(JSON.parse(readFileSync(DEAD_P, 'utf8'))) } catch { DEAD = new Set() } } return DEAD }
const markDead = id => { try { dead().add(id); writeFileSync(DEAD_P, JSON.stringify([...dead()])) } catch {} }
export function findChat(q) {
  const all = allChats().filter(c => !(c.cloud && dead().has(c.cloud)))
  const s = String(q || '').trim(), low = s.toLowerCase()
  return all.find(c => c.id === s || c.cloud === s || c.cli === s || (c.cloud && 'cse_' + c.cloud.slice(8) === s))
    || all.find(c => c.title.toLowerCase() === low)
    || all.find(c => !GENERIC.test(c.title) && c.title.toLowerCase().includes(low))
    || null
}

export function readChat(q, n = 12) {
  const c = typeof q === 'object' ? q : findChat(q)
  if (!c) return { error: 'no chat matches ' + q }
  const p = transcriptPath(c.cli, c.cwd)
  const msgs = []
  if (p) {
    // Read only the tail of big transcripts.
    const raw = tail(p, 3_000_000).text
    for (const line of raw.split('\n')) {
      let j; try { j = JSON.parse(line) } catch { continue }
      if (j.isSidechain || j.isMeta) continue
      if (j.type !== 'user' && j.type !== 'assistant') continue
      const t = textOf(j.message && j.message.content).trim()
      if (!t || /^<(command|local-command|system-reminder|task-notification)/.test(t)) continue
      const last = msgs[msgs.length - 1]
      if (last && last.role === j.type) last.text += '\n' + t
      else msgs.push({ role: j.type, text: t, at: j.timestamp || '' })
    }
  }
  // Cloud chats have no transcript on this PC: use every line of theirs that reached the bridge (spoken.jsonl; a held line has aloud:false), plus anything sent from the hub.
  if (!p) {
    const want = norm(c.title)
    try {
      for (const l of recent(KHOME + '/spoken.jsonl').trim().split('\n')) {
        let j; try { j = JSON.parse(l) } catch { continue }
        if (isNotice(j)) continue
        if ((c.cloud && String(j.link).includes(c.cloud)) || (want && norm(j.name) === want)) msgs.push({ role: 'assistant', text: String(j.text || ''), at: new Date(j.at || 0).toISOString(), ...(j.shown === false ? { aloud: false } : {}) })
      }
    } catch {}
    try {
      for (const l of recent(KHOME + '/hub/history.jsonl').trim().split('\n')) {
        let j; try { j = JSON.parse(l) } catch { continue }
        if (j.role === 'sent' && j.ok && norm(j.chat) === want) msgs.push({ role: 'user', text: '(sent from Kotone) ' + j.text, at: new Date(j.at || 0).toISOString() })
      }
    } catch {}
    msgs.sort((a, b) => String(a.at).localeCompare(String(b.at)))
  }
  return { chat: decorate(c), messages: msgs.slice(-n).map(m => ({ ...m, text: m.text.length > 4000 ? m.text.slice(0, 4000) + ' …' : m.text })), note: p ? '' : 'Cloud chat: only the lines Anima received from it since Dec 17 (and what you sent it from here) are known.' }
}

export function sendTo(q, text) {
  return new Promise(resolve => {
    const c = typeof q === 'object' ? q : findChat(q)
    if (!c) return resolve({ ok: false, error: 'no chat matches ' + q })
    if (!c.cloud) return resolve({ ok: false, chat: c.title, error: 'This chat has no cloud link, so it cannot be messaged in the background. You can open it in the Claude app.' })
    if (FAKE) return setTimeout(() => { log('fake send', c.title); resolve({ ok: true, chat: c.title, fake: true }) }, 400)
    const p = spawn('claude', ['--cloud', c.cloud, '-p'], { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', done = false
    const fin = r => { if (done) return; done = true; log('send', c.title, JSON.stringify(r)); resolve(r) }
    p.stdout.on('data', d => { out += d; if (/sent to cloud session/i.test(out)) fin({ ok: true, chat: c.title }) })
    p.stderr.on('data', d => { out += d })
    p.on('exit', code => {
      if (code !== 0 && /archived/i.test(out) && !done && typeof q !== 'object') {   // DEADCLOUD-1: retry once on the live chat with the same name
        markDead(c.cloud); const n = findChat(q)
        if (n && n.cloud && n.cloud !== c.cloud) { done = true; log('send: archived, retrying on', n.cloud); return sendTo(n, text).then(resolve) }
      }
      if (code !== 0 && /archived/i.test(out)) markDead(c.cloud)
      fin(code === 0 ? { ok: true, chat: c.title } : { ok: false, chat: c.title, error: out.trim().slice(0, 300) || 'exit ' + code })
    })
    setTimeout(() => fin({ ok: true, chat: c.title, note: 'still sending' }), 20000)
    p.stdin.end(text)
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, a, b] = process.argv.slice(2)
  if (cmd === 'brief') {
    console.log(briefText())
  } else if (cmd === 'list') {
    for (const c of listChats(+a || 25)) console.log(`- ${c.title} | ${c.ago || '?'}${c.status ? ' | ' + c.status : ''}${c.doing && c.doing !== c.needs ? ' | ' + c.doing : ''}${c.needs ? ' | NEEDS YOU: ' + c.needs : ''}${c.preview ? ' | last said: "' + c.preview + '"' : ''}${c.canSend ? '' : ' | read only'} | id ${c.id}`)
  } else if (cmd === 'read') {
    const r = readChat(a, +b || 12)
    if (r.error) { console.log(r.error); process.exit(1) }
    console.log(`# ${r.chat.title} | ${r.chat.ago || '?'} ago${r.chat.status ? ' | ' + r.chat.status : ''}${r.chat.doing ? ' | ' + r.chat.doing : ''}${r.chat.needs && r.chat.needs !== r.chat.doing ? ' | NEEDS YOU: ' + r.chat.needs : ''}${r.chat.canSend ? '' : ' | read only'}${r.note ? '\n' + r.note : ''}`)
    for (const m of r.messages) console.log(`\n[${m.role === 'user' ? 'You' : 'Claude'}] ${m.text}`)
  } else if (cmd === 'send') {
    let t = ''; process.stdin.on('data', d => t += d); process.stdin.on('end', async () => { const r = await sendTo(a, t.trim()); console.log(JSON.stringify(r)); process.exit(r.ok ? 0 : 1) })
  } else console.log('usage: brief | list [n] | read <chat> [n] | send <chat> (text on stdin)')
}
