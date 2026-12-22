// Anima's page: draws her (three.js + three-vrm), speaks lines with lip sync, runs the talk box.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { createMotions } from './motion.js'   // DANCE-1
import { createExpr } from './expr.js'     // EXPR-1
import { createMouth } from './mouth.js'   // LIPS-1
import { createVoice } from './voice.js'   // VOICE-1
import { createFx } from './fx.js'         // FX-1
import { createReact } from './react.js'   // REACT-1
import { createFingers } from './fingers.js'   // FINGER-1

const A = window.anima
const $ = id => document.getElementById(id)
const canvas = $('stage'), caption = $('caption'), statusEl = $('status'), wordsEl = $('words'), input = $('input'), mic = $('mic')
const BOX = new URLSearchParams(location.search).has('box')   // no-avatar mode: only the talk box
if (BOX) document.body.classList.add('box')
const log = (...a) => { try { A.log(...a.map(String)) } catch {} }
window.addEventListener('error', e => log('error', e.message, e.filename + ':' + e.lineno))
window.addEventListener('unhandledrejection', e => log('rejection', e.reason && (e.reason.stack || e.reason.message || e.reason)))

// ---------------- scene ----------------
// MOVE-1: no preserveDrawingBuffer: pixels are only read right after a render, in the same call (overHer / updateHit)
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: false })
renderer.setClearColor(0x000000, 0)
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 50)
const key = new THREE.DirectionalLight(0xffffff, Math.PI * 0.75); key.position.set(0.6, 1.2, 1.6); scene.add(key)
scene.add(new THREE.AmbientLight(0xffffff, 0.3))
const lookTarget = new THREE.Object3D(); scene.add(lookTarget)
const lookBase = new THREE.Vector3()

// MOVE-1 geometry (CONTRACT.md): the window is 1.3F high, soles 0.06F above its bottom edge, 0.24F free above her head.
const SOLE = 1 - 0.06 / 1.3, HEAD = 0.24 / 1.3          // rows of the soles / the top of her head, as a fraction of the window height
const FADE = 0.11                                        // close-up: the soft fade ends on the sole row and starts this much higher
const figH = () => canvas.clientHeight / 1.3             // F in CSS px
let vrm = null, fit = { cy: 1, h: 1.6, top: 1.8, eye: 1.6, eyeUp: 0.06 }, ends = null   // ends = the real mesh's highest and lowest vertices ([y, z] pairs)
let bufKey = ''
// MOVE-1: main says how big she is ('fig'). Her window always keeps its size; only this canvas grows and shrinks in it, standing on the same line.
let ox = 0, oy = 0   // the canvas's corner inside the window: mouse events are window pixels, everything else here is canvas pixels
if (A.onFig) A.onFig(f => { if (BOX) return; ox = f.left; oy = f.top; Object.assign(canvas.style, { left: ox + 'px', top: oy + 'px', width: f.size + 'px', height: f.size + 'px' }); resize(); placeZoom() })
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight, r = window.devicePixelRatio
  if (!w || !h) return
  const k = w + 'x' + h + '@' + r
  if (k === bufKey) return
  if (bufKey && limb.on) scaleHold(h / parseFloat(bufKey.split('x')[1]))   // the wheel or another screen's scale while she is held
  bufKey = k
  if (renderer.getPixelRatio() !== r) renderer.setPixelRatio(r)   // exactly the displayed pixels, also after moving to a screen with another scale
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  frame()
  placeZoom()
  if (vrm && (renderOn || speaking) && !addonsGone()) renderer.render(scene, camera)   // a new size clears the canvas: draw in the same frame, so she never blinks (FX-1: not while she has vanished)
}
function frame() {
  // MOVE-1: solve the level camera so that her real head top and soles land exactly on the contract's rows.
  const torso = zoomLvl === 3   // ZOOM-1: chest-up close-up: the same rows, the crop line sits where the soles would be
  const mask = torso ? `linear-gradient(to bottom, #000 ${((SOLE - FADE) * 100).toFixed(2)}%, rgba(0,0,0,0) ${(SOLE * 100).toFixed(2)}%)` : ''   // ALIGN-1: soft fade into the box, no hard cut
  canvas.style.webkitMaskImage = canvas.style.maskImage = mask
  if (!ends) { camera.updateProjectionMatrix(); return }
  const tn = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), nT = 1 - 2 * HEAD, nB = 1 - 2 * SOLE
  const low = torso ? [[fit.top - fit.h * 0.42, 0]] : ends.low
  let dist = fit.h / 2 / tn, cy = fit.cy
  for (let i = 0; i < 6; i++) {   // which vertex is outermost depends a little on the distance: settles in 2-3 rounds
    const ndc = p => (p[0] - cy) / ((dist - p[1]) * tn)
    let T = ends.high[0], L = low[0]
    for (const p of ends.high) if (ndc(p) > ndc(T)) T = p
    for (const p of low) if (ndc(p) < ndc(L)) L = p
    dist = ((T[0] - L[0]) / tn + nT * T[1] - nB * L[1]) / (nT - nB)
    cy = T[0] - nT * tn * (dist - T[1])
  }
  camera.position.set(0, cy, dist)
  camera.rotation.set(0, 0, 0)
  camera.near = Math.max(0.05, dist - 3); camera.far = dist + 3
  camera.updateProjectionMatrix(); camera.updateMatrixWorld()
  lookBase.set(0, fit.eye, dist)
}
window.addEventListener('resize', resize)
;(function watchScale() { matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => { resize(); watchScale() }, { once: true }) })()

// MEM-1 (Dec 21): every texture of the model goes to the GPU now, then the decoded pictures this page still holds
// (ImageBitmaps, ~180 MB for the default avatar) are closed: the GPU copy is all that is ever drawn. A texture is never
// uploaded again after this (nothing sets needsUpdate on them), except after a lost WebGL context, so then the page
// simply loads again (main.js sends it its state on did-finish-load, as after any reload).
async function releaseImages(root) {
  const tex = new Set()
  root.traverse(o => {
    for (const m of [].concat(o.material || [])) {
      for (const k in m) { const v = m[k]; if (v && v.isTexture) tex.add(v) }
      if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture) tex.add(v) }
    }
  })
  const need = texNeed(root), shrink = window.__texScale ? s => window.__texScale[[...tex].find(x => x.source === s).name] || 1 : s => need.get(s) || 1
  for (const src of new Set([...tex].map(t => t.source))) {
    const d = src.data, f = shrink(src)
    if (f <= 1 || !(typeof ImageBitmap !== 'undefined' && d instanceof ImageBitmap)) continue
    const nb = await createImageBitmap(d, { resizeWidth: Math.max(1, d.width / f | 0), resizeHeight: Math.max(1, d.height / f | 0), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    for (const t of tex) if (t.source === src) t.userData.w = d.width, t.userData.h = d.height
    d.close(); src.data = nb
  }
  for (const t of tex) renderer.initTexture(t)
  for (const t of tex) { const d = t.image; if (typeof ImageBitmap !== 'undefined' && d instanceof ImageBitmap && d.width) { if (!t.userData.w) t.userData.w = d.width, t.userData.h = d.height; t.userData.uw = d.width } }
  for (const t of tex) { const d = t.image; if (typeof ImageBitmap !== 'undefined' && d instanceof ImageBitmap) d.close() }
}
// MEM-2: how far each picture can shrink and still have at least one texel per screen pixel where she is drawn largest
// (the close-up at the biggest size: F_MAX = 800 px in unit.js, zoom 3 shows the top 0.42 of her in F rows). Texel density
// per metre of her rest-pose surface, the 2nd percentile by area (seen face-on, so it never under-estimates), divided by
// those pixels per metre; the shrink is the largest power of two that keeps that at >= 1, at most 4. On the default avatar
// this halves or quarters the face skin, eyes, brows, lashes, mouth, back hair and a few small cloth pictures
// (~35 MB of GPU memory); the 2048 px body / clothes / hair pictures stay as they are (they are ~1:1 at the close-up).
const F_MAX = 800, NEAR_PART = 0.42
function texNeed(root) {
  const per = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  root.updateMatrixWorld(true)
  let top = -1e9, bot = 1e9
  root.traverse(o => {
    if (!o.isMesh || !o.visible || !o.geometry.index || !o.geometry.attributes.uv) return
    const mats = [].concat(o.material), uv = o.geometry.attributes.uv, ix = o.geometry.index, srcs = new Set()
    for (const m of mats) { for (const k in m) if (m[k] && m[k].isTexture) srcs.add(m[k].source); if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture) srcs.add(v.source) } }
    const big = [...srcs].filter(s => s.data && s.data.width > 64)
    const P = new Map(), pos = i => { let v = P.get(i); if (!v) { v = new THREE.Vector3(); o.getVertexPosition(i, v); o.localToWorld(v); P.set(i, v); if (v.y > top) top = v.y; if (v.y < bot) bot = v.y } return v }
    for (let t = 0; t < ix.count; t += 3) {
      const i0 = ix.getX(t), i1 = ix.getX(t + 1), i2 = ix.getX(t + 2)
      const wa = a.subVectors(pos(i1), pos(i0)).cross(b.subVectors(pos(i2), pos(i0))).length() / 2
      if (!big.length || wa < 1e-9) continue
      const ua = Math.abs((uv.getX(i1) - uv.getX(i0)) * (uv.getY(i2) - uv.getY(i0)) - (uv.getX(i2) - uv.getX(i0)) * (uv.getY(i1) - uv.getY(i0))) / 2
      for (const s of big) { let e = per.get(s); if (!e) per.set(s, e = []); e.push([Math.sqrt(ua * s.data.width * s.data.height / wa), wa]) }
    }
  })
  const pxPerM = F_MAX / (NEAR_PART * Math.max(0.1, top - bot)), out = new Map()
  for (const [s, e] of per) {
    e.sort((x, y) => x[0] - y[0]); const tot = e.reduce((n, x) => n + x[1], 0); let acc = 0, r = e[0][0]
    for (const x of e) { acc += x[1]; if (acc >= 0.02 * tot) { r = x[0]; break } }
    const k = r / pxPerM, f = k >= 4 ? 4 : k >= 2 ? 2 : 1
    if (f > 1) out.set(s, f)
  }
  return out
}
window.__texNeed = () => { const o = {}, add = x => { if (x && x.isTexture && x.userData.w) o[x.name] = [x.userData.w, x.userData.uw] }; vrm.scene.traverse(m => { for (const t of [].concat(m.material || [])) { for (const k in t) add(t[k]); if (t.uniforms) for (const k in t.uniforms) add(t.uniforms[k] && t.uniforms[k].value) } }); return o }   // test seam: name -> [original width, uploaded width]
canvas.addEventListener('webglcontextlost', () => { log('webgl context lost: reloading the page'); setTimeout(() => location.reload(), 500) })

