// Anima: our own small desktop companion window: the floating avatar that speaks Claude's replies.
// One transparent, frameless, always-on-top window: the VRM avatar on top, a glass talk box under her feet.
// It talks to the services that already exist on this PC:
//   voice  :8766  POST /v1/audio/speech {input} -> WAV (one voice at a time, quiet in games)
//   ears   :8769  GET /wake (long poll: "Hey Anima"), GET /talk, /talk/stop, /talk/partial
//   brain  :8770  POST /api/say {text, via} (Anima's own chat in Animus)
//   bridge :8765  GET /next (lines to speak, when the bridge runs with KOTONE_OVERLAY=1)
// and it answers the old stage port (:8768 in live mode) so the bridge and voice server keep working unchanged.
'use strict'
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, dialog } = require('electron')
const importer = require('./importer')   // IMPORT-1: bring your own .vrm avatar
const http = require('http')
const fs = require('fs')
const path = require('path')
const winapi = require('./winapi')
const dock = require('./dock')   // DOCK-1
const voicefeed = require('./voicefeed')   // VOICE-1
const unit = require('./unit')   // MOVE-1: she and the box are one unit, in physical pixels
app.commandLine.appendSwitch('force-device-scale-factor', '1')   // MOVE-1: one page/window pixel = one real pixel on every monitor (a 150% screen made her window 1.5x too big in 210 of 600 test moves; now 0)

// SPOT-1: the install folder (the one above avatar-app, where bridge.mjs and settings.json live); else %USERPROFILE%\kotone
const HOME = process.env.KOTONE_HOME || (fs.existsSync(path.join(__dirname, '..', 'bridge.mjs')) ? path.resolve(__dirname, '..') : path.join(process.env.USERPROFILE || process.env.HOME || '.', 'kotone'))
const CFG_FILE = path.join(HOME, 'anima.json')
const LOG_FILE = path.join(HOME, 'anima.log')
const args = process.argv.slice(1)
const has = f => args.includes(f)
const VTEST = has('--vtest')   // VTUBER-1: hidden test instance: offscreen window, muted, no bridge/stage/wake traffic, never writes the live config

function log(...a) {
  const line = new Date().toLocaleTimeString() + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')
  try { fs.appendFileSync(LOG_FILE, line + '\n') } catch {}
  if (!app.isPackaged && consoleOk) { try { console.log(line) } catch { consoleOk = false } }
}
// EPIPE-1: started by the watchdog there is no console; a write to the closed pipe threw "EPIPE: broken pipe" and Electron showed
// "A JavaScript error occurred in the main process". The log file above is the real log; console output is only a convenience.
var consoleOk = true   // var: log() may run before this line
for (const s of [process.stdout, process.stderr]) s && s.on && s.on('error', () => { consoleOk = false })
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) } catch { return null } }

// GRAPHICS-1: on some PCs (virtual machines, remote desktop, old graphics drivers) the default way of drawing 3D fails and she
// would be invisible. Then the app starts itself again with the next way in this list and remembers the one that worked.
// PCs where the default works never get here. Delete avatar-graphics.json to start over.
const GL_WAYS = ['', 'd3d11on12', 'gl', 'd3d11-warp']
const GL_FILE = path.join(HOME, 'avatar-graphics.json')
const glSaved = VTEST ? null : readJson(GL_FILE)
let glWay = Math.max(0, GL_WAYS.indexOf((glSaved && glSaved.way) || ''))
if (glSaved && glSaved.state === 'trying') glWay = (glWay + 1) % GL_WAYS.length   // the last start with this way never got as far as drawing her
if (GL_WAYS[glWay]) app.commandLine.appendSwitch('use-angle', GL_WAYS[glWay])
const glSave = state => { try { fs.writeFileSync(GL_FILE, JSON.stringify({ way: GL_WAYS[glWay], state })) } catch (e) { log('graphics: could not save', e.message) } }
if (glSaved && glSaved.state !== 'works' && !VTEST) glSave('trying')
function glFailed() {
  if (VTEST) return
  if (glWay + 1 >= GL_WAYS.length) { log('graphics: no way of drawing 3D works on this PC'); try { fs.unlinkSync(GL_FILE) } catch {} return }
  glWay++
  log('graphics: 3D failed, starting again with', GL_WAYS[glWay])
  glSave('next')
  app.relaunch({ args: process.argv.slice(1).filter(a => !a.startsWith('--use-angle')) })
  app.exit(0)
}

// anima.json: { mode: "live"|"test", port, x, y, display, scale, model, wake }
function loadCfg() {
  const c = readJson(CFG_FILE) || {}
  const mode = has('--live') ? 'live' : has('--test') ? 'test' : (c.mode === 'live' ? 'live' : 'test')
  return {
    mode,
    port: Number(c.port) || (mode === 'live' ? 8768 : 8778),
    cx: Number.isFinite(c.cx) ? c.cx : null,   // MOVE-1: her spot when there is no box: centre and soles, physical px
    top: Number.isFinite(c.top) ? c.top : null,
    scale: Math.max(0.5, Math.min(2, Number(c.scale) || 1)),
    model: c.model || path.join(HOME, 'avatar', 'Kotone.vrm'),
    wake: !c.voiceOnly && (has('--wake') || (c.wake !== undefined ? !!c.wake : mode === 'live')),
    voiceOnly: !!c.voiceOnly,   // the old stage (KotoneStage) shows the glass box and owns the wake word; this app only plays her voice
    hidden: !!c.hidden || (!!c.voiceOnly && !c.avatar)   // avatar:true = show her even in voiceOnly (the stage keeps the box + wake)   // avatar off: nothing on screen, no wake word; the app only answers the stage port so the other services keep working
  }
}
function saveCfg(patch) {
  if (VTEST) return
  const c = Object.assign(readJson(CFG_FILE) || {}, patch)
  try { fs.writeFileSync(CFG_FILE, JSON.stringify(c, null, 2)) } catch (e) { log('save cfg failed', e.message) }
}
const settings = () => readJson(path.join(HOME, 'settings.json')) || {}
const voiceCfg = () => readJson(path.join(HOME, 'voice.json')) || {}

let cfg = loadCfg()
let F = unit.clampF((readJson(CFG_FILE) || {}).sizeH)   // MOVE-1: her drawn height in real pixels; only the wheel changes it
const GHOST = VTEST && has('--ghost')   // MOVE-1 tests: a real window on the real screens, fully transparent and click-through
const areas = () => screen.getAllDisplays().map(d => d.workArea)
let win = null, tray = null
const BOX_W = 460, BOX_H = 200   // no-avatar mode: just the talk box
const size = () => cfg.hidden ? { width: BOX_W, height: BOX_H } : { width: unit.WIN, height: unit.WIN }   // MOVE-1: her window never changes size
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a) }

