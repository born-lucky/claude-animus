// Kotone bridge: Claude Code replies -> AIRI speaks them.
// 1. A Claude Code Stop hook POSTs each reply to http://localhost:8765/say
// 2. The bridge nudges AIRI over its plugin channel (ws://localhost:6121/ws)
// 3. AIRI asks its "LLM" for an answer; its provider is set to this bridge
//    (OpenAI-compatible, base URL http://localhost:8765/v1), which returns
//    Claude's reply word for word. AIRI then voices it with lip sync.
import http from 'node:http'
import { Client } from '@proj-airi/server-sdk'
import { readFileSync, readdirSync, existsSync, appendFileSync, mkdirSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { handleSettings, loadSettings } from './settings.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const HERE = dirname(fileURLToPath(import.meta.url))
const INJECT = join(HERE, 'inject')
const CDP = join(HERE, 'cdp.mjs')
// Mood: a reply that thanks you or beams -> she dances; an apology -> sad pose and face.
export function mood(t) {
  if (/\b(i'?m (so )?sorry|sorry|apologi[sz]e|my (bad|mistake)|i messed (that )?up|that hurts|ouch)\b/i.test(t)) return 'sad'
  if (/\b(thank you|thanks|aww+|you'?re (so |too )?(sweet|kind|amazing|the best)|that means a lot|yay|so happy|love (it|that|you)|made my day)\b/i.test(t)) return 'dance'
  return null
}
// Kotone speech style (style.json): simple, cute, casual English, few "I"s.
// Extras are rare: at most one per reply and never two replies in a row.
let lastExtra = false
const IRREG = 'made|ran|found|set|put|built|wrote|got|took|gave|did|sent|kept|left|saw|tried|checked|added|fixed|moved|turned|changed|tested|updated|removed|renamed|swapped|made|cleaned|finished|started|restarted|rebuilt'
export function stylize(t) {
  let p; try { p = JSON.parse(readFileSync(HERE + '/style.json', 'utf8').replace(/^\uFEFF/, '')) } catch { return t }
  let simp = p.simplify; try { simp = loadSettings(HERE).style.simplify } catch {}
  if (simp) t = simplify(t)
  const pick = a => a[Math.floor(Math.random() * a.length)]
  if (!lastExtra && Math.random() < (p.extra_chance || 0)) {
    lastExtra = true
    if (Math.random() < 0.5) t = pick(p.open_lines) + ' ' + t
    else t = t.replace(/[\s]*$/, '') + ' ' + pick(p.close_lines)
  } else lastExtra = false
  return t
}
function simplify(t) {
  const S = '(^|[.!?]\\s+|,\\s+and\\s+|\\s+and\\s+|,\\s+)'
  const r = (re, f, c = 0.75) => { t = t.replace(re, (...a) => Math.random() < c ? (typeof f === 'function' ? f(...a) : f) : a[0]) }
  r(/\bgoing to\b/gi, m => m[0] === 'G' ? 'Gonna' : 'gonna', 0.6)
  r(/\bwant to\b/gi, m => m[0] === 'W' ? 'Wanna' : 'wanna', 0.5)
  r(/\bLet me\b/g, 'Lemme', 0.35); r(/\blet me\b/g, 'lemme', 0.35)
  r(new RegExp(S + "I'm gonna\\b", 'g'), (m, a) => a + 'Gonna')
  r(new RegExp(S + "I'll\\b", 'g'), (m, a) => a + 'Will')
  r(new RegExp(S + "I'?ve (?=\\w)", 'g'), (m, a) => a)
  r(new RegExp(S + "I'?m (?=\\w+ing\\b)", 'g'), (m, a) => a)
  r(new RegExp(S + 'I (?=(?:also |just |then )?(?:\\w+ed|' + IRREG + ')\\b)', 'g'), (m, a) => a)
  r(new RegExp(S + 'I think ', 'g'), (m, a) => a + 'Think ')
  r(/\bOkay\b/g, 'Okie', 0.1); r(/\bokay\b/g, 'okie', 0.1)
  // fix capitals after a removed "I"
  t = t.replace(/(^|[.!?]\s+)([a-z])/g, (m, a, c) => a + c.toUpperCase())
  t = t.replace(/(\band\s+|,\s+)(Will|Think|Gonna)\b/g, (m, a, w) => a + w.toLowerCase())
  return t
}
function react(m, text) {
  const secs = Math.max(6, Math.min(14, text.split(/\s+/).length / 2.6 + 2))
  setTimeout(() => execFile(process.execPath, [CDP, '@' + join(INJECT, 'kotone-fx.js'), 'synced-leader', `('${m}',${secs.toFixed(1)},null,'http://127.0.0.1:${PORT}')`], { timeout: 15000 }, (e, out) => log('mood', m, e ? e.message : String(out).trim())), 1500)
}
const airiToken = () => { try { return JSON.parse(readFileSync(process.env.APPDATA + '/ai.moeru.airi/server-channel-config.json', 'utf8')).authToken } catch { return undefined } }

const PORT = +process.env.KOTONE_PORT || 8765
const MAX_CHARS = +process.env.KOTONE_MAX_CHARS || 900
const pending = []          // replies waiting for AIRI to ask for them
const overlay = []          // optional: replies for the OBS overlay (/next)
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a)

// Turn a markdown reply into something pleasant to hear.
export function speakable(md) {
  let t = String(md)
    .replace(/```[\s\S]*?```/g, ' (code on screen) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\|.*\|\s*$/gm, '')
    .replace(/[*_~>#]+/g, '')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/\s+/g, ' ')
    .trim()
  if (t.length > MAX_CHARS) {
    const cut = t.slice(0, MAX_CHARS)
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
    t = (end > MAX_CHARS * 0.5 ? cut.slice(0, end + 1) : cut) + ' The rest is on screen.'
  }
  return t
}

let airi = null
async function connectAiri() {
  try {
    const c = new Client({ name: 'kotone-bridge', autoConnect: false, url: 'ws://127.0.0.1:6121/ws', token: airiToken() })
    await c.connect()
    airi = c
    log('Connected to AIRI')
    if (pending.length) nudge()
  } catch (e) {
    airi = null
    try { c.close?.() } catch {}
    setTimeout(connectAiri, 10000)
  }
}
function nudge() {
  if (!airi?.isReady) { log('AIRI not connected yet; reply is queued'); return }
  const ok = airi.send({ type: 'input:text', data: { text: '(Claude replied)' } })
  if (!ok) { airi = null; connectAiri() }
}

let lastSource = null
// Where the reply came from (claude-hook.mjs passes the Claude Code session id, cwd and entrypoint; say.ps1 passes a chat name and link).
function appSession(hostId) {
  // The Claude app keeps one record per local session: its sidebar title and, for sessions started from a project thread, the cloud session id.
  try {
    const root = process.env.APPDATA + '/Claude/claude-code-sessions'
    for (const x of readdirSync(root)) for (const y of readdirSync(root + '/' + x)) {
      const p = root + '/' + x + '/' + y + '/' + hostId + '.json'
      if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))
    }
  } catch {}
  return null
}
// The link that reopens an app chat by its title (so a reply can put you back in the chat you were reading).
function linkFor(title) {
  const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const want = norm(title); if (!want) return ''
  try {
    const root = process.env.APPDATA + '/Claude/claude-code-sessions'
    for (const x of readdirSync(root)) for (const y of readdirSync(root + '/' + x)) for (const f of readdirSync(root + '/' + x + '/' + y)) {
      if (!f.endsWith('.json')) continue
      let j; try { j = JSON.parse(readFileSync(root + '/' + x + '/' + y + '/' + f, 'utf8')) } catch { continue }
      const t = norm(j.title); if (!t || !(t === want || (want.length >= 12 && t.startsWith(want)) || (t.length >= 12 && want.startsWith(t)))) continue
      let cse = (j.remoteControlSpawn && j.remoteControlSpawn.ccrSessionId) || j.bridgeSessionIds || ''
      if (Array.isArray(cse)) cse = cse[cse.length - 1] || ''
      if (cse) return 'claude://claude.ai/code/' + String(cse).replace(/^cse_/, 'session_')
    }
  } catch {}
  return ''
}
function sourceInfo() {
  const s = lastSource
  if (!s) return { kind: 'none' }
  if (s.entry === 'cloud-chat') {
    const raw = String(s.cwd || '').startsWith('cloud:') ? String(s.cwd).slice(6) : ''
    const [name, link] = raw.split('|')
    return { kind: 'cloud', name: name || '', link: link || '' }
  }
  const dir = process.env.USERPROFILE + '/.claude/sessions'
  const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
  let hit = null, cliCount = 0
  try {
    for (const f of readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue
      let j; try { j = JSON.parse(readFileSync(dir + '/' + f, 'utf8')) } catch { continue }
      if (!alive(j.pid)) continue
      if (j.entrypoint === 'cli' && j.kind === 'interactive') cliCount++
      if (s.sid && j.sessionId === s.sid) hit = j
    }
  } catch {}
  const cwd = (hit && hit.cwd) || s.cwd || ''
  const folder = String(cwd).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
  if (!hit) return { kind: 'none', folder, name: '' }
  if (hit.entrypoint !== 'claude-desktop') return { kind: 'cli', pid: hit.pid, folder, cliCount, name: hit.name || '' }
  const app = hit.hostSessionId ? appSession(hit.hostSessionId) : null
  let cse = app && ((app.remoteControlSpawn && app.remoteControlSpawn.ccrSessionId) || app.bridgeSessionIds || '')
  if (Array.isArray(cse)) cse = cse[cse.length - 1] || ''
  const link = cse ? 'claude://claude.ai/code/' + String(cse).replace(/^cse_/, 'session_') : ''
  return { kind: 'desktop', pid: hit.pid, folder, cliCount, name: (app && app.title) || hit.name || '', link }
}

function say(raw, source) {
  lastSource = source && typeof source === 'object' ? source : null
  try { const o = sourceInfo(); mkdirSync(join(HERE, 'logs'), { recursive: true }); appendFileSync(join(HERE, 'logs', 'origins.log'), new Date().toLocaleTimeString() + ' ' + JSON.stringify(o) + ' :: ' + String(raw).slice(0, 70).replace(/\s+/g, ' ') + '\n') } catch {}
  const plain = speakable(raw), text = stylize(plain)
  if (!text) return false
  pending.push(text)
  if (process.env.KOTONE_OVERLAY === '1') overlay.push(text)
  log('Reply queued:', text.slice(0, 80) + (text.length > 80 ? '…' : ''))
  execFile(process.execPath, [CDP, '@' + join(INJECT, 'kotone-life.js'), 'synced-leader'], { timeout: 15000 }, () => execFile(process.execPath, [CDP, '@' + join(INJECT, (((() => { try { return loadSettings(HERE).fun.canProp } catch { return true } })()) ? 'kotone-prop.js' : 'kotone-noprop.js')), 'synced-leader'], { timeout: 15000 }, () => {}))
  let m = mood(plain)
  try { const f = loadSettings(HERE).fun; if ((m === 'dance' && f.dances === false) || (m === 'sad' && f.sadPose === false)) m = null } catch {}
  if (m) react(m, text)
  nudge()
  return true
}

const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)) }
const readBody = req => new Promise(r => { let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) req.destroy() }); req.on('end', () => r(b)) })