// MOVE-1: every drawn vertex of the posed (skinned) mesh, in world space
const _p = new THREE.Vector3()
function eachVertex(fn) {
  vrm.scene.updateMatrixWorld(true)
  vrm.scene.traverse(o => {
    if (!o.isMesh || !o.visible) return
    const pos = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : pos.count, seen = new Uint8Array(pos.count)
    for (let i = 0; i < n; i++) { const k = ix ? ix.getX(i) : i; if (seen[k]) continue; seen[k] = 1; o.getVertexPosition(k, _p); o.localToWorld(_p); fn(_p) }
  })
}
// test seam: where she really is in the window right now, CSS px (scans the mesh; not for per-frame use)
window.__geom = () => {
  const w = canvas.clientWidth, h = canvas.clientHeight
  let lo = 0, hi = h
  if (vrm) { lo = -1e9; hi = 1e9; eachVertex(p => { p.project(camera); const y = (1 - p.y) / 2 * h; if (y > lo) lo = y; if (y < hi) hi = y }) }
  const hp = vrm && toScreen('hips')
  return { soleY: +(zoomLvl === 3 ? h * SOLE : lo).toFixed(2), headTopY: +hi.toFixed(2), centreX: +(hp ? hp.x : w / 2).toFixed(2), w, h }
}

async function loadModel() {
  const buf = await A.model()
  const loader = new GLTFLoader()
  loader.register(p => new VRMLoaderPlugin(p))
  const gltf = await new Promise((ok, bad) => loader.parse(buf, '', ok, bad))
  vrm = gltf.userData.vrm
  try { VRMUtils.removeUnnecessaryVertices(gltf.scene) } catch {}
  try { (VRMUtils.combineSkeletons || VRMUtils.removeUnnecessaryJoints)(gltf.scene) } catch {}
  VRMUtils.rotateVRM0(vrm)
  vrm.scene.traverse(o => { o.frustumCulled = false })
  scene.add(vrm.scene)
  await releaseImages(vrm.scene)   // MEM-1
  rigInit()
  fingers = BOX ? null : createFingers({ B, toPx: v => scr(v), unit: () => pxPerUnit(0), height: () => fit.h })   // FINGER-1
  pose(0, 0)
  vrm.update(0)
  // MOVE-1: her height comes from the real posed mesh (hair and shoe soles included), not from bone guesses.
  let top = -1e9, bottom = 1e9
  eachVertex(p => { if (p.y > top) top = p.y; if (p.y < bottom) bottom = p.y })
  const band = (top - bottom) * 0.05; ends = { high: [], low: [] }
  eachVertex(p => { if (p.y > top - band) ends.high.push([p.y, p.z]); else if (p.y < bottom + band) ends.low.push([p.y, p.z]) })
  B('head').getWorldPosition(_p)
  const eyeUp = vrm.lookAt ? vrm.lookAt.offsetFromHeadBone.y : 0.06
  fit = { cy: (top + bottom) / 2, h: top - bottom, top, eye: _p.y + eyeUp, eyeUp }
  // the user's rule: the glass is as wide as she is. Her visible width at rest (arms down), as a fraction of her height.
  let wl = 1e9, wr = -1e9; eachVertex(p => { if (p.x < wl) wl = p.x; if (p.x > wr) wr = p.x }); if (A.body) A.body((wr - wl) / (top - bottom))
  if (vrm.lookAt) vrm.lookAt.target = lookTarget
  frame(); lookTarget.position.copy(lookBase)
  if (A.motionFile) { motions = createMotions({ vrm, load: A.motionFile, log }); motions.ready.then(n => log('motions', n)) }   // DANCE-1
  addonsReady()   // EXPR-1 / LIPS-1 / REACT-1 / FX-1
  log('model ready', JSON.stringify({ h: fit.h.toFixed(2), exprs: Object.keys(vrm.expressionManager?.expressionMap || {}).length }))
}


// ---------------- life: pose, breathing, blink, lean while carried ----------------
const B = n => vrm && vrm.humanoid.getNormalizedBoneNode(n)
let lean = 0, leanVel = 0, leanTarget = 0

// VTUBER-1: idle life (weight shift, look-around), attentive / thinking states, speaking gesture.
const damp = (cur, tar, k, dt) => cur + (tar - cur) * (1 - Math.exp(-k * dt))
const rnd = (a, b) => a + Math.random() * (b - a)
let earMode = 'idle'                       // idle | hearing | thinking (from the ears' /state, read-only)
let wAtt = 0, wThink = 0                   // smoothed weights of the attentive / thinking poses
let shift = 0, shiftTar = 0, shiftAt = 4   // weight shift (-1..1)
let gx = 0, gy = 0, gTx = 0, gTy = 0, gazeAt = 3, gazeBack = 0   // look-around offsets (world units at the viewer plane)
let gest = -1                              // nod/gesture clock, -1 = none
let mimeOpen = 0                           // mouth opening of the mimed line, for tests
const vis = { aa: 0, ih: 0, ou: 0, oh: 0, ee: 0 }, visTar = { aa: 0, ih: 0, ou: 0, oh: 0, ee: 0 }
function life(t, dt) {
  const busy = speaking || wAtt > 0.5 || wThink > 0.5
  wAtt = damp(wAtt, earMode === 'hearing' || listening ? 1 : 0, 4, dt)
  wThink = damp(wThink, earMode === 'thinking' && !speaking ? 1 : 0, 3, dt)
  if (t > shiftAt) { shiftTar = Math.random() < 0.3 ? 0 : rnd(-1, 1); shiftAt = t + rnd(6, 12) }
  shift = damp(shift, shiftTar, 0.7, dt)
  if (t > gazeAt && !busy) { gTx = rnd(-0.32, 0.32) * fit.h; gTy = rnd(-0.14, 0.12) * fit.h; gazeAt = t + rnd(5, 11); gazeBack = t + rnd(1.2, 2.4) }
  if (gazeBack && t > gazeBack) { gTx = 0; gTy = 0; gazeBack = 0 }
  if (busy) { gTx = 0; gTy = 0 }
  if (wThink > 0.05) { gTx = -0.3 * fit.h * wThink; gTy = 0.18 * fit.h * wThink }   // thinking: eyes drift up and aside
  gx = damp(gx, gTx, 5, dt); gy = damp(gy, gTy, 5, dt)
  if (gest >= 0) { gest += dt; if (gest > 1.4) gest = -1 }
}
function pose(t, dt) {
  life(t, dt)
  const gp = gest >= 0 ? Math.sin(Math.min(1, gest / 1.4) * Math.PI) : 0           // 0..1..0 over the gesture
  const nod = gest >= 0 ? Math.sin(Math.min(1, gest / 0.55) * Math.PI) * (gest < 0.55 ? 1 : 0) : 0
  const br = Math.sin(t * 1.5)
  const set = (n, x, y, z) => { const b = B(n); if (b) b.rotation.set(x, y, z) }
  set('leftUpperArm', 0.05, 0, -1.26 + br * 0.012)
  set('rightUpperArm', 0.05, 0, 1.26 - br * 0.012)
  set('leftLowerArm', 0, 0, -0.1)
  set('rightLowerArm', 0, 0, 0.1 + gp * 0.22 + wThink * 0.1)
  set('leftHand', 0, 0, 0)
  set('rightHand', 0, 0, 0)
  // carried: a calm spring toward a lean against the motion, never more than a few degrees
  leanVel += ((leanTarget - lean) * 60 - leanVel * 11) * dt
  lean += leanVel * dt
  leanTarget *= Math.exp(-dt * 6)
  const own = 1 - look.k, gazeYaw = own * gx / Math.max(0.5, fit.h) * 0.45, gazePitch = own * gy / Math.max(0.5, fit.h) * -0.5   // the head follows the eyes a little (MOVE-1: to the same side; it turned the other way. Not while the mouse leads her eyes)
  set('spine', br * 0.012 + wAtt * 0.035, Math.sin(t * 0.45) * 0.03 * (1 - wAtt), Math.sin(t * 0.7) * 0.015 + lean * 0.5 - shift * 0.02)
  set('chest', br * 0.018 + wAtt * 0.02, 0, lean * 0.3)
  set('neck', gazePitch * 0.4, gazeYaw * 0.4, -lean * 0.4)
  set('head', Math.sin(t * 0.6) * 0.02 * (1 - wAtt) + talkNod + nod * 0.13 + gazePitch * 0.6 - wThink * 0.04, Math.sin(t * 0.37) * 0.05 * (1 - wAtt) + gazeYaw * 0.6 + wThink * 0.1, Math.sin(t * 0.5) * 0.02 - lean * 0.3 + wAtt * 0.05 - wThink * 0.07 + gp * 0.03)
  set('hips', 0, 0, shift * 0.025)
  const hp = B('hips'); if (hp) hp.position.set(shift * 0.012, hipsY, hp.position.z)   // MOVE-1: the legs follow from the planted feet (limbsApply)
}
let blinkAt = 2, blinkT = -1, blinkLeft = 0
function face(t, dt) {
  const em = vrm.expressionManager; if (!em) return
  // natural blink: irregular gaps, sometimes a double blink, a touch slower when thinking
  if (t > blinkAt && blinkT < 0) { blinkT = 0; blinkLeft = Math.random() < 0.18 ? 1 : 0 }
  let blink = 0
  if (blinkT >= 0) {
    blinkT += dt; const c = 0.06, o = 0.13 + wThink * 0.05
    blink = blinkT < c ? blinkT / c : Math.max(0, 1 - (blinkT - c) / o)
    if (blinkT > c + o) { if (blinkLeft) { blinkLeft = 0; blinkT = 0 } else { blinkT = -1; blinkAt = t + 2.2 + Math.random() * 4.3 } }
  }
  em.setValue('blink', blink)
  if (lips && lips.frame(em, dt, vis)) mimeOpen = lips.open   // LIPS-1: the lip sync engine owns the mouth while a line plays
  else {
  for (const k in vis) vis[k] = damp(vis[k], visTar[k], 22, dt)
  mimeOpen = Math.max(vis.aa, vis.ih, vis.ou, vis.oh, vis.ee)
  em.setValue('aa', Math.max(mouth, vis.aa))
  em.setValue('ih', vis.ih); em.setValue('ou', vis.ou); em.setValue('ee', vis.ee)
  em.setValue('oh', Math.max(mouth * 0.25 * (0.5 + 0.5 * Math.sin(t * 9)), vis.oh))
  }
  em.setValue('happy', Math.max(speaking ? 0.22 : 0.08, wAtt * 0.18))
  if (expr) expr.frame(em, dt, { speaking: speaking && !(voice && !voice.soon()), under: lips && lips.written })   // EXPR-1: blended expression on top (its mouth gives way to speech)
}