// ---------- window ----------
function homeBounds() {
  const s = size()
  if (VTEST && !GHOST) return { x: -30000, y: -30000, ...s }
  const was = areas(), p = screen.getPrimaryDisplay().workArea
  if (cfg.hidden) return { x: p.x + p.width - s.width - 40, y: p.y + p.height - s.height, ...s }
  const r = cfg.cx !== null && cfg.top !== null ? unit.rest(cfg.cx, cfg.top, F, 66, was) : unit.fit(p.x + p.width, p.y + p.height, F, 66, p)   // no box yet: her last spot, else the primary screen's corner
  return { ...unit.winPos(r.cx, r.top), ...s }
}
function createWindow() {
  win = new BrowserWindow({
    ...homeBounds(),
    transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    hasShadow: false, backgroundColor: '#00000000', skipTaskbar: true, show: false, alwaysOnTop: true,
    title: 'Anima',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  })
  win.setAlwaysOnTop(true, 'floating')
  if (VTEST) win.webContents.setAudioMuted(true)
  if (GHOST) { win.setOpacity(0); win.setFocusable(false) }
  win.setIgnoreMouseEvents(true, { forward: true })
  win.loadFile(path.join(__dirname, 'ui', 'index.html'), cfg.hidden ? { query: { box: '1' } } : undefined)
  win.once('ready-to-show', () => { if (cfg.hidden) { log('box mode: shows only when woken'); return } showAvatar('start'); log('shown', win.getBounds()) })
  win.webContents.on('did-start-loading', () => { pageUp = false; pageState = 'idle' })   // VOICE-1
  win.webContents.on('render-process-gone', (e, d) => { pageUp = false; log('renderer gone', d.reason); setTimeout(() => { if (win && !win.isDestroyed()) win.reload() }, 1500) })
  win.on('closed', () => { win = null })
  for (const ev of ['show', 'hide', 'minimize', 'restore']) win.on(ev, pushRender)
  win.webContents.on('did-finish-load', () => { pageUp = true; renderOn = true; send('render', wantRender()); renderOn = wantRender(); pushEar(); sendFig(); if (phased) send('phase', 'out', 1) })   // MEMDIET-1 (+ the ear state again after a page reload)
}

// ---------- mouse: click-through except over her or the box ----------
let ignoring = true
ipcMain.on('hit', (e, over) => {
  if (!win || dragging || GHOST) return
  if (over === !ignoring) return
  ignoring = !over
  win.setIgnoreMouseEvents(ignoring, { forward: true })
})

// ---------- drag ----------
// ROPE-1 (Dec 20, the user): pulling her is like towing her on a rope in space. The farther you pull, the harder
// the rope tugs; she follows with weight, a little drag and a swing, glides on when let go, then settles.
// anima.json "drag": "direct" brings back the old 1:1 follow. Tuning: anima.json "rope": { slack, k, damp, drag, maxLag }.
// MOVE-1 (Dec 21, the user: you pull her through space and the box simply goes with her, no delay): every tick moves her window and, in the
// same breath, the stage's glass (a window message, not a web request). Let go anywhere: she glides, and if the pair would hang off the
// screen it eases back until the whole box and all of her fit. Then the stage saves the spot.
const { createRope } = require('./rope')
let dragging = false, dragTimer = null, rope = null
const dragMode = () => ((readJson(CFG_FILE) || {}).drag === 'direct' ? 'direct' : 'rope')
let fakeCur = null   // VTEST only: {x, y, down} stands in for the real mouse, so tests never touch the user's cursor
const cursorNow = () => VTEST ? (fakeCur ? { x: fakeCur.x, y: fakeCur.y } : { x: -9999, y: -9999 }) : screen.getCursorScreenPoint()
const mouseIsDown = () => VTEST ? !!(fakeCur && fakeCur.down) : winapi.mouseDown()
let ropeTrace = null

let herH = 0
const herHwnd = () => herH || (win && !win.isDestroyed() ? (herH = Number(win.getNativeWindowHandle().readBigInt64LE(0))) : 0)
const herRect = () => winapi.rectOf(herHwnd()) || win.getBounds()
function moveHer(x, y) {   // exact, physical, never resizes; corrected at once if Windows changed anything on the way
  x = Math.round(x); y = Math.round(y)
  const b = herRect(); if (b.x === x && b.y === y && b.width === unit.WIN && b.height === unit.WIN) return false
  if (b.width !== unit.WIN || b.height !== unit.WIN || !winapi.moveWin(herHwnd(), x, y)) win.setBounds({ x, y, width: unit.WIN, height: unit.WIN })
  return true
}
const glassHwnd = () => (docked() && dockLast.shown && dockLast.hwnd && winapi.isWindow(dockLast.hwnd)) ? dockLast.hwnd : 0
let room = 66   // the stage says how high the glass can get when words appear: that much stays free under her
const glassH = () => docked() ? Math.max(room, (dockLast.box && dockLast.box.height) || 66) : 66
function moveUnit(x, y) {   // her window's top-left; the glass follows in the same tick
  moveHer(x, y)
  const h = glassHwnd(); if (!h) return
  const u = unit.unitOf({ x: Math.round(x), y: Math.round(y) }); winapi.placeUnit(h, u.cx, u.top)
  moveHer(x, y)   // no-op unless the stage moved her along as well
}
function sendFig() { const c = unit.canvas(F); send('fig', { F, size: c.size, left: c.left, top: c.top, bottom: c.bottom }) }
let curSent = '', curAt = 0
function sendCursor(force) {   // the cursor in the page's canvas pixels, only when it changed
  const now = Date.now(); if (now - curAt < (force ? 14 : 30)) return
  const c = cursorNow(), b = herRect(), k = unit.canvas(F), m = { x: c.x - b.x - k.left, y: c.y - b.y - k.top, w: k.size, h: k.size }, sig = m.x + ',' + m.y + ',' + m.w
  if (sig === curSent) return
  curSent = sig; curAt = now; send('cursor', m)
}
setInterval(() => { try { if (win && !win.isDestroyed() && !dragging && !game && !unloaded && avatarShown()) sendCursor() } catch {} }, 33)

