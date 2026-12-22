// FX-1: Anima's appear / vanish light and the little burst when she is clicked, ported from the AIRI-era effect
// (ref/kotone-life.js: an icy-white light that outlines her silhouette, a reveal that grows out of her body / shrinks
// back into it, a few star glints and thin light streaks). Here it runs inside our own three.js renderer:
//   - the frame is drawn exactly as always; while an effect plays, a copy of that frame goes through one full-screen
//     pass that dissolves her along a soft noisy front (an icy white edge glow on the front), brightens her a little and
//     draws a glowing icy outline around her real silhouette (alpha taps, so it hugs her hair, hands and boots);
//   - star glints (four-pointed, never round) and thin light streaks are drawn on a transparent 2D canvas over her.
// Colours: white core, icy blue halo (#C4E2FF / #A0CEFF). Nothing warm, no circles, no dots. No sound.
// When no effect plays, render() returns false and the page draws the frame itself, so idle frames are unchanged.
// FX-2 (Dec 21, the owner: "phasing out, then phasing in, breathing out, breathing in, breathing out"):
//   vanish (OUT_S 1.7 s) = a slow breath: her opacity eases 1 -> 0.35 (out) -> 0.85 (in) -> 0 (out) on sine curves,
//     a soft blur breathes with it (heaviest at the end), the icy outline keeps glowing around her, and on the last
//     breath out (from 60 %) a soft front sweeps her away from her edges in and she breaks up into white sparks (FX-3);
//   appear (IN_S 1.0 s) = a quick breath in: white sparks drift in and land on her silhouette, her outline lights up
//     icy white as they land and she fills in, in-out-IN, then a tiny pop (1.0 -> 1.04 -> 1.0, scaled about her feet
//     so her framing never moves) while the last sparks glimmer and fade (at most 0.36 s after she is in).
// appear(secs) / vanish(done, secs) take another length when asked (HIDE-1: main's phase, in step with the glass box);
// the curves are the same, only stretched or squeezed.
// Blur, opacity and the pop are all done in the one full-screen pass (no CSS filter, no change to the canvas element);
// the blur averages premultiplied colour (alpha-weighted), so her edges never get a dark fringe on the clear window.
import * as THREE from 'three'