// VTUBER-1: a muted line is mimed from its text: vowels pick the mouth shape, consonants and spaces close it,
// punctuation pauses; the whole line lasts the same seconds the stage shows it. Starts with a small nod.
function mimePlan(text, secs) {
  const units = []
  for (const ch of text.toLowerCase()) {
    if (/[aeiouy]/.test(ch)) units.push({ w: 2, v: ch === 'a' ? 'aa' : ch === 'o' ? 'oh' : ch === 'u' ? 'ou' : ch === 'e' ? 'ee' : 'ih', a: rnd(0.55, 1) })
    else if (/[a-z]/.test(ch)) units.push({ w: 1, v: null, a: 0 })
    else if (/[,;:]/.test(ch)) units.push({ w: 3, v: null, a: 0 })
    else if (/[.!?]/.test(ch)) units.push({ w: 5, v: null, a: 0 })
    else if (/\s/.test(ch)) units.push({ w: 0.8, v: null, a: 0 })
  }
  const total = units.reduce((s, u) => s + u.w, 0) || 1, span = secs * 0.92
  let at = 0
  return units.map(u => { const d = u.w / total * span, r = { t0: at, t1: at + d, v: u.v, a: u.a }; at += d; return r })
}
async function mime(l) {
  if (lips && lips.ready()) return lipMime(l)   // LIPS-1
  const secs = l.secs || textSecs(l.text), plan = mimePlan(l.text, secs), t0 = performance.now()
  gest = 0
  let i = 0
  while (!hushed && !l.cut && performance.now() - t0 < secs * 1000) {
    const e = (performance.now() - t0) / 1000
    while (i < plan.length - 1 && plan[i].t1 < e) i++
    for (const k in visTar) visTar[k] = 0
    const u = plan[i]
    if (u && u.v && e <= u.t1) visTar[u.v] = u.a
    talkNod = 0.03 * mimeOpen
    await wait(16)
  }
  for (const k in visTar) visTar[k] = 0
  talkNod = 0
}

// ---------------- voice and lip sync ----------------
const ac = new AudioContext()
const analyser = ac.createAnalyser(); analyser.fftSize = 1024
const out = ac.createGain(); analyser.connect(out); out.connect(ac.destination)
const samples = new Float32Array(analyser.fftSize)
let mouth = 0, talkNod = 0, source = null, speaking = false, hushed = false
function level() {
  if (!source) return 0
  analyser.getFloatTimeDomainData(samples)
  let s = 0; for (const v of samples) s += v * v
  return Math.sqrt(s / samples.length)
}