function ropeTick() {
  if (!win || win.isDestroyed()) { clearInterval(dragTimer); dragging = false; rope = null; winapi.fineTimer(false); return }
  const now = performance.now(), dt = (now - rope.t) / 1000; rope.t = now
  if (rope.r.held()) {
    const p = cursorNow(), down = mouseIsDown()
    if (down === false && ++rope.quiet > 2) { rope.r.release(); send('drag', false) } else { if (down !== false) { rope.quiet = 0; rope.last = p } rope.r.pull(p.x, p.y) }
  }
  let st = { tension: 0 }
  if (rope.r.held()) { rope.goal = null; st = rope.direct ? directStep() : rope.r.step(dt) } else {
    if (!rope.goal) {   // let go: her held spot belongs where the hand was, moved inside the screen if the pair would not fit there
      const q = rope.r.state(), hand = cursorEnd(), u = unit.unitOf(rope.limb ? { x: q.x, y: q.y } : { x: hand.x - q.tieX, y: hand.y - q.tieY }), t = unit.rest(u.cx, u.top, F, glassH(), areas()); rope.goal = unit.winPos(t.cx, t.top)
    }
    rope.home = rope.r.settle(rope.goal.x, rope.goal.y, dt)
  }
  const b = rope.r.state()
  moveUnit(b.x, b.y)
  if (ropeTrace) { const g = glassHwnd() && winapi.rectOf(dockLast.hwnd), h = herRect(); ropeTrace.push({ t: +now.toFixed(1), x: h.x, y: h.y, w: h.width, vx: Math.round(b.vx), vy: Math.round(b.vy), held: b.held, tension: Math.round(st.tension), cx: fakeCur && fakeCur.x, cy: fakeCur && fakeCur.y, g: g && { x: g.x, y: g.y, w: g.width, h: g.height } }) }
  if (now - rope.sent >= 14) {
    rope.sent = now; const k = unit.canvas(F); sendCursor(true)
    send('drag-rope', { vx: b.vx, vy: b.vy, ax: b.ax, ay: b.ay, ropeX: b.ropeX, ropeY: b.ropeY, tieX: b.tieX - k.left, tieY: b.tieY - k.top, h: k.size, held: b.held, tension: st.tension })
  }
  if (!b.held && rope.home) settleDrag()
}
const cursorEnd = () => rope.last || cursorNow()   // where the button was still down: moving on after letting go does not count
function directStep() { const p = cursorNow(); if (rope.r.held()) rope.r.set(p.x - rope.off.x, p.y - rope.off.y); return { tension: 0 } }   // anima.json "drag": "direct" = plain 1:1 follow
ipcMain.on('drag-start', (e, tie) => {
  if (!win) return
  const c0 = cursorNow(), b = herRect(), lt = tie && tie.reach > 0 ? tie : null   // PULL-3: a limb tow is tied at its shoulder or hip
  const tieUp = () => { rope.limb = !!lt; if (!lt) { rope.r.P.slack = rope.slack0; rope.r.P.maxLag = rope.lag0; return } rope.r.P.slack = lt.reach * 0.97; rope.r.P.maxLag = lt.reach + 0.7 * F; rope.r.grab(b.x, b.y, b.x + lt.x, b.y + lt.y); rope.r.pull(c0.x, c0.y) }   // inside the limb's reach only the limb moves; past it the rope hauls her
  if (dragging && rope) { rope.last = null; rope.r.grab(b.x, b.y, c0.x, c0.y); tieUp(); rope.off = { x: c0.x - b.x, y: c0.y - b.y }; rope.quiet = 0; send('drag', true); return }   // caught her again while she glides
  if (dragging) return
  dragging = true; pushRender()   // MEMDIET-2
  rope = { r: createRope({ slack: 0.1 * F, k: 18, damp: 8, drag: 2.6, maxLag: 0.7 * F, ...((readJson(CFG_FILE) || {}).rope || {}) } /* PULL-2: heavier: she trails the hand and stops when the pull eases */), t: performance.now(), quiet: 0, sent: 0, home: false, direct: dragMode() === 'direct', off: { x: c0.x - b.x, y: c0.y - b.y } }
  rope.r.grab(b.x, b.y, c0.x, c0.y); rope.slack0 = rope.r.P.slack; rope.lag0 = rope.r.P.maxLag; tieUp()
  winapi.fineTimer(true); dragTimer = setInterval(ropeTick, 6)
  send('drag', true)
})
function endDrag() { if (dragging && rope && rope.r.held()) { rope.r.release(); send('drag', false) } }   // she glides on; settleDrag() runs when she comes to rest
function settleDrag() {
  if (!dragging) return
  dragging = false; clearInterval(dragTimer); dragTimer = null; rope = null; winapi.fineTimer(false)
  const u = unit.unitOf(herRect())
  if (glassHwnd()) unitCall({ cx: u.cx, top: u.top, save: 1 })
  else { cfg.cx = u.cx; cfg.top = u.top; saveCfg({ cx: u.cx, top: u.top }) }
  send('drag', false); send('drag-rope', null); pushRender()   // MEMDIET-2
}
ipcMain.on('drag-end', endDrag)

// ---------- size: only the scroll wheel ----------
let sizeT = null
function refit() {   // she keeps standing where she stands; near an edge the pair slides in just enough to fit
  if (dragging || !win || win.isDestroyed()) return unitCall({})
  const u = unit.unitOf(herRect()), t = unit.rest(u.cx, u.top, F, glassH(), areas()), w = unit.winPos(t.cx, t.top)
  moveUnit(w.x, w.y); unitCall({ cx: t.cx, top: t.top })
}
function setSize(f) {
  f = unit.clampF(f); if (Math.abs(f - F) < 0.5) return
  F = f; sendFig()
  refit()
  clearTimeout(sizeT); sizeT = setTimeout(() => {
    saveCfg({ sizeH: Math.round(F) }); log('size:', Math.round(F))
    if (dragging) return
    const u = unit.unitOf(herRect()); if (glassHwnd()) unitCall({ cx: u.cx, top: u.top, save: 1 }); else { cfg.cx = u.cx; cfg.top = u.top; saveCfg({ cx: u.cx, top: u.top }) }
  }, 400)
}
ipcMain.on('size', (e, n) => { n = Number(n); if (Number.isFinite(n) && n) setSize(F * Math.pow(1.06, Math.max(-6, Math.min(6, n)))) })

ipcMain.on('body', (e, k) => { unit.setBody(Number(k), Number((readJson(CFG_FILE) || {}).boxRatio)); log('body width', Number(k).toFixed(3), 'glass', unit.glassW(F)); unitSync() })   // anima.json "boxRatio": glass width / body width (default 1.4)

// ---------- the stage's side of the unit: glass width, text size, room for her, her window ----------
// One request at a time; while one is under way only the newest wish is kept.
let unitBusy = false, unitNext = null, unitSig = '', unitQuietUntil = 0, unitCalls = 0
const wishSig = () => { const on = avatarShown(); return [dockLast && dockLast.hwnd, unit.glassW(F), unit.textScale(F), on ? unit.above(F) : 0, on ? herHwnd() : 0].join('|') }
function unitCall(o) {
  if (!docked() || !dockLast.hwnd) return
  if (unitBusy) { unitNext = { ...(unitNext || {}), ...o }; return }
  unitBusy = true; unitCalls++
  const sig = wishSig(), [, w, scale, ab, her] = sig.split('|')
  const q = new URLSearchParams({ w, scale, above: ab, her, ...o })
  unitQuietUntil = Date.now() + 400   // dock posts already on their way still carry the old box: do not follow those
  fetch(STAGE + '/unit?' + q, { signal: AbortSignal.timeout(2000) }).then(r => r.json()).then(j => {
    unitSig = sig; unitQuietUntil = Date.now() + 120
    if (j && j.box && dockLast) { dockLast.box = { x: j.box.x, y: j.box.y, width: j.box.w, height: j.box.h }; dockLast.paneW = j.paneW; if (j.room > 0) room = j.room; if (!unitNext) placeBy(dockLast.box) }
  }).catch(e => log('unit:', e.message)).finally(() => { unitBusy = false; const n = unitNext; unitNext = null; if (n) unitCall(n) })
}
function unitSync() { if (!(dockLast && dockLast.open) && !dragging && !unitBusy && docked() && dockLast.hwnd && dockLast.shown && (unitSig !== wishSig() || (dockLast.paneW && Math.abs(dockLast.paneW - unit.glassW(F)) > 1))) unitCall({}) }

// ZOOM-1 (Dec 21, the user: a zoom button, bigger and bigger, up to a big view of just her torso).
// Levels: 0 full body, 1 = 1.4x, 2 = 1.9x, 3 = torso close-up (wider window, the page frames chest-up).
let zoomLevel = (Number((readJson(CFG_FILE) || {}).zoom) | 0) === 3 ? 3 : 0   // MOVE-1: full body or close-up; the window is the same for both
unit.setNear(zoomLevel === 3)
ipcMain.handle('zoom-now', () => zoomLevel)
ipcMain.on('zoom', (e, z) => { zoomLevel = (z | 0) === 3 ? 3 : 0; saveCfg({ zoom: zoomLevel }); log('zoom: level', zoomLevel); unit.setNear(zoomLevel === 3); refit() })

