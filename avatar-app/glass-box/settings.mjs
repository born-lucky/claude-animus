// Kotone settings: page + JSON API for the bridge.
//   GET  /settings           -> settings.html (from HERE)
//   GET  /settings/data      -> current settings (defaults merged in)
//   GET  /settings/defaults  -> default settings (used by "Reset to defaults")
//   GET  /settings/schema    -> { "section.key": { type, default, min?, max?, options? } } for every key
//   POST /settings           -> save (whole or partial JSON); also writes voice.json and style.json
//   GET  /settings/monitors  -> [{index,name,primary,x,y,w,h}] (cached 30 s)
//   POST /settings/test      -> speaks a short test line through the bridge's /say
// No npm dependencies.
import http from 'node:http'
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { join } from 'node:path'

export const DEFAULTS = Object.freeze({
  // The assistant's name, changeable. listen.wakeWord always follows it (lowercased); "anima" wakes her whatever the name (listen_server.py).
  assistant: { name: 'Anima' },
  // stage.posX / posY / posMonitor (where the user dragged her) have no default: they are kept when present.
  // PRESENCE (DIRECTOR-1): presence 'always' = she stays on her spot, linger only times the pill; 'speak' = the old pop-up; 'min' = starts as the bead.
  // midText: mid-turn lines show as text only (no voice). hushKey: none by default (no global hotkey).
  stage: { enabled: true, gameMode: true, closeAiriWindows: true, popup: 'always', popupMid: false, presence: 'always', midText: true, hushKey: '', linger: 5, autoHideSecs: 180, glass: 0.55, taskbar: true,
    monitor: 'primary', side: 'right', scale: 1, subtitles: true, subtitleSize: 22,
    // SHIP: veil = the source mark shows no chat name (stream privacy); homeMonitor = where she lives (a saved spot elsewhere goes back home at start);
    // hoverPlatform = the pane and orb show on hover / while she speaks and fade after.
    veil: false, homeMonitor: 'cursor', boxPlace: 'top', hoverPlatform: true }, // BOXTOP-1: boxPlace top = top centre of the cursor's monitor, bottom = the old spot
  // SHIP: followDelay 0 = the platform rides on her 1:1 (attached); above 0 = the old wait-then-glide (seconds). raceMs = that glide. hoverGrace = s before it fades.
  hud: { followDelay: 0, raceMs: 600, hoverGrace: 1.5 },
  reply: { enabled: true, hotkey: 'Ctrl+Alt+R', autoSendTerminal: true, showSource: true },
  // hold is off by default: hold-to-talk on Right Ctrl collided with the user's Discord key.
  listen: { enabled: false, ctrlTalk: true, hold: false, holdKey: 'RControlKey', wake: false, wakeChime: true, wakeWord: 'anima', autoSend: true, talkPauseSend: false, talkPauseSecs: 2, waitSecs: 6, mic: 'headset', model: 'small.en' },
  sound: { chime: true, chimeVolume: 0.3, duck: true, duckLevel: 0.08, uiSounds: true, lineBoop: true, theme: 'christmas', impacts: true },
  voice: { mix: { af_heart: 0.5, af_bella: 0.3, af_nicole: 0.2 }, pitch: 1.06, speed: 1.05 },
  fun: { dances: true, sadPose: true, canProp: true, sparkles: true, physics: true, eyeFollow: true, stretch: true },
  // accent (AERONEO, DIRECTOR-1): the soft accent of the Aero Neo look, 'icy' (default), 'mint' or 'lavender'.
  style: { simplify: true, accent: 'icy' },
  reader: { enabled: true, web: true },
  summon: { tray: 'avatar', hotkey: '' },
  // What she tells the user by herself (hub/notify.mjs): a chat that starts to need them, a chat that finishes.
  updates: { needsYou: true, finished: true },
  // BRINGUP-1: a chat that needs the user is brought to this monitor, in front and topmost (bringup.ps1, need.ps1, hub notify). Off: enabled false or kotone\\bringup.off.
  bringup: { enabled: true, monitor: 'primary', topmost: true, topmostSecs: 20, maximize: true, cloud: true, point: true },
})
export const RESERVED_HOTKEYS = ['Ctrl+Alt+D']
const VOICES = ['af_heart', 'af_bella', 'af_nicole']
const POPUPS = ['offscreen', 'always', 'never']
const TRAYS = ['avatar', 'window']
const ACCENTS = ['icy', 'mint', 'lavender']
const PRESENCES = ['always', 'speak', 'min']
const BOX_PLACES = ['top', 'bottom'] // BOXTOP-1
const HOME_MONITORS = ['cursor', 'primary', 'middle', 'left', 'right'] // CURSORMON-1: cursor = the monitor with the mouse, each time she appears (default)
const THEMES = ['christmas', 'frost', 'plain']
const HOLD_KEYS = ['RControlKey', 'RMenu', 'F8', 'F9', 'F10', 'Ctrl+Alt+Space', 'Pause']
const MODELS = ['tiny.en', 'base.en', 'small.en']