const queue = []
let playing = null   // the line of `queue` being spoken now
const trace = []
window.__animaTest = { say: l => { queue.push(l); pump() }, mouth: () => Math.max(mouth, mimeOpen), state: () => ({ speaking, queue: queue.length, listening, earMode, wAtt: +wAtt.toFixed(2), wThink: +wThink.toFixed(2), shift: +shift.toFixed(2), gx: +gx.toFixed(3), gy: +gy.toFixed(3), gest }), vis: () => ({ ...vis }), trace: () => trace.splice(0) }
let lingerTimer = null
A.onLine(l => { if (l.mime && voice && voice.mime(l)) return; queue.push(l); pump() })   // VOICE-1: no mime of a line that is really spoken
async function pump() {
  if (speaking) return
  let l; do l = queue.shift(); while (l && l.mime && voice && voice.mime(l)); if (!l) return
  speaking = true; hushed = false; A.state('speaking'); clearTimeout(lingerTimer); kick()   // MOVE-1
  for (;;) {
    playing = l
    try { await speak(l) } catch (e) { log('speak failed', e && e.message) }
    source = null
    if (!(queue[0] && queue[0].voice)) break
    l = queue.shift(); hushed = false   // VOICE-1: straight on into the voice, never idle for a frame
  }
  speaking = false; playing = null; A.state('idle')
  if (queue.length) return pump()
  lingerTimer = setTimeout(() => { if (!speaking && !busyUi()) hideCaption() }, 6000)
  if (BOX) A.boxDone(7000)
}
const textSecs = t => Math.max(2, Math.min(12, t.length / 14))
const wait = ms => new Promise(r => setTimeout(r, ms))
async function speak(l) {
  if (l.voice) return speakVoice()   // VOICE-1
  if (l.mime) return mime(l)   // VTUBER-1: the stage shows the words; she only talks
  showWords(l.text, 0); setStatus('')
  const mute = l.textOnly || (!l.wav && await A.mute())
  if (mute) {   // text only: words appear at a reading pace
    const secs = l.secs || textSecs(l.text), t0 = performance.now()
    while (!hushed && !l.cut && performance.now() - t0 < secs * 1000) { showWords(l.text, (performance.now() - t0) / (secs * 700)); await wait(80) }
    showWords(l.text, 1); return
  }
  const r = l.wav ? await fetch(l.wav) : await fetch('http://127.0.0.1:8766/v1/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: l.text }) })
  if (!r.ok) throw new Error('voice ' + r.status)
  out.gain.value = l.silent ? 0 : 1
  const audio = await ac.decodeAudioData(await r.arrayBuffer())
  const track = lips && lips.ready() ? await lips.analyze(audio, l.text) : null   // LIPS-1: phones aligned to the audio before it plays
  if (hushed) { showWords(l.text, 1); return }
  if (ac.state !== 'running') await ac.resume()
  source = ac.createBufferSource(); source.buffer = audio; source.connect(analyser)
  const t0 = ac.currentTime
  const done = new Promise(res => { source.onended = res })
  source.start()
  if (track) lips.start(track, () => ac.currentTime - t0 - (ac.outputLatency || 0))   // LIPS-1: the time the listener hears
  const tick = setInterval(() => showWords(l.text, (ac.currentTime - t0) / audio.duration), 90)
  await done; clearInterval(tick)
  if (track) lips.stop()
  showWords(l.text, 1)
}
function hush() { hushed = true; if (voice) voice.hush(playing && playing.mime ? playing.text : ''); try { source && source.stop() } catch {} }
A.onHush(hush)
A.onEar(s => { earMode = s })

// ---------------- talk box ----------------
let name = 'Anima', listening = false, typing = false
function busyUi() { return listening || typing || document.activeElement === input && input.value }
function setStatus(s) { statusEl.textContent = s; if (s) showCaption() }
function showCaption() { caption.hidden = false; caption.classList.remove('fading') }
function hideCaption() { caption.classList.add('fading'); setTimeout(() => { if (caption.classList.contains('fading')) { caption.hidden = true; wordsEl.textContent = ''; statusEl.textContent = '' } }, 400) }
function showWords(text, frac) {
  showCaption(); wordsEl.classList.remove('you')
  const words = text.split(/\s+/), n = Math.max(1, Math.ceil(words.length * Math.min(1, Math.max(0.02, frac))))
  wordsEl.textContent = ''
  const now = document.createElement('span'); now.textContent = words.slice(0, n).join(' ')
  const later = document.createElement('span'); later.className = 'later'; later.textContent = n < words.length ? ' ' + words.slice(n).join(' ') : ''
  wordsEl.append(now, later)
  wordsEl.scrollTop = wordsEl.scrollHeight
}
function showYou(text) { showCaption(); wordsEl.textContent = text; wordsEl.classList.add('you') }
function setListening(on) { listening = on; document.body.classList.toggle('listening', on) }

let chime = null
async function playSound(n, vol = 0.3) {
  try { const p = await A.soundPath(n); if (!p) return; const a = new Audio(p); a.volume = vol; await a.play() } catch {}
}
A.onWake(o => {
  document.body.classList.remove('leaving'); document.body.classList.add('entering'); setTimeout(() => document.body.classList.remove('entering'), 400)
  hush(); setListening(true); setStatus('Listening…'); wordsEl.textContent = ''
  if (o && o.chime) playSound('listen', 0.35)
  clearTimeout(chime); chime = setTimeout(() => { if (listening && !wordsEl.textContent) { setListening(false); hideCaption() } }, 20000)
})
A.onHeard(t => {
  setListening(false)
  if (!t) { setStatus("Didn't catch that"); lingerTimer = setTimeout(hideCaption, 2500); return }
  showYou(t); setStatus('Sending to ' + name + '…')
})
A.onBoxHide(() => { document.body.classList.add('leaving') })
A.onLine(() => document.body.classList.remove('leaving'))
A.onSent(ok => { if (BOX) A.boxDone(ok ? 45000 : 5000); setStatus(ok ? 'Sent to ' + name : name + ' could not be reached'); clearTimeout(lingerTimer); lingerTimer = setTimeout(() => { if (!speaking) hideCaption() }, ok ? 4000 : 8000) })
A.onGame(g => { document.body.classList.toggle('game', g); if (g) { hush(); setListening(false); hideCaption() } })

input.addEventListener('focus', () => { typing = true })
input.addEventListener('blur', () => { typing = false })
input.addEventListener('keydown', async e => {
  if (e.key === 'Escape') { input.value = ''; input.blur(); return }
  if (e.key !== 'Enter') return
  const t = input.value.trim(); if (!t) return
  input.value = ''; showYou(t); setStatus('Sending to ' + name + '…')
  await A.send(t)
})

let talkOn = false, partialTimer = null
mic.addEventListener('click', async () => {
  if (talkOn) { setStatus('Finishing…'); await A.talk(); return }   // second click: done talking
  talkOn = true; mic.classList.add('on'); hush(); setListening(true)
  setStatus('Listening… click again when you are done'); wordsEl.textContent = ''
  playSound('listen', 0.3)
  partialTimer = setInterval(async () => { const p = await A.talkPartial(); if (p && p.text) showYou(p.text) }, 450)
  const r = await A.talk()
  clearInterval(partialTimer); talkOn = false; mic.classList.remove('on'); setListening(false)
  const t = (r && r.text || '').trim()
  if (!t) { setStatus(r && r.reason === 'cancelled' ? 'Cancelled' : "Didn't catch that"); lingerTimer = setTimeout(hideCaption, 2500); return }
  showYou(t); setStatus('Sending to ' + name + '…'); await A.send(t)
})
window.addEventListener('keydown', e => { if (e.key === 'Escape' && talkOn) A.talkCancel() })

// ---------------- mouse: click-through, drag, click to hush ----------------
// MOVE-1: what her page tells main while moving goes through `bus`, so the simulated runs of the test never move a window.
let sim = null
// PULL-3: the rope is tied at the shoulder or hip of the pulled limb, as long as the limb (and the finger) can reach: inside that, only the limb moves
function towTie() { const g = limb.reach && RIG[limb.root]; if (!g) return null; const s = scr(g.up.getWorldPosition(_v)); return { x: s.x + ox, y: s.y + oy, reach: limb.reach + (limb.finger ? limb.slack : 0) } }
const bus = {
  hit: v => { if (!sim) A.hit(v) },
  start: () => { if (sim) sim.calls.push('start'); else A.dragStart(towTie()) },
  end: () => { if (sim) sim.calls.push('end'); else A.dragEnd() },
  size: n => { if (sim) sim.calls.push(['size', n]); else if (A.size) A.size(n) }
}
const px = new Uint8Array(4)
let mx = -1, my = -1, overNow = false   // overNow: true | false | null (= main must be told again)
function readAlpha(x, y) {   // only valid right after renderer.render, in the same call
  if (BOX || x < 0 || y < 0 || y >= canvas.clientHeight || x >= canvas.clientWidth) return 0
  if (zoomLvl === 3 && y > canvas.clientHeight * SOLE) return 0   // faded out by the mask
  const gl = renderer.getContext(), r = renderer.getPixelRatio()
  gl.readPixels(Math.floor(x * r), gl.drawingBufferHeight - 1 - Math.floor(y * r), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
  return px[3]
}
function overHer(x, y) { if (BOX || !vrm || addonsGone()) return false; renderer.render(scene, camera); const a = readAlpha(x, y); addonsRedraw(); return a > 24 }   // for a click: draw, then read (FX-1: then the effect's frame again, so it never flickers)
function setOver(over) {
  if (over === overNow) return
  overNow = over; bus.hit(over); showZoom(over)
  canvas.style.cursor = over ? 'grab' : 'default'
  if (over) kick()
}
let hitX = -2, hitY = -2, hitAt = -1e9
function updateHit(now) {   // called right after a render. MOVE-1: at most 30 reads a second, and only 5 when neither the mouse nor she moves
  if (limb.on || dragging) return   // main ignores hits while she is towed; the state is sent again when she settles
  if (mx < 0) { setOver(false); return }
  const moved = mx !== hitX || my !== hitY || overNow === null
  if (!BOX && now - hitAt < (moved || inMotion() ? 32 : 200)) return
  hitX = mx; hitY = my; hitAt = now
  const el = document.elementFromPoint(mx + ox, my + oy)
  setOver(!!(el && el.closest && el.closest('#row, #caption:not([hidden]), #zoom')) || readAlpha(mx, my) > 24)
}
window.addEventListener('mousemove', e => { if (sim) return; mx = e.clientX - ox; my = e.clientY - oy; if (BOX) updateHit(performance.now()) })
document.addEventListener('mouseleave', () => { if (sim) return; mx = -1; if (overNow && !dragging && !limb.on) setOver(false) })

// ---------------- grab and pull ----------------
// LIMBS-1 / STRAIN-1 / ROPE-1 (Dec 21, the user: "move her individual limbs and pull her"): a grabbed hand or foot reaches for the cursor;
// what is left of the pull bends her spine, chest and neck that way; a firm pull tows her whole body on the rope.
// MOVE-1: one formula before, during and after the tow. The pull is always (cursor in her window) - (where you grabbed), so when the
// window starts to move nothing snaps: the limb keeps pointing at your hand and the bend carries on.
let dragging = false, clk = 0   // clk: seconds of drawn motion
// c = cursor, s = cursor smoothed, a = where you grabbed, h = the hand/foot then, r = its shoulder/hip then, t = where the hand/foot should be (window CSS px)
const limb = { on: false, root: null, kind: '', side: 1, cx: 0, cy: 0, sx: 0, sy: 0, ax: 0, ay: 0, hx: 0, hy: 0, rx: 0, ry: 0, tx: 0, ty: 0, reach: 0, msgAt: -1e9, ptrAt: -1e9, towAt: -1e9 }
const _v = new THREE.Vector3(), _S = new THREE.Vector3(), _T = new THREE.Vector3(), _pole = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3()
const _q = new THREE.Quaternion(), _qU = new THREE.Quaternion(), _qL = new THREE.Quaternion(), _qF = new THREE.Quaternion(), _X = new THREE.Vector3(1, 0, 0)
const _ray = new THREE.Raycaster(), _pl = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
const clampN = (v, a, b) => Math.max(a, Math.min(b, v)), smooth01 = v => { v = clampN(v, 0, 1); return v * v * (3 - 2 * v) }
function scr(v) { v.project(camera); return { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight } }
function toScreen(n) { const b = B(n); if (!b) return null; return scr(b.getWorldPosition(_v)) }
const pxPerUnit = z => canvas.clientHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / (camera.position.z - z)
function atDepth(x, y, z, out) {   // window px -> the world point on the plane at depth z
  _ray.setFromCamera({ x: x / canvas.clientWidth * 2 - 1, y: 1 - y / canvas.clientHeight * 2 }, camera)
  _pl.constant = -z
  return _ray.ray.intersectPlane(_pl, out)
}

// the four limbs: bones, lengths, and their own eased rotations (a released limb finishes easing back while another one is grabbed)
const RIG = {}
let hipsY = 0, footZ = 0.1, fingers = null
function rigInit() {
  const hp = B('hips'); hipsY = hp.position.y
  hp.parent.updateWorldMatrix(true, true)
  for (const s of ['left', 'right']) for (const kind of ['arm', 'leg']) {
    const arm = kind === 'arm', root = s + (arm ? 'UpperArm' : 'UpperLeg'), up = B(root), lo = B(s + (arm ? 'LowerArm' : 'LowerLeg')), end = B(s + (arm ? 'Hand' : 'Foot'))
    if (!up || !lo || !end) continue
    const Q = () => new THREE.Quaternion()
    const g = { kind, side: s === 'left' ? 1 : -1, up, lo, end, sh: arm ? B(s + 'Shoulder') : null, a: lo.position.length(), b: end.position.length(),
      u: lo.position.clone().normalize(), l: end.position.clone().normalize(), qU: Q(), qL: Q(), qF: Q(), o: new THREE.Vector3(), hip: new THREE.Vector3(), keepU: Q(), keepL: Q(), active: false, rel: 0, lift: 0, hang: 0, home: null }
    if (!arm) { g.home = end.getWorldPosition(new THREE.Vector3()); const toe = B(s + 'Toes'); if (toe) footZ = Math.max(0.03, toe.position.z) }
    RIG[root] = g
  }
}
// two bones to a world point: writes the wanted local rotations into _qU / _qL. The joint bends toward `pole`.
function solve(g, T, pole) {
  const par = g.up.parent
  _d.copy(T); par.worldToLocal(_d); _d.sub(g.up.position)
  _f.copy(pole).applyQuaternion(par.getWorldQuaternion(_q).invert())
  const far = (g.a + g.b) * 0.9998, near = (g.a + g.b) * 0.4   // the elbow or knee never folds shut
  const len = _d.length() || 1e-6, d = clampN(len, near, far)
  _d.multiplyScalar(1 / len)
  _f.addScaledVector(_d, -_f.dot(_d)).normalize()
  const c = clampN((g.a * g.a + d * d - g.b * g.b) / (2 * g.a * d), -1, 1)
  _e.copy(_d).multiplyScalar(c).addScaledVector(_f, Math.sqrt(1 - c * c))   // upper bone direction
  _qU.setFromUnitVectors(g.u, _e)
  _f.copy(_d).multiplyScalar(d).addScaledVector(_e, -g.a).normalize().applyQuaternion(_q.copy(_qU).invert())
  _qL.setFromUnitVectors(g.l, _f)
}
function reachOf(g, out) {   // where qU / qL put the hand or foot, from its shoulder or hip, in world axes
  return out.copy(g.l).multiplyScalar(g.b).applyQuaternion(g.qL).addScaledVector(g.u, g.a).applyQuaternion(g.qU).applyQuaternion(g.up.parent.getWorldQuaternion(_q))
}
function turn(cur, want, k, cap) {   // ease toward `want`, never more than `cap` radians this frame; returns what is left
  const ang = cur.angleTo(want); if (ang < 1e-4) { cur.copy(want); return 0 }
  cur.rotateTowards(want, Math.min(ang * k, cap)); return ang
}
function limbsApply(dt) {
  const H = canvas.clientHeight, W = canvas.clientWidth, h = fit.h
  for (const n in RIG) {   // the shoulder goes up with a raised arm, and is dragged down by a downward pull
    const g = RIG[n]; if (!g.sh) continue
    const want = limb.on && limb.root === n ? clampN((limb.ry - limb.ty) / Math.max(1, limb.reach) * 0.9 + 0.1, 0, 1) * 0.3 - Math.max(0, strain.by) * 0.25 : 0
    g.lift = damp(g.lift, want, want ? 7 : 5, dt); g.sh.rotation.set(0, 0, g.side * g.lift)
  }
  B('hips').parent.updateWorldMatrix(true, true)
  for (const n in RIG) {
    const g = RIG[n], held = limb.on && limb.root === n && !(limb.finger && !(limb.fgive > 0)), leg = g.kind === 'leg'
    g.up.getWorldPosition(_S)
    if (leg) { g.o.add(g.hip).sub(_S); g.hip.copy(_S) }   // a foot keeps its place while the hips move
    if (held) {
      if (!g.active) { g.active = true; if (!leg) { g.qU.copy(g.up.quaternion); g.qL.copy(g.lo.quaternion) } reachOf(g, g.o) }   // a leg already holds its last planted rotation
      g.rel = 0
      const s = scr(_v.copy(_S)), k = pxPerUnit(_S.z), reach = (g.a + g.b) * k
      let vx = limb.tx - s.x, vy = limb.ty - s.y; const L = Math.hypot(vx, vy), far = leg ? reach : reach * 0.972   // an arm never locks straight: the elbow keeps a little bend
      if (L > far) { vx *= far / L; vy *= far / L }
      let x = s.x + vx, y = s.y + vy
      if (!leg) {
        const m = h * 0.085 * k; x = clampN(x, m, W - m); y = Math.max(m, y)   // the fingertips stay inside the window (sides and top); the elbow bends instead
        const mid = scr(_v.set(0, _S.y, _S.z)).x, inward = smooth01(((s.x - x) * g.side / k + h * 0.02) / (h * 0.12))
        x = g.side > 0 ? Math.max(x, mid - h * 0.15 * k) : Math.min(x, mid + h * 0.15 * k)   // across her chest, in front of it, not through it
        atDepth(x, y, _S.z + (g.a + g.b) * (0.1 + 0.5 * inward), _T)
        if (limb.part === 'upper') {   // the elbow goes to the cursor, the forearm follows loosely (it hangs, and swings out a little with a wide pull)
          const Lu = Math.hypot(vx, vy) || 1, out = _T.set(vx / Lu, -vy / Lu, 0.12).normalize(), dir = out.clone()
          dir.x = g.side > 0 ? Math.max(dir.x, -0.25) : Math.min(dir.x, 0.25); dir.normalize()
          _T.copy(_S).addScaledVector(dir, g.a).add(_e.set(dir.x * 0.75, Math.min(-0.25, dir.y * 0.4) , 0.3).normalize().multiplyScalar(g.b * 0.96))
        }
        _pole.set(0.35 * g.side, -0.35, -0.85)
      } else {
        const floor = scr(_v.copy(g.home)).y; y = clampN(y, s.y + reach * 0.3, floor); g.hang = smooth01((floor - y) / reach / 0.3); x = g.side > 0 ? Math.max(x, s.x - reach * 0.4) : Math.min(x, s.x + reach * 0.4)
        atDepth(x, y, _S.z + (g.a + g.b) * (0.02 + 0.45 * smooth01(1 - (y - s.y) / reach)), _T)
        _pole.set(0.15 * g.side, 0, 1)
      }
    } else if (!leg) {
      if (!g.active) continue
      g.keepU.copy(g.qU); g.keepL.copy(g.qL); g.qU.copy(g.up.quaternion); g.qL.copy(g.lo.quaternion); _pole.set(0.35 * g.side, -0.35, -0.85)
      reachOf(g, _T).add(_S); _qU.copy(g.qU); _qL.copy(g.qL); g.qU.copy(g.keepU); g.qL.copy(g.keepL)   // home = where the idle pose of this frame has the hand
    } else { _T.copy(g.home); _T.y += body.rise; _pole.set(0.1 * g.side, 0, 1); if (!g.active) solve(g, _T, _pole) }   // a standing leg: the foot stays planted while the hips shift, sink or rise
    // MOVE-1: the hand or foot itself travels (a straight path, so the elbow or knee bends on the way), the joints follow it
    const taut = held ? (dragging || clk - limb.towAt < 0.4 ? 1 : Math.min(1, strainExcess() / STRAIN_T())) : 1, quick = (1 - taut) * (1 - taut)   // the harder the pull, the heavier she turns
    if (g.active) {
      if (!held) g.rel += dt
      _T.sub(_S); const L = g.a + g.b, gap = _T.distanceTo(g.o)
      const k = held ? 1 - Math.exp(-(leg ? 22 : 36) * dt) : 1 - Math.exp(-7 * smooth01(g.rel / 0.3) * dt)
      if (gap > 1e-6) g.o.lerp(_T, Math.min(k, ((held && !leg ? 6.5 : 3) + 8 * quick) * L * dt / gap))
      if (held || leg || gap > 0.03 * L) solve(g, _T.copy(_S).add(g.o), _pole)   // (else an arm eases into the idle pose itself)
    }
    if (leg) {   // the sole stays flat on the glass (toes down when she stretches up); a held foot hangs a little
      _qF.setFromAxisAngle(_X, held ? 0 : Math.asin(clampN(body.rise / footZ, 0, 0.8)))
      _qF.premultiply(g.up.parent.getWorldQuaternion(_q).multiply(_qU).multiply(_qL).invert())
      if (held) _qF.slerp(_q.setFromAxisAngle(_X, 0.4), g.hang)
    }
    if (g.active) {
      const k = 1 - Math.exp(-(held ? 40 : 10) * dt), cap = ((held && !leg ? 6 : 3.4) + 8 * quick) * dt   // a towed or released limb never turns more than ~3.3 degrees in a 60 fps frame
      const left = turn(g.qU, _qU, k, cap) + turn(g.qL, _qL, k, cap) + (leg ? turn(g.qF, _qF, k, cap) : 0)
      if (!held && left < 0.006 && g.rel > 0.5) g.active = false
    } else { g.qU.copy(_qU); g.qL.copy(_qL); g.qF.copy(_qF) }
    g.up.quaternion.copy(g.qU); g.lo.quaternion.copy(g.qL); if (leg) g.end.quaternion.copy(g.qF)
    else {   // PULL-2: the wrist gives toward the pull (at most ~35 degrees) and eases straight again when let go
      _qF.identity()
      if (held && (limb.part === 'hand' || limb.part === 'finger')) {
        const w = scr(g.end.getWorldPosition(_v)), px = limb.cx - w.x, py = limb.cy - w.y, d = Math.hypot(px, py), far = smooth01((limb.finger ? Math.max(0, d - limb.wrist - limb.slack) : d) / (figH() * 0.12))
        if (far > 0.01) { _d.set(px / d, -py / d, 0.1).normalize().applyQuaternion(g.lo.getWorldQuaternion(_q).invert()); _qF.setFromUnitVectors(g.l, _d); const a = 2 * Math.acos(Math.min(1, Math.abs(_qF.w))); if (a > 1e-4) _qF.slerp(_q.identity(), 1 - Math.min(1, 0.6 / a) * far) }
      }
      g.qF.slerp(_qF, 1 - Math.exp(-(held ? 16 : 8) * dt)); g.end.quaternion.multiply(g.qF)
    }
  }
}
function fingersApply(dt) { if (fingers && (limb.finger || fingers.busy)) fingers.apply(dt, limb) }   // FINGER-1
window.__fingers = () => fingers   // test seam
window.__limbScreen = n => toScreen(n)   // test seam
window.__limb = () => { const g = RIG[limb.root]; return { on: limb.on, part: limb.part, root: limb.root, w: g ? +(limb.on ? 1 : g.active ? Math.max(0, 1 - g.rel) : 0).toFixed(3) : 0, ang: g ? +g.up.rotation.z.toFixed(3) : 0 } }   // test seam (read-only)

function segDist(x, y, a, b) { const dx = b.x - a.x, dy = b.y - a.y, k = clampN(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - a.x - dx * k, y - a.y - dy * k) }
// What was grabbed: the body part nearest to the click. Limbs: hand or forearm (the hand comes to the cursor), upper arm (her shoulder turns, the
// elbow comes to the cursor), shin or foot. Else head, chest or the rest of her body.
function pickPart(x, y) {
  const k = pxPerUnit(0), P = n => { const b = B(n); return b && scr(b.getWorldPosition(_v)) }, cand = []
  const add = (part, root, a, b, r, f0 = 0, f1 = 1) => { const at = f => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }); cand.push({ part, root, d: segDist(x, y, at(f0), at(f1)) / (fit.h * r * k) }) }   // distance in units of that part's own thickness
  for (const n in RIG) { const g = RIG[n], up = scr(g.up.getWorldPosition(_v)), el = scr(g.lo.getWorldPosition(_v)), en = scr(g.end.getWorldPosition(_v))
    if (g.kind === 'arm') { add('upper', n, up, el, 0.032, 0.25, 0.85); add('hand', n, el, en, 0.045, 0.2, 1.4) } else add('foot', n, el, en, 0.045, 0.25, 1.15) }
  const hd = P('head'), nk = P('neck'), ch = P('upperChest') || P('chest'), sp = P('spine'), hp = P('hips')
  if (hd) add('head', 'head', hd, { x: hd.x, y: hd.y - fit.h * 0.06 * k }, 0.07)
  if (ch && nk) add('chest', 'chest', nk, sp || ch, 0.07, 0.25, 1)
  if (hp) { add('body', 'spine', sp || hp, hp, 0.06, 0.6, 1); for (const l of ['left', 'right']) { const a = P(l + 'UpperLeg'), b = P(l + 'LowerLeg'); if (a && b) add('body', 'spine', a, b, 0.05, 0, 1.2) } }
  return cand.reduce((m, c) => c.d < m.d ? c : m, { d: 1e9, part: 'body', root: 'spine' })
}
function grab(x, y) {
  if (motions) motions.stop(true)   // DANCE-1
  const fg = fingers && fingers.pick(x, y), pk = fg ? { part: 'finger', root: fg.root } : pickPart(x, y), n = RIG[pk.root] ? pk.root : null, k = pxPerUnit(0)
  Object.assign(limb, { on: true, part: pk.part, cx: x, cy: y, sx: x, sy: y, ax: x, ay: y, msgAt: -1e9, ptrAt: -1e9, d0: 0, ux: 0, uy: 0, px: 0, py: 0, finger: fg ? fg.f : null, fgive: 0, wrist: fg ? fg.wrist : 0, slack: fg ? fg.slack : 0 }); if (fg) fingers.hold(fg.f, x, y); yank = 0; yX = x; yY = y; yT = performance.now()
  if (n) {
    const g = RIG[n], s = scr(g.up.getWorldPosition(_v)), upper = pk.part === 'upper', en = scr((upper ? g.lo : g.end).getWorldPosition(_v))
    Object.assign(limb, { root: n, kind: g.kind, side: g.side, hx: en.x, hy: en.y, rx: s.x, ry: s.y, reach: (upper ? g.a : g.a + g.b) * k })
  } else Object.assign(limb, { root: pk.root, kind: pk.part, side: 1, hx: x, hy: y, rx: x, ry: y, reach: 0 })   // STRAIN-1: head, chest or body grab
  limb.tx = limb.hx; limb.ty = limb.hy
  kick()
}
function scaleHold(k) { for (const f of ['cx', 'cy', 'sx', 'sy', 'ax', 'ay', 'hx', 'hy', 'rx', 'ry', 'tx', 'ty', 'reach', 'd0', 'px', 'py', 'wrist', 'slack']) limb[f] *= k; if (limb.finger) fingers.scale(k) }
function letGo() { if (dragging) limb.towAt = clk; limb.on = false }
// PULL-2 (the user: "you should really have to yank her"): how much pull past her reach it takes to move her: 44% of her height for a slow pull,
// down to 28% for a hard yank. The bend grows over the whole way, and stays while she is towed.
let yank = 0, yX = 0, yY = 0, yT = 0
const STRAIN_T = () => figH() * (0.44 - 0.16 * clampN(yank / (figH() * 6), 0, 1))
function yankSeen() { const n = performance.now(), dt = n - yT; if (dt < 8) return; const v = dt > 200 ? 0 : Math.hypot(limb.cx - yX, limb.cy - yY) / dt * 1000; yank += (v - yank) * Math.min(1, dt / 60); yX = limb.cx; yY = limb.cy; yT = n }
function strainExcess(x = limb.cx - limb.ax, y = limb.cy - limb.ay) {   // px of pull her limb could not follow
  if (!limb.on) return 0
  const d = Math.hypot(x, y)
  if (!limb.reach) return Math.max(0, d - 6)
  return Math.max(0, Math.hypot(limb.hx + x - limb.rx, limb.hy + y - limb.ry) - limb.reach, d - limb.reach * (limb.kind === 'arm' ? 1.3 : 0.8))
}
function checkTow() {   // STRAIN-1: only a hard enough pull moves her whole body
  yankSeen()
  if (limb.on && !dragging && strainExcess() > STRAIN_T()) { dragging = true; limb.towAt = clk; canvas.style.cursor = 'grabbing'; bus.start(); if (react) react.toy(0.12) }   // UPSET-1: being towed around
}
function onPointer(e) {
  if (!limb.on) return
  if (e.isTrusted && !(e.buttons & 1)) { release(); return }   // MOVE-1: the button came up somewhere we did not see
  if (dragging && performance.now() - limb.msgAt < 120) return   // towed: main measures the cursor against where her window is now, a pointer event may be older
  limb.ptrAt = performance.now(); limb.cx = e.clientX - ox; limb.cy = e.clientY - oy
  checkTow()
}
function fromMain(x, y) {   // the cursor in her window, from main: also right when the window moves under a still mouse
  if (!limb.on || !dragging && performance.now() - limb.ptrAt < 120) return
  limb.msgAt = performance.now(); limb.cx = x; limb.cy = y
  checkTow()
}
function release(up) {   // up: a real pointerup (REACT-1: only that can be a click she reacts to)
  if (!limb.on) return
  const wasTow = dragging, click = !wasTow && Math.hypot(limb.cx - limb.ax, limb.cy - limb.ay) < 5
  letGo(); hitAt = -1e9; canvas.style.cursor = 'grab'
  if (wasTow) { dragging = false; bus.end() } else if (click && speaking) hush()   // MOVE-1: a plain click hushes her again (every click had become a grab)
  else if (click && up && react && !(motions && motions.playing) && performance.now() - grabAt < 450) react.click(limb.ax, limb.ay)   // REACT-1: a quick click while she is quiet plays a reaction
}
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !vrm || !overHer(e.clientX - ox, e.clientY - oy)) return
  try { canvas.setPointerCapture(e.pointerId) } catch {}   // MOVE-1: an unknown pointer id must not leave her half held
  grab(e.clientX - ox, e.clientY - oy); grabAt = performance.now()
})
canvas.addEventListener('pointermove', onPointer)
canvas.addEventListener('pointerup', e => { if (e.button === 0) release(true) })
canvas.addEventListener('pointercancel', release)
canvas.addEventListener('lostpointercapture', () => {   // after a normal pointerup there is nothing left to do here
  if (!limb.on) return
  if (!dragging) return release()
  const at = performance.now()   // towed: main watches the real button; if it does not say "still held", let go
  setTimeout(() => { if (limb.on && dragging && limb.msgAt < at) release() }, 250)
})
function onDragState(on) {
  if (on) { dragging = true; limb.towAt = clk; kick(); return }
  if (dragging) { letGo(); dragging = false }   // MOVE-1: caught again while she glides: the new grab is kept when the old tow settles
  if (!limb.on) overNow = null   // main ignored hits during the tow: say it again
  hitAt = -1e9; kick()
}
A.onDrag(on => { if (!sim) onDragState(on) })
let ropeOn = false
window.__ropeLean = () => +lean.toFixed(4)   // ROPE-1 test seam (read-only)
A.onDragVel(vx => { if (!sim && !ropeOn) leanTarget = clampN(leanTarget * 0.6 + vx * 0.06, -0.22, 0.22) })
// ROPE-1: a small lean on top of the bend: grabbed high she leans into the pull, grabbed low her head trails behind; the lean spring gives the swing.
// MOVE-1: rotation.z > 0 leans her to the LEFT of the screen (measured), so the signs here were the wrong way round.
function onRope(r) {
  if (!r) { ropeOn = false; if (!limb.on) overNow = null; return }
  ropeOn = true
  if (!r.held) { leanTarget = clampN(r.vx * 0.00008, -0.12, 0.12); return }   // gliding: a soft trail behind the motion
  fromMain(r.tieX + r.ropeX, r.tieY + r.ropeY)
  const len = Math.hypot(r.ropeX, r.ropeY) || 1, w = r.tension / (r.tension + 1500), high = r.tieY < r.h * 0.55
  leanTarget = clampN((high ? -1 : 0.5) * r.ropeX / len * 0.16 * w + r.ax * 0.000005, -0.13, 0.13)
}
A.onDragRope(r => { if (!sim) onRope(r) })