// ---------- MEMDIET-1: stop drawing when nobody can see her ----------
// The page renders every frame (backgroundThrottling is off so her voice stays in sync). When the window is hidden, minimized or a
// game is in front, the page is told to stop the render loop; it checks again twice a second. anima.json "gameUnloadSec"
// (default 120, 0 = off): after that long in game mode the page itself is replaced by a blank one (the VRM model, WebGL context and
// the renderer's memory go), and is loaded again when the game ends. Lines that come in meanwhile are already held in `missed`.
let renderOn = true, unloaded = false, unloadT = null
function wantRender() { return !!win && !win.isDestroyed() && (!game || dragging) && (VTEST || win.isVisible()) && !win.isMinimized() && !unloaded }   // MEMDIET-2: a drag (rope) always renders; the offscreen test window (VTEST) is never 'visible' but still draws; docking moves run in this process, never in the page
function pushRender() {
  const on = wantRender()
  if (on !== renderOn) { renderOn = on; send('render', on); log('render', on ? 'on' : 'paused') }
}
function gameUnloadTimer(g) {
  clearTimeout(unloadT); unloadT = null
  const sec = Number(readJson(CFG_FILE) && readJson(CFG_FILE).gameUnloadSec); const s = Number.isFinite(sec) ? sec : 120
  if (g && s > 0 && !cfg.hidden) unloadT = setTimeout(() => { if (game && win && !win.isDestroyed() && !unloaded) { unloaded = true; win.loadURL('about:blank'); log('page unloaded (game)') } }, s * 1000)
  if (!g && unloaded && win && !win.isDestroyed()) { unloaded = false; win.loadFile(path.join(__dirname, 'ui', 'index.html'), cfg.hidden ? { query: { box: '1' } } : undefined); log('page reloaded (game over)') }
}
// ---------- game mode ----------
let game = false
const missed = []
function gameTick() {
  if (!win) return
  let hw = []; try { hw = [win.getNativeWindowHandle().readBigUInt64LE(0)] } catch {}
  const g = winapi.gameNow(hw, path.join(HOME, 'game-test.flag'))
  if (g === game) return
  game = g
  log('game', g ? 'on' : 'off'); if (g) feed.hush('game')   // VOICE-1
  win.setAlwaysOnTop(!g, 'floating')   // in a game she drops behind it, never over it
  send('game', g)
  gameShow()   // DOCK-1: hidden in games, like the box
  pushRender(); gameUnloadTimer(g)   // MEMDIET-1
  if (!g && missed.length) {
    const n = missed.length, lastLine = missed[missed.length - 1]; missed.length = 0
    setTimeout(() => queueLine((n === 1 ? 'One message came in while you played: ' : n + ' messages came in while you played. The last one: ') + lastLine.text, { from: lastLine.from }), 8000)
  }
}

// ---------- no-avatar mode: the talk box pops up on the monitor the user is using, on top, without taking focus ----------
let hideTimer = null, popUntil = 0
function popBox(holdMs = 60000) {
  if (!win || !cfg.hidden || cfg.voiceOnly || game) return
  clearTimeout(hideTimer)
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), wa = d.workArea
  win.setBounds({ x: Math.round(wa.x + (wa.width - BOX_W) / 2), y: Math.round(wa.y + wa.height - BOX_H - 24), width: BOX_W, height: BOX_H })
  win.setAlwaysOnTop(true, 'screen-saver')
  if (!win.isVisible()) win.showInactive()
  win.moveTop()
  popUntil = Date.now() + holdMs
  hideTimer = setTimeout(() => hideBox(0), holdMs)
}
function hideBox(afterMs) {
  if (!win || !cfg.hidden) return
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => { if (win && win.isVisible() && !win.isFocused()) { send('box-hide'); setTimeout(() => { if (win && !win.isFocused()) win.hide() }, 380) } else if (win && win.isFocused()) hideBox(4000) }, afterMs)
}
ipcMain.on('box-done', (e, ms) => hideBox(Number(ms) || 6000))

