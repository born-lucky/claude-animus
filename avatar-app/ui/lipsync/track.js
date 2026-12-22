// Viseme track: timed phone segments -> smooth, coarticulated Oculus viseme weights.
//
// The mouth is made in two layers, the way a real one works:
//   - the base layer is everything the jaw, tongue and lip rounding do: one target per sound, smoothed over time with a
//     centred bell curve, so a short sound is naturally undershot and peaks stay on time. Sounds made with the tongue
//     (DD, kk, nn, SS ...) leave the lips free: their target borrows the neighbouring vowel's shape;
//   - lip closures (PP for p/b/m, FF for f/v) are laid over it with their own timing: they start before the sound, are
//     complete when the closure starts, hold at least `hold` seconds and open at the release onto a base layer that is
//     already on its way to the next vowel, so the vowel is not late.
//
// Times: a PP or FF segment is taken as [lips shut, lips released].
import { VISEMES, visemesOf } from './phones.js'

const V = Object.fromEntries(VISEMES.map((v, i) => [v, i]))
const NV = VISEMES.length
export const RATE = 200                      // stored weight frames per second
export const PRE = 0.1                       // seconds of movement kept from before the first sample

export const SHAPE = {
  smooth: 0.028,                             // bell curve (standard deviation, s): 10-90 % of a change in 2.6 x this
  // lead: closing time before the sound, open: opening time after the release, hold: shortest full closure
  PP: { peak: 1, lead: 0.06, open: 0.054, hold: 0.045 },
  FF: { peak: 0.93, lead: 0.06, open: 0.054, hold: 0.045 },
  gapShare: 0.4, minRamp: 0.045,             // between two closures each ramp gets at most this share of the gap
  wideGap: 0.16, narrow: 0.5,                // a vowel squeezed between two p/b/m opens less: `narrow` at no gap, full at `wideGap`
  bridge: 0.12,                              // lips stay shut over a silence this short between two p/b/m
  onset: 0,                                  // after silence: opening time added before the sound (the bell alone already starts about 60 ms before it)
  pause: 0.15, microOpen: 0.7,               // a silence shorter than `pause` keeps some of its neighbours' shape
  audible: 25,                               // dB under the level: quieter than this at the end is silence
  decay: 24,                                 // dB of fading inside the last vowel before a silence that shuts its shape
  borrow: { DD: 0.25, kk: 0.3, nn: 0.25, SS: 0.15, CH: 0.1, RR: 0.15, TH: 0.1 },
  roundThrough: { DD: 0.5, kk: 0.5, nn: 0.5, TH: 0.4, SS: 0.4, ax: 0.3 }, roundReach: 0.2,   // extra borrowing from a coming O / U, up to this far ahead (s)
  minRound: 0.06,
  level: 0.112,                              // RMS (25 ms) of a stressed vowel in this voice: af_heart, dry x0.9
  levelSlack: 5, loudRange: 12,              // dB; a vowel `loudRange` under the level gets `openMin`
  openMin: 0.4,                              // opening of the quietest vowel; the loudest gets 1
  unstressed: 0.9, schwa: 0.75
}
const VOWEL_VIS = new Set([V.aa, V.E, V.I, V.O, V.U])
const isSchwa = s => s.units.every(u => u === 'ax')
const ramp = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)

/**
 * segs: [{ unit, t0, t1, stress? }] in seconds, in order, gaps allowed (treated as silence).
 * opts.rms: Float32Array of 10 ms frame RMS (frame f centred at f * 10 ms), for vowel opening.
 * opts.level: RMS of a normal stressed vowel in this voice, if the caller knows it (default SHAPE.level).
 */
export function buildTrack(segs, duration, opts = {}, P = SHAPE) {
  // The mouth moves before the voice: the track is rendered from PRE seconds before the sound, and sample(t) takes t >= -track.pre.
  const pad = opts.rms && new Float32Array(opts.rms.length + Math.round(PRE * 100))
  if (pad) pad.set(opts.rms, Math.round(PRE * 100))
  return render(segs.map(s => ({ ...s, t0: s.t0 + PRE, t1: s.t1 + PRE })), duration + PRE, { ...opts, rms: pad }, P)
}
function render(segs, duration, opts, P) {   // all times here count from PRE seconds before the sound
  // ---- viseme segments ----
  const units = segs.map(s => s.unit), vis = visemesOf(units)
  const S = []
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i], v = vis[i], l = S.at(-1)
    if (s.t1 <= s.t0) continue
    if (l && l.v === v && Math.abs(l.t1 - s.t0) < 1e-6) { l.t1 = s.t1; l.units.push(s.unit); l.stress = l.stress || !!s.stress; continue }
    if (l && s.t0 - l.t1 > 1e-6) S.push({ v: V.sil, t0: l.t1, t1: s.t0, units: ['sil'] })
    S.push({ v, t0: s.t0, t1: s.t1, units: [s.unit], stress: !!s.stress })
  }
  if (!S.length || S[0].t0 > 0) S.unshift({ v: V.sil, t0: Math.min(0, S[0]?.t0 ?? 0) - 1, t1: S[0]?.t0 ?? duration, units: ['sil'] })
  else if (S[0].v === V.sil) S[0].t0 -= 1
  if (S.at(-1).v === V.sil) S.at(-1).t1 = Math.max(S.at(-1).t1, duration) + 1
  else S.push({ v: V.sil, t0: S.at(-1).t1, t1: Math.max(S.at(-1).t1, duration) + 1, units: ['sil'] })

  // ---- loudness of vowels -> opening ----
  // Measured against a fixed level of this voice, so a short or quiet piece is not blown up to a shout. Audio that is
  // clearly at another level (more than `levelSlack` dB off over enough vowels) moves the level by the excess only.
  const rms = opts.rms, dB = x => 20 * Math.log10(x + 1e-6), peaks = []
  let level = dB(opts.level > 0 ? opts.level : P.level)
  if (rms) {
    for (const s of S) if (VOWEL_VIS.has(s.v)) {
      let m = 0
      for (let f = Math.max(0, Math.round(s.t0 * 100)); f <= Math.min(rms.length - 1, Math.round(s.t1 * 100)); f++) if (rms[f] > m) { m = rms[f]; s.peakAt = f }
      s.peak = dB(m); peaks.push(s.peak)
    }
    if (peaks.length && !(opts.level > 0)) {
      const off = [...peaks].sort((a, b) => a - b)[Math.floor(peaks.length * 0.7)] - level
      level += Math.sign(off) * Math.max(0, Math.abs(off) - P.levelSlack) * Math.min(1, peaks.length / 8)
    }
  }
  for (const s of S) {
    s.open = 1
    if (!VOWEL_VIS.has(s.v)) continue
    const loud = rms ? Math.max(0, Math.min(1, 1 + (s.peak - level) / P.loudRange)) : s.stress ? 0.9 : 0.55
    s.open = P.openMin + (1 - P.openMin) * loud
    if (!s.stress) s.open *= P.unstressed
    if (isSchwa(s)) s.open *= P.schwa
  }

  // the last sound ends where it stops being heard, not where its time slot ends
  if (rms) {
    let f = rms.length - 1, i = S.length - 1
    while (f > 0 && dB(rms[f]) < level - P.audible) f--
    while (i > 0 && S[i].v === V.sil) i--
    const s = S[i], p = S[i - 1], end = Math.max((f + 1) / 100, p ? p.t0 + 0.08 : 0)
    if (i > 0 && end < s.t0 + 0.04) s.t0 = p.t1 = end - 0.04
    if (i > 0 && end < s.t1) { s.t1 = end; if (S[i + 1]) S[i + 1].t0 = end; else S.push({ v: V.sil, t0: end, t1: duration + 1, units: ['sil'], open: 1 }) }
  }

  // ---- base layer: a target per sound ----
  const n = S.length, isLip = s => s.v === V.PP || s.v === V.FF
  for (let i = 0; i < n; i++) {
    const s = S[i], name = VISEMES[s.v]
    s.fades = s.peakAt != null && i < n - 1 && S[i + 1].v === V.sil
    s.b0 = s.t0; s.b1 = s.t1
    s.target = new Float32Array(NV)
    if (VOWEL_VIS.has(s.v)) { s.target[s.v] = s.open; s.target[V.sil] = 1 - s.open }
    else s.target[s.v] = 1
    const borrow = P.borrow[name]
    let vowel = null, b = borrow || 0
    if (borrow) {                                        // nearest vowel: prefer the coming one, within two segments
      for (const j of [i + 1, i + 2, i - 1]) if (S[j] && VOWEL_VIS.has(S[j].v) && (j !== i + 2 || (S[i + 1].v !== V.sil && !isLip(S[i + 1])))) { vowel = S[j]; break }
    }
    // rounding for oo / oh / w starts early, through any run of tongue sounds (and a schwa) before it
    const early = P.roundThrough[isSchwa(s) ? 'ax' : name]
    if (early) {
      let j = i + 1
      while (S[j] && P.roundThrough[VISEMES[S[j].v]] && S[j].t1 - s.t1 < P.roundReach) j++
      const far = S[j] ? S[j].t0 - s.t1 : 1
      if (S[j] && (S[j].v === V.U || S[j].v === V.O) && far < P.roundReach) { vowel = S[j]; b += early * (1 - far / P.roundReach) }
    }
    if (vowel && b) {
      for (let v = 0; v < NV; v++) s.target[v] *= 1 - b
      s.target[vowel.v] += b * vowel.open; s.target[V.sil] += b * (1 - vowel.open)
    }
    // a very short w still has to be seen: it takes time from the sound before it
    const p = S[i - 1], lack = P.minRound - (s.t1 - s.t0)
    if (s.v === V.U && lack > 0 && p && !isLip(p)) { const e = Math.min(lack, (p.b1 - p.b0) / 2); s.b0 -= e; p.b1 -= e }
  }
  // behind shut lips the mouth is already moving on: the sounds around a closure share its time
  for (let i = 0; i < n; i++) {
    if (!isLip(S[i])) continue
    let j = i; while (j + 1 < n && isLip(S[j + 1])) j++
    const mid = S[i].t0 + 0.4 * (S[j].t1 - S[i].t0)
    if (i > 0) S[i - 1].b1 = mid
    if (j < n - 1) S[j + 1].b0 = mid
    i = j
  }
  for (let i = 1; i < n - 1; i++) {
    const s = S[i], a = S[i - 1], b = S[i + 1]
    if (s.v !== V.sil || isLip(a) || isLip(b)) continue
    const rest = Math.min(1, (s.t1 - s.t0) / P.pause), left = P.microOpen * (1 - rest)      // too short to shut the mouth
    for (let v = 0; v < NV; v++) s.target[v] = s.target[v] * (1 - left) + (a.target[v] + b.target[v]) * left / 2
  }
  for (let i = 1; i < n; i++) if (S[i - 1].v === V.sil && S[i].v !== V.sil && !isLip(S[i])) {    // the mouth opens before the voice
    const e = Math.min(P.onset, (S[i - 1].b1 - S[i - 1].b0) / 3)
    S[i].b0 -= e; S[i - 1].b1 -= e
  }
  const K = Math.max(2, Math.ceil(duration * RATE) + 1), W = new Float32Array(K * NV)
  const R = Math.ceil(3 * P.smooth * RATE), bell = new Float32Array(2 * R + 1)
  let area = 0
  for (let i = -R; i <= R; i++) area += bell[i + R] = Math.exp(-0.5 * (i / RATE / P.smooth) ** 2)
  for (let i = 0; i < bell.length; i++) bell[i] /= area
  const base = S.filter(s => !isLip(s))
  const hush = new Uint8Array(rms ? rms.length : 0)       // a sound's time slot can run on into silence: rest there
  for (let f = 0, a = 0; f <= hush.length; f++) if (f === hush.length || dB(rms[f]) >= level - P.audible) { if (f - a >= P.pause * 100) hush.fill(1, a + 1, f - 3); a = f + 1 }
  const rest = new Float32Array(NV)
  rest[V.sil] = 1
  let hold = 1
  for (let k = -R, i = 0; k < K + R; k++) {              // spread every frame's target over the bell
    const t = k / RATE
    while (i < base.length - 1 && t >= base[i].b1) { i++; hold = 1 }
    const s = base[i], tg = hush[Math.round(t * 100)] ? rest : s.target
    if (s.fades && s.peakAt < t * 100) hold = Math.max(0, Math.min(hold, 1 + (dB(rms[Math.min(rms.length - 1, Math.round(t * 100))]) - s.peak + 6) / P.decay))
    for (let v = 0; v < NV; v++) {
      const x = v === V.sil ? 1 - (1 - tg[v]) * hold : tg[v] * hold
      if (x) for (let q = Math.max(0, k - R), e = Math.min(K - 1, k + R); q <= e; q++) W[q * NV + v] += x * bell[q - k + R]
    }
  }

  // ---- lip closures over it ----
  const C = []
  for (const s of S) if (isLip(s)) {
    const l = C.at(-1), p = s.v === V.PP ? P.PP : P.FF
    if (l && s.v === V.PP && l.v === V.PP && s.t0 - l.t1 < P.bridge && S[S.indexOf(s) - 1].v === V.sil) { l.t1 = s.t1; continue }
    const more = Math.max(0, p.hold - (s.t1 - s.t0))     // a very short closure is shown longer, mostly by closing sooner
    C.push({ v: s.v, p, t0: s.t0 - 0.7 * more, t1: s.t1 + 0.3 * more })
  }
  for (let i = 1; i < C.length; i++) if (C[i].v === V.FF && C[i - 1].v === V.PP && C[i].t0 - C[i - 1].t1 < P.minRamp) C[i].t0 = Math.min(C[i].t1, C[i - 1].t1 + 0.8 * P.minRamp)   // m then f: lips part first
  for (let i = 1; i < C.length; i++) {                   // no time to open wide between two closures
    const a = C[i - 1], b = C[i], gap = b.t0 - a.t1
    if (a.v !== V.PP || b.v !== V.PP || gap >= P.wideGap) continue
    const f = P.narrow + (1 - P.narrow) * gap / P.wideGap
    for (let k = Math.max(0, Math.ceil(a.t1 * RATE)); k < K && k / RATE < b.t0; k++) {
      for (let v = 1, o = k * NV; v < NV; v++) { W[o] += W[o + v] * (1 - f); W[o + v] *= f }
    }
  }
  for (let i = 0; i < C.length; i++) {
    const c = C[i], share = g => Math.max(P.minRamp, P.gapShare * g)
    c.lead = i ? Math.min(c.p.lead, share(c.t0 - C[i - 1].t1)) : c.p.lead
    c.open = i < C.length - 1 ? Math.min(c.p.open, share(C[i + 1].t0 - c.t1)) : c.p.open
    for (let k = Math.max(0, Math.ceil((c.t0 - c.lead) * RATE)); k < K && k / RATE < c.t1 + c.open; k++) {
      const t = k / RATE, a = c.p.peak * ramp((t - c.t0 + c.lead) / c.lead) * ramp((c.t1 + c.open - t) / c.open)
      for (let v = 0, o = k * NV; v < NV; v++) W[o + v] *= 1 - a
      W[k * NV + c.v] += a
    }
  }
  const own = t => Math.min(duration, Math.max(PRE, t)) - PRE
  return makeTrack(W, K, duration - PRE, S.map(s => ({ viseme: VISEMES[s.v], t0: own(s.t0), t1: own(s.t1), units: s.units })), PRE)
}

export function makeTrack(W, K, duration, segments, pre = 0) {   // weights[0] is the frame `pre` seconds before the sound
  return {
    duration, segments, rate: RATE, weights: W, pre,
    /** Viseme weights at t seconds. Pass an object to reuse it. */
    sample(t, out = {}) {
      const p = (t + pre) * RATE
      if (!(p > 0) || p >= K - 1) {
        const o = (!(p > 0) ? 0 : K - 1) * NV, inside = t > -pre && t <= duration
        for (let v = 0; v < NV; v++) out[VISEMES[v]] = inside ? W[o + v] : v === 0 ? 1 : 0
        return out
      }
      const i = p | 0, f = p - i, o = i * NV
      for (let v = 0; v < NV; v++) out[VISEMES[v]] = W[o + v] + (W[o + NV + v] - W[o + v]) * f
      return out
    }
  }
}

/**
 * Convenience for VRM avatars, which only have five mouth presets:
 * Oculus weights -> { aa, ih, ou, ee, oh } (each 0..1).
 */
export function toVRM(w, out = {}) {
  out.aa = Math.min(1, w.aa + 0.25 * w.DD + 0.2 * w.kk + 0.25 * w.nn + 0.15 * w.TH + 0.1 * w.RR)
  out.ih = Math.min(1, w.I + 0.55 * w.SS + 0.35 * w.DD + 0.3 * w.nn + 0.3 * w.TH + 0.25 * w.kk + 0.15 * w.FF)
  out.ou = Math.min(1, w.U + 0.55 * w.CH + 0.45 * w.RR + 0.15 * w.FF)
  out.ee = Math.min(1, w.E + 0.2 * w.SS)
  out.oh = Math.min(1, w.O + 0.2 * w.RR)
  return out
}