// GET /settings/schema: one entry per key ("section.key"), for the Options page.
// type: bool | number | int | enum | hotkey | string | monitor. Numbers carry min/max, enums carry options.
const D = DEFAULTS
export const SCHEMA = Object.freeze({
  'assistant.name': { type: 'string', default: D.assistant.name, pattern: '^[A-Za-z]{3,16}$' },
  'stage.enabled': { type: 'bool', default: D.stage.enabled },
  'stage.gameMode': { type: 'bool', default: D.stage.gameMode },
  'stage.closeAiriWindows': { type: 'bool', default: D.stage.closeAiriWindows },
  'stage.monitor': { type: 'monitor', default: D.stage.monitor, min: 0, max: 15, options: ['primary', 'active'] },
  'stage.side': { type: 'enum', default: D.stage.side, options: ['left', 'right'] },
  'stage.scale': { type: 'number', default: D.stage.scale, min: 0.6, max: 1.4 },
  'stage.subtitles': { type: 'bool', default: D.stage.subtitles },
  'stage.subtitleSize': { type: 'int', default: D.stage.subtitleSize, min: 14, max: 36 },
  'stage.popup': { type: 'enum', default: D.stage.popup, options: POPUPS },
  'stage.popupMid': { type: 'bool', default: D.stage.popupMid },
  'stage.presence': { type: 'enum', default: D.stage.presence, options: PRESENCES },
  'stage.midText': { type: 'bool', default: D.stage.midText },
  'stage.hushKey': { type: 'hotkey', default: D.stage.hushKey, allowEmpty: true, reserved: RESERVED_HOTKEYS },
  'stage.taskbar': { type: 'bool', default: D.stage.taskbar },
  'stage.veil': { type: 'bool', default: D.stage.veil },
  'stage.homeMonitor': { type: 'enum', default: D.stage.homeMonitor, options: HOME_MONITORS },
  'stage.boxPlace': { type: 'enum', default: D.stage.boxPlace, options: BOX_PLACES },
  'stage.hoverPlatform': { type: 'bool', default: D.stage.hoverPlatform },
  'hud.followDelay': { type: 'number', default: D.hud.followDelay, min: 0, max: 5 },
  'hud.raceMs': { type: 'int', default: D.hud.raceMs, min: 150, max: 3000 },
  'hud.hoverGrace': { type: 'number', default: D.hud.hoverGrace, min: 0.3, max: 10 },
  'stage.autoHideSecs': { type: 'int', default: D.stage.autoHideSecs, min: 0, max: 3600 },   // HIDE-1: quiet seconds before she and the box fade away; 0 = never
  'stage.linger': { type: 'number', default: D.stage.linger, min: 2, max: 20 },
  'stage.glass': { type: 'number', default: D.stage.glass, min: 0.2, max: 0.95 },
  'stage.posX': { type: 'int', default: null, min: -20000, max: 20000, optional: true },
  'stage.posY': { type: 'int', default: null, min: -20000, max: 20000, optional: true },
  'stage.posMonitor': { type: 'string', default: null, optional: true },
  'reply.enabled': { type: 'bool', default: D.reply.enabled },
  'reply.hotkey': { type: 'hotkey', default: D.reply.hotkey, reserved: RESERVED_HOTKEYS },
  'reply.autoSendTerminal': { type: 'bool', default: D.reply.autoSendTerminal },
  'reply.showSource': { type: 'bool', default: D.reply.showSource },
  'listen.enabled': { type: 'bool', default: D.listen.enabled },
  'listen.ctrlTalk': { type: 'bool', default: D.listen.ctrlTalk },
  'listen.hold': { type: 'bool', default: D.listen.hold },
  'listen.holdKey': { type: 'enum', default: D.listen.holdKey, options: HOLD_KEYS },
  'listen.wake': { type: 'bool', default: D.listen.wake },
  'listen.wakeChime': { type: 'bool', default: D.listen.wakeChime },
  'listen.wakeWord': { type: 'string', default: D.listen.wakeWord, pattern: '^[a-z]{3,16}$', follows: 'assistant.name' },
  'listen.autoSend': { type: 'bool', default: D.listen.autoSend },
  'listen.talkPauseSend': { type: 'bool', default: D.listen.talkPauseSend },   // a pause after speech sends it; off = only the end tap does
  'listen.talkPauseSecs': { type: 'number', default: D.listen.talkPauseSecs, min: 0.8, max: 10 },
  'listen.waitSecs': { type: 'int', default: D.listen.waitSecs, min: 3, max: 15 },
  'listen.mic': { type: 'string', default: D.listen.mic, maxLength: 80 },
  'listen.model': { type: 'enum', default: D.listen.model, options: MODELS },
  'sound.chime': { type: 'bool', default: D.sound.chime },
  'sound.chimeVolume': { type: 'number', default: D.sound.chimeVolume, min: 0, max: 1 },
  'sound.duck': { type: 'bool', default: D.sound.duck },
  'sound.duckLevel': { type: 'number', default: D.sound.duckLevel, min: 0, max: 0.5 },
  'sound.uiSounds': { type: 'bool', default: D.sound.uiSounds },
  'sound.lineBoop': { type: 'bool', default: D.sound.lineBoop },
  'sound.theme': { type: 'enum', default: D.sound.theme, options: THEMES },
  'sound.impacts': { type: 'bool', default: D.sound.impacts },
  'voice.mix.af_heart': { type: 'number', default: D.voice.mix.af_heart, min: 0, max: 1 },
  'voice.mix.af_bella': { type: 'number', default: D.voice.mix.af_bella, min: 0, max: 1 },
  'voice.mix.af_nicole': { type: 'number', default: D.voice.mix.af_nicole, min: 0, max: 1 },
  'voice.pitch': { type: 'number', default: D.voice.pitch, min: 0.85, max: 1.2 },
  'voice.speed': { type: 'number', default: D.voice.speed, min: 0.8, max: 1.3 },
  'fun.dances': { type: 'bool', default: D.fun.dances },
  'fun.sadPose': { type: 'bool', default: D.fun.sadPose },
  'fun.canProp': { type: 'bool', default: D.fun.canProp },
  'fun.sparkles': { type: 'bool', default: D.fun.sparkles },
  'fun.physics': { type: 'bool', default: D.fun.physics },
  'fun.eyeFollow': { type: 'bool', default: D.fun.eyeFollow },
  'fun.stretch': { type: 'bool', default: D.fun.stretch },
  'style.simplify': { type: 'bool', default: D.style.simplify },
  'style.accent': { type: 'enum', default: D.style.accent, options: ACCENTS },
  'reader.enabled': { type: 'bool', default: D.reader.enabled },
  'reader.web': { type: 'bool', default: D.reader.web },
  'summon.tray': { type: 'enum', default: D.summon.tray, options: TRAYS },
  'summon.hotkey': { type: 'hotkey', default: D.summon.hotkey, allowEmpty: true, reserved: RESERVED_HOTKEYS },
  'updates.needsYou': { type: 'bool', default: D.updates.needsYou },
  'updates.finished': { type: 'bool', default: D.updates.finished },
  'bringup.enabled': { type: 'bool', default: D.bringup.enabled },
  'bringup.cloud': { type: 'bool', default: D.bringup.cloud },
})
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
  const st = g('stage'), rp = g('reply'), sd = g('sound'), vc = g('voice'), fn = g('fun'), sy = g('style'), ls = g('listen'), rd = g('reader'), sm = g('summon'), up = g('updates')
  const bst = b.stage || {}, bsd = b.sound || {}, bfn = b.fun || {}, brd = b.reader || DEFAULTS.reader, bsm = b.summon || DEFAULTS.summon, bup = b.updates || DEFAULTS.updates
  const pick = (v, list, def) => list.includes(v) ? v : (list.includes(def) ? def : list[0])
  const holdKey = HOLD_KEYS.includes(ls.holdKey) ? ls.holdKey : b.listen.holdKey
  // Her name: 3 to 16 letters, kept as typed. The wake word is the same word in lower case, never set on its own.
  const as = g('assistant'), nameOk = v => typeof v === 'string' && /^[A-Za-z]{3,16}$/.test(v.trim())
  const name = nameOk(as.name) ? as.name.trim() : nameOk((b.assistant || {}).name) ? b.assistant.name.trim() : DEFAULTS.assistant.name

  // Where the user dragged her: kept exactly when valid, left out when absent or null (null clears a saved spot).
  const pos = {}
  const coord = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 20000 ? Math.round(v) : null
  if (coord(st.posX) !== null && coord(st.posY) !== null) {
    pos.posX = coord(st.posX); pos.posY = coord(st.posY)
    if (typeof st.posMonitor === 'string' && /^[\w \/.:\\-]{1,64}$/.test(st.posMonitor)) pos.posMonitor = st.posMonitor
  }

  let monitor = st.monitor
  if (monitor === 'primary' || monitor === 'active') { /* ok; active = ACTIVEMON-1, follows the mouse */ }
  else if (Number.isInteger(+monitor) && +monitor >= 0 && +monitor < 16 && monitor !== '' && monitor !== null && typeof monitor !== 'boolean') monitor = +monitor
  else monitor = b.stage.monitor

  let hotkey = normalizeHotkey(rp.hotkey)
  if (!hotkey || RESERVED_HOTKEYS.includes(hotkey)) hotkey = b.reply.hotkey

  // Summon shortcut: none by default. '' clears it. Never the reply shortcut, the hold key or a reserved one.
  const summonOk = h => !!h && !RESERVED_HOTKEYS.includes(h) && h !== hotkey && h !== holdKey
  let summonHotkey
  if (typeof sm.hotkey === 'string' && sm.hotkey.trim() === '') summonHotkey = ''
  else {
    summonHotkey = normalizeHotkey(sm.hotkey)
    if (!summonOk(summonHotkey)) summonHotkey = normalizeHotkey(bsm.hotkey)
    if (!summonOk(summonHotkey)) summonHotkey = ''
  }

  // Hush key (PRESENCE): none by default. '' clears it. Never the reply, summon or hold key or a reserved one.
  const hushOk = h => !!h && !RESERVED_HOTKEYS.includes(h) && h !== hotkey && h !== holdKey && h !== summonHotkey
  let hushKey
  if (typeof st.hushKey === 'string' && st.hushKey.trim() === '') hushKey = ''
  else {
    hushKey = normalizeHotkey(st.hushKey)
    if (!hushOk(hushKey)) hushKey = normalizeHotkey(bst.hushKey)
    if (!hushOk(hushKey)) hushKey = ''
  }

  const mixIn = isObj(vc.mix) ? vc.mix : b.voice.mix
  const raw = {}; let sum = 0
  for (const n of VOICES) { raw[n] = num(mixIn[n], 0, 1, 0); sum += raw[n] }
  let mix
  if (sum <= 0) mix = clone(b.voice.mix)
  else { mix = {}; for (const n of VOICES) mix[n] = round(raw[n] / sum) }

  return {
    assistant: { name },
    stage: {
      ...pos,
      enabled: bool(st.enabled, b.stage.enabled),
      gameMode: bool(st.gameMode, true),
      closeAiriWindows: bool(st.closeAiriWindows, true),
      popup: pick(st.popup, POPUPS, bst.popup),
      popupMid: bool(st.popupMid, bool(bst.popupMid, false)),
      presence: pick(st.presence, PRESENCES, bst.presence),
      midText: bool(st.midText, bool(bst.midText, true)),
      hushKey,
      autoHideSecs: Math.round(num(st.autoHideSecs, 0, 3600, num(bst.autoHideSecs, 0, 3600, 180))),
      linger: num(st.linger, 2, 20, num(bst.linger, 2, 20, 5)),
      glass: num(st.glass, 0.2, 0.95, num(bst.glass, 0.2, 0.95, 0.55)),
      taskbar: bool(st.taskbar, bool(bst.taskbar, true)),
      monitor,
      side: st.side === 'left' || st.side === 'right' ? st.side : b.stage.side,
      scale: num(st.scale, 0.6, 1.4, b.stage.scale),
      subtitles: bool(st.subtitles, b.stage.subtitles),
      subtitleSize: Math.round(num(st.subtitleSize, 14, 36, b.stage.subtitleSize)),
      veil: bool(st.veil, bool(bst.veil, false)),
      homeMonitor: typeof st.homeMonitor === 'string' && (HOME_MONITORS.includes(st.homeMonitor) || /^DISPLAY\d{1,2}$/i.test(st.homeMonitor)) ? st.homeMonitor : (typeof bst.homeMonitor === 'string' ? bst.homeMonitor : D.stage.homeMonitor),
      boxPlace: BOX_PLACES.includes(st.boxPlace) ? st.boxPlace : (BOX_PLACES.includes(bst.boxPlace) ? bst.boxPlace : D.stage.boxPlace),
      hoverPlatform: bool(st.hoverPlatform, bool(bst.hoverPlatform, true)),
    },
    hud: (() => { const hu = g('hud'), bh = b.hud || DEFAULTS.hud; return { followDelay: num(hu.followDelay, 0, 5, num(bh.followDelay, 0, 5, 0)), raceMs: Math.round(num(hu.raceMs, 150, 3000, num(bh.raceMs, 150, 3000, 600))), hoverGrace: num(hu.hoverGrace, 0.3, 10, num(bh.hoverGrace, 0.3, 10, 1.5)) } })(),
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
      holdKey,
      wake: bool(ls.wake, b.listen.wake),
      wakeChime: bool(ls.wakeChime, b.listen.wakeChime),
      wakeWord: name.toLowerCase(),
      autoSend: bool(ls.autoSend, b.listen.autoSend),
      talkPauseSend: bool(ls.talkPauseSend, b.listen.talkPauseSend), talkPauseSecs: num(ls.talkPauseSecs, 0.8, 10, b.listen.talkPauseSecs),
      waitSecs: Math.round(num(ls.waitSecs, 3, 15, b.listen.waitSecs)),
      mic: typeof ls.mic === 'string' && ls.mic.length <= 80 && !/[\u0000-\u001f"\\{}]/.test(ls.mic) ? ls.mic : b.listen.mic,
      model: MODELS.includes(ls.model) ? ls.model : b.listen.model,
    },
    sound: {
      chime: bool(sd.chime, b.sound.chime),
      chimeVolume: num(sd.chimeVolume, 0, 1, b.sound.chimeVolume),
      duck: bool(sd.duck, b.sound.duck),
      duckLevel: num(sd.duckLevel, 0, 0.5, b.sound.duckLevel),
      uiSounds: bool(sd.uiSounds, bool(bsd.uiSounds, true)),
      lineBoop: bool(sd.lineBoop, bool(bsd.lineBoop, true)),
      theme: pick(sd.theme, THEMES, bsd.theme),
      impacts: bool(sd.impacts, bool(bsd.impacts, true)),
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
      sparkles: bool(fn.sparkles, bool(bfn.sparkles, true)),
      physics: bool(fn.physics, bool(bfn.physics, true)),
      eyeFollow: bool(fn.eyeFollow, bool(bfn.eyeFollow, true)),
      stretch: bool(fn.stretch, bool(bfn.stretch, true)),
    },
    style: { simplify: bool(sy.simplify, b.style.simplify), accent: pick(sy.accent, ACCENTS, (b.style || {}).accent) },
    reader: { enabled: bool(rd.enabled, bool(brd.enabled, true)), web: bool(rd.web, bool(brd.web, true)) },
    summon: { tray: pick(sm.tray, TRAYS, bsm.tray), hotkey: summonHotkey },
    updates: { needsYou: bool(up.needsYou, bool(bup.needsYou, true)), finished: bool(up.finished, bool(bup.finished, true)) },
    bringup: (() => { const bu = g('bringup'), bb = b.bringup || DEFAULTS.bringup, D0 = DEFAULTS.bringup, mon = v => typeof v === 'string' && /^(primary|left|right|DISPLAY\d{1,2})$/i.test(v.trim()) ? v.trim() : null
      return { enabled: bool(bu.enabled, bool(bb.enabled, D0.enabled)), monitor: mon(bu.monitor) || mon(bb.monitor) || D0.monitor, topmost: bool(bu.topmost, bool(bb.topmost, D0.topmost)),
        topmostSecs: num(bu.topmostSecs, 1, 120, num(bb.topmostSecs, 1, 120, D0.topmostSecs)), maximize: bool(bu.maximize, bool(bb.maximize, D0.maximize)), cloud: bool(bu.cloud, bool(bb.cloud, D0.cloud)), point: bool(bu.point, bool(bb.point, D0.point)) } })(),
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
    if (m === 'GET' && path === '/settings/schema') { send(res, 200, SCHEMA); return true }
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

// KEEPKEYS-1 (Dec 21): keep settings this file doesn't know (other parts add them, e.g. listen.gpu,
// assistant.readEveryMessage, stage.homeMonitor). Known keys are still checked; unknown ones pass through as saved.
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