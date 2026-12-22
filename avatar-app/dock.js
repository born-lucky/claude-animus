// DOCK-1: the avatar stands beside the stage's glass box and acts with it.
// Pure functions only (no Electron), so the placement and state rules can be tested in plain node.
'use strict'

const BASE_W = 360, BASE_H = 800

// The avatar's size on a work area (DIP): her normal size, shrunk to fit short work areas (150% screens are ~670 DIP tall).
function avatarSize(wa, scale = 1, room = 16) {
  const h = Math.max(200, Math.min(Math.round(BASE_H * scale), wa.height - room))
  return { width: Math.round(BASE_W * h / BASE_H), height: h }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const inside = (r, wa) => r.x >= wa.x && r.y >= wa.y && r.x + r.width <= wa.x + wa.width && r.y + r.height <= wa.y + wa.height

// box: the glass box rect, wa: its work area, size: {width,height}, all DIP. side: 'right' | 'left' (preferred side).
// Beside the box (preferred side first, then the other), her head about level with the box; if neither side has room,
// under the box, then above it; always clamped fully inside the work area.
const FEET = 0.075
function place(box, wa, size, side = 'ontop', gap = 10, feet = FEET) {
  const { width: w, height: h } = size
  const yBeside = clamp(Math.round(box.y - h * 0.08), wa.y, wa.y + wa.height - h)
  const right = { x: box.x + box.width + gap, y: yBeside, width: w, height: h, at: 'right' }
  const left = { x: box.x - gap - w, y: yBeside, width: w, height: h, at: 'left' }
  const cx = clamp(Math.round(box.x + box.width / 2 - w / 2), wa.x, wa.x + wa.width - w)
  const below = { x: cx, y: box.y + box.height + gap, width: w, height: h, at: 'below' }
  const above = { x: cx, y: box.y - gap - h, width: w, height: h, at: 'above' }
  // ONTOP-1 (Dec 21, the user: she must appear in the right place relative to the box): she stands ON the glass box,
  // centred, her feet just touching its top edge (her window has ~7% air under her feet).
  const ideal = Math.round(box.x + box.width / 2 - w / 2)   // ALIGN-1: exactly centred on the box; boxDx = how far the box must shift to keep that
  const onTop = { x: cx, y: Math.round(box.y - h + h * feet), width: w, height: h, at: 'ontop', boxDx: cx - ideal }
  const order = side === 'left' ? [left, right, below, above] : side === 'right' ? [right, left, below, above] : [onTop, right, left, below]
  if (order[0] === onTop && !inside(onTop, wa)) {   // ONTOP-1: not enough room above the box: shrink her so she still stands on it
    const h2 = Math.floor((box.y - wa.y) / (1 - feet)), w2 = Math.round(w * h2 / h)
    if (onTop.y < wa.y) return { ...onTop, y: wa.y, at: 'ontop-top', boxDy: wa.y - onTop.y }   // SIZE-1: her size never changes with position; the box moves down to her feet
    if (false && h2 >= 240) { const x2 = clamp(Math.round(box.x + box.width / 2 - w2 / 2), wa.x, wa.x + wa.width - w2); return { x: x2, y: Math.round(box.y - h2 + h2 * feet), width: w2, height: h2, at: 'ontop-small', boxDx: x2 - Math.round(box.x + box.width / 2 - w2 / 2) } }
  }
  if (order[0] === onTop && onTop.boxDx === 0 && inside(onTop, wa)) return onTop
  if (order[0] === onTop && onTop.y >= wa.y) return onTop   // ALIGN-1: stays on the box, the box is nudged so she is centred
  for (const r of order) if (inside(r, wa)) return r
  // nothing fits cleanly: the side with more room, clamped inside (she may overlap the box a little, never leaves the screen)
  const roomR = wa.x + wa.width - (box.x + box.width), roomL = box.x - wa.x
  const r = roomR >= roomL ? right : left
  return { x: clamp(r.x, wa.x, wa.x + wa.width - w), y: clamp(r.y, wa.y, wa.y + wa.height - h), width: w, height: h, at: r.at + '-clamped' }
}

// Stage phase -> the ear mode the page already knows (VTUBER-1: 'hearing' = attentive pose, 'thinking' = thoughtful pose).
// 'talking' keeps the ear idle: the mouth is driven by the mimed line.
function earFor(phase, earState) {
  if (phase === 'listening') return 'hearing'
  if (phase === 'thinking') return 'thinking'
  return earState === 'hearing' || earState === 'thinking' ? earState : 'idle'
}

// A dock message from the stage: {v, seq, shown, game, state, box:{x,y,w,h}, wa:{x,y,w,h}, mon, line, secs}. Physical pixels.
function parseDock(j) {
  if (!j || typeof j !== 'object') return null
  const r = o => o && [o.x, o.y, o.w, o.h].every(Number.isFinite) ? { x: o.x, y: o.y, width: o.w, height: o.h } : null
  const state = ['idle', 'listening', 'thinking', 'talking'].includes(j.state) ? j.state : 'idle'
  return { seq: Number(j.seq) || 0, shown: !!j.shown, game: !!j.game, state, box: r(j.box), wa: r(j.wa), mon: String(j.mon || ''), open: !!j.open, bye: !!j.bye, away: !!j.away /* HIDE-1 */, pop: Number(j.pop) || 0, glow: Number(j.glow) || 0 /* PHASEIN-1 */, hwnd: Number(j.hwnd) || 0, paneW: Number(j.paneW) || 0, line: String(j.line || '').replace(/[\u0000-\u001f]/g, ' ').trim(), secs: Math.max(0, Math.min(30, Number(j.secs) || 0)) }
}

// Fallback when the stage does not post (an older stage): read its /dbg line. Only the rect and shown/game are there.
function parseDbg(s) {
  s = String(s || '')
  const rect = name => { const m = new RegExp(name + '=\\{X=(-?\\d+),Y=(-?\\d+),Width=(\\d+),Height=(\\d+)\\}').exec(s); return m ? { x: +m[1], y: +m[2], width: +m[3], height: +m[4] } : null }
  const shown = /\bshown=True\b/.test(s), game = /\bgame=True\b/.test(s)
  let box = rect('pill')
  if (!box || box.width === 0 || box.height === 0) {   // no line on: the stage window, clipped to its visible glass strip at the top
    const w = rect('win'); if (w && w.width > 0) box = { x: w.x + Math.round(w.width / 2) - 200, y: w.y + 326, width: 400, height: 66 }   // seen live: win y -310 -> glass top 16
    else box = null
  }
  if (!/^shown=/.test(s)) return null
  return { seq: 0, shown, game, state: null, box, wa: null, mon: '', line: '', secs: 0, viaDbg: true }
}

// Same line seen twice (her own queue and the stage's dock message) within a short while: mime it once.
function sameLine(a, b) {
  const n = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const x = n(a), y = n(b); if (!x || !y) return false
  return x === y || (x.length > 24 && y.length > 24 && (x.startsWith(y.slice(0, 24)) || y.startsWith(x.slice(0, 24))))
}

module.exports = { avatarSize, place, inside, earFor, parseDock, parseDbg, sameLine, BASE_W, BASE_H }
