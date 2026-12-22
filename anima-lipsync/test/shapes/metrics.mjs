// Measures of a viseme track against its phones and its sound. Nothing here knows how track.js works inside.
//   node test/shapes/metrics.mjs                   this version, all fixtures, one summary table
//   node test/shapes/metrics.mjs <lipsync folder>  another copy of the engine
//   node test/shapes/metrics.mjs <folder> lib     side by side
//   ... --each (a line per fixture)  --bad (closures and shapes that miss)  --json
import { pathToFileURL } from 'node:url'
import { ids, load, lib, QUIET } from './fixtures.mjs'

export const VIS = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U']
// how far each viseme opens the mouth on a face, 0..1 (a fixed ruler, close to what ui/mouth.js draws)
const OPEN = { sil: 0, PP: 0, FF: 0.12, TH: 0.22, DD: 0.3, kk: 0.35, CH: 0.3, SS: 0.25, nn: 0.3, RR: 0.35, aa: 1, E: 0.65, I: 0.45, O: 0.8, U: 0.42 }
const ROUND = { U: 1, O: 0.8, CH: 0.6, RR: 0.6 }
const VOWEL = new Set('ax ah ae aa a eh e ih iy ao o uh uw er'.split(' '))
const VISOF = { ax: 'aa', ah: 'aa', ae: 'aa', aa: 'aa', a: 'aa', eh: 'E', e: 'E', ih: 'I', iy: 'I', ao: 'O', o: 'O', uh: 'U', uw: 'U', er: 'RR', w: 'U' }
const LIPS = new Set(['p', 'b', 'm']), TEETH = new Set(['f', 'v'])
const TONGUE = new Set('t d n l s z k g ng th dh y h'.split(' '))
const R = 200, DT = 1 / R

const pct = (a, p) => { a = a.filter(x => !Number.isNaN(x)); if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))] }
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) }
const corr = (x, y) => { const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0; x.forEach((v, i) => { a += (v - mx) * (y[i] - my); b += (v - mx) ** 2; c += (y[i] - my) ** 2 }); return a / Math.sqrt(b * c + 1e-12) }
const db = x => 20 * Math.log10(x + 1e-5)

/** Peaks of a curve with at least `prom` prominence: [{ i, prom, width (s at half prominence) }]. */
export function peaks(y, prom) {
  const out = []
  for (let i = 1; i < y.length - 1; i++) {
    if (!(y[i] > y[i - 1] && y[i] >= y[i + 1])) continue
    let l = i, r = i, lo = y[i], hi = y[i]
    while (l > 0 && y[l - 1] <= y[i]) lo = Math.min(lo, y[--l])
    while (r < y.length - 1 && y[r + 1] <= y[i]) hi = Math.min(hi, y[++r])
    const p = y[i] - Math.max(lo, hi)
    if (p < prom) continue
    const half = y[i] - p / 2
    let a = i, b = i
    while (a > 0 && y[a] > half) a--
    while (b < y.length - 1 && y[b] > half) b++
    out.push({ i, prom: p, width: (b - a) * DT })
  }
  return out
}

export function curves(track, duration) {
  const n = Math.floor(duration * R) + 1, c = {}
  for (const v of VIS) c[v] = new Float32Array(n)
  c.open = new Float32Array(n); c.round = new Float32Array(n)
  let sumErr = 0
  for (let k = 0; k < n; k++) {
    const w = track.sample(k * DT, {})
    let s = 0
    for (const v of VIS) { const x = w[v]; c[v][k] = x; s += x; c.open[k] += OPEN[v] * x; c.round[k] += (ROUND[v] || 0) * x }
    sumErr = Math.max(sumErr, Math.abs(s - 1), ...VIS.map(v => -w[v]))
  }
  return { c, n, sumErr }
}

