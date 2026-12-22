// Anima bridge: Claude Code replies -> Anima speaks them.
// 1. The Claude Code hooks POST each reply to http://localhost:8765/say
// 2. The bridge decides whether it is said now (game, quiet, presence settings) and queues it.
// 3. The Anima avatar app (avatar-app) takes each line from GET /next and speaks it with the voice server (:8766).
// With a file anima.on in this folder (install.ps1 writes it) that is the only path. Without it the bridge
// also keeps its older path to an external VTuber app (plugin socket :6121, page scripts through cdp.mjs).
import { tmpdir } from 'node:os'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { readFileSync, readdirSync, existsSync, appendFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { handleSettings, loadSettings } from './settings.mjs'
const HERE = process.env.KOTONE_HOME || fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]+$/, '')   // the install folder
const NO_AIRI = process.env.KOTONE_NO_AIRI === '1' || existsSync(HERE + '/anima.on')   // anima.on: the Anima avatar app speaks (no external app socket, no cdp.mjs injection)
export const STAGE = process.env.KOTONE_STAGE_URL || 'http://127.0.0.1:8768'   // use this for every stage call
// Mood: a reply that thanks the user or beams -> she dances; an apology -> sad pose and face.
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
  if (NO_AIRI || CDP_SEAM) return log('mood (no airi)', m)
  setTimeout(() => execFile(process.execPath, [HERE + '/cdp.mjs', '@' + HERE + '/kotone-fx.js', 'synced-leader', `('${m}',${secs.toFixed(1)})`], { timeout: 15000 }, (e, out) => log('mood', m, e ? e.message : String(out).trim())), 1500)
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
// Test seam (sandbox only, absent on live): KOTONE_FAKE_AIRI=<n> plays AIRI. It drops the first n inputs (like the "no consumer" case),
// then for each input asks this bridge for the line like AIRI does and posts it to the stage's /say like voice_server.py ("<secs>\n<text>").
function fakeAiri(dropN) {
  let seen = 0
  return { isReady: true, send(ev) {
    seen++
    if (seen <= dropN) { log('fake airi: input dropped (' + seen + ')'); return true }
    setTimeout(async () => { try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"stream":false}' })
      const text = ((await r.json()).choices?.[0]?.message?.content || '').trim()
      log('fake airi: took "' + text.slice(0, 40) + '"')
      if (text) { const secs = Math.max(1.5, text.length / 14); fakeSpeak(text, secs); await fetch(STAGE + '/say', { method: 'POST', body: secs.toFixed(1) + '\n' + text }) }
    } catch (e) { log('fake airi error', e && e.message) } }, 300)
    return true } }
}
// PRESENCE test seam (fake AIRI only): the line "plays" for its seconds; POST /hush stops it. GET /hush/state shows what happened.
export const fakeVoice = { text: '', startedAt: 0, endsAt: 0, stoppedAt: 0, hushes: 0, timer: null }
function fakeSpeak(text, secs) {
  clearTimeout(fakeVoice.timer)
  Object.assign(fakeVoice, { text: text.slice(0, 80), startedAt: Date.now(), endsAt: Date.now() + secs * 1000, stoppedAt: 0 })
  fakeVoice.timer = setTimeout(() => { fakeVoice.stoppedAt = Date.now() }, secs * 1000)
}
async function connectAiri() {
  if (process.env.KOTONE_FAKE_AIRI) { airi = fakeAiri(Number(process.env.KOTONE_FAKE_AIRI) || 0); log('Connected to AIRI (fake)'); if (pending.length) nudge(); return }
  try {
    const { Client } = await import('@proj-airi/server-sdk')   // only for the older external-app path (npm i @proj-airi/server-sdk); never loaded with anima.on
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
// SPEECH (Dec 17): AIRI's server drops an input when its avatar page has no ready chat consumer at that moment (airi.log: "no consumer
// registered for event delivery"; seen 90 s after an AIRI restart). The line then sat in `pending` and the NEXT line pulled it instead.
// So: if AIRI has not asked for the line (/v1/chat/completions) within RENUDGE_MS, ask again, up to RENUDGE_MAX times; after that the
// stale line is dropped so the next one is not shifted by one. A pull resets everything.
const RENUDGE_MS = Number(process.env.KOTONE_RENUDGE_MS || 5000), RENUDGE_MAX = 10
let nudgeAt = 0, pullAt = 0, renudges = 0, renudgeTimer = null
export function renudgeDue(s, now) {   // pure: what the renudge timer should do now ('wait' | 'nudge' | 'drop' | 'idle')
  if (!s.pending) return 'idle'
  if (s.pullAt >= s.nudgeAt || !s.nudgeAt) return 'idle'
  if (now - s.nudgeAt < s.every) return 'wait'
  if (s.pullAt && now - s.pullAt < (s.busy || 30000)) return 'wait'   // AIRI took a line lately: it is still saying it, and takes this one after
  return s.tries >= s.max ? 'drop' : 'nudge'
}
function renudgeTick() {
  const what = renudgeDue({ pending: pending.length, pullAt, nudgeAt, tries: renudges, every: RENUDGE_MS, max: RENUDGE_MAX }, Date.now())
  if (what === 'idle') { clearInterval(renudgeTimer); renudgeTimer = null; return }
  if (!airi?.isReady) { nudgeAt = Date.now(); return }   // not connected: the line waits as before (connect nudges it); nothing is counted
  if (what === 'nudge') { renudges++; log('AIRI did not take the line; asking again (' + renudges + ')'); nudge(true) }
  else if (what === 'drop') { const t = pending.shift(); renudges = 0; nudgeAt = 0; log('AIRI never took the line; dropped:', String(t || '').slice(0, 60)); if (pending.length) nudge() }
}
function nudge(again = false) {
  if (!again) renudges = 0
  nudgeAt = Date.now()
  if (!renudgeTimer) renudgeTimer = setInterval(renudgeTick, 1000)
  if (!airi?.isReady) { log('AIRI not connected yet; reply is queued'); return }
  const ok = airi.send({ type: 'input:text', data: { text: '(Claude replied)' } })
  if (!ok) { airi = null; connectAiri() }
}

let lastSource = null
// Where the reply came from (Heard passes the Claude Code hook's session id, cwd and entrypoint).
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
// The link that reopens an app chat by its title (so a reply can put the user back in the chat they were reading).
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
// KotoneWatch cwd: "cloud:<name>|<link>|hwnd=<decimal window handle>" (third field optional; the old two-field form still works).
export function parseCloud(cwd) {
  const raw = String(cwd || '').startsWith('cloud:') ? String(cwd).slice(6) : ''
  const parts = raw.split('|')
  let hwnd = ''
  const m = parts.length > 1 && /^\s*hwnd=(\d{1,20})\s*$/.exec(parts[parts.length - 1])
  if (m) { hwnd = m[1]; parts.pop() }
  const o = { kind: 'cloud', name: (parts[0] || '').trim(), link: (parts[1] || '').trim() }
  if (hwnd && hwnd !== '0') o.hwnd = hwnd
  return o
}
// BOXCHAT-1: the app titles every project job on this PC the same way; say what it is instead.
export const niceName = n => /^local session \(from a project\)$/i.test(String(n || '').trim()) ? 'Project work on this PC' : String(n || '')
function sourceInfo(s = lastSource) { const o = sourceInfo0(s); if (o.name) o.name = niceName(o.name); return o }
function sourceInfo0(s) {
  if (!s) return { kind: 'none' }
  if (s.entry === 'cloud-chat') return parseCloud(s.cwd)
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

// ---- pop-up policy: the one place that decides whether a line is shown, and how ----
// PRESENCE (DIRECTOR-1): she is always there now, so "shown" means "the user gets this line" and `mode` says how:
//   'voice' = spoken + pill text (final lines), 'text' = pill text only (mid-turn lines with stage.midText; no voice, no sound, no appear motion).
// `route` says where it lands: 'stage' (her pill) or 'bead' (she is minimized: the bead glows, a small pill opens above it).
// Order: stage says game -> hold (a game always holds, even force). force, or no source -> voice. mid: popupMid -> voice; midText -> text; else hold.
// popup always -> voice; never -> hold; offscreen -> ask the stage: "1" (the user can see that chat right now) -> hold, anything else or an error -> voice.
// askPresence (optional): GET stage /presence -> present | speaking | min | game | hidden; an error or no answer counts as present.
export async function decide({ force, source, mid } = {}, settings, askStage, askPresence) {
  let pres = ''
  if (typeof askPresence === 'function') { try { pres = String((await askPresence()) ?? '').trim() } catch { pres = '' } }
  if (pres === 'game') return { shown: false, why: 'game' }   // a game always holds (nothing pops up, nothing speaks)
  const route = pres === 'min' ? 'bead' : 'stage'
  const show = (why, mode = 'voice') => ({ shown: true, why, mode, route })
  if (force === true) return show('force')
  if (source == null || typeof source !== 'object') return show('nosource')
  const st = (settings && settings.stage) || {}
  if (mid === true && st.popupMid !== true) return st.midText === true ? show('midtext', 'text') : { shown: false, why: 'mid' }
  if (st.popup === 'always') return show('always')
  if (st.popup === 'never') return { shown: false, why: 'never' }
  let a = null
  try { a = await askStage() } catch { a = null }
  return String(a == null ? '' : a).trim() === '1' ? { shown: false, why: 'onscreen' } : show('offscreen')
}
async function askStagePresence() {
  const r = await fetch(STAGE + '/presence', { signal: AbortSignal.timeout(400) })
  return (await r.text()).trim()
}
// Fire-and-forget POST to the stage (text-only lines, lines missed in a game, hush). Never throws.
function stagePost(path, body) { return fetch(STAGE + path, { method: 'POST', body, signal: AbortSignal.timeout(1500) }).then(r => r.ok, () => false) }
// Seconds a text-only line stays (the stage adds stage.linger after this).
export const textSecs = t => Math.max(2, Math.min(12, String(t || '').length / 14))
// Query for the stage's GET /onscreen: the window handle when KotoneWatch sent one, else what we know about the session.
export function onscreenQuery(o) {
  const q = new URLSearchParams()
  if (o && o.hwnd) q.set('hwnd', String(o.hwnd))
  if (o && o.kind) q.set('kind', String(o.kind))
  if (o && o.pid && !o.hwnd) q.set('pid', String(o.pid))
  const name = o && (o.name || o.folder)
  if (name) q.set('name', String(name).slice(0, 200))
  return q.toString()
}
async function askStageOnscreen(o) {
  const r = await fetch(STAGE + '/onscreen?' + onscreenQuery(o), { signal: AbortSignal.timeout(400) })
  return (await r.text()).trim()
}

// ---- AIRI page scripts (all behind the KOTONE_NO_AIRI seam) ----
const AIRI_CDP = process.env.KOTONE_AIRI_CDP || 'http://127.0.0.1:9229'
// ICYWHITE test seam (absent on live): KOTONE_AIRI_CDP=<url> points every page call at a test browser, and the page scripts are then
// evaluated in-process (cdp.mjs always talks to the live 9229, so it is never run under the seam).
const CDP_SEAM = !!process.env.KOTONE_AIRI_CDP
export const sparklesExpr = on => 'window.__ktSparkles=' + (on === false ? 'false' : 'true')
export const thinkExpr = on => `window.__ktThink && window.__ktThink(${on ? 'true' : 'false'})`
export function fadeArgs(j) {
  const n = v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v)
  let opacity = n(j && j.opacity), ms = n(j && j.ms)
  if (typeof opacity !== 'number' || !Number.isFinite(opacity)) return null
  opacity = Math.round(Math.min(1, Math.max(0, opacity)) * 1000) / 1000
  ms = typeof ms === 'number' && Number.isFinite(ms) ? Math.round(Math.min(5000, Math.max(0, ms))) : 280
  return { opacity, ms }
}
export const fadeExpr = ({ opacity, ms }) => `document.documentElement.style.transition='opacity '+${ms}+'ms cubic-bezier(.22,1,.36,1)'; document.documentElement.style.opacity=${opacity}`
// Runs one expression in AIRI's avatar page, in-process (no node start, so a fade begins within a few ms).
async function cdpEval(expr) {
  if (NO_AIRI) { log('cdp (no airi)', expr.slice(0, 120)); return { ok: true, airi: false } }
  try {
    const list = await (await fetch(AIRI_CDP + '/json', { signal: AbortSignal.timeout(1500) })).json()
    const page = list.find(p => p.type === 'page' && String(p.url).includes('synced-leader'))
    if (!page) return { ok: false, airi: false, error: 'no avatar page' }
    return await new Promise(resolve => {
      const ws = new WebSocket(page.webSocketDebuggerUrl)
      const t = setTimeout(() => { try { ws.close() } catch {} resolve({ ok: false, airi: true, error: 'timeout' }) }, 3000)
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
      ws.onmessage = m => { let d; try { d = JSON.parse(m.data) } catch { return } if (d.id !== 1) return; clearTimeout(t); try { ws.close() } catch {} resolve({ ok: !(d.result && d.result.exceptionDetails), airi: true, value: d.result && d.result.result ? d.result.result.value : undefined }) }
      ws.onerror = () => { clearTimeout(t); resolve({ ok: false, airi: false, error: 'socket' }) }
    })
  } catch (e) { return { ok: false, airi: false, error: String(e && e.message || e) } }
}
// Inject chain for a shown line: life, then think, drag, clip (each only if the file exists), then the can prop (or its remover).
export function injectList(here, canProp, exists = existsSync) {
  const l = [here + '/kotone-life.js']
  if (exists(here + '/kotone-think.js')) l.push(here + '/kotone-think.js')
  if (exists(here + '/kotone-drag.js')) l.push(here + '/kotone-drag.js')
  if (exists(here + '/kotone-ragdoll.js')) l.push(here + '/kotone-ragdoll.js')
  if (exists(here + '/kotone-eyes.js')) l.push(here + '/kotone-eyes.js')   // PHYS3: eyes (and a little head) follow the mouse cursor (stage /cursor)
  if (exists(here + '/kotone-clip.js')) l.push(here + '/kotone-clip.js')
  if (exists(here + '/kotone-anchor.js')) l.push(here + '/kotone-anchor.js')   // FEETGLOW: feet -> stage /anchor (the HUD follows her feet)
  l.push(here + (canProp ? '/kotone-prop.js' : '/kotone-noprop.js'))
  return l
}
// INT5: fun.physics off sets window.__ktRagOff (kotone-ragdoll.js checks it every frame and drops a grab at once).
export const ragOffExpr = on => 'window.__ktRagOff=' + (on === false ? 'true' : 'false')
// AERONEO: style.accent reaches the page as window.__ktAccent ('icy' | 'mint' | 'lavender'); kotone-life.js and kotone-think.js read it when they install.
// DIRECTOR-1: 'icy' is the default; anything unknown is icy.
export const accentExpr = a => 'window.__ktAccent=' + (a === 'lavender' ? "'lavender'" : a === 'mint' ? "'mint'" : "'icy'")
// PHYS3: fun.eyeFollow off sets window.__ktEyeOff (kotone-eyes.js checks it every frame; eyes and head glide back to where AIRI has them).
export const eyeOffExpr = on => 'window.__ktEyeOff=' + (on === false ? 'true' : 'false')
// DIRECTOR-1 (FEEL): fun.stretch off -> no rubber band; sound.impacts or sound.uiSounds off -> the page sends no /sfx
export const stretchOffExpr = on => 'window.__ktStretchOff=' + (on === false ? 'true' : 'false')
export const sfxOffExpr = on => 'window.__ktSfxOff=' + (on === false ? 'true' : 'false')
function syncSparkles() { let on = true, phys = true, eyes = true, acc = 'icy', str = true, sfx = true; try { const st = loadSettings(HERE); on = st.fun.sparkles; phys = st.fun.physics; eyes = st.fun.eyeFollow; acc = st.style.accent; str = st.fun.stretch !== false; sfx = st.sound.impacts !== false && st.sound.uiSounds !== false && st.sound.chime !== false } catch {} return cdpEval(sparklesExpr(on) + ';' + ragOffExpr(phys) + ';' + eyeOffExpr(eyes) + ';' + accentExpr(acc) + ';' + stretchOffExpr(str) + ';' + sfxOffExpr(sfx)) }
// PRESENCE: hush. One small page hook, installed in-process (no file, no cdp.mjs start): it remembers every audio source the page starts, so
// window.__ktHush(ms) can stop them all at once and, for ms after, stops any new one the moment it starts (the rest of the hushed line's audio).
// A muted source is started and stopped (never skipped), so AIRI's own playback queue still gets its 'ended' and never stalls. Text is untouched.
export const HUSH_INSTALL = "(()=>{try{if(window.__ktHushV)return 'ok';window.__ktHushV=1;const live=new Set();let until=0;const now=()=>Date.now();" +
  "const AP=window.AudioBufferSourceNode&&AudioBufferSourceNode.prototype;if(AP&&AP.start){const st=AP.start;AP.start=function(){const r=st.apply(this,arguments);" +
  "if(now()<until){try{this.stop(0)}catch(e){}}else{live.add(this);try{this.addEventListener('ended',()=>live.delete(this))}catch(e){}}return r}}" +
  "const MP=window.HTMLMediaElement&&HTMLMediaElement.prototype;if(MP&&MP.play){const pl=MP.play;MP.play=function(){const r=pl.apply(this,arguments);" +
  "if(now()<until){try{this.pause();this.dispatchEvent(new Event('ended'))}catch(e){}}else live.add(this);return r}}" +
  "window.__ktHush=ms=>{until=now()+Math.max(0,Math.min(60000,+ms||20000));let n=0;for(const s of live){try{if(s.stop)s.stop(0);else{s.pause();s.dispatchEvent(new Event('ended'))}n++}catch(e){}}live.clear();return n};" +
  "window.__ktHushEnd=()=>{until=0;return true};return 'installed'}catch(e){return 'error'}})()"
export const hushExpr = ms => `(${HUSH_INSTALL},window.__ktHush(${Math.max(0, Math.min(60000, Math.round(Number(ms) || 20000)))}))`
let injecting = null   // the chain that is running now (a Promise), so the page watch never starts a second one
function injectAll() {
  if (NO_AIRI) return Promise.resolve()
  if (injecting) return injecting
  syncSparkles()   // in-process, lands before the first injected file runs
  cdpEval(HUSH_INSTALL)   // PRESENCE: the hush hook (idempotent)
  let canProp = true; try { canProp = loadSettings(HERE).fun.canProp } catch {}
  const files = injectList(HERE, canProp)
  injecting = new Promise(done => {
    const next = i => {
      if (i >= files.length) { injecting = null; return done() }
      if (CDP_SEAM) { let src = ''; try { src = readFileSync(files[i], 'utf8') } catch {} cdpEval(src).then(() => next(i + 1), () => next(i + 1)); return }
      execFile(process.execPath, [HERE + '/cdp.mjs', '@' + files[i], 'synced-leader'], { timeout: 15000 }, () => next(i + 1))
    }
    next(0)
  })
  return injecting
}

// ICYWHITE (Dec 18): the page scripts (life, think, drag, ragdoll, clip, anchor, prop) live in AIRI's page, so a page reload or an AIRI
// restart drops them, and until now they came back only with the next spoken line. Every PAGE_WATCH_MS the bridge asks the avatar page
// one cheap question (one /json fetch + one evaluate). 'missing' = the page is up (app + canvas) but window.__ktPost / __ktLifeV are gone:
// inject again, then wait 20 s, 40 s, 80 s ... (at most 5 min) before the next try while it stays missing. 'ok' resets the back-off.
export const PAGE_PROBE = "(()=>{try{if(Array.isArray(window.__ktPost)&&window.__ktLifeV>0)return 'ok';const c=document.querySelector('canvas');return document.querySelector('#app')&&c&&c.clientWidth>0?'missing':'notready'}catch(e){return 'error'}})()"
export function pageWatchDue(s, now) {   // pure: 'idle' | 'wait' | 'inject'
  if (s.probe !== 'missing') return 'idle'
  if (s.injecting) return 'wait'
  if (s.lastInject && now - s.lastInject < s.cooldown) return 'wait'
  return 'inject'
}
export const pageCooldown = tries => Math.min(300000, 20000 * 2 ** Math.max(0, Math.min(4, tries - 1)))
const PAGE_WATCH_MS = Number(process.env.KOTONE_PAGE_WATCH_MS || 10000)
const page = { probe: '', lastInject: 0, tries: 0, injects: 0 }
async function pageWatchTick() {
  const r = await cdpEval(PAGE_PROBE)
  const probe = !r.airi ? 'nopage' : (r.ok ? String(r.value) : 'error')
  if (probe !== page.probe) { if (page.probe || probe !== 'ok') log('AIRI page scripts:', probe); page.probe = probe }
  if (probe === 'ok') { page.tries = 0; page.lastInject = 0; return }   // a later loss is injected at once
  if (pageWatchDue({ probe, injecting: !!injecting, lastInject: page.lastInject, cooldown: pageCooldown(page.tries) }, Date.now()) !== 'inject') return
  page.tries++; page.injects++; page.lastInject = Date.now()
  log('AIRI page lost the injected scripts (reload or restart); injecting again (' + page.tries + ')')
  injectAll()
}

// SEND-1: one-shot background jobs (claude -p) run in the temp folder. Nobody can answer them: they are not spoken and never become the reply target.
const TEMP = tmpdir().replace(/[\\/]+$/, '').toLowerCase()
export const isJob = s => !!s && (s.entry === 'sdk-cli' || String(s.cwd || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase() === TEMP)
// One line. Answers {queued:true, shown:true} | {queued:true, shown:false, why} | {queued:false} (empty text only).
async function say(raw, source, opts = {}) {
  const src = source && typeof source === 'object' ? source : null
  if (isJob(src)) { log('Background job, not said:', String(raw).slice(0, 60)); return { queued: true, shown: false, why: 'job' } }
  const o = sourceInfo(src)
  const plain = speakable(raw)
  let settings = null; try { settings = loadSettings(HERE) } catch {}
  const d = plain ? await decide({ force: opts.force, source: src, mid: opts.mid }, settings, () => askStageOnscreen(o), askStagePresence) : { shown: false, why: 'empty' }
  try { appendFileSync(HERE + '/origins.log', new Date().toLocaleTimeString() + ' ' + JSON.stringify(d.shown ? o : { ...o, shown: false }) + ' :: ' + String(raw).slice(0, 70).replace(/\s+/g, ' ') + (d.shown ? '' : ' (held)') + '\n') } catch {}
  // Full text of every line, shown or held, so Celeste's chat panel can read what each chat said (hub/chats.mjs).
  try { appendFileSync(HERE + '/spoken.jsonl', JSON.stringify({ at: Date.now(), name: o.name || o.folder || '', link: o.link || '', kind: o.kind, text: String(raw).slice(0, 6000), shown: d.shown }) + '\n') } catch {}
  if (!plain) return { queued: false }
  if (!d.shown) {
    log('Held (' + d.why + '):', plain.slice(0, 60))
    if (d.why === 'game') stagePost('/missed?from=' + encodeURIComponent(String(o.name || o.folder || '').slice(0, 60)), plain.slice(0, 600).replace(/\s*\n\s*/g, ' '))   // the stage tells the user what came in once the game is over; SHIP: it names the chat (no name = not spoken)
    return { queued: true, shown: false, why: d.why }
  }
  if (d.mode === 'text') {   // PRESENCE: a mid-turn line as text only: straight to the stage pill, never to AIRI (no voice)
    lastSource = src
    const line = plain.length > 160 ? plain.slice(0, 157).replace(/\s+\S*$/, '') + '...' : plain
    log('Text only' + (d.route === 'bead' ? ' (bead)' : '') + ':', line.slice(0, 80))
    stagePost('/saytext', textSecs(line).toFixed(1) + '\n' + line)
    return { queued: true, shown: true, mode: 'text', route: d.route }
  }
  const text = stylize(plain)
  if (!text) return { queued: false }
  lastSource = src            // only a line she actually speaks changes what /source (tag, reply target) reports
  if (NO_AIRI && !process.env.KOTONE_FAKE_AIRI) overlay.push(text)   // SPOT-1: the avatar app takes it from /next
  else { pending.push(text); if (process.env.KOTONE_OVERLAY === '1') overlay.push(text) }
  log('Reply queued' + (d.route === 'bead' ? ' (bead)' : '') + ':', text.slice(0, 80) + (text.length > 80 ? '…' : ''))
  if (!NO_AIRI) injectAll()
  let m = mood(plain)
  try { const f = settings.fun; if ((m === 'dance' && f.dances === false) || (m === 'sad' && f.sadPose === false)) m = null } catch {}
  if (m) react(m, text)
  if (!NO_AIRI || process.env.KOTONE_FAKE_AIRI) nudge()
  return { queued: true, shown: true, mode: 'voice', route: d.route }
}
// Lines are handled one at a time so two that arrive together keep their order.
let sayChain = Promise.resolve()
const sayQueued = (raw, source, opts) => { const p = sayChain.then(() => say(raw, source, opts)); sayChain = p.catch(() => {}); return p }

const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)) }
const readBody = req => new Promise(r => { let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) req.destroy() }); req.on('end', () => r(b)) })