// ---------- lines to speak ----------
function queueLine(text, o = {}) {
  text = String(text || '').trim(); if (!text) return   // hidden: no window, but the page still speaks the line (or stays quiet when the voice is muted)
  if (game && !o.force) { missed.push({ text: text.slice(0, 400), from: o.from || '' }); return }
  if (cfg.voiceOnly && voiceCfg().mute) {   // muted voice: the stage's glass box shows the words
    const secs = Math.max(2, Math.min(12, text.length / 14))
    if (!VTEST) fetch('http://127.0.0.1:8768/saytext', { method: 'POST', body: secs.toFixed(1) + '\n' + text, signal: AbortSignal.timeout(2000) }).catch(() => {})
    // VTUBER-1: she mimes the line (mouth + a nod) for the same seconds the stage shows it; no caption of her own
    if (feed.covers(text, Date.now())) return   // VOICE-1: this line is being spoken aloud: its sound moves her mouth
    if (recentLine(text)) return   // DOCK-1: the stage's dock message already started this line
    mimed.push({ text, at: Date.now() })
    send('line', { text, textOnly: true, mime: true, secs })
    return
  }
  if (cfg.hidden && Date.now() < popUntil + 30000) popBox()   // an answer to what she just asked: show it
  send('line', { text, textOnly: !!o.textOnly, secs: o.secs || 0 })
}
async function pollBridge() {
  while (true) {
    try {
      const r = await fetch('http://127.0.0.1:8765/next', { signal: AbortSignal.timeout(2000) })
      if (r.status === 200) { const j = await r.json(); if (j && j.text) { log('line', j.text.slice(0, 70)); queueLine(j.text) } continue }
    } catch {}
    await sleep(400)
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

// ---------- ears: wake word and talk button ----------
const EAR = 'http://127.0.0.1:8769'
let wakeState = 'off'
async function wakeLoop() {
  while (true) {
    const s = settings().listen || {}
    if (!cfg.wake || s.wake === false) { wakeState = 'off'; await sleep(3000); continue }
    wakeState = 'on'
    let r
    try { r = await (await fetch(EAR + '/wake', { signal: AbortSignal.timeout(60000) })).json() } catch { await sleep(3000); continue }
    if (!r || !r.event) { await sleep(500); continue }
    if (game) { if (r.event !== 'none') log('wake ignored (game)', r.event); continue }
    if (r.event === 'woke') { log('wake: woke'); popBox(); send('wake', { chime: s.wakeChime !== false }) }
    else if (r.event === 'text') {
      let t = String(r.text || '').trim(); log('wake: text', JSON.stringify(t))
      // "Hey Anima" ... (pause for the chime) ... "do this": the wake answer is empty, so keep listening for the request itself.
      if (!t && !game) { send('wake', { chime: false, more: true }); t = await listenOnce(); log('wake: then heard', JSON.stringify(t)) }
      send('heard', t)
      if (t) toBrain(t, 'voice'); else hideBox(2500)
    }
    else if (r.event === 'none') { /* nothing heard this round */ }
  }
}
// With the avatar off, a wake shows Anima's chat in Animus where Animus already sits, WITHOUT taking focus
// (the user may be typing in Discord or a game chat). The Animus page opens itself through its own server.
function openAnimus() {
  fetch('http://127.0.0.1:8774/api/ui?do=open&section=anima', { signal: AbortSignal.timeout(3000) })
    .then(r => log('openAnimus:', r.status), e => log('openAnimus failed', e.message))
}
async function listenOnce() {
  try { const r = await (await fetch(EAR + '/listen?wait=6&max=30', { signal: AbortSignal.timeout(45000) })).json(); return String(r.text || '').trim() } catch { return '' }
}
let talking = false
ipcMain.handle('talk', async () => {
  if (talking) { try { await fetch(EAR + '/talk/stop', { signal: AbortSignal.timeout(3000) }) } catch {} return { stopping: true } }
  talking = true
  try {
    const r = await (await fetch(EAR + '/talk?wait=7&max=65', { signal: AbortSignal.timeout(80000) })).json()
    log('talk', r.reason, r.text)
    return r
  } catch (e) { return { text: '', reason: 'error' } } finally { talking = false }
})
ipcMain.handle('talk-partial', async () => {
  try { return await (await fetch(EAR + '/talk/partial', { signal: AbortSignal.timeout(1500) })).json() } catch { return {} }
})
ipcMain.handle('talk-cancel', async () => { try { await fetch(EAR + '/cancel', { signal: AbortSignal.timeout(2000) }) } catch {} return true })

// VTUBER-1: read-only look at the ears' state (idle | hearing | thinking) so she can look attentive / thoughtful.
// GET /state on :8769 only reports; it does not consume the wake event.
let earState = 'idle'
async function earLoop() {
  while (true) {
    let s = earState
    try { s = (await (await fetch(EAR + '/state', { signal: AbortSignal.timeout(1200) })).text()).trim() } catch { s = 'idle' }
    if (s !== 'hearing' && s !== 'thinking') s = 'idle'
    if (s !== earState) { earState = s; pushEar() }
    await sleep(500)
  }
}

// ---------- DOCK-1: she stands beside the stage's glass box and acts with it ----------
// The stage (KotoneStage) POSTs /dock {shown, game, state, box, wa, line, secs} (physical pixels) whenever the box moves,
// shows, hides or changes state, plus a 2 s heartbeat. An older stage that does not post is read through GET :8768/dbg
// once a second instead (rect and game only). anima.json "dock": {enabled, side, scale, hideWithBox} tunes it.
const STAGE = process.env.KOTONE_STAGE_URL || 'http://127.0.0.1:8768'
let dockCfgAt = 0, dockCfgVal = null
const dockCfg = () => { if (dockCfgVal && Date.now() - dockCfgAt < 2000) return dockCfgVal; dockCfgAt = Date.now(); const d = (readJson(CFG_FILE) || {}).dock || {}; return dockCfgVal = { enabled: d.enabled !== false, hideWithBox: !!d.hideWithBox } }
let dockLine = '', dockLast = null, dockAt = 0, dockPostAt = 0, dockPlaced = null, dockState = 'idle', dockMoves = 0, dockGame = false, userHidden = false, vtestShown = false
const mimed = []
const docked = () => !!dockLast && Date.now() - dockAt < 8000 && dockCfg().enabled
function recentLine(text) { const now = Date.now(); while (mimed.length && now - mimed[0].at > 20000) mimed.shift(); return mimed.some(m => dock.sameLine(m.text, text)) }
function avatarShown() { return VTEST && !GHOST ? vtestShown : !!(win && win.isVisible()) }
function showAvatar(why) {   // never takes focus; never in a game; a test instance only pretends (its window stays offscreen and hidden)
  if (!win || cfg.hidden || game || dockGame || userHidden) return
  if (VTEST && !GHOST) { if (!vtestShown) log('dock: show (' + why + ')'); vtestShown = true; return }
  const away = phased
  phaseIn()   // HIDE-1 (the page's phase 'in' plays her appear light, at the phase's length: anima.js __phaseFx)
  if (fxHide) { clearTimeout(fxHide.t); const tell = fxHide.tell; fxHide = null; fxIn(tell); log('dock: hide called off (' + why + ')') }   // FX-1: wanted again while she was vanishing
  if (!win.isVisible()) { win.showInactive(); if (!away) fxIn(fxTold); log('dock: show (' + why + ')'); unitSync() }   // FX-1: the page plays her appear light
}
// FX-1/FX-2 (Dec 21): before her window hides, the page plays her vanish (a slow breath out-in-out, FX_OUT_MS) and answers
// 'fx-done'; the window hides then, or after FX_WAIT at the latest. Games (and a window that is not rendering) hide her at
// once with no effect, and so does the end of a HIDE-1 fade (she has already faded with the box). FX_OUT_MS / FX_IN_MS
// must match OUT_S / IN_S in ui/fx.js.
// The stage (KotoneStage, :8768) shows her chat box; so it can fade the box in step with her, every vanish / appear that
// plays an effect is announced to it: POST {STAGE}/fx, body 'out <ms>' when the vanish starts, 'in <ms>' when the appear
// starts (text/plain, ms = how long the effect runs from now). Fire-and-forget: 300 ms timeout, errors ignored, an older
// stage without /fx simply ignores it. Never sent by a test instance (VTEST), for an instant (game) hide, for HIDE-1 (the
// stage starts that fade itself) or when she steps aside for the unfolded history (BOXCHAT-1: the box stays).
const FX_OUT_MS = 1700, FX_IN_MS = 1000, FX_WAIT = 2000
function fxStage(body) { if (!VTEST) fetch(STAGE + '/fx', { method: 'POST', body, signal: AbortSignal.timeout(300) }).catch(() => {}) }
function fxIn(tell = true) { send('fx', 'in'); if (tell) fxStage('in ' + FX_IN_MS); fxTold = true }
let fxHide = null, fxTold = true   // fxTold: the stage heard the last vanish, so it hears the appear too
function hideAvatar(why) {
  if (VTEST && !GHOST) { if (vtestShown) log('dock: hide (' + why + ')'); vtestShown = false; return }
  if (!win || !win.isVisible()) return
  if (why === 'game' || game || dockGame || !renderOn || phased) { if (fxHide) { clearTimeout(fxHide.t); fxHide = null } win.hide(); log('dock: hide (' + why + ')'); unitSync(); return }
  if (fxHide) return   // already vanishing
  const tell = why !== 'history open'
  fxHide = { why, tell, t: setTimeout(fxHideNow, FX_WAIT) }; fxTold = tell
  send('fx', 'out'); if (tell) fxStage('out ' + FX_OUT_MS)
}
function fxHideNow() {
  if (!fxHide) return
  const why = fxHide.why; clearTimeout(fxHide.t); fxHide = null
  if (win && !win.isDestroyed() && win.isVisible()) { win.hide(); log('dock: hide (' + why + ')'); unitSync() }
}
ipcMain.on('fx-done', fxHideNow)
// HIDE-1 (Dec 21, the user): she and the box fade away together when nothing is going on. The stage says when ('away'); her page plays the effect
// (anima.js phase(), the one place to change how it looks), then her window hides. Any later show breathes her back in.
const PHASE_OUT = 1700, PHASE_IN = 1000   // FX-1: the outline + breathing vanish (ui/fx.js OUT_S) and the appear (IN_S); the stage box fades over the same ms
let phased = false, phaseT = null
function phaseOut() {
  if (phased || !win || !avatarShown()) return
  if (fxHide) { phased = true; log('hide: away (already vanishing)'); return }   // FX-1: her vanish is already playing; it hides the window
  phased = true; send('phase', 'out', PHASE_OUT); log('hide: fading away')
  clearTimeout(phaseT); phaseT = setTimeout(() => { if (phased) hideAvatar('away') }, PHASE_OUT + 40)
}
function phaseIn() { if (!phased) return; phased = false; clearTimeout(phaseT); send('phase', 'in', PHASE_IN); log('hide: coming back') }
function gameShow() {
  const g = game || dockGame
  if (g) return hideAvatar('game')
  if (dockLast && dockLast.open && docked()) return hideAvatar('history open')   // BOXCHAT-1: she steps aside while the box is unfolded, and comes back when it folds
  if (dockLast && dockLast.away && docked()) return phaseOut()   // HIDE-1
  if (dockLast && !dockLast.shown && dockCfg().hideWithBox) return hideAvatar('box hidden')
  showAvatar('game over')
}
function pushEar() { send('ear', dock.earFor(docked() ? dockState : 'idle', earState)) }
function onDock(d, via) {
  if (via === 'post') dockPostAt = Date.now()
  const was = dockLast; dockLast = d; dockAt = Date.now(); byeWave(!!d.bye)   // DANCE-1
  if (was && was.hwnd === d.hwnd && avatarShown() && !d.away && !d.game) { if (d.pop > was.pop) { send('fx', 'in'); log('phase in: called over') } else if (d.glow > was.glow) { send('fx', 'glow'); log('glow: called') } }   // PHASEIN-1
  if (d.game !== dockGame) { dockGame = d.game; log('dock: game', d.game ? 'on' : 'off'); if (d.game) { feed.hush('game'); send('hush'); send('game', true) } else if (!game) send('game', false) }
  if (d.state && d.state !== dockState) { const was = dockState; dockState = d.state; pushEar(); log('dock: state', was, '->', d.state) }
  // talking: she mimes each new line the box shows (also line after line), unless her own queue already started it
  if (dockState === 'talking' && d.line && d.line !== dockLine) {
    dockLine = d.line
    const secs = d.secs || Math.max(2, Math.min(12, d.line.length / 14))
    if (feed.shown(d.line, secs, Date.now()) !== 'mime') mimed.push({ text: d.line, at: Date.now() })   // VOICE-1: the real voice has this line, or is about to
    else if (!recentLine(d.line)) { mimed.push({ text: d.line, at: Date.now() }); send('line', { text: d.line, textOnly: true, mime: true, secs }) }
  }
  if (dockState !== 'talking') dockLine = ''
  gameShow()
  if (d.shown && d.box && !dockGame && !game && !d.open) { placeSoon(d.box); unitSync() }
}
// MOVE-1: she stands on the glass: her middle over its middle, her soles on its top edge. Nothing here depends on the monitor.
let placeT = null
function placeBy(box) {
  if (!win || win.isDestroyed() || dragging || !box) return
  clearTimeout(placeT)
  const p = unit.winPos(box.x + box.width / 2, box.y)
  dockPlaced = { ...p, F: Math.round(F), cx: box.x + box.width / 2, top: box.y, box }
  if (moveHer(p.x, p.y)) dockMoves++
}
// While the box itself is dragged the stage carries her along in the same move, and its posts lag a little behind: follow a post only once
// the box has stopped (no newer post for a moment), so an old post never tugs her back.
function placeSoon(box) {
  clearTimeout(placeT); if (dragging) return
  if (!dockLast.hwnd) return placeBy(box)   // an older stage does not carry her
  placeT = setTimeout(() => { if (dockLast && dockLast.box && dockLast.shown) placeBy(dockLast.box) }, Math.max(70, unitQuietUntil - Date.now()))
}
async function dockPoll() {   // fallback for a stage that does not post: its /dbg rect once a second
  while (true) {
    await sleep(1000)
    if (!dockCfg().enabled || Date.now() - dockPostAt < 5000) continue
    try {
      const t = await (await fetch(STAGE + '/dbg', { signal: AbortSignal.timeout(1500) })).text()
      const d = dock.parseDbg(t); if (d) { d.state = dockState; onDock(d, 'dbg') }
    } catch {}
  }
}
function dockStatus() { return { docked: docked(), dragging, via: Date.now() - dockPostAt < 5000 ? 'post' : (dockLast && dockLast.viaDbg ? 'dbg' : 'none'), state: dockState, game: dockGame, shown: avatarShown(), winVisible: !!(win && win.isVisible()), focused: !!(win && win.isFocused()), moves: dockMoves, placed: dockPlaced, size: Math.round(F), unitCalls, unitOk: unitSig === wishSig(), last: dockLast && { seq: dockLast.seq, shown: dockLast.shown, box: dockLast.box, hwnd: dockLast.hwnd, paneW: dockLast.paneW, mon: dockLast.mon } } }

// ---------- VOICE-1: the voice that is really heard (Heard's player) moves her mouth ----------
// Heard POSTs /voice: begin, piece (with its sound), sync, end, stop (voicefeed.js). They go to the page over IPC 'voice'; the stage's line with
// the same words is then not mimed. No feed, or a file voicefeed.off in the home folder: everything as before. anima.json "voiceOffsetMs" trims `at`.
const feed = voicefeed.createFeed(dock.sameLine)
let pageUp = false, voiceT = null
const voiceOffset = () => { const n = Number((readJson(CFG_FILE) || {}).voiceOffsetMs); return Number.isFinite(n) ? Math.max(-2000, Math.min(2000, n)) : 0 }
function onVoice(m) {   // -> HTTP status
  const now = Date.now(), quiet = game || dockGame, off = fs.existsSync(path.join(HOME, 'voicefeed.off'))
  if (!quiet && !off && (!pageUp || unloaded || !win || win.isDestroyed())) return 503
  if (m.at !== undefined) m.at += voiceOffset()
  const shownAt = text => mimed.reduce((t, x) => voicefeed.flat(x.text) === voicefeed.flat(text) ? x.at : t, -Infinity)   // exact words: two lines in a row may well begin alike
  if (feed.take(m, now, { off, game: quiet, shownAt })) send('voice', m)
  voiceLogs(); if (!voiceT && feed.busy()) voiceT = setInterval(voiceTick, 200)
  return 200
}
function voiceLogs() { for (const s of feed.logs()) log('voice line', s) }
function voiceTick() {
  for (const h of feed.tick(Date.now())) if (dockState === 'talking' && dockLine === h.text && !game && !dockGame) { log('voice: no sound came, miming instead'); send('line', { text: h.text, textOnly: true, mime: true, secs: h.secs }) }
  voiceLogs(); if (!feed.busy()) { clearInterval(voiceT); voiceT = null }
}
function rawBody(req) {   // bytes as they came; null = over the limit (the rest is read and dropped, so the sender still gets its answer)
  return new Promise((ok, no) => {
    let parts = [], n = 0
    if (Number(req.headers['content-length']) > voicefeed.MAX_BODY) { parts = null; ok(null) }
    req.on('data', c => { n += c.length; if (n > voicefeed.MAX_BODY * 8) return req.destroy(); if (!parts) return; if (n > voicefeed.MAX_BODY) { parts = null; ok(null) } else parts.push(c) })
    req.on('end', () => { if (parts) ok(Buffer.concat(parts)) })
    req.on('error', no); req.on('close', () => no(new Error('voice post cut off')))
  })
}
async function serveVoice(req, res) {
  const out = (code, t) => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(t) }
  if (!voicefeed.allowed(req.headers)) { req.resume(); return out(403, 'no') }
  const buf = await rawBody(req); if (!buf) return out(413, 'too big')
  const { msg, error } = voicefeed.parse(buf, Date.now()); if (error) return out(400, 'bad ' + error)
  const code = onVoice(msg); out(code, code === 200 ? 'ok' : 'no page')
}

// ---------- brain: Anima's own chat in Animus ----------
async function toBrain(text, via) {
  try {
    const r = await fetch('http://127.0.0.1:8770/api/say', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, via }), signal: AbortSignal.timeout(8000) })
    log('to brain', via, r.status)
    send('sent', r.ok)
    return r.ok
  } catch (e) { log('to brain failed', e.message); send('sent', false); return false }
}
ipcMain.handle('send', (e, text) => toBrain(String(text || '').slice(0, 4000), 'typed'))

