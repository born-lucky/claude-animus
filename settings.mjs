// Kotone settings: page + JSON API for the bridge.
//   GET  /settings           -> settings.html (from HERE)
//   GET  /settings/data      -> current settings (defaults merged in)
//   GET  /settings/defaults  -> default settings (used by "Reset to defaults")
//   POST /settings           -> save (whole or partial JSON); also writes voice.json and style.json
//   GET  /settings/monitors  -> [{index,name,primary,x,y,w,h}] (cached 30 s)
//   POST /settings/test      -> speaks a short test line through the bridge's /say
// No npm dependencies.
import http from 'node:http'
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { join } from 'node:path'

export const DEFAULTS = Object.freeze({
  stage: { enabled: true, monitor: 'primary', side: 'right', scale: 1, subtitles: true, subtitleSize: 22 },
  reply: { enabled: true, hotkey: 'Ctrl+Alt+R', autoSendTerminal: true, showSource: true },
  listen: { enabled: false, ctrlTalk: true, hold: true, holdKey: 'RControlKey', wake: false, wakeWord: 'anima', autoSend: true, waitSecs: 6, mic: '', model: 'small.en' },
  sound: { chime: true, chimeVolume: 0.3, duck: true, duckLevel: 0.08 },
  voice: { mix: { af_heart: 0.5, af_bella: 0.3, af_nicole: 0.2 }, pitch: 1.06, speed: 1.05 },
  fun: { dances: true, sadPose: true, canProp: true },
  style: { simplify: true },
  bringup: { enabled: true, monitor: 'same', highlight: true },
  reader: { enabled: true },
})
export const RESERVED_HOTKEYS = []
const VOICES = ['af_heart', 'af_bella', 'af_nicole']
const TEST_TEXT = 'Hi! This is how the voice sounds now.'

const clone = o => JSON.parse(JSON.stringify(o))
const isObj = v => v && typeof v === 'object' && !Array.isArray(v)
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d

// ---------- files ----------
function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) } catch { return null }
}
function writeAtomic(file, text) {
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp'
  writeFileSync(tmp, text, 'utf8')
  // Windows can refuse the rename while another process has the target open; retry briefly.
  for (let i = 0; i < 6; i++) {
    try { renameSync(tmp, file); return } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { unlinkSync(tmp) } catch {} throw e }
      const until = Date.now() + 40 * (i + 1); while (Date.now() < until) { /* short wait */ }
    }
  }
  try { writeFileSync(file, text, 'utf8') } finally { try { unlinkSync(tmp) } catch {} }
}

// ---------- validation ----------
const num = (v, lo, hi, def) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? round(Math.min(hi, Math.max(lo, n))) : def
}
const bool = (v, def) => typeof v === 'boolean' ? v : def

const MODS = ['Ctrl', 'Alt', 'Shift', 'Win']
// Canonical form "Ctrl+Alt+Shift+Win+Key"; null if invalid (needs Ctrl/Alt/Win and exactly one non-modifier key).
export function normalizeHotkey(s) {
  if (typeof s !== 'string') return null
  const parts = s.split('+').map(p => p.trim()).filter(Boolean)
  const alias = { control: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', win: 'Win', meta: 'Win', super: 'Win' }
  const mods = new Set(); const keys = []
  for (const p of parts) {
    const m = alias[p.toLowerCase()]
    if (m) mods.add(m); else keys.push(p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1))
  }
  if (keys.length !== 1 || !/^[A-Za-z0-9]{1,12}$/.test(keys[0])) return null
  if (!mods.has('Ctrl') && !mods.has('Alt') && !mods.has('Win')) return null
  return [...MODS.filter(m => mods.has(m)), keys[0]].join('+')
}