/** fx: { segs, rms, duration }. Returns raw lists, so fixtures can be pooled. */
export function measure(track, fx) {
  const { segs, rms, duration } = fx, { c, n, sumErr } = curves(track, duration)
  const at = t => Math.max(0, Math.min(n - 1, Math.round(t * R)))
  const span = (y, a, b) => { let m = -1, i = a; for (let k = a; k <= b; k++) if (y[k] > m) { m = y[k]; i = k } return [m, i] }
  const m = { sumErr, lips: [], teeth: [], round: [], vowels: [], pause: [], hush: [], micro: [], endRest: [], vel: [], jerk: [], chanVel: [], spikes: [], flaps: [], cycles: 0, talk: 0, schwa: [], still: [], full: [], bleed: [] }
  let last = rms.length - 1
  while (last > 0 && rms[last] < QUIET) last--
  const lastHeard = last / 100
  segs.forEach((s, i) => {
    const a = at(s.t0), b = at(s.t1), nx = segs[i + 1], pv = segs[i - 1]
    if (LIPS.has(s.unit)) {
      const [pk, pi] = span(c.PP, a, b)
      let l = pi, r = pi
      while (l > 0 && c.PP[l - 1] >= 0.9) l--
      while (r < n - 1 && c.PP[r + 1] >= 0.9) r++
      let q = l; while (q > 0 && c.PP[q - 1] >= 0.1) q--
      const tied = o => o && LIPS.has(o.unit), joinL = tied(pv) && s.t0 - pv.t1 < 0.02, joinR = tied(nx) && nx.t0 - s.t1 < 0.02   // mp, bm: one long closure
      const vowelNext = nx && VOWEL.has(nx.unit) && Math.abs(nx.t0 - s.t1) < 0.01
      let delay = null
      if (vowelNext) {                                       // from release to half of the opening that vowel gets
        const e = at(nx.t1 + 0.03), [vm] = span(c.open, b, e)
        let k = b; while (k < e && c.open[k] < vm / 2) k++
        delay = (k - b) * DT
      }
      m.lips.push({ unit: s.unit, t: s.t0, d: s.t1 - s.t0, pk, reach: pk >= 0.9 && !joinL ? l * DT - s.t0 : NaN, hold: pk >= 0.9 ? (r - l + 1) * DT : 0, off: pk >= 0.9 && !joinR ? r * DT - s.t1 : NaN, lead: joinL ? NaN : s.t0 - q * DT, delay, start: a === 0 || !pv, leak: span(c.open, a, Math.max(a, b - 1))[0] })
    }
    if (TEETH.has(s.unit) && s.t0 < lastHeard) { const [pk, pi] = span(c.FF, a, b); m.teeth.push({ unit: s.unit, t: s.t0, pk, off: Math.max(s.t0 - pi * DT, 0) }) }
    if ((VISOF[s.unit] === 'U' || VISOF[s.unit] === 'O') && pv && TONGUE.has(pv.unit) && Math.abs(pv.t1 - s.t0) < 0.01) {
      const [pk] = span(c.round, a, b)
      let k = a; while (k > 0 && c.round[k] > 0.3 * pk) k--
      let run = 0; for (let j = i - 1; j >= 0 && (TONGUE.has(segs[j].unit)) && Math.abs(segs[j].t1 - segs[j + 1].t0) < 0.01; j--) run += segs[j].t1 - segs[j].t0
      m.round.push({ unit: s.unit, t: s.t0, lead: s.t0 - k * DT, room: run, pk })
    }
    if (VOWEL.has(s.unit)) {
      let e = 0; for (let f = Math.max(0, Math.round(s.t0 * 100)); f <= Math.min(rms.length - 1, Math.round(s.t1 * 100)); f++) e = Math.max(e, rms[f])
      const v = VISOF[s.unit], [pk, at0] = span(c[v], a, b), d = s.t1 - s.t0
      if (v !== 'RR') m.vowels.push({ unit: s.unit, t: s.t0, d, db: db(e), pk, open: span(c.open, a, b)[0], stress: s.stress })
      if (d >= 0.06 && (pv && LIPS.has(pv.unit) || nx && LIPS.has(nx.unit))) m.still.push(c.PP[at0])   // lips still shut at this vowel's widest moment
      if (s.unit === 'ax') m.schwa.push(span(c.open, a, b)[0])
      if (s.stress && v === 'aa') m.full.push(span(c.open, a, b)[0])
    }
    if (nx && nx.t0 - s.t1 > 0.04) {                          // a gap inside the line
      const g = nx.t0 - s.t1, x = at(s.t1), y = at(nx.t0)
      let lo = 9; for (let k = x; k <= y; k++) lo = Math.min(lo, c.open[k])
      if (g >= 0.15) m.pause.push({ g, lo, t: s.t1 }); else m.micro.push({ g, lo, t: s.t1 })
    }
  })
  for (let f = 1, a = -1; f < last; f++) {                    // silences in the sound, whatever the phone times say
    if (rms[f] < QUIET) { if (a < 0) a = f; continue }
    if (a > 0 && f - a >= 15) { let lo = 9; for (let k = 2 * a; k < 2 * f; k++) lo = Math.min(lo, c.open[k]); m.hush.push(lo) }
    a = -1
  }
  let k = n - 1; while (k > 0 && c.open[k] < 0.05) k--
  m.endRest.push((k + 1) * DT - last / 100)
  const y = c.open
  for (let k = 1; k < n; k++) m.vel.push(Math.abs(y[k] - y[k - 1]) * R)
  for (let k = 3; k < n; k++) m.jerk.push(Math.abs(y[k] - 3 * y[k - 1] + 3 * y[k - 2] - y[k - 3]) * R ** 3)
  for (const v of VIS) for (let k = 1; k < n; k++) m.chanVel.push(Math.abs(c[v][k] - c[v][k - 1]) * R)
  for (const v of VIS) for (const p of peaks(c[v], 0.15)) if (p.width < 0.03) m.spikes.push({ v, t: p.i * DT, w: p.width })
  const lip = t => segs.some(s => (LIPS.has(s.unit) || TEETH.has(s.unit)) && t > s.t0 - 0.05 && t < s.t1 + 0.05)
  const ps = peaks(y, 0.12), inv = peaks(y.map(x => 1 - x), 0.12)
  for (const p of ps) if (p.width < 0.06) m.flaps.push({ t: p.i * DT, w: p.width, up: 1, lip: lip(p.i * DT) })
  for (const p of inv) if (p.width < 0.06 && !lip(p.i * DT)) m.flaps.push({ t: p.i * DT, w: p.width, up: 0, lip: false })
  m.cycles = ps.length
  m.talk = segs.length ? segs.reduce((x, s) => x + s.t1 - s.t0, 0) : 0
  return m
}