// STRAIN-1: the bend of her body. Springs (not plain easing), so it starts and ends softly; the same while she is towed.
const strain = { bx: 0, by: 0, vx: 0, vy: 0, hx: 0, hy: 0, hvx: 0, hvy: 0, qx: 0, qy: 0, qvx: 0, qvy: 0, sink: 0, vs: 0, tilt: 0, vt: 0 }, body = { rise: 0 }
function spring(o, p, v, to, w, dt) { const n = dt > 0.018 ? 2 : 1, s = dt / n; for (let i = 0; i < n; i++) { o[v] += ((to - o[p]) * w * w - 2 * w * o[v]) * s; o[p] += o[v] * s } }
function strainApply(dt) {
  let tx = 0, ty = 0, hx = 0, hy = 0, qx = 0, qy = 0
  if (limb.on) {
    limb.sx = damp(limb.sx, limb.cx, 30, dt); limb.sy = damp(limb.sy, limb.cy, 30, dt)   // the messages come in steps: smooth between them
    let x = limb.sx - limb.ax, y = limb.sy - limb.ay, d = Math.hypot(x, y) || 1
    if (dragging && !limb.reach) {   // PULL-3: a towed limb aims at the cursor itself (her body follows the limb on the rope); head, chest and body keep this
      // the user: the pull is what moves her, so she stays pulled until let go, also when her body has caught up with the hand
      if (!limb.d0) { limb.d0 = Math.max(d, Math.hypot(limb.cx - limb.ax, limb.cy - limb.ay)); limb.ux = x / d; limb.uy = y / d; limb.px = x; limb.py = y }
      if (d > limb.d0 * 0.5) { limb.ux = x / d; limb.uy = y / d }
      const L = Math.max(d, limb.d0)
      limb.px = damp(limb.px, limb.ux * L, 14, dt); limb.py = damp(limb.py, limb.uy * L, 14, dt)
      x = limb.px; y = limb.py; d = Math.hypot(x, y) || 1
    }
    if (limb.finger) { const give = Math.max(0, d - limb.slack) / d; x *= give; y *= give; d = Math.max(1, d * give); limb.fgive = give }   // FINGER-1: the finger takes the first part of the pull, then her hand, arm and body
    limb.tx = limb.hx + x; limb.ty = limb.hy + y
    let k = 1 - Math.exp(-1.8 * strainExcess(x, y) / STRAIN_T())   // eases in with the tension: 0.83 when the tow starts, then up to 1
    if (dragging) k = limb.k0 = Math.max(k, limb.k0 || 0, 0.83); else limb.k0 = 0   // PULL-2: towed = she stays bent, however the pull eases
    tx = x / d * k; ty = y / d * k   // -1..1, screen axes
    if (limb.kind === 'chest') { const s = figH() * 0.09; qx = clampN(x / s, -1.2, 1.2); qy = clampN(y / s, -1.2, 1.2) }   // her chest answers at once, before the rest of her
    if (limb.kind === 'head') { const s = figH() * 0.125; hx = clampN(x / s, -1.8, 1.8); hy = clampN(y / s, -1.5, 1.5) }
  }
  const w = limb.on ? 13 : 7
  spring(strain, 'bx', 'vx', tx, w, dt); spring(strain, 'by', 'vy', ty, w, dt)
  spring(strain, 'hx', 'hvx', hx, w, dt); spring(strain, 'hy', 'hvy', hy, w, dt)
  spring(strain, 'qx', 'qvx', qx, w, dt); spring(strain, 'qy', 'qvy', qy, w, dt)
  spring(strain, 'sink', 'vs', Math.max(0, ty), 7, dt); spring(strain, 'tilt', 'vt', limb.on && limb.kind === 'arm' ? limb.side * Math.max(0, ty) * 0.6 : 0, 7, dt)   // down: she sinks with weight, toward the pulled arm
  const sx = strain.bx + strain.tilt, sy = strain.by, up = Math.max(0, -sy), dn = Math.max(0, sy)
  const add = (n, x, y, z) => { const b = B(n); if (b) { b.rotation.x += x; b.rotation.y += y; b.rotation.z += z } }
  add('spine', dn * 0.26 - up * 0.05, sx * 0.08, -sx * 0.18)
  add('chest', dn * 0.2 - up * 0.05, sx * 0.08, -sx * 0.14)
  add('neck', dn * 0.1 - up * 0.1 + strain.hy * 0.08, strain.hx * 0.1, -sx * 0.07 - strain.hx * 0.05)
  add('head', strain.hy * 0.2 - up * 0.08, strain.hx * 0.25, -strain.hx * 0.13)   // head grab: the head itself turns toward the pull
  add('hips', 0, 0, -sx * 0.05)
  // chest grab: the ribcage itself turns and leans toward the pull, the waist gives a little, her head stays level
  const cx = strain.qx, cy = strain.qy, uc = B('upperChest')
  add('spine', cy * 0.05, cx * 0.04, -cx * 0.06); add('chest', cy * 0.07, cx * 0.1, -cx * 0.07); add('neck', -cy * 0.08, -cx * 0.1, cx * 0.09)
  if (uc) uc.rotation.set(cy * 0.07, cx * 0.1, -cx * 0.06); else add('chest', cy * 0.07, cx * 0.1, -cx * 0.06)   // set, never added: nothing else puts this bone back each frame
  // up: she stretches onto her toes; down: her knees give; sideways: her hips come along. The feet stay planted (limbsApply).
  const hp = B('hips'), g = RIG.leftUpperLeg
  body.rise = up * fit.h * 0.045   // onto her toes, then a little off the glass
  hp.position.x += sx * fit.h * 0.025
  hp.position.y += body.rise - (g ? (g.a + g.b) * (1 - Math.cos(Math.max(0, strain.sink) * 0.75)) : 0)
}
window.__strain = () => ({ on: limb.on, kind: limb.kind, ex: Math.round(strainExcess()), t: Math.round(STRAIN_T()), bx: +strain.bx.toFixed(3), by: +strain.by.toFixed(3), qx: +strain.qx.toFixed(3), qy: +strain.qy.toFixed(3), torso: (() => { const q = new THREE.Quaternion(), r = new THREE.Quaternion(); B('hips').getWorldQuaternion(r); (B('upperChest') || B('chest')).getWorldQuaternion(q); return +(q.angleTo(r) * 57.3).toFixed(1) })() })
window.__over = (x, y) => overHer(x, y)   // test seam