// ---------- dances and waves (DANCE-1) ----------
// Clips live in anima-app/motions (motions.json + clips/, and an optional local/ pack). GET /motion?play=dance|bye|<clip id> , /motion?stop=1
const MOTIONS = path.join(__dirname, 'motions')
const BYES = ['byebye-playful', 'bye-playful', 'byebye-shy', 'byebye-normal']
let moving = false, holdAt = 0, byeClip = false   // the goodbye wave must not keep her here
ipcMain.handle('motion-file', (e, f) => { const p = path.resolve(MOTIONS, String(f)); if (!p.startsWith(MOTIONS + path.sep) || !/\.(vrma|json)$/i.test(p)) throw new Error('not a motion file'); const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) })
ipcMain.on('motion', (e, on) => { moving = on; holdAt = 0 })
setInterval(() => { if (moving && !byeClip && Date.now() - holdAt > 8000) { holdAt = Date.now(); fetch(STAGE + '/hold?secs=10', { signal: AbortSignal.timeout(1500) }).catch(() => {}) } }, 500)   // she does not leave in the middle of a dance
function playMotion(k, max) { if (game || dockGame || !win) return false; byeClip = !!max; send('motion', { play: String(k || 'dance').slice(0, 60), max: max || 0 }); return true }
const stopMotion = () => send('motion', { stop: true })
let byeOn = false
function byeWave(on) { if (on && !byeOn && avatarShown()) playMotion(BYES[Math.floor(Math.random() * BYES.length)], 4.2); else if (!on && byeOn && !(dockLast && dockLast.away)) stopMotion(); byeOn = on }   // stopped = she is staying after all