/** One number per measure from pooled fixtures. */
export function summary(ms) {
  const all = k => ms.flatMap(m => m[k]), L = all('lips'), hit = L.filter(x => x.pk >= 0.9)
  const V = all('vowels'), rnd = all('round')
  return {
    'p b m: count': L.length,
    'p b m: peak >= 0.9 (%)': 100 * hit.length / L.length,
    'p b m: held 50 ms+ (3 frames, %)': 100 * L.filter(x => x.hold >= 0.05).length / L.length,
    'p b m: worst peak': Math.min(...L.map(x => x.pk)),
    'p b m: shut vs closure start, median (ms, - early)': 1000 * pct(hit.map(x => x.reach), 0.5),
    'p b m: shut vs closure start, p90 (ms)': 1000 * pct(hit.map(x => x.reach), 0.9),
    'p b m: opens vs release, median (ms)': 1000 * pct(hit.map(x => x.off), 0.5),
    'p b m: opens vs release, p90 (ms)': 1000 * pct(hit.map(x => x.off), 0.9),
    'p b m: lips start moving before closure, median (ms)': 1000 * pct(L.filter(x => !x.start).map(x => x.lead), 0.5),
    'p b m: release to half-open vowel, median (ms)': 1000 * pct(L.filter(x => x.delay != null).map(x => x.delay), 0.5),
    'p b m: opening left inside closure, p90': pct(L.map(x => x.leak), 0.9),
    'f v: peak, median': pct(all('teeth').map(x => x.pk), 0.5),
    'f v: worst peak': Math.min(...all('teeth').map(x => x.pk)),
    'rounding lead through tongue sounds, median (ms)': 1000 * pct(rnd.map(x => x.lead), 0.5),
    'rounding: share of sounds rounding 80 ms+ ahead (%)': 100 * rnd.filter(x => x.lead >= Math.min(0.08, x.room + 0.02)).length / rnd.length,
    'open-close cycles per second of speech': ms.reduce((a, m) => a + m.cycles, 0) / ms.reduce((a, m) => a + m.talk, 0),
    'opening speed p95 (1/s)': pct(all('vel'), 0.95),
    'opening speed max (1/s)': Math.max(...all('vel')),
    'any viseme speed max (1/s)': all('chanVel').reduce((a, b) => Math.max(a, b), 0),
    'jerk p95 (1/s^3, thousands)': pct(all('jerk'), 0.95) / 1000,
    'spikes (< 30 ms)': all('spikes').length,
    'flaps (< 60 ms, not a lip closure)': all('flaps').filter(x => !x.lip).length,
    'opening left in pauses > 150 ms, worst': Math.max(...all('pause').map(x => x.lo)),
    'opening left where the sound is silent 150 ms+, worst': Math.max(...all('hush')),
    'opening left in 40-150 ms gaps, mean': mean(all('micro').map(x => x.lo)),
    'rest after last sound, median (ms)': 1000 * pct(all('endRest'), 0.5),
    'rest after last sound, worst (ms)': 1000 * Math.max(...all('endRest')),
    'vowel opening vs loudness, r': corr(V.map(x => x.db), V.map(x => x.pk)),
    'vowels of 80 ms+: opening vs loudness, r': (v => corr(v.map(x => x.db), v.map(x => x.pk)))(V.filter(x => x.d >= 0.08)),
    'vowel opening, loudest / quietest fifth': (() => { const s = [...V].sort((a, b) => a.db - b.db), q = Math.floor(s.length / 5); return mean(s.slice(-q).map(x => x.pk)) / mean(s.slice(0, q).map(x => x.pk)) })(),
    'vowels of 60 ms+ next to p b m: lips still shut at their widest, p90': pct(all('still'), 0.9),
    'vowel own weight, median': pct(V.map(x => x.pk), 0.5),
    'schwa opening / stressed a': mean(all('schwa')) / mean(all('full')),
    'weights off 1 or negative, worst': Math.max(...ms.map(m => m.sumErr))
  }
}