// ---------------- dances and waves (DANCE-1) ----------------
// motion.js blends a clip over everything above; her face, blinking and lip sync go on. Grabbing her ends it.
let motions = null, wasMoving = false
if (A.onMotion) A.onMotion(m => { if (!motions || BOX) return; if (m.stop) motions.stop(); else motions.play(m.play, { max: m.max }).then(id => { if (!id) log('no motion for', m.play); kick() }, e => log('motion failed', e && e.message)) })
function motionApply(dt) { if (!motions) return; motions.apply(dt); const on = motions.playing; if (on !== wasMoving) { wasMoving = on; A.motion(on) } }
window.__motion = () => motions && { id: motions.id, w: +motions.weight.toFixed(2), n: motions.list.size, hands: ['leftHand', 'rightHand', 'leftFoot', 'rightFoot', 'head'].map(b => { const s = toScreen(b); return [Math.round(s.x), Math.round(s.y)] }) }

// ---------------- fade away and back (HIDE-1) ----------------
// Out: a breath out, a little in, gone. In: the same way back. The glass box plays the same curve (KotoneStage PhaseCurve).
// A richer effect can take over here: set window.__phaseFx = (dir, ms) => { ...; return true } and this plain one stays out of the way.
let phaseAnim = null
const veil = (k, o) => ({ offset: o, opacity: k, filter: `blur(${((1 - k) * 9).toFixed(1)}px)`, transform: `scale(${(1 - 0.05 * (1 - k)).toFixed(3)})`, easing: 'ease-in-out' })
const PHASE = { out: [[1, 0], [0.35, 0.38], [0.62, 0.6], [0, 1]], in: [[0, 0], [0.7, 0.42], [0.5, 0.62], [1, 1]] }
function phase(dir, ms) {
  if (typeof window.__phaseFx === 'function' && window.__phaseFx(dir, ms)) return
  const now = +getComputedStyle(canvas).opacity, keys = PHASE[dir].map(([k, o]) => veil(o === 0 ? now : k, o))
  if (phaseAnim) phaseAnim.cancel()
  canvas.style.transformOrigin = '50% ' + (SOLE * 100).toFixed(1) + '%'
  const a = phaseAnim = canvas.animate(keys, { duration: ms, fill: 'forwards' })
  if (dir === 'in') a.onfinish = () => { a.cancel(); if (phaseAnim === a) phaseAnim = null }   // at rest: no filter, no cost
}
if (A.onPhase) A.onPhase((dir, ms) => { if (!BOX) { zoomBtn.classList.remove('on'); phase(dir, ms) } })
window.__phaseK = () => +getComputedStyle(canvas).opacity

