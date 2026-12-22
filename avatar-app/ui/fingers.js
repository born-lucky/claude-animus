// FINGER-1: grab one finger. It bends and spreads after the cursor inside what a real finger can do; a pull past its length goes on into
// her hand, arm and body (anima.js: limb.slack), and a finger that is let go springs back.
// pick(x, y) -> { root, f, wrist } | null     hold(f, x, y)     apply(dt, limb)     busy     state()   (x, y = canvas CSS px)
import * as THREE from 'three'

const NAMES = ['Thumb', 'Index', 'Middle', 'Ring', 'Little']
const BACK = -0.25, REST = 0.004
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

export function createFingers({ B, toPx, unit, height }) {
  const list = [], M = new THREE.Matrix4(), v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), acc = new THREE.Quaternion()
  for (const s of ['left', 'right']) for (const n of NAMES) {
    const thumb = n === 'Thumb', b = (thumb ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).map(j => B(s + n + j))
    const pinky = B(s + 'LittleProximal')
    if (b.some(x => !x) || !pinky) continue
    const along = b[1].position.clone().normalize()
    const toward = thumb ? pinky.position.clone().sub(b[0].position) : new THREE.Vector3(0, -1, 0)   // where the palm is
    const curl = along.clone().cross(toward).normalize(), side = along.clone().cross(curl).normalize()
    list.push({ name: s + n, root: s + 'UpperArm', b, curl, side, tip: b[2].position.clone().multiplyScalar(0.85), rest: b.map(x => x.quaternion.clone()),
      max: thumb ? [0.45, 0.8, 1.1] : [1.35, 1.6, 1.0], spread: thumb ? 0.45 : 0.28, len: b[1].position.length() + b[2].position.length() * 1.85,
      c: 0, s: 0, vc: 0, vs: 0, on: false })
  }
  // the three turns for a bend c (-0.25 back .. 1 closed) and a spread s (-1 .. 1). Only the knuckle gives a little backwards.
  const turn = (f, i, c, s, out) => {
    out.setFromAxisAngle(f.curl, c < 0 ? (i ? 0 : c * 1.2) : c * f.max[i])
    return i ? out : out.premultiply(q2.setFromAxisAngle(f.side, s * f.spread))
  }
  function tipPx(f, c, s) {   // where the fingertip would be on screen
    v.copy(f.b[0].position); acc.identity()
    for (let i = 0; i < 3; i++) { acc.multiply(turn(f, i, c, s, q)); v.add(w.copy(i < 2 ? f.b[i + 1].position : f.tip).applyQuaternion(acc)) }
    return toPx(v.applyMatrix4(M))
  }
  let held = null, ox = 0, oy = 0
  const world = f => M.copy(f.b[0].parent.matrixWorld)
  function pick(x, y) {
    const k = unit(), near = Math.max(4, height() * 0.011 * k); let best = null, bd = near
    for (const f of list) {
      f.b[0].parent.updateWorldMatrix(true, true)
      const p = f.b.map(b => toPx(b.getWorldPosition(new THREE.Vector3()))), z = f.b[1].getWorldPosition(v).z
      p.push(toPx(f.b[2].localToWorld(w.copy(f.tip))))
      for (let i = 0; i < 3; i++) {   // the lower part of the knuckle still counts as her hand
        const a = p[i], e = p[i + 1], dx = e.x - a.x, dy = e.y - a.y, t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), i ? 0 : f.b[0].name.includes('Thumb') || /Thumb/.test(f.name) ? 0.65 : 0.35, 1)
        const d = Math.hypot(x - a.x - dx * t, y - a.y - dy * t) - z * k * 0.15   // fingers in front of each other: the one nearer to you
        if (d < bd && Math.hypot(x - a.x - dx * t, y - a.y - dy * t) < near) { bd = d; best = f }
      }
    }
    if (!best) return null
    const h = toPx(best.b[0].parent.getWorldPosition(v))
    return { f: best, root: best.root, wrist: Math.hypot(x - h.x, y - h.y), slack: best.len * k * 0.9 }
  }
  function hold(f, x, y) { held = f; f.on = true; world(f); const p = tipPx(f, f.c, f.s); ox = p.x - x; oy = p.y - y }
  function best(f, x, y) {   // the bend and spread that bring the fingertip closest to the cursor
    world(f)
    const L2 = (f.len * unit()) ** 2, cost = (c, s) => { const p = tipPx(f, c, s); return ((p.x - x) ** 2 + (p.y - y) ** 2) / L2 + 0.004 * (c * c + s * s) + 0.01 * ((c - f.c) ** 2 + (s - f.s) ** 2) }
    let c = 0, s = 0, m = 1e9
    const look = (c0, dc, nc, s0, ds, ns) => { for (let i = -nc; i <= nc; i++) for (let j = -ns; j <= ns; j++) { const a = clamp(c0 + i * dc, BACK, 1), b = clamp(s0 + j * ds, -1, 1), e = cost(a, b); if (e < m) { m = e; c = a; s = b } } }
    look(0.375, 0.125, 5, 0, 0.5, 2); look(c, 0.05, 2, s, 0.17, 2); look(c, 0.017, 2, s, 0.06, 2)
    return [c, s]
  }
  function apply(dt, limb) {
    if (held && !(limb.on && limb.finger === held)) held = null
    for (const f of list) {
      if (!f.on) continue
      f.b[0].parent.updateWorldMatrix(true, false)
      const mine = f === held, [c, s] = mine ? best(f, limb.cx + ox, limb.cy + oy) : [0, 0]
      const W = mine ? 34 : 15, Z = mine ? 1 : 0.5, n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n   // let go: a small soft bounce
      for (let i = 0; i < n; i++) { f.vc += ((c - f.c) * W * W - 2 * Z * W * f.vc) * h; f.c += f.vc * h; f.vs += ((s - f.s) * W * W - 2 * Z * W * f.vs) * h; f.s += f.vs * h }
      f.c = clamp(f.c, BACK, 1); f.s = clamp(f.s, -1, 1)
      if (!mine && Math.abs(f.c) + Math.abs(f.s) < REST && Math.abs(f.vc) + Math.abs(f.vs) < 0.05) { f.c = f.s = f.vc = f.vs = 0; f.on = false }
      for (let i = 0; i < 3; i++) f.b[i].quaternion.copy(f.rest[i]).multiply(turn(f, i, f.c, f.s, q))
    }
  }
  return { pick, hold, apply, list, scale: k => { ox *= k; oy *= k }, get busy() { return list.some(f => f.on) },
    state: () => ({ held: held && held.name, f: list.filter(f => f.on).map(f => [f.name, +f.c.toFixed(3), +f.s.toFixed(3)]) }),
    tip: n => { const f = list.find(z => z.name === n); f.b[0].parent.updateWorldMatrix(true, true); return toPx(f.b[2].localToWorld(w.copy(f.tip))) }, mid: n => { const f = list.find(z => z.name === n); f.b[0].parent.updateWorldMatrix(true, true); return toPx(f.b[2].getWorldPosition(v)) } }
}