/** Steadiness: the same words as one piece and cut into short pieces must open the same. */
export function pumping(build, fx, cut = 0.7) {
  const diffs = [], whole = curves(build(fx.segs, fx.duration, { rms: fx.rms }), fx.duration).c.open
  for (let i = 0; i < fx.segs.length;) {
    let j = i; while (j < fx.segs.length - 1 && fx.segs[j].t1 - fx.segs[i].t0 < cut) j++
    const f0 = Math.floor(fx.segs[i].t0 * 100), f1 = Math.min(fx.rms.length, Math.ceil(fx.segs[j].t1 * 100) + 1), off = f0 / 100
    const part = fx.segs.slice(i, j + 1).map(s => ({ ...s, t0: s.t0 - off, t1: s.t1 - off }))
    const o = curves(build(part, (f1 - f0) / 100, { rms: fx.rms.slice(f0, f1) }), (f1 - f0) / 100).c.open
    for (const s of part) if (VOWEL.has(s.unit) && s.t0 > 0.05 && s.t1 < part.at(-1).t1 - 0.05) {
      const top = (y, a, b) => { let m = 0; for (let k = Math.round(a * R); k <= Math.round(b * R) && k < y.length; k++) m = Math.max(m, y[k]); return m }
      diffs.push(Math.abs(top(o, s.t0, s.t1) - top(whole, s.t0 + off, s.t1 + off)))
    }
    i = j + 1
  }
  return diffs
}

/** The same fixture spoken `k` times faster (times and loudness frames squeezed together). */
export function faster(fx, k) {
  const n = Math.max(1, Math.round(fx.rms.length / k)), rms = new Float32Array(n)
  for (let f = 0; f < n; f++) rms[f] = fx.rms[Math.min(fx.rms.length - 1, Math.round(f * k))]
  return { ...fx, id: fx.id + '*' + k, duration: fx.duration / k, rms, segs: fx.segs.map(s => ({ ...s, t0: s.t0 / k, t1: s.t1 / k })) }
}

