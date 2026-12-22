// Fixture loading for the shape tests: wav -> 10 ms frame RMS, Kokoro tokens -> timed units.
// Token rules (simple on purpose, the engine has its own): stress and length marks belong to the vowel they mark;
// spaces and punctuation are silence where the sound is quiet for 40 ms or more, otherwise they go to their neighbours.
// Seen in the envelopes: Kokoro's token times run late. The burst of a p or b comes before its token starts (median 23 ms
// over 54 of them) and the first sound of a line about 40 ms before its token. So everything is moved by LATE, a rough
// value, and p / b are then snapped to the dip and the burst that are really in the sound.
// A p / b / m segment is therefore [lips shut, lips released]; the breath after a p counts as the next sound.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(HERE, '../..')
export const JSONS = join(ROOT, 'fixtures')
export const WAVS = process.env.LIPSYNC_WAVS || JSONS
/** An engine file of this package ('lib'), or of another copy of it (a path to its lipsync folder). */
export const lib = (which, file) => import(pathToFileURL(join(which === 'lib' ? join(ROOT, 'lib/lipsync') : resolve(which), file)).href)
const { IPA_UNIT, UNIT_INDEX, UNIT_KIND } = await lib('lib', 'phones.js')
const isVowel = u => UNIT_KIND[UNIT_INDEX[u]] === 'v'
const LATE = 0.045
export const QUIET = 0.006                    // RMS below this is not heard as speech (about 26 dB under a stressed vowel)

export const ids = () => readdirSync(JSONS).filter(f => f.endsWith('.json') && f !== 'corpus.json').map(f => f.slice(0, -5)).sort()

export function readWav(path) {
  const b = readFileSync(path)
  let o = 12, rate = 24000
  while (o < b.length) {
    const id = b.toString('latin1', o, o + 4), n = b.readUInt32LE(o + 4)
    if (id === 'fmt ') rate = b.readUInt32LE(o + 12)
    if (id === 'data') {
      const N = Math.min(n, b.length - o - 8) >> 1, pcm = new Float32Array(N)
      for (let i = 0; i < N; i++) pcm[i] = b.readInt16LE(o + 8 + 2 * i) / 32768
      return { rate, pcm }
    }
    o += 8 + n + (n & 1)
  }
  throw new Error('no data chunk in ' + path)
}

/** RMS of a 25 ms window centred at f * 10 ms: the same frames the engine hands to buildTrack. */
export function frameRms(pcm, rate, hop = 0.01, win = 0.025) {
  const n = Math.max(1, Math.round(pcm.length / rate / hop)), h = Math.round(win * rate / 2), out = new Float32Array(n)
  for (let f = 0; f < n; f++) {
    const c = Math.round(f * hop * rate)
    let e = 0
    for (let i = Math.max(0, c - h); i < Math.min(pcm.length, c + h); i++) e += pcm[i] * pcm[i]
    out[f] = Math.sqrt(e / (2 * h))
  }
  return out
}

export function toSegs(tokens, rms) {
  const quiet = (a, b) => {
    let m = 0
    for (let f = Math.max(0, Math.ceil(a * 100)); f <= Math.min(rms.length - 1, Math.floor(b * 100)); f++) m = Math.max(m, rms[f])
    return m < QUIET
  }
  const out = []
  let stress = false, from = null
  const gap = (a, b) => {                       // a space: silence if quiet, else halves to the neighbours
    if (b - a >= 0.04 && quiet(a, b)) return
    const l = out.at(-1)
    if (l && l.t1 >= a - 1e-6) { l.t1 = (a + b) / 2; from = (a + b) / 2 } else from = a
  }
  for (const [c, a, b0] of tokens) {
    const b = Math.max(a, b0)
    if (c === 'ˈ' || c === 'ˌ') { stress = c === 'ˈ'; from = from ?? a; continue }
    if (c === 'ː' || c === 'ʲ' || c === '̃') { if (out.length) out.at(-1).t1 = b; continue }
    const u = IPA_UNIT[c]
    if (!u) { gap(a, b); stress = false; continue }
    const list = u.split('+'), t0 = from ?? a, d = (b - t0) / list.length
    from = null
    if (d <= 0) continue
    list.forEach((unit, i) => out.push({ unit, t0: t0 + d * i, t1: t0 + d * (i + 1), stress: stress && isVowel(unit), ipa: c }))
    if (isVowel(list.at(-1)) && !(c === 'a' || c === 'e' || c === 'o' || c === 'ɔ')) stress = false
  }
  return out
}

/** Snap p / b to the closure and burst in the sound; end the last sound where it stops being heard. */
export function refine(segs, pcm, rate, rms) {
  const H = 0.005, e = frameRms(pcm, rate, H, 0.008), db = i => 20 * Math.log10((e[i] || 0) + 1e-5)
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i], next = segs[i + 1], prev = segs[i - 1]
    if (s.unit !== 'p' && s.unit !== 'b') continue
    let burst = -1, best = 9                                          // the biggest jump over 10 ms near the token start
    for (let k = Math.max(2, Math.round((s.t0 - 0.03) / H)); k <= (Math.min(s.t0 + 0.13, s.t1 + 0.05)) / H; k++) {
      const j = db(k) - db(k - 2)
      if (j > best && db(k - 2) < -30) { best = j; burst = k - 1 }
    }
    if (burst < 0) continue
    let a = burst - 2, top = -99
    for (let k = burst - 24; k < burst - 2; k++) if (k >= 0) top = Math.max(top, db(k))
    while (a > burst - 24 && a > 0 && db(a - 1) < top - 12) a--        // back to where the sound before it fell away
    const t1 = burst * H, t0 = Math.min(t1 - 0.03, Math.max(a * H, t1 - 0.1))
    if (next && t1 >= next.t1 - 0.02) continue
    if (prev && t0 <= prev.t0 + 0.015) continue
    if (next && next.t0 - s.t1 < 0.03) next.t0 = t1
    if (prev && s.t0 - prev.t1 < 0.03) prev.t1 = t0
    else if (prev && prev.t1 > t0) prev.t1 = t0
    s.t0 = t0; s.t1 = t1
  }
  let last = rms.length - 1
  while (last > 0 && rms[last] < QUIET) last--
  const l = segs.at(-1)
  if (l) l.t1 = Math.max(l.t0 + 0.03, Math.min(l.t1, last / 100))
  return segs.filter(s => s.t1 - s.t0 > 0.002)
}

export function load(id) {
  const j = JSON.parse(readFileSync(join(JSONS, id + '.json'), 'utf8'))
  const { rate, pcm } = readWav(join(WAVS, id + '.wav'))
  const rms = frameRms(pcm, rate)
  const tokens = j.tokens.map(([c, a, b]) => [c, Math.max(0, a - LATE), Math.max(0, b - LATE)])
  return { id, text: j.text, duration: pcm.length / rate, rate, pcm, rms, segs: refine(toSegs(tokens, rms), pcm, rate, rms) }
}
