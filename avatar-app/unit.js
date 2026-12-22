// MOVE-1 (Dec 21): she and the glass box are ONE unit. Pure geometry, no Electron. Everything is physical pixels: main.js runs
// Electron with a device scale factor of 1, so a window, page or cursor pixel is a real screen pixel on every monitor.
//   F     drawn height of her figure, top of head to soles. Only the scroll wheel changes it. The same on every monitor.
//   WIN   her window: always the same size, so sizing her never resizes a window (no flicker). The page draws a 1.3F canvas in it.
//   cx    the unit's centre (her middle = the middle of the glass);  top = the top edge of the glass; her soles are GAP above it.
'use strict'
const F_MIN = 240, F_MAX = 800, F0 = 403          // F_MAX (the user, Dec 21: "even bigger"): about three quarters of a 1080 px high screen, the box still fits under her
const PAD = 1.3, BELOW = 0.06                       // canvas = 1.3F square, soles 0.06F above its bottom edge
const WIN = Math.round(F_MAX * PAD), SOLE = Math.round(F_MAX * BELOW)
const GAP = 8                                       // px between her rendered soles (or the close-up's cut edge) and the glass, at every size, on every monitor
let bodyK = 0.36, boxK = 2.0                        // visible body width / F (the page measures it and reports it), and glass width / body width
let near = false                                    // close-up: she fills the frame, the glass is as wide as what shows of her (measured 0.71F)
const setNear = on => { near = !!on }
const setBody = (k, m) => { if (k > 0.1 && k < 1) bodyK = k; if (m >= 1 && m <= 4) boxK = m }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const clampF = f => clamp(Number(f) || F0, F_MIN, F_MAX)
const glassW = F => 2 * Math.round(clamp(F * (near ? 0.71 : Math.max(bodyK * boxK, 0.65)), 120, 900) / 2)   // WIDE-1: twice her body, at least 0.65 F (520 px at 800), so a normal line fits   // always even: her middle and the glass's middle are the same whole pixel
const textScale = F => +clamp(F / F0, 0.85, 1.5).toFixed(3)
const above = F => Math.round(F) + GAP
const winPos = (cx, top) => ({ x: Math.round(cx - WIN / 2), y: Math.round(top - GAP + SOLE - WIN) })
const unitOf = b => ({ cx: b.x + WIN / 2, top: b.y + WIN - SOLE + GAP })
// The page's canvas inside the window (the page uses the same numbers from the 'fig' message).
function canvas(F) { const s = Math.round(F * PAD), bottom = Math.round(SOLE - F * BELOW); return { size: s, left: Math.round((WIN - s) / 2), top: WIN - s - bottom, bottom } }
// Where the unit may rest inside one work area: the whole glass and all of her above it.
function fit(cx, top, F, gh, wa) {
  const hw = Math.max(glassW(F) / 2, F * 0.25)
  const x0 = wa.x + hw, x1 = wa.x + wa.width - hw, y0 = wa.y + above(F), y1 = wa.y + wa.height - gh
  return { cx: Math.round(x1 < x0 ? wa.x + wa.width / 2 : clamp(cx, x0, x1)), top: Math.round(Math.max(y0, Math.min(top, y1))) }
}
// The work area the unit belongs to: the one holding the middle of her body, else the nearest.
function pickArea(cx, top, F, was) {
  const y = top - F / 2; let best = was[0], bd = Infinity
  for (const w of was) { const dx = Math.max(w.x - cx, 0, cx - (w.x + w.width)), dy = Math.max(w.y - y, 0, y - (w.y + w.height)), d = dx * dx + dy * dy; if (d < bd) { bd = d; best = w } }
  return best
}
const rest = (cx, top, F, gh, was) => fit(cx, top, F, gh, pickArea(cx, top, F, was))
module.exports = { GAP, setBody, setNear, F_MIN, F_MAX, F0, WIN, SOLE, PAD, BELOW, clampF, glassW, textScale, above, winPos, unitOf, canvas, fit, pickArea, rest }
