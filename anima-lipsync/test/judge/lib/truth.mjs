// What the listener hears, and when: phone landmarks of a fixture, taken from the sound itself.
// The token times are the voice model's plan; they only say where to look. Every landmark is then placed on an energy dip,
// burst or hump of the recording ("found"), or stays on the plan when the sound shows nothing clear.
// The plan runs late against the sound by a constant: closures, hisses and vowels of all fixtures sit about PLAN_SHIFT
// before their tokens (measured: see truthSpread, "planBias" is what is left after the shift).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'
export const JSONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures')
export const WAVS = process.env.LIPSYNC_FIXTURES || JSONS
const HOP = 0.005
export const PLAN_SHIFT = -0.05

export function readWav(file) {
  const b = fs.readFileSync(file); let p = 12, rate = 0, pcm = null
  while (p + 8 <= b.length) { const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4); if (id === 'fmt ') rate = b.readUInt32LE(p + 12); if (id === 'data') pcm = new Int16Array(b.buffer.slice(b.byteOffset + p + 8, b.byteOffset + p + 8 + (n & ~1))); p += 8 + n + (n & 1) }
  return { rate, pcm }
}

// second-order Butterworth high / low pass, run forward and backward so it moves nothing in time
function pass(x, rate, fc, high) {
  const w = Math.tan(Math.PI * fc / rate), q = Math.SQRT2, n = 1 / (1 + q * w + w * w)
  const b0 = high ? n : w * w * n, b1 = high ? -2 * n : 2 * w * w * n, a1 = 2 * (w * w - 1) * n, a2 = (1 - q * w + w * w) * n
  let y = x
  for (let turn = 0; turn < 2; turn++) {
    const o = new Float32Array(y.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    for (let i = 0; i < y.length; i++) { const v = b0 * y[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = y[i]; y2 = y1; y1 = v; o[i] = v }
    y = o.reverse()
  }
  return y
}
function rms(x, rate, win) {   // frame k is centred on k * HOP
  const out = new Float32Array(Math.ceil(x.length / rate / HOP) + 1), h = win / 2 * rate
  for (let k = 0; k < out.length; k++) { const c = k * HOP * rate, a = Math.max(0, Math.round(c - h)), b = Math.min(x.length, Math.round(c + h)); let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; out[k] = Math.sqrt(s / Math.max(1, h * 2)) }
  return out
}
const db = v => 20 * Math.log10(v + 1e-5)

const VOW = 'aæɑɐʌɔoeɛəɚɜiɪuʊᵻ', OPENV = 'aæɑɐʌɔ', LIPS = 'pbm', TEETH = 'fv', ROUND = 'wuoɔʊ', STOP = 'pbtdkɡʔ', FRIC = 'szʃʒθðfv'
export const isVowel = c => VOW.includes(c), isOpen = c => OPENV.includes(c), isRound = c => ROUND.includes(c), isLips = c => LIPS.includes(c), isTeeth = c => TEETH.includes(c)

/** Kokoro tokens -> phones: stress marks belong to the sound after them, length marks to the sound before. */
export function phonesOf(tokens) {
  const out = []; let from = null
  for (const [c, a, b0] of tokens) {
    const b = Math.max(a, b0)
    if (c === 'ˈ' || c === 'ˌ') { from ??= a; continue }
    if (c === 'ː') { if (out.length) out.at(-1).t1 = b; continue }
    const pause = !/\p{L}/u.test(c)
    out.push({ c: pause ? '_' : c, t0: from ?? a, t1: b, punct: /[,.;:!?]/.test(c) }); from = null
  }
  return out
}

/** Half-depth dip of env (dB) near [a, b]: { t0, t1, left, right, depth }; left/right = that side really rises. */
function dip(env, a, b, lo, hi, share) {
  const k0 = Math.max(0, Math.round(lo / HOP)), k1 = Math.min(env.length - 1, Math.round(hi / HOP)); let m = -1
  for (let k = Math.max(k0, Math.round((a - 0.02) / HOP)); k <= Math.min(k1, Math.round((b + 0.03) / HOP)); k++) if (m < 0 || env[k] < env[m]) m = k
  if (m < 0) return null
  let L = -200, R = -200
  for (let k = m; k >= k0; k--) L = Math.max(L, env[k]); for (let k = m; k <= k1; k++) R = Math.max(R, env[k])
  const depth = [L - env[m], R - env[m]], lvl = Math.min(...depth.filter(d => d >= 8)) * share + env[m]
  if (!Number.isFinite(lvl)) return null
  let i = m, j = m; while (i > k0 && env[i] < lvl) i--; while (j < k1 && env[j] < lvl) j++
  const cross = (p, q) => (p + (lvl - env[p]) / ((env[q] - env[p]) || 1) * (q - p)) * HOP
  return { t0: env[i] >= lvl ? cross(i + 1, i) : i * HOP, t1: env[j] >= lvl ? cross(j - 1, j) : j * HOP, left: depth[0] >= 8 && env[i] >= lvl, right: depth[1] >= 8 && env[j] >= lvl, depth: Math.min(...depth) }
}

const cache = new Map()
/** { rate, pcm, dur, phones, marks:[{kind, phones, t, how, plan, t0?, t1?}], onset, end, env (100 Hz vowel band), vowels } in seconds of the fixture. */
export function truth(id, { share = 0.5, win = 0.012, split = 1000 } = {}) {
  const key = [id, share, win, split].join(); if (cache.has(key)) return cache.get(key)
  const { rate, pcm } = readWav(path.join(WAVS, id + '.wav')), meta = JSON.parse(fs.readFileSync(path.join(JSONS, id + '.json'), 'utf8'))
  const x = Float32Array.from(pcm, v => v / 32768), dur = x.length / rate, P = phonesOf(meta.tokens).map(p => ({ ...p, t0: Math.max(0, p.t0 + PLAN_SHIFT), t1: Math.max(0, p.t1 + PLAN_SHIFT) }))
  const high = rms(pass(x, rate, split, true), rate, win).map(db), low = rms(pass(pass(x, rate, 700, false), rate, 90, true), rate, win).map(db), all = rms(x, rate, win).map(db)
  const top = all.reduce((a, b) => Math.max(a, b), -200)
  let k0 = all.findIndex(v => v > top - 35), k1 = all.length - 1; while (all[k1] < top - 35) k1--
  const onset = k0 * HOP, end = k1 * HOP, marks = []
  // words, pauses: a pause counts when the sound really stops for 80 ms around a punctuation mark
  const quiet = (a, b) => { let best = 0, s = null, e0 = 0; for (let k = Math.max(0, Math.round((a - 0.08) / HOP)); k <= Math.min(all.length - 1, Math.round((b + 0.08) / HOP)); k++) { if (all[k] < top - 35) { s ??= k; if (k - s + 1 > best) { best = k - s + 1; e0 = k } } else s = null } return best * HOP >= 0.08 ? [(e0 - best + 1) * HOP, e0 * HOP] : null }
  const pauses = P.filter(p => p.punct && p.t1 < end).map(p => quiet(p.t0, p.t1)).filter(Boolean)
  const startsAt = [[-0.05, onset], ...pauses]
  const middle = p => (p.t0 + p.t1) / 2
  // ---- lips shut (p b m) and lip on teeth (f v); neighbours with nothing but a gap between them are one closure
  for (let i = 0; i < P.length; i++) {
    const kind = isLips(P[i].c) ? 'closure' : isTeeth(P[i].c) ? 'teeth' : ''; if (!kind) continue
    let j = i; const same = c => kind === 'closure' ? isLips(c) : isTeeth(c)
    while (P[j + 1] && (same(P[j + 1].c) || P[j + 1].c === '_' && !P[j + 1].punct && P[j + 2] && same(P[j + 2].c))) j++
    const run = P.slice(i, j + 1).filter(p => p.c !== '_'), a = P[i], b = P[j]
    // a stress mark sits before the vowel but belongs to the release: the stop's own time is the token, not the mark
    const before = P.slice(0, i).reverse().find(p => p.c !== '_'), after = P.slice(j + 1).find(p => p.c !== '_')
    const lo = Math.max(before ? middle(before) : -0.05, a.t0 - 0.09), hi = Math.min(after ? middle(after) + 0.02 : dur, b.t1 + 0.13)
    const env = kind === 'closure' || run.every(p => p.c === 'v') ? high : low
    const d = dip(env, a.t0, b.t1, lo, hi, share)
    const first = startsAt.find(([, q]) => Math.abs(q - b.t1) < 0.1 && a.t1 > q - 0.08 && !(before && before.t1 > q - 0.02))
    const hard = c => !c || c.c === '_' || STOP.includes(c.c) || (kind === 'teeth' && FRIC.includes(c.c))
    const left = !hard(P[i - 1]) && !(P[i - 1]?.c === '_' && hard(before)), right = !hard(P[j + 1])
    const m = { kind, phones: run.map(p => p.c), n: run.length, plan: [a.t0, b.t1], how: 'plan', t0: a.t0, t1: b.t1, edge: left && right ? 'mid' : right ? 'open' : left ? 'shut' : 'none' }
    if (d && (d.left || d.right) && d.t1 - d.t0 > 0.012 && d.t1 - d.t0 < 0.3) {
      m.how = 'found'; m.t0 = d.left ? d.t0 : Math.max(d.t0, a.t0 - 0.03); m.t1 = d.right ? d.t1 : Math.min(d.t1, b.t1 + 0.03)
      if (m.edge === 'mid' && !(d.left && d.right)) m.edge = d.right ? 'open' : 'shut'
    } else if (m.edge === 'mid' || kind === 'teeth') m.edge = kind === 'teeth' ? m.edge : 'mid'
    if (first) {   // the word starts with this sound after silence: only the release can be heard; the lips have to be shut just before it
      const k1 = Math.min(high.length, Math.round((b.t1 + 0.1) / HOP)); let k = Math.max(0, Math.round((first[1] - 0.02) / HOP)), pk = -200
      for (let q = k; q < k1; q++) pk = Math.max(pk, high[q])
      while (k < high.length - 1 && high[k] < pk - 14) k++
      m.t1 = k * HOP; m.t0 = m.t1 - 0.06; m.edge = 'open'; m.how = 'found'
    }
    m.t = m.edge === 'open' ? m.t1 : m.edge === 'shut' ? m.t0 : (m.t0 + m.t1) / 2
    marks.push(m); i = j
  }
  // ---- middle of open vowels: the centre of the energy hump inside the vowel
  P.forEach((p, i) => {
    if (!isOpen(p.c) || p.t1 - p.t0 < 0.05) return
    const a = Math.max(0, Math.round((p.t0 - 0.01) / HOP)), b = Math.min(all.length - 1, Math.round((p.t1 + 0.03) / HOP)); let m = 0
    for (let k = a; k <= b; k++) m = Math.max(m, 10 ** (low[k] / 20))
    let s = 0, w = 0; for (let k = a; k <= b; k++) { const v = 10 ** (low[k] / 20); if (v > m * share) { s += v * k; w += v } }
    marks.push({ kind: 'vowel', phones: [p.c], n: 1, plan: [p.t0, p.t1], how: 'found', t: s / w * HOP, t0: p.t0, t1: p.t1 })
  })
  // ---- start of lip rounding (w, oo, oh after a sound that is not rounded): from the plan only, the sound does not show it sharply
  P.forEach((p, i) => { const q = P.slice(0, i).reverse().find(o => o.c !== '_'); if ('wuo'.includes(p.c) && q && !isRound(q.c)) marks.push({ kind: 'round', phones: [p.c], n: 1, plan: [p.t0, p.t1], how: 'plan', t: p.t0, t0: p.t0, t1: p.t1 }) })
  // ---- the mouth opens after silence: first rise of the band that an open mouth lets through (not for hisses, where the mouth is nearly shut)
  for (const [q0, q1] of startsAt) {
    const f = P.find(p => p.c !== '_' && p.t1 > q1 - 0.02); if (!f || FRIC.includes(f.c) || isLips(f.c)) continue
    let k = Math.round(q1 / HOP), pk = -200; for (let i = k; i < Math.min(high.length, k + 50); i++) pk = Math.max(pk, high[i])
    while (k < high.length - 1 && high[k] < pk - 14) k++
    marks.push({ kind: 'start', phones: [f.c], n: 1, plan: [f.t0, f.t1], how: 'found', t: k * HOP, t0: q0, t1: q1 })
  }
  marks.push({ kind: 'end', phones: ['.'], n: 1, plan: [end, end], how: 'found', t: end, t0: end, t1: end })
  marks.sort((a, b) => a.t - b.t)
  const band = rms(pass(pass(x, rate, 2500, false), rate, 250, true), rate, 0.04), env = Float32Array.from({ length: Math.ceil(dur * 100) }, (_, i) => band[Math.min(band.length - 1, i * 2)])
  const r = { id, text: meta.text, rate, pcm, dur, phones: P, marks, onset, end, pauses, env, vowels: P.filter(p => isVowel(p.c)).length, open: P.filter(p => isOpen(p.c) && p.t1 - p.t0 >= 0.05) }
  cache.set(key, r); return r
}

/** How far to trust it: landmark times under other detector settings and against the model's (shifted) plan, in ms. */
export function truthSpread(ids) {
  const base = ids.map(i => truth(i)), out = {}
  const add = (k, name, v) => ((out[k] ??= {})[name] ??= []).push(v)
  const alt = [{ share: 0.35 }, { share: 0.65 }, { win: 0.02 }, { split: 700 }, { split: 1600 }].map(o => ids.map(i => truth(i, o)))
  base.forEach((b, n) => b.marks.forEach(m => {
    add(m.kind, 'n', 1); add(m.kind, 'found', m.how === 'found' ? 1 : 0)
    const p = m.edge === 'open' ? m.plan[1] : m.edge === 'shut' ? m.plan[0] : m.kind === 'start' || m.kind === 'round' ? m.plan[0] : (m.plan[0] + m.plan[1]) / 2
    add(m.kind, 'plan', (m.t - p) * 1000)
    for (const a of alt) { const q = a[n].marks.find(x => x.kind === m.kind && x.plan[0] === m.plan[0]); if (q && q.edge === m.edge) add(m.kind, 'set', Math.abs(q.t - m.t) * 1000) }
  }))
  const med = a => [...a].sort((x, y) => x - y)[a.length >> 1], q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]
  return Object.fromEntries(Object.entries(out).map(([k, o]) => [k, { n: o.n.length, foundInSound: o.found.reduce((a, b) => a + b, 0), planBias: Math.round(med(o.plan)), planAbsMedian: Math.round(med(o.plan.map(Math.abs))), settingsMedian: +med(o.set || [0]).toFixed(1), settingsP95: +q(o.set || [0], 0.95).toFixed(1) }]))
}