const NO_SERVE = process.env.KOTONE_NO_SERVE === '1'   // test seam: import the pure functions without a server or AIRI
if (!NO_SERVE) http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', '*')
  if (req.method === 'OPTIONS') return res.end()
  const url = req.url.split('?')[0].replace(/\/+$/, '')
  if (await handleSettings(req, res, HERE)) { if (req.method === 'POST' && url === '/settings') syncSparkles(); return }

  if (req.method === 'POST' && url === '/say') {
    const body = await readBody(req)
    let text = body
    try { const j = JSON.parse(body); if (typeof j.text === 'string') text = j.text } catch {}
    let source = null, mid = false, force = false
    try { const j = JSON.parse(body); source = j.source; mid = j.mid === true; force = j.force === true } catch {}
    let out; try { out = await sayQueued(text, source, { mid, force }) } catch (e) { log('say failed', e && e.message); out = { queued: false } }
    return json(res, 200, out)
  }
  // BOXCHAT-1: Heard spoke this line itself (no AIRI): keep it with its chat, so the box names the right one and the history has it.
  if (req.method === 'POST' && url === '/spoke') {
    let j = {}; try { j = JSON.parse(await readBody(req) || '{}') } catch {}
    const text = String(j.text || '').trim(), src = j.source && typeof j.source === 'object' ? j.source : null
    if (!text) return json(res, 400, { ok: false })
    const o = sourceInfo(src); lastSource = src
    try { appendFileSync(HERE + '/spoken.jsonl', JSON.stringify({ at: Date.now(), name: o.name || o.folder || '', link: o.link || '', kind: o.kind, text: text.slice(0, 6000), shown: true, by: 'heard' }) + '\n') } catch {}
    return json(res, 200, { ok: true, name: o.name || o.folder || '', link: o.link || '' })
  }
  if (req.method === 'POST' && url === '/think') {
    let on = false
    try { const j = JSON.parse(await readBody(req)); on = j.on === true || j.on === 1 || j.on === 'true' } catch {}
    return json(res, 200, { on, ...(await cdpEval(thinkExpr(on))) })
  }
  // PRESENCE: hush = stop talking now, keep the words. Body {ms?, from?}. ms: how long new audio of that line is stopped (default 20 s).
  // from 'stage' = the stage asked (click, tray, mic): it has pinned the text already. Anything else also tells the stage to pin.
  if (req.method === 'POST' && url === '/hush') {
    const t0 = Date.now()
    let j = {}; try { j = JSON.parse(await readBody(req) || '{}') } catch {}
    const ms = Number(j.ms) > 0 ? Number(j.ms) : 20000
    let voice = false
    if (airi && fakeVoice.startedAt && !fakeVoice.stoppedAt) { clearTimeout(fakeVoice.timer); fakeVoice.stoppedAt = Date.now(); voice = true }
    fakeVoice.hushes++
    const page = CDP_SEAM || !NO_AIRI ? await cdpEval(hushExpr(ms)) : { ok: true, airi: false }
    if (j.from !== 'stage') stagePost('/hush?from=bridge', '')
    log('Hush' + (j.from ? ' (' + j.from + ')' : '') + ':', 'page', page.ok ? 'ok' : (page.error || 'no'), 'stopped', page.value ?? (voice ? 1 : 0))
    return json(res, 200, { ok: true, ms: Date.now() - t0, stopped: page.value ?? (voice ? 1 : 0), page: !!page.airi })
  }
  if (req.method === 'GET' && url === '/hush/state') {
    const { timer, ...v } = fakeVoice
    return json(res, 200, v)
  }
  if (req.method === 'POST' && url === '/fade') {
    let a = null
    try { a = fadeArgs(JSON.parse(await readBody(req))) } catch {}
    if (!a) return json(res, 400, { ok: false, error: 'opacity 0..1 needed' })
    return json(res, 200, { ...a, ...(await cdpEval(fadeExpr(a))) })
  }
  if (req.method === 'GET' && url === '/source') return json(res, 200, sourceInfo())
  if (req.method === 'GET' && url.startsWith('/linkfor')) return json(res, 200, { link: linkFor(new URL(req.url, 'http://x').searchParams.get('title')) })
  if (req.method === 'GET' && url === '/next') {
    const text = overlay.shift()
    if (!text) { res.statusCode = 204; return res.end() }
    return json(res, 200, { text })
  }
  if (req.method === 'GET' && url === '/status') return json(res, 200, { ok: true, anima: NO_AIRI, airi: !!airi?.isReady, pending: pending.length, waiting: overlay.length })
  if (req.method === 'GET' && url === '/pagewatch') return json(res, 200, { probe: page.probe, tries: page.tries, injects: page.injects, injecting: !!injecting })

  // OpenAI-compatible endpoints that AIRI uses as its "LLM".
  if (req.method === 'GET' && url === '/v1/models') {
    return json(res, 200, { object: 'list', data: [{ id: 'claude-relay', object: 'model', owned_by: 'kotone' }] })
  }
  if (req.method === 'POST' && url === '/v1/chat/completions') {
    let stream = false
    try { stream = !!JSON.parse(await readBody(req)).stream } catch {}
    const content = pending.shift() ?? ''
    pullAt = Date.now(); renudges = 0   // SPEECH: AIRI took a line (renudge watch)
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

if (!NO_SERVE && (!NO_AIRI || process.env.KOTONE_FAKE_AIRI)) connectAiri()
if (!NO_SERVE && !NO_AIRI) { const pw = setInterval(() => { pageWatchTick().catch(() => {}) }, PAGE_WATCH_MS); pw.unref?.() }   // ICYWHITE page watch