export async function run(which, list = ids().map(load)) {
  const { buildTrack } = await lib(which, 'track.js')
  const one = fx => measure(buildTrack(fx.segs, fx.duration, { rms: fx.rms }), fx)
  const normal = list.map(one), fast = list.map(fx => faster(fx, 1.4)).map(one)
  const s = summary(normal), f = summary(fast)
  s['same words, short pieces vs whole: opening differs (p90)'] = pct(list.flatMap(fx => pumping(buildTrack, fx)), 0.9)
  const slot = list.map(fx => { const segs = fx.segs.map(s => ({ ...s })); segs.at(-1).t1 = fx.duration; return measure(buildTrack(segs, fx.duration, { rms: fx.rms }), fx).endRest[0] })
  s['last sound given its whole time slot: rest after it, worst (ms)'] = 1000 * Math.max(...slot)   // Kokoro's last token runs on into silence
  for (const k of ['p b m: peak >= 0.9 (%)', 'p b m: held 50 ms+ (3 frames, %)', 'f v: worst peak', 'open-close cycles per second of speech', 'flaps (< 60 ms, not a lip closure)', 'opening speed max (1/s)']) s['1.4x speed: ' + k] = f[k]
  return { s, normal, fast, list }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), flags = args.filter(a => a.startsWith('--')), which = args.filter(a => !a.startsWith('--'))
  const list = ids().map(load), res = []
  for (const w of which.length ? which : ['lib']) res.push([w, await run(w, list)])
  if (flags.includes('--json')) console.log(JSON.stringify(Object.fromEntries(res.map(([w, r]) => [w, r.s])), null, 1))
  else {
    const f = x => (Number.isInteger(x) ? String(x) : Math.abs(x) < 10 ? x.toFixed(2) : x.toFixed(0)).padStart(9)
    console.log(''.padEnd(66) + res.map(r => r[0].padStart(9)).join(' '))
    for (const k in res[0][1].s) console.log(k.padEnd(66) + res.map(r => f(r[1].s[k])).join(' '))
  }
  const [, r] = res.at(-1)
  if (flags.includes('--each')) r.list.forEach((fx, i) => { const s = summary([r.normal[i]]); console.log(fx.id.padEnd(8), Object.entries(s).filter(([k]) => /peak >=|held|cycles|flaps|spikes|after last sound, worst/.test(k)).map(([k, v]) => k.slice(0, 22) + ' ' + (+v).toFixed(1)).join(' | ')) })
  if (flags.includes('--bad')) r.list.forEach((fx, i) => {
    const m = r.normal[i]
    for (const x of m.lips) if (x.hold < 0.05 || x.reach > 0.005 || x.off > 0.02) console.log(fx.id, x.unit, x.t.toFixed(2), 'len', (1000 * x.d).toFixed(0), 'peak', x.pk.toFixed(2), 'reach', (1000 * x.reach).toFixed(0), 'hold', (1000 * x.hold).toFixed(0), 'off', (1000 * x.off).toFixed(0))
    for (const x of m.teeth) if (x.pk < 0.8) console.log(fx.id, x.unit, x.t.toFixed(2), 'peak', x.pk.toFixed(2))
    for (const x of m.spikes) console.log(fx.id, 'spike', x.v, x.t.toFixed(2), (1000 * x.w).toFixed(0) + ' ms')
    for (const x of m.flaps) if (!x.lip) console.log(fx.id, 'flap', x.up ? 'open' : 'close', x.t.toFixed(2), (1000 * x.w).toFixed(0) + ' ms')
    for (const x of m.pause) if (x.lo > 0.03) console.log(fx.id, 'pause not at rest', x.t.toFixed(2), x.lo.toFixed(2))
    if (m.endRest[0] > 0.1) console.log(fx.id, 'end', (1000 * m.endRest[0]).toFixed(0))
  })
}