function sanitizeKnown(input, base = DEFAULTS) {
  const i = isObj(input) ? input : {}
  const b = base
  const g = k => isObj(i[k]) ? i[k] : {}
  const st = g('stage'), rp = g('reply'), sd = g('sound'), vc = g('voice'), fn = g('fun'), sy = g('style'), ls = g('listen'), bu = g('bringup')

  let monitor = st.monitor
  if (monitor === 'primary') { /* ok */ }
  else if (Number.isInteger(+monitor) && +monitor >= 0 && +monitor < 16 && monitor !== '' && monitor !== null && typeof monitor !== 'boolean') monitor = +monitor
  else monitor = b.stage.monitor

  let hotkey = normalizeHotkey(rp.hotkey)
  if (!hotkey || RESERVED_HOTKEYS.includes(hotkey)) hotkey = b.reply.hotkey

  const mixIn = isObj(vc.mix) ? vc.mix : b.voice.mix
  const raw = {}; let sum = 0
  for (const n of VOICES) { raw[n] = num(mixIn[n], 0, 1, 0); sum += raw[n] }
  let mix
  if (sum <= 0) mix = clone(b.voice.mix)
  else { mix = {}; for (const n of VOICES) mix[n] = round(raw[n] / sum) }

  return {
    stage: {
      enabled: bool(st.enabled, b.stage.enabled),
      gameMode: bool(st.gameMode, true),
      closeAiriWindows: bool(st.closeAiriWindows, true),
      monitor,
      side: st.side === 'left' || st.side === 'right' ? st.side : b.stage.side,
      scale: num(st.scale, 0.6, 1.4, b.stage.scale),
      subtitles: bool(st.subtitles, b.stage.subtitles),
      subtitleSize: Math.round(num(st.subtitleSize, 14, 36, b.stage.subtitleSize)),
    },
    reply: {
      enabled: bool(rp.enabled, b.reply.enabled),
      hotkey,
      autoSendTerminal: bool(rp.autoSendTerminal, b.reply.autoSendTerminal),
      showSource: bool(rp.showSource, b.reply.showSource),
    },
    listen: {
      enabled: bool(ls.enabled, b.listen.enabled),
      ctrlTalk: bool(ls.ctrlTalk, b.listen.ctrlTalk),
      hold: bool(ls.hold, b.listen.hold),
      holdKey: ['RControlKey', 'RMenu', 'F8', 'F9', 'F10', 'Ctrl+Alt+Space', 'Pause'].includes(ls.holdKey) ? ls.holdKey : b.listen.holdKey,
      wake: bool(ls.wake, b.listen.wake),
      wakeWord: typeof ls.wakeWord === 'string' && /^[a-z]{3,16}$/.test(ls.wakeWord.trim().toLowerCase()) ? ls.wakeWord.trim().toLowerCase() : b.listen.wakeWord,
      autoSend: bool(ls.autoSend, b.listen.autoSend),
      waitSecs: Math.round(num(ls.waitSecs, 3, 15, b.listen.waitSecs)),
      mic: typeof ls.mic === 'string' && ls.mic.length <= 80 && !/[\u0000-\u001f"\\{}]/.test(ls.mic) ? ls.mic : b.listen.mic,
      model: ['tiny.en', 'base.en', 'small.en'].includes(ls.model) ? ls.model : b.listen.model,
    },
    sound: {
      chime: bool(sd.chime, b.sound.chime),
      chimeVolume: num(sd.chimeVolume, 0, 1, b.sound.chimeVolume),
      duck: bool(sd.duck, b.sound.duck),
      duckLevel: num(sd.duckLevel, 0, 0.5, b.sound.duckLevel),
    },
    voice: {
      mix,
      pitch: num(vc.pitch, 0.85, 1.2, b.voice.pitch),
      speed: num(vc.speed, 0.8, 1.3, b.voice.speed),
    },
    fun: {
      dances: bool(fn.dances, b.fun.dances),
      sadPose: bool(fn.sadPose, b.fun.sadPose),
      canProp: bool(fn.canProp, b.fun.canProp),
    },
    style: { simplify: bool(sy.simplify, b.style.simplify) },
    bringup: {
      enabled: bool(bu.enabled, b.bringup.enabled),
      monitor: ['same', 'left'].includes(bu.monitor) ? bu.monitor : b.bringup.monitor,
      highlight: bool(bu.highlight, b.bringup.highlight),
    },
    reader: { enabled: bool(g('reader').enabled, b.reader.enabled) },
  }
}

// Deep-merge b over a (objects only; arrays/scalars replace).
function merge(a, b) {
  if (!isObj(a) || !isObj(b)) return b === undefined ? a : b
  const o = { ...a }
  for (const k of Object.keys(b)) o[k] = k === 'mix' ? b[k] : merge(a[k], b[k])
  return o
}

// ---------- load / save ----------
export function loadSettings(HERE) {
  const saved = readJson(join(HERE, 'settings.json'))
  if (saved) return sanitize(merge(clone(DEFAULTS), saved))
  // First run: start from what voice.json / style.json say today.
  const v = readJson(join(HERE, 'voice.json')) || {}, s = readJson(join(HERE, 'style.json')) || {}
  const seed = { voice: { mix: v.mix, pitch: v.pitch, speed: v.speed }, sound: { duck: v.duck, duckLevel: v.duck_level }, style: { simplify: s.simplify } }
  return sanitize(merge(clone(DEFAULTS), seed))
}

export function saveSettings(HERE, input) {
  const cur = loadSettings(HERE)
  const next = sanitize(merge(cur, isObj(input) ? input : {}), cur)
  writeAtomic(join(HERE, 'settings.json'), JSON.stringify(next, null, 2) + '\n')
  // Write-through for the voice server (reads voice.json on every speak) and the bridge's style.json.
  const vf = join(HERE, 'voice.json'), v = readJson(vf) || {}
  Object.assign(v, { mix: next.voice.mix, pitch: next.voice.pitch, speed: next.voice.speed, duck: next.sound.duck, duck_level: next.sound.duckLevel })
  writeAtomic(vf, JSON.stringify(v))
  const sf = join(HERE, 'style.json'), s = readJson(sf) || {}
  s.simplify = next.style.simplify
  writeAtomic(sf, JSON.stringify(s, null, 2) + '\n')
  return next
}

// ---------- monitors ----------
const PS = 'Add-Type -AssemblyName System.Windows.Forms; $s = [System.Windows.Forms.Screen]::AllScreens; ' +
  '$r = for ($i = 0; $i -lt $s.Length; $i++) { $b = $s[$i].Bounds; [pscustomobject]@{ index = $i; name = $s[$i].DeviceName; primary = $s[$i].Primary; x = $b.X; y = $b.Y; w = $b.Width; h = $b.Height } }; ' +
  'ConvertTo-Json -InputObject @($r) -Compress'
const FALLBACK_MONITORS = [{ index: 0, name: 'Display 1', primary: true, x: 0, y: 0, w: 1920, h: 1080 }]
let monCache = { at: 0, list: null }
function cleanMonitors(list) {
  const arr = Array.isArray(list) ? list : isObj(list) ? [list] : []
  return arr.map((m, k) => ({
    index: Number.isInteger(m.index) ? m.index : k,
    name: String(m.name || '').replace(/^\\\\\.\\DISPLAY(\d+)$/i, 'Display $1') || 'Display ' + (k + 1),
    primary: !!m.primary, x: +m.x || 0, y: +m.y || 0, w: +m.w || 0, h: +m.h || 0,
  }))
}
export function getMonitors() {
  if (monCache.list && Date.now() - monCache.at < 30000) return Promise.resolve(monCache.list)
  if (process.platform !== 'win32') return Promise.resolve(FALLBACK_MONITORS)
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS], { timeout: 8000, windowsHide: true }, (e, out) => {
      let list = null
      if (!e) { try { list = cleanMonitors(JSON.parse(String(out).trim())) } catch {} }
      if (list && list.length) { monCache = { at: Date.now(), list }; resolve(list) }
      else resolve(monCache.list || FALLBACK_MONITORS)
    })
  })
}

