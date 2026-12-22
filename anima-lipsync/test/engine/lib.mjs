// Shared by the engine tests and the error table: fixture loading and sound landmarks that do not use the engine's own code.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

export const ROOT = new URL('../../', import.meta.url)
const WAVS = process.env.LIPSYNC_FIXTURES || fileURLToPath(new URL('../../fixtures', import.meta.url))

export function ids(dir = WAVS) {
  return Object.keys(JSON.parse(fs.readFileSync(`${dir}/corpus.json`, 'utf8'))).filter(id => fs.existsSync(`${dir}/${id}.wav`))
}
/** One fixture: { id, text, ipa, tokens, x: Float32Array, buffer: AudioBuffer-like }. */
export function load(id, dir = WAVS) {
  const j = JSON.parse(fs.readFileSync(`${dir}/${id}.json`, 'utf8')), b = fs.readFileSync(`${dir}/${id}.wav`)
  let p = 12
  while (b.toString('latin1', p, p + 4) !== 'data') p += 8 + b.readUInt32LE(p + 4)
  p += 8
  const x = new Float32Array((b.length - p) >> 1)
  for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(p + 2 * i) / 32768
  return { ...j, x, buffer: bufferOf(x, j.rate) }
}
export const bufferOf = (x, sr) => ({ length: x.length, numberOfChannels: 1, sampleRate: sr, duration: x.length / sr, getChannelData: () => x })

// ---------- landmarks: spectral energy steps at 2.5 ms resolution (10 ms Hann window, direct DFT at 24 kHz) ----------
const FPS = 400, N = 256
const COS = Float64Array.from({ length: N }, (_, i) => Math.cos(2 * Math.PI * i / N)), SIN = Float64Array.from({ length: N }, (_, i) => Math.sin(2 * Math.PI * i / N))
export function bands(x, sr = 24000) {
  const hop = sr / FPS, win = 4 * hop, n = Math.floor(x.length / hop), out = { n, mid: new Float32Array(n), high: new Float32Array(n), all: new Float32Array(n) }
  for (let f = 0; f < n; f++) {
    const o = f * hop - win / 2
    let mid = 0, high = 0, all = 0
    for (let k = 1; k < N / 2; k++) {
      let re = 0, im = 0
      for (let i = 0; i < win; i++) { const v = (x[o + i] || 0) * (0.5 - 0.5 * COS[Math.round(i * N / win) % N]); re += v * COS[k * i % N]; im += v * SIN[k * i % N] }
      const hz = k * sr / N, e = re * re + im * im
      all += e
      if (hz >= 600 && hz < 3500) mid += e; else if (hz >= 3500) high += e
    }
    out.mid[f] = Math.max(-25, 10 * Math.log10(mid + 1e-5)); out.high[f] = Math.max(-25, 10 * Math.log10(high + 1e-5)); out.all[f] = 10 * Math.log10(all + 1e-5)
  }
  return out
}
const VOWELS = 'əɐʌæɑaɛeɪᵻiɔoʊuɜɚ', OPEN = VOWELS + 'lɹjw', MARKS = ' ˈˌː'
/**
 * Places in the sound where the lips (or a sibilant) audibly close or open, next to vowels:
 * [{ cls: 'pbm'|'fv'|'sib', kind: 'close'|'open', t, char, token }]; and the ends of speech around real pauses (cls 'pause').
 */
export function landmarks(fx) {
  const B = bands(fx.x, fx.rate), T = fx.tokens, out = []
  const step = (t, e) => { const f = Math.round(t * FPS); let up = 0, dn = 0; for (let i = 1; i <= 4; i++) { up += e[f + i] ?? -25; dn += e[f - i] ?? -25 } return (up - dn) / 4 }
  T.forEach(([c, a, b], i) => {
    const cls = 'pbm'.includes(c) ? 'pbm' : 'fv'.includes(c) ? 'fv' : 'sʃz'.includes(c) ? 'sib' : null
    if (!cls) return
    let p = i - 1, q = i + 1
    while (p >= 0 && MARKS.includes(T[p][0])) p--
    while (q < T.length && MARKS.includes(T[q][0])) q++
    const e = cls === 'sib' ? B.high : B.mid, sg = cls === 'sib' ? -1 : 1
    const before = p >= 0 && VOWELS.includes(T[p][0]), after = q < T.length && OPEN.includes(T[q][0])
    const falls = [], rises = []
    for (let t = a - 0.13; t <= b + 0.03; t += 1 / FPS) { const s = sg * step(t, e); if (s <= -8) falls.push([t, -s]); if (s >= 8) rises.push([t, s]) }
    // between two vowels both edges must be there, 25-160 ms apart, as one dip (or one hiss); otherwise the sound is not judged
    if (before && after) {
      let best = null
      for (const [t0, s0] of falls) for (const [t1, s1] of rises) if (t1 - t0 >= 0.025 && t1 - t0 <= 0.16 && (!best || s0 + s1 > best[2])) best = [t0, t1, s0 + s1]
      if (!best) return
      out.push({ cls, kind: 'close', t: best[0], char: c, token: i }, { cls, kind: 'open', t: best[1], char: c, token: i })
    } else if (after && T[i - 1]?.[0] !== undefined && p < 0) {
      const r = rises.sort((m, n) => n[1] - m[1])[0]
      if (r) out.push({ cls, kind: 'open', t: r[0], char: c, token: i })
    }
  })
  // real pauses: 120 ms or more at 40 dB under the loud parts, and both ends of the clip
  const ref = Float32Array.from(B.all).sort()[Math.floor(B.n * 0.95)] - 40
  for (let f = 0; f < B.n;) {
    if (B.all[f] >= ref) { f++; continue }
    let e = f
    while (e < B.n && B.all[e] < ref) e++
    if (e - f >= 48 || (e === B.n && f > 0)) {
      if (f > 0) out.push({ cls: 'pause', kind: 'end', t: f / FPS })
      if (e < B.n && f > 0) out.push({ cls: 'pause', kind: 'start', t: e / FPS, before: T.find(([c, , b]) => !MARKS.includes(c) && !/[,.;:!?]/.test(c) && b - 0.02 > e / FPS)?.[0] })
    }
    f = e
  }
  return out
}
export const quantile = (a, p) => { const s = Float64Array.from(a).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN }
