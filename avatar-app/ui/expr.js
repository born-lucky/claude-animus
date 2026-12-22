// EXPR-1: Anima's facial expressions. A small engine with smooth blending (attack / hold / decay) over named composites.
// Composites are built from the face's own morph targets where the model has them (VRoid faces carry Fcl_BRW_*,
// Fcl_EYE_*, Fcl_MTH_*, Fcl_HA_*: brows, eyes and mouth apart) and fall back to the VRM presets (happy, angry, sad,
// relaxed, surprised, blink*) on other models. Raw morphs are registered as extra VRM expressions, so the expression
// manager stays the only writer of morph weights.
//   const ex = createExpr(vrm)
//   ex.set('pout', 1, 2.5)     // name, intensity 0..1, seconds (0 = hold until the next set; 'neutral' clears)
//   ex.frame(em, dt, { speaking })   // once per frame after the page's own face(): writes the blended weights
//   ex.pose                       // { head:[x,y,z], gaze:[x,y] } of the blended composite (the page adds them)
import { VRMExpression, VRMExpressionMorphTargetBind } from '@pixiv/three-vrm'

// Each composite: raw Fcl_* weights (without the prefix), a preset fallback, a head offset (radians) and a gaze offset
// (fractions of her height at the viewer plane: +x her left on screen = viewer's right, +y up).
export const COMPOSITES = {
  neutral: { raw: {}, pre: {} },
  happy: { raw: { BRW_Joy: 0.8, EYE_Joy: 0.85, MTH_Joy: 0.55 }, pre: { happy: 1 } },
  smile: { raw: { BRW_Fun: 0.55, EYE_Fun: 0.35, MTH_Fun: 0.75 }, pre: { relaxed: 0.8 } },
  giggle: { raw: { BRW_Joy: 0.7, EYE_Joy: 1, MTH_Joy: 0.85, MTH_A: 0.12 }, pre: { happy: 1 }, head: [0.05, 0, 0.1] },
  surprised: { raw: { BRW_Surprised: 1, EYE_Surprised: 0.7, MTH_Surprised: 0.45, MTH_O: 0.25 }, pre: { surprised: 1 }, head: [-0.06, 0, 0] },
  shocked: { raw: { BRW_Surprised: 1, EYE_Surprised: 1, EYE_Spread: 0.35, MTH_A: 0.45, MTH_O: 0.35, MTH_Large: 0.15 }, pre: { surprised: 1, aa: 0.3 }, head: [-0.1, 0, 0] },
  pout: { raw: { BRW_Angry: 0.45, BRW_Sorrow: 0.2, EYE_Angry: 0.25, MTH_Angry: 0.85, MTH_U: 0.35, MTH_Small: 0.15 }, pre: { angry: 0.35, ou: 0.45 }, head: [0.06, 0.32, -0.12], gaze: [0.2, -0.03] },
  sulky: { raw: { BRW_Angry: 0.35, BRW_Sorrow: 0.4, EYE_Angry: 0.3, EYE_Close: 0.28, MTH_Angry: 0.75, MTH_Small: 0.35, MTH_Down: 0.4 }, pre: { angry: 0.3, sad: 0.3 }, head: [0.1, 0.2, -0.06], gaze: [0.16, -0.08] },
  embarrassed: { raw: { BRW_Sorrow: 0.5, EYE_Joy: 0.3, MTH_Fun: 0.55, MTH_Small: 0.3 }, pre: { relaxed: 0.5, sad: 0.2 }, head: [0.16, -0.14, 0.12], gaze: [-0.14, -0.14] },
  shy: { alias: 'embarrassed' },
  'angry-cute': { raw: { BRW_Angry: 0.9, EYE_Angry: 0.5, MTH_Angry: 1, MTH_Small: 0.4, MTH_U: 0.1 }, pre: { angry: 0.7 }, head: [0.04, -0.1, 0.08] },
  sad: { raw: { BRW_Sorrow: 0.9, EYE_Sorrow: 0.9, MTH_Sorrow: 0.45, MTH_Angry: 0.35 }, pre: { sad: 1 }, head: [0.12, 0, 0.04], gaze: [0, -0.1] },
  thinking: { raw: { BRW_Angry: 0.18, BRW_Surprised: 0.15, MTH_Small: 0.45, MTH_Angry: 0.25, MTH_U: 0.1 }, pre: { relaxed: 0.2, ou: 0.15 }, head: [-0.05, -0.1, 0.08], gaze: [-0.24, 0.16] },
  sleepy: { raw: { EYE_Close: 0.55, BRW_Sorrow: 0.35, MTH_Small: 0.2 }, pre: { blink: 0.5, relaxed: 0.3 }, head: [0.12, 0, 0.12] },
  dizzy: { raw: { BRW_Sorrow: 0.75, EYE_Highlight_Hide: 1, EYE_Close: 0.22, EYE_Sorrow: 0.35, MTH_Sorrow: 0.3, MTH_A: 0.12 }, pre: { sad: 0.5, blink: 0.25 }, head: [0.04, 0, 0.1] },   // DIZZY-1: dull dazed eyes, a wobbly little open mouth
  upset: { raw: { BRW_Angry: 0.55, BRW_Sorrow: 0.75, EYE_Sorrow: 0.55, EYE_Angry: 0.35, MTH_Angry: 0.8, MTH_Down: 0.45, MTH_Small: 0.3 }, pre: { angry: 0.5, sad: 0.5 }, head: [0.12, -0.25, 0.08], gaze: [-0.18, -0.1] },   // UPSET-1: hurt and cross, near tears
  wink: { raw: { EYE_Close_L: 1, EYE_Joy_R: 0.35, BRW_Fun: 0.6, MTH_Fun: 0.8 }, pre: { blinkLeft: 1, happy: 0.5 }, head: [0, 0, 0.14] },
}
const MOUTH = k => /^(Fcl_MTH_|Fcl_HA_|aa$|ih$|ou$|ee$|oh$)/.test(k)
const PRESET_MOUTH = k => /^(happy|angry|sad|relaxed|surprised)$/.test(k)   // presets that move the mouth too
const EYE_SHUT = { Fcl_EYE_Joy: 1, Fcl_EYE_Fun: 0.6, Fcl_EYE_Close: 1, Fcl_EYE_Close_L: 0.5, Fcl_EYE_Close_R: 0.5, Fcl_EYE_Joy_L: 0.5, Fcl_EYE_Joy_R: 0.5, blinkLeft: 0.5, blinkRight: 0.5, blink: 1, happy: 0.8 }

const damp = (cur, tar, k, dt) => cur + (tar - cur) * (1 - Math.exp(-k * dt))

export function createExpr(vrm) {
  const em = vrm && vrm.expressionManager
  // ---- raw morphs: find every primitive of the face carrying Fcl_* targets and register each target as an expression
  const raw = new Set()
  if (em) {
    const byName = new Map()
    vrm.scene.traverse(o => {
      if (!o.isMesh || !o.morphTargetDictionary) return
      for (const [n, i] of Object.entries(o.morphTargetDictionary)) {
        if (!/^Fcl_(BRW|EYE|MTH|HA)_/.test(n)) continue
        if (!byName.has(n)) byName.set(n, new Map())
        const m = byName.get(n); if (!m.has(i)) m.set(i, []); m.get(i).push(o)
      }
    })
    for (const [n, m] of byName) {
      if (em.getExpression(n)) { raw.add(n); continue }
      const ex = new VRMExpression(n)
      for (const [index, primitives] of m) ex.addBind(new VRMExpressionMorphTargetBind({ primitives, index, weight: 1 }))
      vrm.scene.add(ex)   // three-vrm keeps expressions in the scene graph
      em.registerExpression(ex)
      raw.add(n)
    }
  }
  const has = k => !!(em && em.getExpression(k))
  // resolve a composite to the keys this model has: its raw morphs when the face has them all, else the presets
  const cache = new Map()
  function resolve(name) {
    let c = COMPOSITES[name]; if (c && c.alias) c = COMPOSITES[c.alias]
    if (!c) return null
    if (cache.has(name)) return cache.get(name)
    const keys = Object.keys(c.raw)
    const useRaw = keys.length && keys.every(k => raw.has('Fcl_' + k))
    const w = {}
    if (useRaw) for (const [k, v] of Object.entries(c.raw)) w['Fcl_' + k] = v
    else for (const [k, v] of Object.entries(c.pre)) if (has(k)) w[k] = v
    const r = { w, head: c.head || [0, 0, 0], gaze: c.gaze || [0, 0], raw: !!useRaw }
    cache.set(name, r)
    return r
  }

  // ---- layers: main (reactions, set()) and base (ambient moods); each eases in (attack) and out (decay)
  const layers = { main: null, base: null }
  const cur = new Map()            // key -> blended weight written last frame
  const pose = { head: [0, 0, 0], gaze: [0, 0], env: 0 }
  let speakW = 0
  function set(name, intensity = 1, secs = 2.5, o = {}) {
    const layer = o.layer === 'base' ? 'base' : 'main'
    if (!name || name === 'neutral' || !(intensity > 0)) { if (layers[layer]) layers[layer].end = 0; return true }
    const r = resolve(name); if (!r) return false
    const rr = o.pose === false ? { ...r, head: [0, 0, 0], gaze: [0, 0] } : r   // pose:false = the caller moves the head itself
    layers[layer] = { name, r: rr, k: Math.min(1, intensity), t: 0, end: secs > 0 ? secs : Infinity, attack: o.attack ?? 0.12, decay: o.decay ?? 0.4, env: 0 }
    return true
  }
  const PAGE = new Set(['aa', 'ih', 'ou', 'ee', 'oh', 'blink', 'blinkLeft', 'blinkRight'])   // the page writes these itself every frame
  function frame(emNow, dt, { speaking = false, under = null } = {}) {
    if (!em) return
    speakW = damp(speakW, speaking ? 1 : 0, speaking ? 40 : 20, dt)   // gone before a first p/b/m, back within 100 ms of the last sound
    const want = new Map()
    const up = (k, v) => want.set(k, Math.max(want.get(k) || 0, v))
    pose.head = [0, 0, 0]; pose.gaze = [0, 0]; pose.env = 0
    for (const id of ['base', 'main']) {
      const L = layers[id]; if (!L) continue
      L.t += dt
      const on = L.t < L.end
      L.env = damp(L.env, on ? 1 : 0, on ? 1 / L.attack : 1 / L.decay, dt)
      if (!on && L.env < 0.004) { layers[id] = null; continue }
      const e = L.env * L.k
      pose.env = Math.max(pose.env, e)
      for (const [k, v] of Object.entries(L.r.w)) {
        const mouth = MOUTH(k) ? 1 - speakW : PRESET_MOUTH(k) ? 1 - 0.65 * speakW : 1   // speech owns the mouth
        up(k, v * e * mouth)
      }
      for (let i = 0; i < 3; i++) pose.head[i] += L.r.head[i] * e
      for (let i = 0; i < 2; i++) pose.gaze[i] += L.r.gaze[i] * e
    }
    // the page's resting smile: a composite takes over from it; while she talks its mouth part goes (the lips need the
    // mouth, p/b/m must close fully) and only its eyes and brows stay
    let happy = (emNow.getValue('happy') || 0) * (1 - pose.env)
    if (speakW > 0.01 && raw.has('Fcl_EYE_Joy') && raw.has('Fcl_BRW_Joy')) {
      up('Fcl_EYE_Joy', happy * speakW); up('Fcl_BRW_Joy', happy * speakW); happy *= 1 - speakW
    }
    // keys written last frame and no longer wanted go back to 0 (the expression manager keeps values between frames)
    for (const k of cur.keys()) if (!want.has(k)) want.set(k, 0)
    const blink0 = emNow.getValue('blink') || 0
    let shut = 0
    for (const [k, v] of want) {
      if (k === 'happy') { happy += v; if (v > 0) cur.set(k, v); else cur.delete(k); shut += 0.8 * v; continue }
      const base = PAGE.has(k) || (under && under.has(k)) ? (emNow.getValue(k) || 0) : 0   // add to what the page / lips wrote this frame
      emNow.setValue(k, Math.min(1, base + v))
      if (v > 0) cur.set(k, v); else cur.delete(k)
      shut += (EYE_SHUT[k] || 0) * v
    }
    emNow.setValue('happy', Math.min(1, happy))
    // eyes already closed by the expression are not blinked shut on top
    if (blink0 > 0 && shut > 0) emNow.setValue('blink', Math.min(1, blink0 * Math.max(0, 1 - Math.min(1, shut)) + (want.get('blink') || 0)))
  }
  const active = () => (layers.main && layers.main.t < layers.main.end ? layers.main.name : null)
  return { set, frame, pose, active, resolve, rawNames: () => [...raw].sort(), names: () => Object.keys(COMPOSITES), layers }
}