// ---------------- loop ----------------
// MOVE-1: the screens run at 239 and 360 Hz; she is drawn 30 times a second at rest and 60 while something happens.
// Between frames the page sleeps on one timer and asks for a single animation frame when the next one is due.
let t = 0, prevTs = 0, lastAt = 0, dueAt = 0, timer = 0, raf = 0, frames = 0
let renderOn = true   // MEMDIET-1: main.js says false while hidden / minimized / in a game
A.onRender(on => { renderOn = on; if (on) { prevTs = 0; kick() } })
function inMotion() {
  if (motions && motions.playing) return true
  if (limb.on || dragging || ropeOn || Math.abs(strain.bx) + Math.abs(strain.by) + Math.abs(strain.hx) + Math.abs(strain.hy) > 0.02) return true
  for (const n in RIG) if (RIG[n].active) return true
  return !!(fingers && fingers.busy)
}
const frameMs = () => speaking || overNow || inMotion() || addonsBusy() ? 1000 / 60 : 1000 / 30   // (FX-1 / REACT-1: an effect or a reaction plays)
function schedule() {
  if (timer || raf || sim || BOX || !vrm) return
  const d = dueAt - performance.now() - 2
  if (d > 1) timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(tick) }, d); else raf = requestAnimationFrame(tick)
}
function kick() {   // something happened: do not wait for the slow frame
  const due = lastAt + frameMs()
  if (timer && due < dueAt) { clearTimeout(timer); timer = 0 }
  if (!timer) dueAt = due
  schedule()
}
function tick(ts) {
  raf = 0
  if (sim || !renderOn && !speaking) return   // nothing to see: no pose, no draw, no timer; onRender or a spoken line starts it again
  if (ts + 2.5 < dueAt) { raf = requestAnimationFrame(tick); return }   // a 240 Hz screen can hand out a frame that began before the timer fired
  const dt = prevTs ? clampN((ts - prevTs) / 1000, 0.001, 0.05) : 1 / 60
  prevTs = lastAt = ts
  step(dt)
  updateHit(ts)
  dueAt = ts + frameMs()
  schedule()
}
function step(dt) {
  frames++; clk += dt
  if (sim && sim.still) { t = 0; shift = shiftTar = gx = gy = gTx = gTy = 0; shiftAt = gazeAt = 1e9 } else t += dt
  const lv = level()
  const target = source ? Math.min(1, Math.max(0, (lv - 0.012) * 9)) : 0
  mouth += (target - mouth) * Math.min(1, dt * (target > mouth ? 28 : 14))
  talkNod += ((source ? lv * 0.6 : 0) - talkNod) * Math.min(1, dt * 6)
  pose(t, dt); face(t, dt); lookCursor(dt); strainApply(dt); limbsApply(dt); fingersApply(dt); motionApply(dt); addonsFrame(dt)
  if (voiceRec) voiceFrame()   // VOICE-1 test seam
  if (speaking && trace.length < 6000) trace.push([+t.toFixed(3), +Math.max(mouth, mimeOpen).toFixed(3), +vis.aa.toFixed(2), +vis.ih.toFixed(2), +vis.ou.toFixed(2), +vis.oh.toFixed(2), +vis.ee.toFixed(2), +(B('head').rotation.x).toFixed(3)])
  vrm.update(dt)
  if (!(fx && fx.render(scene, camera, dt, renderOn && !phasedOut))) renderer.render(scene, camera)   // FX-1: draws the frame itself only while an effect plays
}

;(async () => {
  try {
    const info = await A.info()
    name = info.name || 'Anima'
    input.placeholder = 'Talk to ' + name
    resize()
    if (!BOX) await loadModel()
  } catch (e) { log('start failed', e && (e.stack || e.message)) }
  kick()
})()

// ZOOM-1: a small icy glass zoom button beside her head (shows while the mouse is over her) and the mouse wheel over her.
var zoomLvl = 0
const zoomBtn = document.createElement('button')
zoomBtn.id = 'zoom'; zoomBtn.title = 'Zoom'; zoomBtn.setAttribute('aria-label', 'Zoom')
const ZOOM_IN = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3 20 20M10.5 7.5v6M7.5 10.5h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
const ZOOM_OUT = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3 20 20M7.5 10.5h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
function setZoom(z, tell = true) {
  zoomLvl = (z + 4) % 4; zoomBtn.innerHTML = zoomLvl === 3 ? ZOOM_OUT : ZOOM_IN
  zoomBtn.title = zoomLvl === 3 ? 'Back to full size' : 'Zoom in'
  if (tell && A.zoom) A.zoom(zoomLvl)
  frame(); placeZoom(); hitAt = -1e9; kick()
}
zoomBtn.addEventListener('click', e => { e.stopPropagation(); setZoom(zoomLvl === 3 ? 0 : 3) })   // SIZE-1: button = full body <-> close-up
document.body.appendChild(zoomBtn)
// MOVE-1: beside her head at every size, always on a part of the window that is on a screen; when it is not shown it takes no clicks (style.css).
function placeZoom() {
  const side = 34, w = canvas.clientWidth, h = canvas.clientHeight, left = screen.availLeft || 0
  let l = Math.max(0, left - window.screenX - ox), r = Math.min(w, left + screen.availWidth - window.screenX - ox)
  if (r - l < side + 8) { l = 0; r = w }
  zoomBtn.style.left = Math.round(ox + clampN(w / 2 + figH() * (zoomLvl === 3 ? 0.4 : 0.14), l + 4, r - side - 4)) + 'px'
  zoomBtn.style.top = Math.round(oy + clampN(h * HEAD, 4, h - side - 4)) + 'px'
}
let zoomHide = 0
function showZoom(on) {   // stays a moment after the mouse leaves her, so you can reach it across the gap
  if (BOX) return
  clearTimeout(zoomHide)
  if (!on) zoomHide = setTimeout(() => zoomBtn.classList.remove('on'), 500)
  else if (!zoomBtn.classList.contains('on')) { placeZoom(); zoomBtn.classList.add('on') }
}
// SIZE-1: wheel = bigger / smaller. MOVE-1: all wheel events of one frame go out as one signed number of notches (a trackpad sends fractions).
let notches = 0, wheelRaf = 0
window.addEventListener('wheel', e => {
  if (BOX || !overNow && !limb.on) return
  e.preventDefault()
  notches += e.isTrusted && e.wheelDeltaY && e.wheelDeltaY % 120 === 0 ? e.wheelDeltaY / 120   // a real wheel click: exactly one notch on every screen scale
    : -e.deltaY / (e.deltaMode === 1 ? 3 : e.deltaMode === 2 ? 1 : 100)
  if (!wheelRaf) wheelRaf = requestAnimationFrame(() => { wheelRaf = 0; const n = notches; notches = 0; if (n) bus.size(n) })
}, { passive: false })
if (A.zoomNow) A.zoomNow().then(z => setZoom(z | 0, false)).catch(() => setZoom(0, false)); else setZoom(0, false)
window.__zoom = () => zoomLvl   // test seam

// LOOK-1: her eyes follow the mouse anywhere on screen, her head and neck turn part of the way (limited, smoothed).
// MOVE-1: main sends the cursor only when it changes, so the last one stays true until main sends null.
const look = { x: 0, y: 0, on: false, yaw: 0, pitch: 0, w: 1, k: 0, ey: 0, ep: 0 }   // k: how much the cursor leads her eyes (0..1); ey, ep: where the eyes aim, radians
function onCursor(c) {
  if (!c || !Number.isFinite(c.x)) { look.on = false; return }
  const kx = c.w ? canvas.clientWidth / c.w : 1, ky = c.h ? canvas.clientHeight / c.h : 1   // a message from just before a resize
  look.x = c.x * kx; look.y = c.y * ky; look.on = true
  const inside = look.x >= 0 && look.y >= 0 && look.x < canvas.clientWidth && look.y < canvas.clientHeight
  if (inside) { mx = look.x; my = look.y } else mx = -1   // the window may move under a still mouse: no mouse event then
  fromMain(look.x, look.y)
}
let deaf = false   // test only
if (A.onCursor) A.onCursor(c => { if (!sim && !deaf) onCursor(c) })
// the user: while she talks she looks at you, straight out of the monitor; the mouse has her eyes again shortly after her last word.
let faceT = 0
function lookCursor(dt) {
  faceT = speaking ? 0.7 : Math.max(0, faceT - dt)
  const facing = faceT > 0 && !limb.on, follow = look.on && !facing
  look.w = damp(look.w, limb.on ? (limb.kind === 'head' ? 0 : 0.6) : 1, 5, dt)   // held: she still watches the hand that pulls her, the head turns less
  look.k = damp(look.k, follow ? 1 - wThink : 0, 6, dt)   // thinking: her eyes may drift away from the mouse
  B('head').getWorldPosition(_v); _v.y += fit.eyeUp
  let ty = 0, tp = 0, cy = look.ey, cp = look.ep
  if (follow && atDepth(look.x, look.y, _v.z + 0.6, _T)) {
    cy = Math.atan2(_T.x - _v.x, 0.6); cp = Math.atan2(_T.y - _v.y, 0.6)
    ty = clampN(cy, -0.6, 0.6) * look.w * (1 - wThink); tp = clampN(-cp, -0.35, 0.3) * look.w * (1 - wThink)
  }
  // MOVE-1: the eyes ease as angles (a far mouse is a point many metres away: easing that point made them jump)
  const far = lookBase.z - _v.z, iy = Math.atan2(lookBase.x + gx - _v.x, far), ip = Math.atan2(lookBase.y + gy - _v.y, far), k = look.k, cap = 10 * dt
  look.ey += clampN((iy + (cy - iy) * k - look.ey) * (1 - Math.exp(-14 * dt)), -cap, cap)
  look.ep += clampN((ip + (cp - ip) * k - look.ep) * (1 - Math.exp(-14 * dt)), -cap, cap)
  lookTarget.position.set(_v.x + Math.tan(look.ey) * 2, _v.y + Math.tan(look.ep) * 2, _v.z + 2)
  look.yaw = damp(look.yaw, ty, 5.5, dt); look.pitch = damp(look.pitch, tp, 5.5, dt)
  const hd = B('head'), nk = B('neck')
  if (hd) { hd.rotation.y += look.yaw * 0.6; hd.rotation.x += look.pitch * 0.6 }
  if (nk) { nk.rotation.y += look.yaw * 0.35; nk.rotation.x += look.pitch * 0.3 }
}
window.__look = () => ({ yaw: +look.yaw.toFixed(3), pitch: +look.pitch.toFixed(3), fresh: look.on, facing: faceT > 0 && !limb.on, eyeYaw: +look.ey.toFixed(3), eyePitch: +look.ep.toFixed(3) })