// ---------- things the page asks for ----------
ipcMain.handle('model', () => {
  const buf = fs.readFileSync(importer.resolveModel(cfg.model, HOME))
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
})
ipcMain.handle('info', () => {
  const st = settings(), v = voiceCfg()
  return { name: (st.assistant && st.assistant.name) || 'Anima', mute: !!v.mute, theme: (st.sound && st.sound.theme) || 'christmas', home: HOME, mode: cfg.mode, sounds: st.sound || {} }
})
ipcMain.handle('mute', () => !!voiceCfg().mute)
ipcMain.handle('sound-path', (e, name) => {
  const st = settings(); const theme = (st.sound && st.sound.theme) || 'christmas'
  for (const p of [path.join(HOME, 'sounds', theme, name + '.wav'), path.join(__dirname, 'ui', 'sounds', name + '.wav')]) if (fs.existsSync(p)) return 'file:///' + p.replace(/\\/g, '/')
  return ''
})
ipcMain.on('log', (e, ...a) => {
  log('page:', ...a)
  if (a[0] === 'error' && /WebGL context/i.test(String(a[1]))) glFailed()
  else if (a[0] === 'model ready' && glWay) glSave('works')
})
ipcMain.on('state', (e, s) => { pageState = s })
let pageState = 'idle'

// Test seam: save a picture of the window's own contents (never the screen).
async function snapshot(file) {
  const img = await win.webContents.capturePage()
  fs.writeFileSync(file, img.toPNG())
  return file
}

