// REACT-1: what she does when you click her (a click, not a drag; while she talks a click still hushes her, in anima.js).
// Each click plays one reaction, picked at random from a shuffled bag so the same one never comes twice in a row:
//   surprised  (eyes wide, a small hop, a lean back, arms flick out)
//   pout       (pursed lips, a frown, the head turns away from your hand, then the eyes and head peek back)
//   giggle     (smiling eyes shut, shoulders shake)
//   shy        (head down and aside, eyes away, a small smile)
//   wink       (one eye, a tilt)
// Three or more clicks within 2 s: she gets pouty / annoyed (angry-cute, turns her chin away). She looks at where she
// was touched first, and a small burst of icy glints and light rays (./fx.js) marks the spot.
// UPSET-1 (the user: "she should get visibly upset the more you click on her, like you're just toying with her"): an annoyance
// level (0..1) rises with every click (+0.12), every tow (+0.12, then +0.05 a second while towed) and a dizzy spell (+0.2),
// and falls once you leave her be (after 3 s, -0.06 a second). From 0.35 she keeps a sulky face between reactions, from 0.75
// a hurt, near-tears 'upset' face; clicks then play 'annoyed' (from 0.5) and 'upset' (from 0.8: head down and away, shoulders
// up, a huff). It all fades back to her normal face by itself.
// DIZZY-1 (the user: "make her dizzy if I just keep moving my mouse in a circle"): the angle the cursor sweeps around her head
// or her chest is summed (leaking away over ~5 s). Three full turns, about 3-5 s of steady circling, and her eyes go dull
// and circle, her head and body wobble for ~3.6 s, then she shakes it off. 8 s before it can happen again.
// Motion is added on top of the page's per-frame pose (offsets with a smooth envelope), never instead of it.
// Nothing here runs while she is dragged, listening / thinking, in a game, or while she appears / vanishes.
import * as THREE from 'three'

const KINDS = ['surprised', 'pout', 'giggle', 'shy', 'wink']
const SPEC = {   // expression, its intensity and seconds; dur = seconds of body motion
  surprised: { ex: 'surprised', k: 1, secs: 1.1, dur: 1.5 },
  pout: { ex: 'pout', k: 1, secs: 2.3, dur: 2.8 },
  giggle: { ex: 'giggle', k: 1, secs: 1.5, dur: 1.9 },
  shy: { ex: 'embarrassed', k: 1, secs: 2.0, dur: 2.5 },
  wink: { ex: 'wink', k: 1, secs: 1.0, dur: 1.5 },
  annoyed: { ex: 'angry-cute', k: 1, secs: 2.4, dur: 2.9 },
  upset: { ex: 'upset', k: 1, secs: 3.0, dur: 3.4 },
  dizzy: { ex: 'dizzy', k: 1, secs: 3.1, dur: 3.6 },
}
export const MOOD = { click: 0.12, tow: 0.12, towPerSec: 0.05, dizzy: 0.2, calmAfter: 3, fall: 0.06, sulky: 0.35, upsetFace: 0.75, annoyed: 0.5, upset: 0.8 }
export const SPIN = { turns: 3, leak: 5, maxStep: 1.2, rMin: 10, cool: 8 }   // DIZZY-1: turns to get dizzy, leak time constant (s), biggest angle step counted (rad), radius limits (px)
function prng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }
const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