http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', '*')
  if (req.method === 'OPTIONS') return res.end()
  const url = req.url.split('?')[0].replace(/\/+$/, '')
  if (await handleSettings(req, res, HERE)) return

  if (req.method === 'POST' && url === '/say') {
    const body = await readBody(req)
    let text = body
    try { const j = JSON.parse(body); if (typeof j.text === 'string') text = j.text } catch {}
    let source = null
    try { source = JSON.parse(body).source } catch {}
    return json(res, 200, { queued: say(text, source) })
  }
  if (req.method === 'GET' && url === '/source') return json(res, 200, sourceInfo())
  if (req.method === 'GET' && url === '/kotone-dances.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
    return res.end(readFileSync(join(INJECT, 'kotone-dances.js')))
  }
  if (req.method === 'GET' && url.startsWith('/linkfor')) return json(res, 200, { link: linkFor(new URL(req.url, 'http://x').searchParams.get('title')) })
  if (req.method === 'GET' && url === '/next') {
    const text = overlay.shift()
    if (!text) { res.statusCode = 204; return res.end() }
    return json(res, 200, { text })
  }
  if (req.method === 'GET' && url === '/status') return json(res, 200, { airi: !!airi?.isReady, pending: pending.length })

  // OpenAI-compatible endpoints that AIRI uses as its "LLM".
  if (req.method === 'GET' && url === '/v1/models') {
    return json(res, 200, { object: 'list', data: [{ id: 'claude-relay', object: 'model', owned_by: 'kotone' }] })
  }
  if (req.method === 'POST' && url === '/v1/chat/completions') {
    let stream = false
    try { stream = !!JSON.parse(await readBody(req)).stream } catch {}
    const content = pending.shift() ?? ''
    const id = 'kotone-' + Date.now(), created = Math.floor(Date.now() / 1000), model = 'claude-relay'
    if (!stream) {
      return json(res, 200, { id, object: 'chat.completion', created, model,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } })
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
    const chunk = (delta, finish = null) => res.write('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n')
    chunk({ role: 'assistant', content: '' })
    // Send in sentence-sized pieces so AIRI can start speaking right away.
    for (const piece of content.match(/[^.!?]+[.!?]*\s*/g) ?? []) chunk({ content: piece })
    chunk({}, 'stop')
    res.write('data: [DONE]\n\n')
    return res.end()
  }
  res.statusCode = 404; res.end()
}).listen(PORT, '127.0.0.1', () => log(`Kotone bridge on http://localhost:${PORT}`))

connectAiri()