// ---------- test voice ----------
function postSay(text) {
  const port = +process.env.KOTONE_PORT || 8765
  const body = JSON.stringify({ text })
  return new Promise(resolve => {
    const rq = http.request({ host: '127.0.0.1', port, path: '/say', method: 'POST', timeout: 5000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, r => {
      let b = ''; r.on('data', c => b += c); r.on('end', () => { let j = null; try { j = JSON.parse(b) } catch {} resolve({ ok: r.statusCode === 200, status: r.statusCode, ...(j || {}) }) })
    })
    rq.on('timeout', () => rq.destroy(new Error('timeout')))
    rq.on('error', e => resolve({ ok: false, error: e.message }))
    rq.end(body)
  })
}

// ---------- HTTP ----------
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)) }
const readBody = req => new Promise((resolve, reject) => {
  let b = ''; req.setEncoding('utf8')
  req.on('data', c => { b += c; if (b.length > 1e5) { reject(new Error('too large')); req.destroy() } })
  req.on('end', () => resolve(b)); req.on('error', reject)
})

export async function handleSettings(req, res, HERE) {
  const path = String(req.url || '').split('?')[0].replace(/\/+$/, '')
  if (path !== '/settings' && !path.startsWith('/settings/')) return false
  const m = req.method
  try {
    if (m === 'GET' && path === '/settings') {
      let html
      try { html = readFileSync(join(HERE, 'settings.html')) } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('settings.html not found'); return true }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(html); return true
    }
    if (m === 'GET' && path === '/settings/data') { send(res, 200, loadSettings(HERE)); return true }
    if (m === 'GET' && path === '/settings/defaults') { send(res, 200, DEFAULTS); return true }
    if (m === 'POST' && path === '/settings') {
      let input
      try { input = JSON.parse((await readBody(req)).replace(/^﻿/, '')) } catch { send(res, 400, { error: 'invalid JSON' }); return true }
      if (!isObj(input)) { send(res, 400, { error: 'expected an object' }); return true }
      send(res, 200, saveSettings(HERE, input)); return true
    }
    if (m === 'GET' && path === '/settings/monitors') { send(res, 200, await getMonitors()); return true }
    if (m === 'POST' && path === '/settings/test') { const r = await postSay(TEST_TEXT); send(res, r.ok ? 200 : 502, r); return true }
    send(res, 404, { error: 'not found' }); return true
  } catch (e) {
    if (!res.headersSent) send(res, 500, { error: String(e && e.message || e) })
    return true
  }
}

// Keep settings this file doesn't know (other parts add their own keys). Known keys are still checked;
// unknown ones pass through as saved.
function keepUnknown(known, input) {
  if (!isObj(known) || !isObj(input)) return known
  for (const k of Object.keys(input)) {
    if (!(k in known)) known[k] = clone(input[k])
    else if (isObj(known[k]) && isObj(input[k])) keepUnknown(known[k], input[k])
  }
  return known
}
export function sanitize(input, base = DEFAULTS) {
  return keepUnknown(sanitizeKnown(input, base), isObj(input) ? input : {})
}