// MOVE-1 test seam: stops her own clock and lets a test drive exact frames; main is not told anything meanwhile.
window.__sim = {
  start(still = true) { sim = { calls: [], still }; clearTimeout(timer); cancelAnimationFrame(raf); timer = raf = 0; mx = -1; look.on = false },
  stop() { const c = sim.calls; dragging = false; letGo(); ropeOn = false; overNow = null; mx = -1; look.on = false; sim = null; shiftAt = t + 4; gazeAt = t + 3; prevTs = 0; kick(); return c },
  deaf(on) { deaf = on; mx = -1; look.on = false },   // live, but without main's cursor messages
  step: dt => step(dt), calls: () => sim.calls, cursor: onCursor, rope: onRope, drag: onDragState, dragging: () => dragging,
  hit: now => { renderer.render(scene, camera); updateHit(now) }, over: () => overNow, frames: () => frames,
  alphaBox() {   // rows and columns of what is really drawn, CSS px
    renderer.render(scene, camera)
    const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, d = new Uint8Array(w * h * 4), r = renderer.getPixelRatio()
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d)
    let x0 = w, x1 = -1, y0 = h, y1 = -1
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    return { left: x0 / r, right: (x1 + 1) / r, top: (h - 1 - y1) / r, bottom: (h - y0) / r }
  },
  bones: () => { const o = {}; for (const n in vrm.humanoid.normalizedHumanBones) { const b = B(n); if (b) o[n] = b.quaternion.toArray() } return o },
  face: () => { const b = B('head'); b.updateWorldMatrix(true, false); const a = scr(b.localToWorld(new THREE.Vector3(0, 0.06, 0))), c = scr(b.localToWorld(new THREE.Vector3(0, 0.06, 0.3))); return { x: c.x - a.x, y: c.y - a.y } },
  eye: () => ({ ...scr(lookTarget.getWorldPosition(new THREE.Vector3())), yaw: vrm.lookAt.yaw, pitch: vrm.lookAt.pitch })
}

// ---------------- EXPR-1 / REACT-1 / LIPS-1 / FX-1 (Dec 21) ----------------
// Facial expressions (./expr.js), click reactions (./react.js), enunciation from the lip sync engine (./mouth.js over
// ./lipsync) and the appear / vanish light with the icy outline (./fx.js). None of them changes her look, framing or
// timing: they add to the per-frame pose and face, and the effect pass only runs while an effect plays.
// (var: frameMs / overHer may ask about them before this part of the module has run)
var expr = null, react = null, lips = null, fx = null, phasedOut = false, grabAt = -1e9, ovKey = ''
lips = BOX ? null : createMouth({ audioContext: ac })
const fxPoints = () => ['head', 'chest', 'hips', 'leftHand', 'rightHand', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot'].map(n => { const s = toScreen(n); return s && { name: n, ...s } }).filter(Boolean)
fx = BOX ? null : createFx({ renderer, canvas, points: () => (vrm ? fxPoints() : []) })
function addonsBusy() { return !!(fx && fx.busy || react && react.current) }   // the loop draws at 60 fps meanwhile
function addonsGone() { return !!fx && fx.kind === 'gone' }   // vanished: nothing of her to click
function addonsRedraw() { if (fx && fx.busy) fx.render(scene, camera, 0, renderOn && !phasedOut) }   // after overHer's plain draw: the effect's frame again
function fxFit() {   // MOVE-1: the canvas sits inside her window ('fig'); the glints' overlay covers exactly the canvas (and its close-up fade)
  const ov = document.getElementById('fx'); if (!ov) return
  const m = canvas.style.maskImage || '', k = [canvas.style.left, canvas.style.top, canvas.clientWidth, canvas.clientHeight, m].join('|')
  if (k === ovKey) return
  ovKey = k
  Object.assign(ov.style, { left: canvas.style.left || '0px', top: canvas.style.top || '0px', width: canvas.clientWidth + 'px', height: canvas.clientHeight + 'px' })
  ov.style.webkitMaskImage = ov.style.maskImage = m
}
if (A.onFig) A.onFig(() => { if (!BOX) fxFit() })
function addonsReady() {
  expr = createExpr(vrm)
  if (lips) lips.bind(vrm)
  react = createReact({ vrm, expr, fx, B, camera, canvas, lookTarget, fit: () => fit,
    busy: () => BOX || dragging || limb.on || document.body.classList.contains('game') || wAtt > 0.5 || wThink > 0.5 || !!(fx && fx.kind !== 'shown') || !!(motions && motions.playing),
    cursor: () => (look.on ? { x: look.x, y: look.y } : null) })   // DIZZY-1: the cursor LOOK-1 already follows
  fxFit()
  if (fx && !phasedOut) fx.appear()   // she materializes when the page (re)loads (not while she is faded away: HIDE-1)
}
async function lipMime(l) {   // a muted line: the engine mouths the words from the text over the seconds the stage shows them
  const secs = l.secs || textSecs(l.text), t0 = performance.now()
  gest = 0
  lips.start(lips.fromText(l.text, secs), () => (performance.now() - t0) / 1000)
  while (!hushed && !l.cut && performance.now() - t0 < secs * 1000) { talkNod = 0.03 * mimeOpen; await wait(16) }
  if (l.cut && !hushed) return   // VOICE-1: the voice takes the mouth over from here, blended
  lips.stop(); talkNod = 0
}
// VOICE-1: the voice heard from another process (./voice.js). It cannot wait: a mime or a silent line gives way to it.
var voice = lips && createVoice({ lips, hooks: {
  ready() { queue.unshift({ voice: true }); if (playing && (playing.mime || playing.textOnly)) playing.cut = true; pump() },
  mime(l) { queue.push(l); pump() },
  first() { gest = 0 },
  quiet: () => document.body.classList.contains('game'),
  log } })
async function speakVoice() {
  voice.start()
  while (voice.tick()) { talkNod = 0.03 * mimeOpen; await wait(16) }
  talkNod = 0
}
if (voice && A.onVoice) A.onVoice(m => voice.on(m))
// test seam: state, a message as the main process would send it, and the drawn mouth of every frame while recording
var voiceRec = null
function voiceFrame() { const s = lips.state(); voiceRec.rows.push({ t: +(voiceRec.epoch + performance.now()).toFixed(2), speaking, talking: s.talking, vis: s.visemes, cur: s.cur, raw: s.raw, open: s.open, closure: s.closure }) }
window.__animaVoice = {
  state: () => ({ speaking, queue: queue.length, ...(voice ? voice.state() : {}) }),
  feed: m => voice && voice.on(m),
  record(on) { const r = voiceRec ? voiceRec.rows : []; voiceRec = on ? { epoch: Date.now() - performance.now(), rows: [] } : null; return r }
}
const _hd = new THREE.Vector3()
function addonsFrame(dt) {
  if (react && dragging) react.toy(0.05 * dt)   // UPSET-1: towed about, she minds it more the longer it goes on
  if (react) react.frame(dt)   // body offsets of a reaction, a brief look at where she was touched (LOOK-1 has her eyes again next frame)
  if (fx && fx.busy) fxFit()
  if (!expr) return
  if (wThink > 0.5 && !expr.active() && !speaking) { if (!expr.layers.base) expr.set('thinking', 0.6, 0, { layer: 'base', attack: 0.5, decay: 0.5 }) }
  else if (expr.layers.base && expr.layers.base.name === 'thinking' && expr.layers.base.end === Infinity) expr.set('neutral', 0, 0, { layer: 'base' })
  const p = expr.pose
  if (p.env > 0.001) {
    const hd = B('head'), nk = B('neck')
    if (hd) { hd.rotation.x += p.head[0] * 0.7; hd.rotation.y += p.head[1] * 0.7; hd.rotation.z += p.head[2] * 0.7 }
    if (nk) { nk.rotation.x += p.head[0] * 0.3; nk.rotation.y += p.head[1] * 0.3; nk.rotation.z += p.head[2] * 0.3 }
    if (hd && (p.gaze[0] || p.gaze[1])) {   // the eyes go aside / down by an angle, wherever they were looking (the mouse, or you)
      hd.getWorldPosition(_hd); const d = lookTarget.position.distanceTo(_hd)
      lookTarget.position.x += p.gaze[0] * d; lookTarget.position.y += p.gaze[1] * d
    }
  }
}
if (A.onFx) A.onFx(k => {   // main.js: 'out' before it hides her window (it waits for fxDone, at most FX_WAIT 2 s; the vanish is 1.7 s), 'in' when it shows her again
  if (k === 'out') { if (fx && vrm && renderOn) fx.vanish(() => A.fxDone && A.fxDone()); else if (A.fxDone) A.fxDone() }
  else if (k === 'in' && fx && vrm) fx.appear()
  else if (k === 'glow' && fx && vrm) fx.burst(canvas.clientWidth / 2, canvas.clientHeight / 3)   // PHASEIN-1: called where she already stands
  kick()
})
// HIDE-1 (main.js phaseOut / phaseIn: she and the glass box fade away together, and back): the light plays it, at the
// phase's own length so she stays in step with the box. Before the model is there, a fade out only remembers she is away.
if (!BOX) window.__phaseFx = (dir, ms) => {
  if (!fx) return false
  const secs = (Number(ms) || 0) / 1000
  if (dir === 'out') { phasedOut = true; if (vrm && renderOn && secs >= 0.05) fx.vanish(null, secs); else fx.cut() }
  else { phasedOut = false; if (vrm) fx.appear(Math.max(0.05, secs)) }
  kick(); return true
}
A.onGame(g => { if (g) { if (voice) voice.hush('', true); if (fx) { fx.cut(); renderer.clear() } if (react) react.cancel(); if (expr) expr.set('neutral') } })   // games: no effects, no reactions (and no stale frame of her when the window shows again)
window.__animaExpr = {   // test seam (also reachable through POST /test {eval})
  set: (name, intensity = 1, secs = 2.5) => !!(expr && expr.set(name, intensity, secs)),
  names: () => (expr ? expr.names() : []), morphs: () => (expr ? expr.rawNames() : []), active: () => expr && expr.active(),
  react: (x, y, kind) => react && react.click(x, y, kind), fx: k => (k === 'out' ? fx.vanish() : k === 'in' ? fx.appear() : k === 'burst' ? fx.burst(canvas.clientWidth / 2, canvas.clientHeight / 3) : null),
  fxState: () => fx && fx.state(), lips: () => lips && lips.state(), reaction: () => react && react.current,
  mood: () => react && react.mood(), toy: n => react && react.toy(n), dizzy: () => react && react.dizzy(),   // UPSET-1 / DIZZY-1 seams
  gfx: { THREE, scene, camera, renderer, frame: () => frame(), get vrm() { return vrm }, B, toScreen }
}