export const IN_S = 1.0, OUT_S = 1.7
const PULSE_S = 0.45

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tFrame;
uniform vec2 res;          // drawing buffer px
uniform vec2 center;       // dissolve centre (px, GL origin bottom-left)
uniform vec2 radius;       // ellipse radii (px)
uniform float thr;         // dissolve threshold (field units); visible where field < thr
uniform float glow;        // outline / brightness strength 0..1
uniform float ring;        // outline width (px)
uniform float time;
uniform float opac;        // her own opacity 0..1 (the breath)
uniform float blur;        // soft blur radius (px)
uniform float scale;       // pop scale about anchor (1 = none)
uniform vec2 anchor;       // her feet (px, GL origin)
const vec3 HALO = vec3(0.769, 0.886, 1.0);   // #C4E2FF
const vec3 CORE = vec3(1.0);
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float field(vec2 px){
  vec2 q = (px - center) / radius;
  // stretched up and down: the front breaks into thin vertical light streaks, never blobs
  vec2 s = px / res.y;
  float n = noise(s * vec2(70.0, 7.0) + vec2(0.0, time * 0.8)) * 0.82 + noise(s * vec2(120.0, 12.0)) * 0.18;
  return length(q) * 0.78 + n * 0.32;
}
float vis(vec2 px){ return thr > 5.0 ? 1.0 : smoothstep(thr, thr - 0.025, field(px)); }
vec4 tap(vec2 px){ vec2 uv = px / res; return (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture2D(tFrame, uv); }
// soft blur: golden-angle spiral, alpha-weighted (premultiplied) so clear pixels never darken her edges
vec4 soft(vec2 px){
  vec4 c0 = tap(px);
  if (blur < 0.35) return c0;
  vec3 sum = c0.rgb * c0.a; float sa = c0.a, sw = 1.0;
  for (int i = 1; i < 20; i++) {
    float fi = float(i), r = sqrt(fi / 19.0) * blur, a = fi * 2.3999632;
    float w = exp(-2.0 * fi / 19.0);
    vec4 c = tap(px + vec2(cos(a), sin(a)) * r);
    sum += c.rgb * c.a * w; sa += c.a * w; sw += w;
  }
  return vec4(sa > 0.0 ? sum / sa : vec3(0.0), sa / sw);
}
void main(){
  vec2 px = anchor + (vUv * res - anchor) / scale;
  vec4 c = soft(px);
  float v = vis(px);
  float full = c.a * v;
  float ma = full * opac;
  // the dissolve front: a thin bright band on her where the light eats / builds her
  float f = field(px);
  float band = thr > 5.0 ? 0.0 : (1.0 - smoothstep(0.0, 0.035, abs(f - thr))) * c.a;
  // outline: the most of her (still visible) alpha around this pixel, minus her own: a ring just outside the silhouette
  float near = 0.0, far = 0.0, rw = ring + blur * 0.3;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5235988;
    vec2 d = vec2(cos(a), sin(a));
    vec2 p1 = px + d * rw, p2 = px + d * rw * 2.2;
    near = max(near, tap(p1).a * vis(p1));
    far = max(far, tap(p2).a * vis(p2));
  }
  float rimA = clamp(max(near, far * 0.3) - full, 0.0, 1.0) * glow * (0.7 + 0.3 * opac);   // a crisp icy-white line, a faint halo past it
  vec3 rimC = mix(HALO, CORE, 0.3 + 0.7 * near);
  // her pixels: a touch brighter and cooler while lit, the front glowing white
  vec3 body = c.rgb * (1.0 + 0.3 * glow) + HALO * 0.12 * glow * c.a;
  body = mix(body, mix(HALO, CORE, 0.6), clamp(band * 0.6, 0.0, 1.0));   // (softer than FX-1: the sparks carry the break-up)
  float bodyA = max(ma, band * 0.5);
  float a = bodyA + rimA * (1.0 - bodyA);
  vec3 rgb = a > 0.0 ? (body * bodyA + rimC * rimA * (1.0 - bodyA)) / a : vec3(0.0);
  gl_FragColor = vec4(min(rgb, vec3(1.0)), a);
}`

// keyframed curves, eased like a slow breath: half-cosine between keys [[u, value], ...]
function curve(keys, u) {
  if (u <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [u1, v1] = keys[i], [u0, v0] = keys[i - 1]
    if (u <= u1) { const x = (u - u0) / (u1 - u0); return v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos(Math.PI * x)) }
  }
  return keys[keys.length - 1][1]
}
// vanish: out (faint) - in - out to nothing. blur in CSS px. Dissolve front only from DISSOLVE_AT on.
const OUT_K = {
  o: [[0, 1], [0.30, 0.35], [0.55, 0.85], [1, 0]],
  blur: [[0, 0], [0.30, 2.6], [0.55, 0.9], [1, 6.5]],
  glow: [[0, 0.3], [0.30, 0.85], [0.55, 0.55], [0.85, 1], [1, 1]],
}
const DISSOLVE_AT = 0.6, DISSOLVE_END = 0.92   // the front sweeps her away on the last breath out; sparks lift off where it passes
// appear: from nothing, in - out - IN, then the pop
const IN_K = {
  o: [[0, 0], [0.12, 0], [0.34, 0.5], [0.46, 0.36], [0.68, 1]],
  blur: [[0, 6], [0.34, 2.4], [0.46, 3], [0.68, 0]],
  glow: [[0, 0], [0.30, 1], [0.46, 0.9], [0.70, 0.5], [1, 0]],
  scale: [[0, 1], [0.68, 1], [0.80, 1.04], [0.93, 1], [1, 1]],
}
export function fxParams(kind, p) {   // what the pass draws at progress p (0..1) of 'in' / 'out'
  if (kind === 'out') {
    const x = Math.min(1, Math.max(0, (p - DISSOLVE_AT) / (DISSOLVE_END - DISSOLVE_AT))), e = 1 - Math.pow(x, 1.5)
    return { o: curve(OUT_K.o, p), blur: curve(OUT_K.blur, p), glow: curve(OUT_K.glow, p), scale: 1, thr: p < DISSOLVE_AT ? 10 : e * 1.08 - 0.06 }   // (starts at her outer edge: no idle wait)
  }
  if (kind === 'in')   // (no dissolve front: she fills in from the sparks as they land on her, the whole silhouette at once)
    return { o: curve(IN_K.o, p), blur: curve(IN_K.blur, p), glow: curve(IN_K.glow, p), scale: curve(IN_K.scale, p), thr: 10 }
  return { o: 1, blur: 0, glow: 0, scale: 1, thr: 10 }
}

// small seeded random so the effect never touches Math.random (idle motion stays exactly as before)
function prng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }

export function createFx({ renderer, canvas, points = () => [], isGame = () => document.body.classList.contains('game') }) {
  const rnd = prng(20251221)
  // ---- the GL pass ----
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  let fbTex = null
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending, transparent: false,
    uniforms: { tFrame: { value: null }, res: { value: new THREE.Vector2() }, center: { value: new THREE.Vector2() }, radius: { value: new THREE.Vector2(1, 1) },
      thr: { value: 10 }, glow: { value: 0 }, ring: { value: 2 }, time: { value: 0 },
      opac: { value: 1 }, blur: { value: 0 }, scale: { value: 1 }, anchor: { value: new THREE.Vector2() } }
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; quadScene.add(quad)
  const _size = new THREE.Vector2()

  // ---- the 2D overlay: glints and streaks ----
  const ov = document.createElement('canvas')
  ov.id = 'fx'
  Object.assign(ov.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '4' })
  document.body.appendChild(ov)
  const g2 = ov.getContext('2d')
  let parts = [], drawn = false

  // ---- state ----
  let kind = 'shown', p = 1, pulse = 0, time = 0, goneFor = 0, onDone = null, outAt = 0, inAt = 0
  let inS = IN_S, outS = OUT_S   // this effect's length: the defaults, or the seconds a caller asks for (HIDE-1 phase, in step with the glass box)
  const st = { kind: 'shown', p: 1, o: 1, blur: 0, scale: 1 }

  function appear(secs = IN_S) {
    if (isGame()) { kind = 'shown'; p = 1; return }
    if (kind === 'in') return
    finishOut()
    inS = Math.max(0.05, secs)
    kind = 'in'; p = 0; goneFor = 0; inAt = performance.now(); startSparks('in', inS)
  }
  function vanish(done, secs = OUT_S) {
    if (isGame() || kind === 'gone') { kind = isGame() ? kind : 'gone'; done && done(); return }
    finishOut()
    outS = Math.max(0.05, secs)
    kind = 'out'; p = 0; onDone = done || null; outAt = performance.now(); startSparks('out', outS)   // (no frames = no answer: main.js hides after FX_WAIT by itself)
  }
  function finishOut() {
    if (kind === 'out') { kind = 'gone'; p = 1 }
    const d = onDone; onDone = null; if (d) d()
  }
  function cut() { const d = onDone; onDone = null; kind = 'gone'; p = 1; parts = []; sparks = []; needSample = ''; drawn = false; clear2d(); if (d) d() }
  function burst(x, y) {
    if (isGame()) return
    pulse = 1
    const n = 5
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.9, sp = 60 + rnd() * 70
      parts.push({ type: 'glint', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20, r: 5 + rnd() * 5, life: 0.55 + rnd() * 0.2, age: 0, rot: rnd() < 0.5 ? 0 : Math.PI / 4 })
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3 + rnd() * 0.4
      parts.push({ type: 'ray', x, y, a, r0: 9, r1: 22 + rnd() * 10, life: 0.4, age: 0 })
    }
  }

  // ---- FX-3 sparks (Dec 21, the owner: "she came in from particles, like white sparks almost, and glimmered out and
  // faded away"): small four-pointed star glints and short light streaks, white with a faint icy halo. Appear: they drift
  // in from around her and land on points sampled from her own rendered pixels (her outline most), she fills in as they
  // land, the last ones glimmer and fade (<= LINGER_S after she is in). Vanish: as the dissolve front eats her they lift
  // off where it passes and drift up and out, twinkle and fade, all gone when she is. Few and mostly tiny (the owner
  // found many too busy). Everything is a function of the effect clock (no per-frame state), so slow frames never
  // stretch it; nothing is drawn or kept at rest.
  const N_IN = 64, N_OUT = 56, LINGER_S = 0.36
  let sparks = [], herPx = [], sparkAt = 0, sparkT = 0, sparkL = 1, sparkKind = '', sparkTotal = 0, needSample = ''
  // her silhouette: the frame (already in fbTex) shrunk into a small target once per effect, read back, alpha thresholded
  const SMW = 96
  let smRT = null
  const cpyMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'precision highp float; varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor = texture2D(t, vUv); }',
    uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending })
  const cpyScene = new THREE.Scene(), cpyQuad = new THREE.Mesh(quad.geometry, cpyMat); cpyQuad.frustumCulled = false; cpyScene.add(cpyQuad)
  function sampleHer() {   // -> { edge: [[x, y]...], body: [[x, y]...] } in canvas CSS px
    const w = SMW, h = Math.max(8, Math.round(SMW * _size.y / Math.max(1, _size.x)))
    if (!smRT || smRT.width !== w || smRT.height !== h) { if (smRT) smRT.dispose(); smRT = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }) }
    cpyMat.uniforms.t.value = fbTex
    const prev = renderer.getRenderTarget(), ac = renderer.autoClear
    renderer.setRenderTarget(smRT); renderer.autoClear = true; renderer.render(cpyScene, quadCam); renderer.autoClear = ac; renderer.setRenderTarget(prev)
    const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(smRT, 0, 0, w, h, px)
    const A = (i, j) => (i < 0 || j < 0 || i >= w || j >= h) ? 0 : px[(j * w + i) * 4 + 3]
    const cw = canvas.clientWidth, ch = canvas.clientHeight, edge = [], body = []
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (A(i, j) < 128) continue
      const q = [(i + 0.5) / w * cw, (1 - (j + 0.5) / h) * ch]
      if (A(i - 1, j) < 128 || A(i + 1, j) < 128 || A(i, j - 1) < 128 || A(i, j + 1) < 128) edge.push(q); else body.push(q)
    }
    return { edge, body, cell: cw / w }
  }
  function frameInfo() {   // her centre (chest) and height in CSS px, from the bone points
    const pts = points(), c = pts.find(q => q.name === 'chest') || { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }
    const top = pts.find(q => q.name === 'head'), feet = pts.find(q => q.name === 'leftFoot')
    return { cx: c.x, cy: c.y, h: top && feet ? Math.abs(feet.y - top.y) * 1.25 : canvas.clientHeight * 0.8 }
  }
  const sizeOf = () => { const z = rnd(); return z < 0.7 ? 2.2 + rnd() * 1.4 : z < 0.92 ? 3.8 + rnd() * 1.8 : 7 + rnd() * 2.5 }   // most tiny, a few bright star glints
  function makeSparks(S) {
    if (!S.edge.length && !S.body.length) return []
    let y0 = Infinity, y1 = -Infinity; for (const q of S.edge) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]) }
    const pick = () => {   // her outline most; a little more on her head and shoulders than on her long legs
      for (;;) {
        const src = (rnd() < 0.6 && S.edge.length) || !S.body.length ? S.edge : S.body, q = src[Math.floor(rnd() * src.length)]
        if (rnd() < 1 - 0.5 * (q[1] - y0) / Math.max(1, y1 - y0)) return [q[0] + (rnd() - 0.5) * S.cell, q[1] + (rnd() - 0.5) * S.cell]
      }
    }
    const F = frameInfo(), cw = canvas.clientWidth, ch = canvas.clientHeight, L = sparkL, out = []
    if (sparkKind === 'in') {
      for (let i = 0; i < N_IN; i++) {
        const [tx, ty] = pick(), r = sizeOf()
        let dx = tx - F.cx, dy = ty - F.cy; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl
        const a = (rnd() - 0.5) * 1.3, ca = Math.cos(a), sa = Math.sin(a), ux = dx * ca - dy * sa, uy = dx * sa + dy * ca
        let dist = F.h * (0.22 + rnd() * 0.3)
        let sx = tx + ux * dist, sy = ty + uy * dist
        const k = Math.min(1, ...[sx < 4 ? (tx - 4) / (tx - sx) : 1, sx > cw - 4 ? (cw - 4 - tx) / (sx - tx) : 1, sy < 4 ? (ty - 4) / (ty - sy) : 1, sy > ch - 4 ? (ch - 4 - ty) / (sy - ty) : 1].map(v => Math.max(0.25, v)))
        sx = tx + (sx - tx) * k; sy = ty + (sy - ty) * k; dist *= k
        const t0 = Math.pow(rnd(), 1.4) * 0.40 * L, t1 = Math.min(0.74 * L, t0 + (0.26 + rnd() * 0.16) * L)
        const linger = r > 3.4 || rnd() < 0.2   // the bigger ones glimmer on a little after she is in
        const tEnd = linger ? Math.max(t1 + 0.18, L + rnd() * LINGER_S * 0.9) : t1 + 0.1 + rnd() * 0.16
        const bend = (rnd() - 0.5) * 0.5 * dist
        out.push({ k: 'in', sx, sy, tx, ty, nx: -uy * bend, ny: ux * bend, t0, t1, tEnd: Math.min(tEnd, L + LINGER_S), r, tw: 13 + rnd() * 12, ph: rnd() * 6.28, rot: (rnd() - 0.5) * 0.25 })
      }
    } else {
      const rx = F.h * 0.42, ry = F.h * 0.62
      for (let i = 0; i < N_OUT; i++) {
        const [x, y] = pick(), r = sizeOf()
        const f = Math.hypot((x - F.cx) / rx, (y - F.cy) / ry) * 0.78 + 0.16 + (rnd() - 0.5) * 0.12   // ~ the pass's dissolve field here
        const xd = Math.pow(Math.max(0, Math.min(1, 1 - (f + 0.06) / 1.08)), 1 / 1.5)                // when the front passes it
        const ps = Math.max(DISSOLVE_AT, Math.min(0.88, DISSOLVE_AT + (DISSOLVE_END - DISSOLVE_AT) * xd - 0.02 + (rnd() - 0.5) * 0.05))
        const t0 = ps * L, life = Math.max(0.1, Math.min(0.38 + rnd() * 0.3, (1 - ps) * L - 0.03))
        let dx = x - F.cx; dx = dx / (Math.abs(dx) + F.h * 0.15)
        const sp = F.h * (0.10 + rnd() * 0.16)
        out.push({ k: 'out', sx: x, sy: y, vx: dx * sp * 0.6 + (rnd() - 0.5) * sp * 0.3, vy: -sp * (0.6 + rnd() * 0.5), t0, tEnd: t0 + life, r, tw: 13 + rnd() * 12, ph: rnd() * 6.28, rot: (rnd() - 0.5) * 0.25 })
      }
    }
    return out
  }
  function startSparks(k, L) { sparks = []; sparkKind = k; sparkL = L; sparkAt = performance.now(); sparkT = 0; sparkTotal = 0; needSample = k }
  function sparkPos(q, t) {   // where spark q is at effect time t (s), with its alpha and size
    if (q.k === 'in') {
      const u = Math.min(1, Math.max(0, (t - q.t0) / (q.t1 - q.t0))), e = 1 - Math.pow(1 - u, 3), b = Math.sin(Math.PI * e)
      return [q.sx + (q.tx - q.sx) * e + q.nx * b, q.sy + (q.ty - q.sy) * e + q.ny * b, u]
    }
    const s = t - q.t0, life = q.tEnd - q.t0, m = s - 0.3 * s * s / life
    return [q.sx + q.vx * m + Math.sin(q.ph + s * 3) * q.r * 0.8, q.sy + q.vy * m, Math.min(1, s / life)]
  }
  const sparksAlive = () => sparks.filter(q => sparkT < q.tEnd).length
  // sprites, drawn once: a four-pointed star (thin rays, icy halo that follows the rays: no round glow) and a streak
  let starImg = null, streakImg = null
  function sprites() {
    if (starImg) return
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
    starImg = mk(64, 64); const s = starImg.getContext('2d')
    const star = (R, S) => { s.beginPath(); s.moveTo(32, 32 - R); s.quadraticCurveTo(32, 32, 32 + R, 32); s.quadraticCurveTo(32, 32, 32, 32 + R); s.quadraticCurveTo(32, 32, 32 - R, 32); s.quadraticCurveTo(32, 32, 32, 32 - R); s.closePath() }
    s.shadowColor = 'rgba(160,206,255,1)'; s.shadowBlur = 8; s.fillStyle = 'rgba(184,218,255,0.7)'; star(28, 0); s.fill(); s.fill()
    s.shadowBlur = 3; s.shadowColor = 'rgba(196,226,255,0.9)'; s.fillStyle = '#ffffff'; star(24, 0); s.fill()
    streakImg = mk(64, 12); const k = streakImg.getContext('2d')
    const gr = k.createLinearGradient(0, 0, 64, 0)
    gr.addColorStop(0, 'rgba(196,226,255,0)'); gr.addColorStop(0.75, 'rgba(232,244,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,1)')
    k.shadowColor = 'rgba(160,206,255,0.9)'; k.shadowBlur = 3; k.fillStyle = gr
    k.beginPath(); k.moveTo(0, 6); k.lineTo(62, 4.6); k.quadraticCurveTo(64, 6, 62, 7.4); k.closePath(); k.fill()
  }
  function drawSparks() {
    sprites()
    const t = sparkT
    for (const q of sparks) {
      if (t < q.t0 || t >= q.tEnd) continue
      const [x, y, u] = sparkPos(q, t)
      let al, sc
      const tw = 0.5 + 0.5 * Math.sin(q.ph + t * q.tw)
      if (q.k === 'in') {
        if (t < q.t1) { al = Math.min(1, u / 0.3) * (0.8 + 0.2 * tw); sc = 0.85 + 0.15 * tw }
        else {   // landed: a little flash, then it glimmers (scale + brightness flicker) and fades
          const v = (t - q.t1) / Math.max(0.05, q.tEnd - q.t1), fl = Math.exp(-(t - q.t1) * 12)
          al = (1 - Math.pow(v, 2.2)) * (0.4 + 0.6 * tw); sc = (0.6 + 0.65 * tw) * (1 + 0.7 * fl)
        }
      } else { al = Math.min(1, u / 0.12) * Math.pow(1 - u, 1.2) * (0.45 + 0.55 * tw); sc = (0.6 + 0.55 * tw) * (1 + 0.5 * Math.exp(-u * 10)) }
      if (al <= 0.01) continue
      // a short light streak behind it while it moves fast
      const [x0, y0] = sparkPos(q, Math.max(q.t0, t - 0.05)), vx = x - x0, vy = y - y0, sp = Math.hypot(vx, vy)
      if (sp > 1.5) {
        const len = Math.min(sp * 2.2, 10 + q.r * 4), th = Math.max(1.2, q.r * 0.55)
        g2.globalAlpha = al * 0.6; g2.save(); g2.translate(x, y); g2.rotate(Math.atan2(vy, vx)); g2.drawImage(streakImg, -len, -th, len, th * 2); g2.restore()
      }
      const R = q.r * sc * 64 / 27 * 1.0
      g2.globalAlpha = Math.min(1, al)
      if (q.rot) { g2.save(); g2.translate(x, y); g2.rotate(q.rot); g2.drawImage(starImg, -R / 2, -R / 2, R, R); g2.restore() }
      else g2.drawImage(starImg, x - R / 2, y - R / 2, R, R)
    }
  }
  function clear2d() { g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, ov.width, ov.height) }
  function draw2d(dt) {
    const dpr = window.devicePixelRatio || 1, W = Math.round(ov.clientWidth * dpr), H = Math.round(ov.clientHeight * dpr)
    if (ov.width !== W || ov.height !== H) { ov.width = W; ov.height = H }
    clear2d()
    if (!parts.length && !sparks.length) return
    g2.setTransform(dpr, 0, 0, dpr, 0, 0)
    g2.globalCompositeOperation = 'lighter'
    if (sparks.length) drawSparks()
    parts = parts.filter(q => (q.age += dt) < q.life)
    for (const q of parts) {
      const k = q.age / q.life, al = Math.sin(Math.min(1, k) * Math.PI)
      q.x += (q.vx || 0) * dt; q.y += (q.vy || 0) * dt
      if (q.type === 'glint') {   // four-pointed star with a soft icy halo
        const R = q.r * (0.55 + 0.45 * al), S = R * 0.34
        g2.save(); g2.translate(q.x, q.y); g2.rotate(q.rot)
        g2.globalAlpha = al
        g2.shadowColor = 'rgba(160,206,255,0.9)'; g2.shadowBlur = 6
        g2.fillStyle = '#ffffff'
        g2.beginPath(); g2.moveTo(0, -R); g2.quadraticCurveTo(0, 0, S, 0); g2.quadraticCurveTo(0, 0, 0, R); g2.quadraticCurveTo(0, 0, -S, 0); g2.quadraticCurveTo(0, 0, 0, -R); g2.fill()
        g2.restore()
      } else if (q.type === 'streak') {   // a thin vertical light streak, fading at both ends
        const L = q.r, gr = g2.createLinearGradient(q.x, q.y - L, q.x, q.y + L)
        gr.addColorStop(0, 'rgba(232,244,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(232,244,255,0)')
        g2.globalAlpha = al * 0.85; g2.strokeStyle = gr; g2.lineWidth = 1.4
        g2.beginPath(); g2.moveTo(q.x, q.y - L); g2.lineTo(q.x, q.y + L); g2.stroke()
      } else if (q.type === 'ray') {   // click: short light rays shooting out from the touch
        const e = 1 - Math.pow(1 - k, 2), r0 = q.r0 + (q.r1 - q.r0) * e * 0.6, r1 = q.r0 + (q.r1 - q.r0) * e
        const x0 = q.x + Math.cos(q.a) * r0, y0 = q.y + Math.sin(q.a) * r0, x1 = q.x + Math.cos(q.a) * r1, y1 = q.y + Math.sin(q.a) * r1
        const gr = g2.createLinearGradient(x0, y0, x1, y1)
        gr.addColorStop(0, 'rgba(196,226,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,1)')
        g2.globalAlpha = (1 - k); g2.strokeStyle = gr; g2.lineWidth = 1.3
        g2.beginPath(); g2.moveTo(x0, y0); g2.lineTo(x1, y1); g2.stroke()
      }
    }
    g2.globalAlpha = 1; g2.globalCompositeOperation = 'source-over'
  }

  // per frame: true = this module drew the frame (the page must not draw it again)
  function render(scene, camera, dt, renderOn = true) {
    time += dt
    pulse = Math.max(0, pulse - dt / PULSE_S)
    if (kind === 'in') { p = Math.min(1, Math.max(p + dt / inS, (performance.now() - inAt) / (inS * 1000))); if (p >= 1) kind = 'shown' }   // FX-1: wall clock too, so slow frames never stretch it
    else if (kind === 'out') { p = Math.min(1, Math.max(p + dt / outS, (performance.now() - outAt) / (outS * 1000))); if (p >= 1 || performance.now() - outAt > outS * 1000 + 150) finishOut() }   // slow frames: still done in time
    if (kind === 'gone' && renderOn) { goneFor += dt; if (goneFor > 1.6) appear() } else goneFor = 0   // failsafe: still on screen long after a vanish
    const busy = kind === 'in' || kind === 'out'
    const P = fxParams(kind, p)
    st.kind = kind; st.p = p; st.o = busy ? P.o : kind === 'gone' ? 0 : 1; st.blur = busy ? P.blur : 0; st.scale = busy ? P.scale : 1
    if (sparks.length || needSample) {   // the sparks' clock: frames or the wall clock, whichever is further
      sparkT = Math.max(sparkT + dt, (performance.now() - sparkAt) / 1000)
      if (sparks.length && sparkT >= sparks.reduce((m, q) => Math.max(m, q.tEnd), 0)) sparks = []
    }
    if (parts.length || sparks.length || drawn) { draw2d(dt); drawn = parts.length + sparks.length > 0 }
    if (kind === 'gone') { renderer.setClearColor(0x000000, 0); renderer.clear(); return true }
    if (!busy && pulse <= 0) return false
    const g = Math.max(busy ? P.glow : 0, pulse * pulse * 0.75)
    renderer.render(scene, camera)
    renderer.getDrawingBufferSize(_size)
    if (!fbTex || fbTex.image.width !== _size.x || fbTex.image.height !== _size.y) { if (fbTex) fbTex.dispose(); fbTex = new THREE.FramebufferTexture(_size.x, _size.y); fbTex.minFilter = fbTex.magFilter = THREE.LinearFilter }
    renderer.copyFramebufferToTexture(fbTex)
    if (needSample && kind === needSample && (kind === 'in' || p >= DISSOLVE_AT - 0.04)) {   // her pixels: appear at once, vanish just before she breaks up
      needSample = ''; const S = sampleHer(); herPx = S.edge.concat(S.body); sparks = makeSparks(S); sparkTotal = sparks.length
      if (sparks.length) { draw2d(0); drawn = true }
    }
    const dpr = _size.y / Math.max(1, canvas.clientHeight)
    const pts = points(), body = pts.find(q => q.name === 'chest') || { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }
    const top = pts.find(q => q.name === 'head'), feet = pts.find(q => q.name === 'leftFoot')
    const hips = pts.find(q => q.name === 'hips') || body
    const hPx = top && feet ? Math.abs(feet.y - top.y) * 1.25 : canvas.clientHeight * 0.8
    const u = mat.uniforms
    u.tFrame.value = fbTex; u.res.value.copy(_size)
    u.center.value.set(body.x * dpr, _size.y - body.y * dpr)
    u.radius.value.set(hPx * 0.42 * dpr, hPx * 0.62 * dpr)
    u.thr.value = P.thr
    u.glow.value = Math.min(1, g); u.ring.value = 1.6 * dpr + 2.2 * dpr * g; u.time.value = time
    u.opac.value = P.o; u.blur.value = P.blur * dpr; u.scale.value = P.scale
    u.anchor.value.set(hips.x * dpr, _size.y - (feet ? feet.y : canvas.clientHeight) * dpr)   // the pop grows up from her feet
    const ac = renderer.autoClear; renderer.autoClear = false
    renderer.render(quadScene, quadCam)
    renderer.autoClear = ac
    return true
  }
  // test seam (FX-3): where the sparks are now (CSS px) and the her-pixels they were sampled from
  const debug = () => ({ t: sparkT, kind: sparkKind, sparks: sparks.filter(q => sparkT >= q.t0 && sparkT < q.tEnd).map(q => sparkPos(q, sparkT).slice(0, 2)), her: herPx })
  const api = { appear, vanish, cut, burst, render, state: () => ({ ...st, o: +st.o.toFixed(4), pulse: +pulse.toFixed(3), parts: parts.length + sparksAlive(), sparks: sparksAlive(), sparkTotal }), get kind() { return kind },
    get busy() { return kind === 'in' || kind === 'out' || pulse > 0 || parts.length > 0 || sparks.length > 0 || drawn }, debug }   // something is moving: the page draws at 60 fps
  window.__animaFx = api
  return api
}