export function createReact({ vrm, expr, fx, B, camera, canvas, lookTarget, fit, busy = () => false, cursor = () => null }) {
  const rnd = prng(1221)
  let bag = [], last = null, cur = null
  const clicks = []
  const hp = B('hips'), hipsY = hp ? hp.position.y : 0, hipsX = hp ? hp.position.x : 0
  const _ray = new THREE.Raycaster(), _pl = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), _v = new THREE.Vector3(), _t = new THREE.Vector3()

  function pick() {
    if (!bag.length) {
      bag = KINDS.slice()
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]] }
      if (bag[bag.length - 1] === last) bag.unshift(bag.pop())   // never the same twice in a row across bags
    }
    return bag.pop()
  }
  function headScreen(n = 'head') {
    const h = B(n); if (!h) return null
    h.getWorldPosition(_v); _v.project(camera)
    return { x: (_v.x + 1) / 2 * canvas.clientWidth, y: (1 - _v.y) / 2 * canvas.clientHeight }
  }
  function click(x, y, force) {
    if (!force && busy()) return null
    const now = performance.now() / 1000
    clicks.push(now); while (clicks.length && now - clicks[0] > 2) clicks.shift()
    toy(MOOD.click)
    const kind = SPEC[force] ? force : mood.a >= MOOD.upset ? 'upset' : clicks.length >= 3 || mood.a >= MOOD.annoyed ? 'annoyed' : pick()
    if (KINDS.includes(kind)) last = kind
    const hs = headScreen()
    const side = hs && x < hs.x ? -1 : 1   // -1: the click is on the viewer's left of her face
    const s = SPEC[kind]
    expr.set(s.ex, s.k, s.secs, { pose: false, attack: kind === 'surprised' ? 0.06 : 0.12, decay: 0.45 })
    if (fx) fx.burst(x, y)
    cur = { kind, t: 0, dur: s.dur, side, x, y }
    return kind
  }
  function cancel() { cur = null; if (hp) { hp.position.y = hipsY; hp.position.x = hipsX } }

  // ---- UPSET-1: how toyed-with she feels, and the face she keeps meanwhile (the base layer, under each reaction)
  const mood = { a: 0, at: -1e9, face: null, k: 0 }
  function toy(n) { mood.a = Math.max(0, Math.min(1, mood.a + n)); mood.at = performance.now() / 1000 }
  function moodFrame(dt) {
    if (performance.now() / 1000 - mood.at > MOOD.calmAfter) mood.a = Math.max(0, mood.a - MOOD.fall * dt)
    const want = mood.a >= MOOD.upsetFace ? 'upset' : mood.a >= MOOD.sulky ? 'sulky' : null
    const k = want === 'upset' ? 0.55 + 0.45 * (mood.a - MOOD.upsetFace) / (1 - MOOD.upsetFace) : want ? 0.35 + 0.5 * (mood.a - MOOD.sulky) / (MOOD.upsetFace - MOOD.sulky) : 0
    const base = expr.layers.base
    if (want) {
      if (base && base.name !== want && base.name !== 'sulky' && base.name !== 'upset') return   // 'thinking' keeps its face
      if (mood.face !== want || Math.abs(mood.k - k) > 0.08) { expr.set(want, k, 0, { layer: 'base', pose: false, attack: 0.5, decay: 1.2 }); mood.face = want; mood.k = k }
    } else if (mood.face) {
      if (base && (base.name === 'sulky' || base.name === 'upset')) expr.set('neutral', 0, 0, { layer: 'base' })
      mood.face = null; mood.k = 0
    }
  }

  // ---- DIZZY-1: the angle the cursor sweeps around her head and around her chest
  const spin = { head: { acc: 0, ang: null }, chest: { acc: 0, ang: null }, coolUntil: 0 }
  function spinAround(sp, c, ctr, rMax, dt) {
    sp.acc *= Math.exp(-dt / SPIN.leak)
    const dx = c.x - ctr.x, dy = c.y - ctr.y, r = Math.hypot(dx, dy)
    if (r < SPIN.rMin || r > rMax) { sp.ang = null; return }
    const a = Math.atan2(dy, dx)
    if (sp.ang !== null) {
      let d = a - sp.ang; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI
      if (Math.abs(d) <= SPIN.maxStep) sp.acc += d   // a jump (cursor off and back, far away) is not counted
    }
    sp.ang = a
  }
  function spinFrame(dt) {
    const c = cursor(), now = performance.now() / 1000
    if (!c || busy() || now < spin.coolUntil) { for (const k of ['head', 'chest']) { spin[k].acc *= Math.exp(-dt / SPIN.leak); spin[k].ang = null } return }
    const rMax = 0.5 * Math.max(canvas.clientHeight, 1)
    const hs = headScreen('head'), cs = headScreen('chest') || headScreen('spine')
    if (hs) spinAround(spin.head, c, hs, rMax, dt)
    if (cs) spinAround(spin.chest, c, cs, rMax, dt)
    const turns = Math.max(Math.abs(spin.head.acc), Math.abs(spin.chest.acc)) / (2 * Math.PI)
    if (turns >= SPIN.turns && !cur) dizzy(Math.sign(spin.head.acc || spin.chest.acc) || 1)
  }
  function dizzy(dir = 1) {
    const s = SPEC.dizzy
    expr.set(s.ex, s.k, s.secs, { pose: false, attack: 0.25, decay: 0.6 })
    cur = { kind: 'dizzy', t: 0, dur: s.dur, side: dir, x: 0, y: 0 }
    spin.head.acc = spin.chest.acc = 0; spin.coolUntil = performance.now() / 1000 + SPIN.cool
    toy(MOOD.dizzy)
    return 'dizzy'
  }
  const add = (n, x, y, z) => { const b = B(n); if (b) { b.rotation.x += x; b.rotation.y += y; b.rotation.z += z } }

  function frame(dt) {
    if (expr) moodFrame(dt)
    spinFrame(dt)
    if (!cur) return
    const c = cur; c.t += dt
    const t = c.t, D = c.dur
    if (t >= D) { cancel(); return }
    const env = smooth(t / 0.14) * smooth((D - t) / 0.5)   // in fast, out soft
    const sd = c.side
    // look at the touch first (eyes on a plane in front of her face, as the cursor look does)
    let lookW = smooth(t / 0.08) * (1 - smooth((t - 0.9) / 0.4))
    if (c.kind === 'pout' || c.kind === 'annoyed' || c.kind === 'shy') lookW = smooth(t / 0.06) * (1 - smooth((t - 0.28) / 0.15))
    if (lookW > 0.001) {
      _ray.setFromCamera({ x: c.x / canvas.clientWidth * 2 - 1, y: -(c.y / canvas.clientHeight * 2 - 1) }, camera)
      const hd = B('head'); if (hd) hd.getWorldPosition(_v)
      _pl.constant = -(_v.z + 0.6)
      if (_ray.ray.intersectPlane(_pl, _t)) lookTarget.position.lerp(_t, lookW)
    }
    const eyesAside = (gx, gy, w) => {   // eyes away by an angle, wherever they looked before
      const hd = B('head'); if (!hd || w <= 0) return
      hd.getWorldPosition(_v); const d = lookTarget.position.distanceTo(_v)
      lookTarget.position.x += gx * d * w; lookTarget.position.y += gy * d * w
    }
    switch (c.kind) {
      case 'surprised': {   // a small hop and a lean back, arms flick out
        const hop = t < 0.42 ? Math.sin(t / 0.42 * Math.PI) * 0.022 : 0
        if (hp) hp.position.y = hipsY + hop
        const jolt = smooth(t / 0.1) * (1 - smooth((t - 0.35) / 0.9))
        add('spine', -0.07 * jolt, 0, 0); add('chest', -0.05 * jolt, 0, 0); add('head', -0.1 * jolt, 0, 0)
        add('leftUpperArm', 0, 0, 0.16 * jolt); add('rightUpperArm', 0, 0, -0.16 * jolt)
        add('leftLowerArm', 0, 0, -0.25 * jolt); add('rightLowerArm', 0, 0, 0.25 * jolt)
        break
      }
      case 'pout': case 'annoyed': {   // turns her face away from your hand, then peeks back
        const a = c.kind === 'annoyed' ? 1.15 : 1
        const away = smooth((t - 0.15) / 0.35) * (1 - 0.55 * smooth((t - 1.55) / 0.5)) * env
        add('head', (c.kind === 'annoyed' ? -0.07 : 0.05) * away, -sd * 0.42 * a * away, sd * 0.12 * away)
        add('neck', 0, -sd * 0.16 * a * away, 0)
        add('spine', 0, -sd * 0.06 * away, 0)
        const eyesAway = smooth((t - 0.2) / 0.25) * (1 - smooth((t - 1.35) / 0.3))   // the eyes come back first (the peek)
        eyesAside(-sd * 0.5, -0.02, eyesAway * env)
        if (c.kind === 'annoyed') { add('leftUpperArm', 0, 0, -0.06 * env); add('rightUpperArm', 0, 0, 0.06 * env); if (hp) hp.position.y = hipsY - 0.004 * env }
        break
      }
      case 'giggle': {   // shoulders shake, a tilt
        const sh = Math.sin(t * Math.PI * 2 * 6.5) * env * (1 - smooth((t - 1.1) / 0.6))
        add('chest', 0.022 * sh, 0, 0.01 * sh); add('spine', 0.04 * env, 0, 0)
        add('head', 0.08 * env + 0.02 * sh, 0, sd * 0.1 * env)
        if (hp) hp.position.y = hipsY + Math.abs(sh) * 0.003
        break
      }
      case 'shy': {   // head down and aside, eyes away, arms in
        const e = smooth((t - 0.1) / 0.4) * env
        add('head', 0.17 * e, -sd * 0.14 * e, sd * 0.1 * e); add('neck', 0.06 * e, -sd * 0.05 * e, 0)
        add('spine', 0.05 * e, 0, 0); add('chest', 0.03 * e, 0, 0)
        add('leftUpperArm', 0, 0, -0.05 * e); add('rightUpperArm', 0, 0, 0.05 * e)
        eyesAside(-sd * 0.28, -0.22, smooth((t - 0.25) / 0.3) * env)
        break
      }
      case 'upset': {   // UPSET-1: a huff (chest heaves), shoulders up, head down and away from your hand, a little stamp
        const e = smooth((t - 0.08) / 0.3) * env
        const huff = t > 0.25 && t < 1.05 ? Math.sin((t - 0.25) / 0.8 * Math.PI) : 0
        add('chest', -0.05 * huff, 0, 0); add('spine', 0.04 * e - 0.03 * huff, -sd * 0.05 * e, 0)
        add('head', 0.16 * e, -sd * 0.34 * e, sd * 0.08 * e); add('neck', 0.06 * e, -sd * 0.12 * e, 0)
        add('leftShoulder', 0, 0, 0.1 * e); add('rightShoulder', 0, 0, -0.1 * e)
        add('leftUpperArm', 0, 0, -0.1 * e); add('rightUpperArm', 0, 0, 0.1 * e)
        add('leftLowerArm', 0, -0.25 * e, 0); add('rightLowerArm', 0, 0.25 * e, 0)
        const stamp = t > 0.35 && t < 0.6 ? Math.sin((t - 0.35) / 0.25 * Math.PI) : 0
        if (hp) hp.position.y = hipsY - 0.006 * e + 0.006 * stamp
        eyesAside(-sd * 0.4, -0.12, smooth((t - 0.15) / 0.3) * env)
        break
      }
      case 'dizzy': {   // DIZZY-1: head and body wobble in circles, eyes circle the other way, knees soft; then she shakes it off
        const A = env * (1 - smooth((t - 2.3) / 0.8)), w = Math.PI * 2 * 1.25 * t * sd
        add('head', 0.09 * A * Math.sin(w), 0, 0.12 * A * Math.cos(w)); add('neck', 0.03 * A * Math.sin(w - 0.4), 0, 0.04 * A * Math.cos(w - 0.4))
        add('spine', 0.03 * A * Math.sin(w - 0.9), 0, 0.05 * A * Math.cos(w - 0.9)); add('chest', 0, 0, 0.02 * A * Math.cos(w - 0.6))
        add('leftUpperArm', 0, 0, 0.08 * A); add('rightUpperArm', 0, 0, -0.08 * A)
        if (hp) { hp.position.y = hipsY - 0.008 * A; hp.position.x = 0.01 * A * Math.cos(w - 1.2) }
        const hd = B('head')
        if (hd && A > 0.01) {   // the eyes roll in a circle, a bit faster and the other way
          hd.getWorldPosition(_v); const d = lookTarget.position.distanceTo(_v), we = -w * 1.6
          lookTarget.position.x = _v.x + Math.cos(we) * d * 0.3 * A + (lookTarget.position.x - _v.x) * (1 - A)
          lookTarget.position.y = _v.y + Math.sin(we) * d * 0.22 * A + (lookTarget.position.y - _v.y) * (1 - A)
        }
        const sk = t > 2.75 && t < 3.45 ? Math.sin((t - 2.75) / 0.7 * Math.PI * 4) * Math.sin((t - 2.75) / 0.7 * Math.PI) : 0
        add('head', 0, 0.16 * sk, 0)
        break
      }
      case 'wink': {   // a tilt toward you and a tiny nod
        const nod = t < 0.5 ? Math.sin(t / 0.5 * Math.PI) : 0
        add('head', 0.05 * nod, sd * 0.06 * env, -sd * 0.13 * env); add('spine', -0.02 * env, 0, -sd * 0.02 * env)
        break
      }
    }
  }
  return { click, frame, cancel, toy, dizzy, mood: () => ({ a: +mood.a.toFixed(3), face: mood.face, spin: +(Math.max(Math.abs(spin.head.acc), Math.abs(spin.chest.acc)) / (2 * Math.PI)).toFixed(2) }), get current() { return cur && { kind: cur.kind, t: +cur.t.toFixed(2) } } }
}
