// Small Windows helpers through koffi (no native build step).
// gameNow(): is a full-screen game in front?  mouseDown(): is the left button held (drag end even if the cursor outran the window)?
'use strict'
const path = require('path')
const fs = require('fs')

let api = null
function load() {
  if (api !== null) return api
  try {
    const koffi = require('koffi')
    const u32 = koffi.load('user32.dll')
    const k32 = koffi.load('kernel32.dll')
    const mm = koffi.load('winmm.dll')
    const RECT = koffi.struct('ANIMA_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
    const MI = koffi.struct('ANIMA_MONITORINFO', { cbSize: 'uint32', rcMonitor: RECT, rcWork: RECT, dwFlags: 'uint32' })
    api = {
      fg: u32.func('void* __stdcall GetForegroundWindow()'),
      rect: u32.func('bool __stdcall GetWindowRect(void* h, _Out_ ANIMA_RECT* r)'),
      mon: u32.func('void* __stdcall MonitorFromWindow(void* h, uint32 f)'),
      monInfo: u32.func('bool __stdcall GetMonitorInfoW(void* m, _Inout_ ANIMA_MONITORINFO* mi)'),
      pidOf: u32.func('uint32 __stdcall GetWindowThreadProcessId(void* h, _Out_ uint32* pid)'),
      cls: u32.func('int __stdcall GetClassNameW(void* h, _Out_ uint8_t* buf, int n)'),
      key: u32.func('int16 __stdcall GetAsyncKeyState(int k)'),
      zoomed: u32.func('bool __stdcall IsZoomed(void* h)'),
      open: k32.func('void* __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'),
      image: k32.func('bool __stdcall QueryFullProcessImageNameW(void* h, uint32 flags, _Out_ uint8_t* buf, _Inout_ uint32* n)'),
      close: k32.func('bool __stdcall CloseHandle(void* h)'),
      addr: koffi.address,
      // MOVE-1: moving her window and the stage's glass in physical pixels
      swp: u32.func('bool __stdcall SetWindowPos(intptr h, intptr after, int x, int y, int w, int hh, uint32 f)'),
      rectOf: u32.func('bool __stdcall GetWindowRect(intptr h, _Out_ ANIMA_RECT* r)'),
      tbp: mm.func('uint32 __stdcall timeBeginPeriod(uint32 ms)'), tep: mm.func('uint32 __stdcall timeEndPeriod(uint32 ms)'),
      isWin: u32.func('bool __stdcall IsWindow(intptr h)'),
      reg: u32.func('uint32 __stdcall RegisterWindowMessageW(str16 s)'),
      smt: u32.func('intptr __stdcall SendMessageTimeoutW(intptr h, uint32 m, intptr w, intptr l, uint32 f, uint32 ms, _Out_ intptr* res)')
    }
  } catch (e) {
    console.log('winapi unavailable:', e && e.message)
    api = false
  }
  return api
}

// Apps that go full screen but are not games: never treat them as one.
const NOT_GAMES = /^(chrome|msedge|firefox|brave|opera|vivaldi|vlc|mpv|mpc-hc64|potplayermini64|wmplayer|applicationframehost|explorer|lightshot|sharex|snippingtool|screenclippinghost|obs64|electron|anima|claude|code|discord|spotify|steamwebhelper|textinputhost|searchhost|startmenuexperiencehost|shellexperiencehost|lockapp)$/i
const SHELL_CLASSES = /^(Progman|WorkerW|Shell_TrayWnd|Shell_SecondaryTrayWnd)$/

function processName(a, pid) {
  const h = a.open(0x1000, false, pid) // PROCESS_QUERY_LIMITED_INFORMATION
  if (!h) return ''
  try {
    const buf = Buffer.alloc(1040); const n = [520]
    if (!a.image(h, 0, buf, n)) return ''
    return path.basename(buf.toString('utf16le', 0, n[0] * 2), '.exe')
  } finally { a.close(h) }
}

// ownHwnds: window handles (as BigInt or number) of our own windows. testFlag: a file that forces game mode (test seam).
function gameNow(ownHwnds = [], testFlag = '') {
  if (testFlag && fs.existsSync(testFlag)) return true
  const a = load(); if (!a) return false
  const h = a.fg(); if (!h) return false
  const addr = a.addr(h)
  if (ownHwnds.some(o => BigInt(o) === BigInt(addr))) return false
  const cb = Buffer.alloc(512); const cn = a.cls(h, cb, 255)
  if (SHELL_CLASSES.test(cb.toString('utf16le', 0, cn * 2))) return false
  if (a.zoomed(h)) return false   // maximized app windows (Discord, editors) are not games
  const r = {}; if (!a.rect(h, r)) return false
  const mi = { cbSize: 40, rcMonitor: {}, rcWork: {}, dwFlags: 0 }
  if (!a.monInfo(a.mon(h, 2), mi)) return false
  const m = mi.rcMonitor
  const covers = r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
  if (!covers) return false
  const pid = [0]; a.pidOf(h, pid)
  const name = processName(a, pid[0])
  return !!name && !NOT_GAMES.test(name)
}

function mouseDown() {
  const a = load(); if (!a) return null
  return (a.key(0x01) & 0x8000) !== 0
}

// MOVE-1: put a window at x,y (physical px) keeping its size; never activates, never changes the z-order.
function moveWin(h, x, y) { const a = load(); return !!a && a.swp(h, 0, x, y, 0, 0, 0x0001 | 0x0004 | 0x0010 | 0x0200) }
function rectOf(h) { const a = load(), r = {}; return a && a.rectOf(h, r) ? { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top } : null }
const isWindow = h => { const a = load(); return !!a && !!h && a.isWin(h) }
// Fine timers only while she is being moved: a plain 8 ms timer really fires every 15.6 ms on Windows.
let fine = false
function fineTimer(on) { const a = load(); if (!a || on === fine) return; fine = on; on ? a.tbp(1) : a.tep(1) }
let unitMsg = 0
// The stage moves its glass (and everything on it) so the glass centre is cx and its top edge is top. Synchronous: when this returns the box is there.
function placeUnit(h, cx, top) {
  const a = load(); if (!a || !h) return false
  if (!unitMsg) unitMsg = a.reg('KOTONE_UNIT_PLACE')
  const res = [0]
  return Number(a.smt(h, unitMsg, cx, top, 0x0002, 40, res)) !== 0 && Number(res[0]) === 1
}

module.exports = { gameNow, mouseDown, moveWin, rectOf, isWindow, placeUnit, fineTimer }
