// Anima's link to Anima Studio (workers and projects). No dependencies, no model call.
//   node studio.mjs voice "<text>" | summary | open
// Seams: ANIMA_STUDIO_URL (default http://127.0.0.1:8772), ANIMA_STUDIO_DIR (default %USERPROFILE%\Apps\AnimaStudio),
// KOTONE_STAGE_URL (game check before a window opens). Every failure gives { action:'unknown' } / null. Nothing here throws.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const URL_ = () => (process.env.ANIMA_STUDIO_URL || 'http://127.0.0.1:8772').replace(/\/+$/, '')
const DIR_ = () => process.env.ANIMA_STUDIO_DIR || join(process.env.USERPROFILE || '', 'Apps', 'AnimaStudio')
const STAGE_ = () => (process.env.KOTONE_STAGE_URL || 'http://127.0.0.1:8768').replace(/\/+$/, '')
export const TIMEOUT = 1500
const UNKNOWN = Object.freeze({ say: '', action: 'unknown' })

// One request with a hard deadline (covers connect, a slow answer and a stalled body). Resolves null on any failure.
function call(method, url, obj, ms = TIMEOUT, headers = { 'x-anima': '1' }) {
  return new Promise(res => {
    let done = false, r = null
    const end = v => { if (done) return; done = true; clearTimeout(t); try { r && r.destroy() } catch {} res(v) }
    const t = setTimeout(() => end(null), ms)
    try {
      const data = obj == null ? null : JSON.stringify(obj)
      const h = { ...headers }; if (data != null) { h['content-type'] = 'application/json'; h['content-length'] = Buffer.byteLength(data) }
      r = http.request(url, { method, headers: h }, x => {
        let b = ''; x.setEncoding('utf8')
        x.on('data', d => { b += d; if (b.length > 200000) end(null) })
        x.on('end', () => end(x.statusCode === 200 ? b : null)); x.on('error', () => end(null))
      })
      r.on('error', () => end(null)); r.end(data == null ? undefined : data)
    } catch { end(null) }
  })
}
const parse = t => { try { const j = JSON.parse(t); return j && typeof j === 'object' && !Array.isArray(j) ? j : null } catch { return null } }

// the user's words to the Studio's router. -> { say, action, ... }; action 'unknown' when it is not for the Studio or the Studio is away.
export async function voice(text) {
  const t = String(text == null ? '' : text).trim(); if (!t) return { ...UNKNOWN }
  const j = parse(await call('POST', URL_() + '/api/voice', { text: t }))
  if (!j || typeof j.action !== 'string' || !j.action) return { ...UNKNOWN }
  return { ...j, say: typeof j.say === 'string' ? j.say.trim() : '' }
}
// One-line status of workers and projects, or null.
export async function summary() {
  const j = parse(await call('GET', URL_() + '/api/summary'))
  return j && typeof j.say === 'string' && j.say.trim() ? j.say.trim() : null
}
// Opens the Studio window through its own script, hidden PowerShell. Never while a full-screen game is in front.
export async function open() {
  try {
    const g = await call('GET', STAGE_() + '/game', null, 600, {})
    if (g != null && g.trim() === '1') return { ok: false, why: 'game' }
    const ps1 = join(DIR_(), 'open-studio.ps1'); if (!existsSync(ps1)) return { ok: false, why: 'missing' }
    const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps1], { stdio: 'ignore', windowsHide: true })   // not detached: a console-less PowerShell ran the script without effect
    c.on('error', () => {}); c.unref()
    return { ok: true }
  } catch { return { ok: false, why: 'error' } }
}
// Shared display name: sets "animaName" in the Studio's config.json when it differs. Only that value changes, every other byte stays.
// The Studio reads config.json on every request, so it needs no restart.
export function syncName(name) {
  try {
    const n = String(name == null ? '' : name).trim(); if (!/^[A-Za-z]{3,16}$/.test(n)) return { ok: false, why: 'bad name' }
    const f = join(DIR_(), 'config.json'); if (!existsSync(f)) return { ok: false, why: 'absent' }
    const raw = readFileSync(f, 'utf8'), j = parse(raw.replace(/^\uFEFF/, '')); if (!j) return { ok: false, why: 'bad json' }
    if (j.animaName === n) return { ok: true, changed: false }
    const re = /("animaName"\s*:\s*)("(?:[^"\\]|\\.)*"|null|true|false|-?[\d.eE+-]+)/
    const out = re.test(raw) ? raw.replace(re, (m, k) => k + JSON.stringify(n)) : raw.replace(/\{(\s*)/, (m, ws) => '{' + ws + '"animaName": ' + JSON.stringify(n) + ',' + (ws || ' '))
    const back = parse(out.replace(/^\uFEFF/, '')); if (!back || back.animaName !== n) return { ok: false, why: 'no edit' }
    writeFileSync(f, out, 'utf8')   // raw text back as read: no BOM added, line ends kept
    return { ok: true, changed: true, was: j.animaName }
  } catch (e) { return { ok: false, why: String(e && e.message) } }
}

// ---- the cheap local gate: is this message about workers or projects at all? ----
const BASE = ['worker', 'workers', 'coder', 'coders', 'agent', 'agents', 'project', 'projects', 'studio', 'task', 'tasks']
const OTHER = /\b(chats?|conversations?|threads?)\b/i   // talk about Claude chats is Anima's own job (chats.mjs), never the Studio's
// Names the summary line lists: "<Project>: 2 workers. coder-1 is ... . art-2 needs you: ..."
export function namesFrom(say) {
  const out = new Set(), add = w => { w = String(w || '').toLowerCase().trim(); if (w.length >= 3 && w.length <= 40 && !/^(no|the|and|all)$/.test(w)) out.add(w) }
  const s = String(say || ''), c = s.indexOf(':')
  if (c > 0 && c <= 60) add(s.slice(0, c))
  for (const m of s.matchAll(/(?:^|[.:]\s+)([a-z0-9][a-z0-9-]{0,23}) (?:is|needs you|failed)\b/g)) { add(m[1]); add(m[1].replace(/-\d+$/, '')); add(m[1].replace(/-/g, ' ')) }
  return [...out]
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function gate(text, names = []) {
  const t = String(text || ''); if (!t.trim() || t.length > 600 || OTHER.test(t)) return false
  return [...BASE, ...names].some(w => new RegExp('(?<![A-Za-z0-9])' + esc(w) + '(?![A-Za-z0-9])', 'i').test(t))
}
// Names are kept for 60 s. A stale list is refreshed in the background, never waited for.
let names = [], namesAt = 0, namesBusy = false
export function knownNames() {
  if (!namesBusy && Date.now() - namesAt > 60000) {
    namesBusy = true
    summary().then(s => { names = s ? namesFrom(s) : []; namesAt = Date.now(); namesBusy = false }, () => { namesAt = Date.now(); namesBusy = false })
  }
  return names
}
export const wants = text => gate(text, knownNames())

// ---- command line ----
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, ...rest] = process.argv.slice(2)
  let out
  if (cmd === 'voice') { out = await voice(rest.join(' ')); if (out.action === 'open') out.opened = (await open()).ok }
  else if (cmd === 'summary') out = { say: (await summary()) || '', ok: false }
  else if (cmd === 'open') out = await open()
  else out = { error: 'usage: node studio.mjs voice "<text>" | summary | open' }
  if (cmd === 'summary') out.ok = !!out.say
  console.log(JSON.stringify(out))
}