// ---------- HTTP: the old stage's port, so the bridge and voice server keep working ----------
function body(req) { return new Promise(r => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e6) req.destroy() }); req.on('end', () => r(b)) }) }
function secsText(b) { const m = /^\s*([\d.]+)\s*\n([\s\S]*)$/.exec(b); return m ? { secs: +m[1], text: m[2] } : { secs: 0, text: b } }
function serve() {
  http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname.replace(/\/+$/, '') || '/'
    const out = (code, t, type = 'text/plain') => { res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' }); res.end(t) }
    try {
      if (req.method === 'GET' && p === '/game') return out(200, game ? '1' : '0')
      if (req.method === 'GET' && p === '/presence') return out(200, game ? 'game' : 'present')
      if (req.method === 'GET' && p === '/onscreen') return out(200, '0')
      if (req.method === 'GET' && p === '/state') return out(200, pageState)
      if (req.method === 'GET' && p === '/health') return out(200, 'ok')
      if (p === '/summon') { if (win && !cfg.hidden) showAvatar('summon'); return out(200, 'ok') }
      if (req.method === 'POST' && p === '/speak') {   // {text} or plain text: speak a line (tests, other tools)
        const b = await body(req); let t = b; try { const j = JSON.parse(b); if (typeof j.text === 'string') t = j.text } catch {}
        queueLine(t, { force: u.searchParams.get('force') === '1' }); return out(200, 'ok')
      }
      if (req.method === 'POST' && p === '/saytext') { const { secs, text } = secsText(await body(req)); queueLine(text, { textOnly: true, secs }); return out(200, 'ok') }
      if (req.method === 'POST' && p === '/missed') { const t = (await body(req)).trim(); if (t) missed.push({ text: t, from: u.searchParams.get('from') || '' }); return out(200, 'ok') }
      if (p === '/motion') { if (u.searchParams.get('stop')) { stopMotion(); return out(200, 'stopped') } return out(200, playMotion(u.searchParams.get('play')) ? 'ok' : 'game') }
      if (req.method === 'POST' && p === '/voice') return await serveVoice(req, res)   // VOICE-1
      if (p === '/hush') { feed.hush('hush'); send('hush'); return out(200, 'ok') }
      if (req.method === 'GET' && p === '/snapshot') { const f = path.join(HOME, 'anima-snapshot.png'); await snapshot(f); return out(200, f) }
      if (req.method === 'GET' && p === '/status') return out(200, JSON.stringify({ mode: cfg.mode, game, wake: wakeState, page: pageState, bounds: win && win.getBounds(), ignoring, shown: avatarShown(), dock: dockStatus() }), 'application/json')
      if (VTEST && req.method === 'POST' && p === '/ropetest') {   // seam: {grabX, grabY (px from her window's corner), path:[[ms,dx,dy,down],...]}: a fake-mouse tow; returns every tick
        const j = JSON.parse((await body(req)) || '{}'), b0 = herRect(), g = { x: b0.x + (j.grabX ?? 351), y: b0.y + (j.grabY ?? 400) }
        fakeCur = { x: g.x, y: g.y, down: true }; ropeTrace = []; ipcMain.emit('drag-start', null, j.tie)
        const t0 = Date.now()
        for (const [ms, dx, dy, dn] of j.path || []) { while (Date.now() - t0 < ms) await sleep(3); fakeCur.x = g.x + dx; fakeCur.y = g.y + dy; fakeCur.down = dn !== 0 }
        const until = Date.now() + (j.settleMs || 3000); while (dragging && Date.now() < until) await sleep(10)
        const settled = !dragging, tr = ropeTrace; ropeTrace = null; if (dragging) settleDrag(); fakeCur = null
        await sleep(j.waitMs ?? 350)
        return out(200, JSON.stringify({ start: b0, grab: g, trace: tr, settled, end: herRect(), dock: dockStatus() }), 'application/json')
      }
      if (VTEST && req.method === 'POST' && p === '/fakecur') { const j = JSON.parse((await body(req)) || 'null'); fakeCur = j; return out(200, 'ok') }
      if (VTEST && req.method === 'POST' && p === '/wheel') { const j = JSON.parse((await body(req)) || '{}'); for (let i = 0; i < (j.times || 1); i++) { ipcMain.emit('size', null, j.n); await sleep(j.gap ?? 16) } return out(200, JSON.stringify({ F, rect: herRect(), dock: dockStatus() }), 'application/json') }
      if (VTEST && p === '/rects') { const g = dockLast && dockLast.hwnd && winapi.rectOf(dockLast.hwnd); return out(200, JSON.stringify({ her: herRect(), stageWin: g, F, SOLE: unit.SOLE, dragging }), 'application/json') }
      if (req.method === 'POST' && p === '/import') {   // IMPORT-1: {path} of a .vrm -> copied to <home>\avatar, anima.json model set, page reloads
        let j = {}; try { j = JSON.parse(await body(req)) } catch {}
        const r = importer.importAvatar(String(j.path || ''), HOME); log('import', JSON.stringify(r)); if (r.ok) reloadAvatar(r.saved)
        return out(r.ok ? 200 : 400, JSON.stringify(r), 'application/json')
      }
      if (req.method === 'POST' && p === '/reload-model') { await body(req); reloadAvatar((readJson(CFG_FILE) || {}).model); return out(200, 'ok') }
      if (req.method === 'POST' && p === '/test') {   // test seam: drive the page ({wake:1} | {heard:"..."} | {eval:"..."})
        const j = JSON.parse(await body(req) || '{}')
        if (j.wake) { popBox(); send('wake', { chime: false }) }
        if (typeof j.ear === 'string') { earState = j.ear; pushEar() }
        if (typeof j.heard === 'string') send('heard', j.heard)
        if (typeof j.eval === 'string' && (VTEST || cfg.mode === 'test') && !req.headers.origin) return out(200, JSON.stringify(await win.webContents.executeJavaScript(j.eval)), 'application/json')
        return out(200, 'ok')
      }
      if (req.method === 'POST' && p === '/dock') { let j = null; try { j = JSON.parse(await body(req)) } catch {} const d = dock.parseDock(j); if (!d) return out(400, 'bad'); onDock(d, 'post'); return out(200, JSON.stringify(dockStatus()), 'application/json') }
      if (VTEST && req.method === 'GET' && p === '/displays') return out(200, JSON.stringify(screen.getAllDisplays().map(d => ({ id: d.id, bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor, label: d.label }))), 'application/json')
      if (req.method === 'GET' && p === '/dock') return out(200, JSON.stringify(dockStatus()), 'application/json')
      if (req.method === 'POST') await body(req)
      return out(200, 'ok')   // every other old stage call (/say caption, /phys, /hold, /sfx ...) is a quiet no-op
    } catch (e) { log('http error', e.message); out(500, 'error') }
  }).on('error', e => log('port', cfg.port, 'error', e.message)).listen(cfg.port, '127.0.0.1', () => log('listening on', cfg.port, 'mode', cfg.mode))
}

// ---------- tray ----------
function makeTray() {
  const ico = path.join(__dirname, 'icon.ico')
  try { tray = new Tray(fs.existsSync(ico) ? nativeImage.createFromPath(ico) : nativeImage.createEmpty()) } catch { return }
  tray.setToolTip('Anima')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Anima', click: () => { userHidden = false; if (win && !cfg.hidden) showAvatar('tray') } },
    { label: 'Hide Anima', click: () => { userHidden = true; hideAvatar('tray') } },
    { label: 'Dance', click: () => { userHidden = false; if (!avatarShown()) fetch(STAGE + '/saytext', { method: 'POST', body: '2\nWatch this!' }).catch(() => {}); playMotion('dance') } },
    { label: 'Stop dancing', click: stopMotion },
    { label: 'Import avatar (.vrm)…', click: () => importDialog().catch(e => log('import dialog failed', e.message)) },
    { label: 'Use the default avatar', click: () => { importer.setModel(HOME, null); reloadAvatar(null) } },
    { label: 'Settings', click: () => require('electron').shell.openExternal('http://127.0.0.1:8765/settings') },
    { label: 'Bring her home', click: () => { const wa = screen.getPrimaryDisplay().workArea, t = unit.fit(wa.x + wa.width, wa.y + wa.height, F, glassH(), wa), w = unit.winPos(t.cx, t.top); if (!win || dragging) return; moveUnit(w.x, w.y); cfg.cx = t.cx; cfg.top = t.top; saveCfg({ cx: t.cx, top: t.top }); unitCall({ cx: t.cx, top: t.top, save: 1 }) } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]))
  tray.on('click', () => { if (!win) return; if (avatarShown()) { userHidden = true; hideAvatar('tray') } else { userHidden = false; showAvatar('tray') } })
}

// ---------- start ----------
if (VTEST) app.setPath('userData', path.join(HOME, 'anima-vtest-userdata'))   // a test copy never collides with the live app's single-instance lock
if (!app.requestSingleInstanceLock()) { app.quit() } else {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  app.setAppUserModelId('Anima.Avatar')
  app.on('second-instance', () => { if (win && !cfg.hidden && !VTEST) showAvatar('second-instance') })
  app.whenReady().then(() => {
    log('start', cfg)
    createWindow(); serve(); if (!cfg.hidden && !VTEST) makeTray()
    setInterval(gameTick, 1000)
    if (!VTEST && (cfg.mode === 'live' || cfg.voiceOnly)) pollBridge()
    if (!VTEST) wakeLoop()
    if (!cfg.hidden && !has('--vtest-noear')) earLoop()
    if (!cfg.hidden && dockCfg().enabled) dockPoll()   // DOCK-1: fallback when the stage does not post   // the test seam POST /test {ear} drives her instead when --vtest-noear
  })
  app.on('window-all-closed', () => app.quit())
}

// IMPORT-1: swap the avatar without a restart. file = null goes back to the default avatar.
function reloadAvatar(file) {
  cfg.model = file || path.join(HOME, 'avatar', 'Kotone.vrm')
  log('avatar ->', cfg.model)
  if (win && !win.isDestroyed()) win.reload()
}
async function importDialog() {
  const res = await dialog.showOpenDialog({ title: 'Import your avatar', properties: ['openFile'], filters: [{ name: 'VRM avatar', extensions: ['vrm'] }] })
  if (res.canceled || !res.filePaths[0]) return
  const r = importer.importAvatar(res.filePaths[0], HOME); log('import (tray)', JSON.stringify(r))
  if (r.ok) reloadAvatar(r.saved)
  else dialog.showMessageBox({ type: 'warning', title: 'Anima', message: 'That avatar could not be imported', detail: r.reason })
}
