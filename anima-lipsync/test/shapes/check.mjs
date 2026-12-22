// Pass/fail check of lib/lipsync/track.js: node test/shapes/check.mjs   (exit code 1 on a miss)
import { ids, load, lib } from './fixtures.mjs'
import { run, curves } from './metrics.mjs'

const { buildTrack } = await lib('lib', 'track.js')
let bad = 0
const ok = (name, pass, value = '') => { if (!pass) bad++; console.log((pass ? 'ok   ' : 'MISS ') + name + (value === '' ? '' : ': ' + (typeof value === 'number' ? +value.toFixed(2) : value))) }

const { s } = await run('lib')
const max = (k, x) => ok(`${k} <= ${x}`, s[k] <= x, s[k]), min = (k, x) => ok(`${k} >= ${x}`, s[k] >= x, s[k])
min('p b m: peak >= 0.9 (%)', 100); min('p b m: held 50 ms+ (3 frames, %)', 95); min('1.4x speed: p b m: held 50 ms+ (3 frames, %)', 95)
max('p b m: shut vs closure start, p90 (ms)', 5); max('p b m: opens vs release, p90 (ms)', 20); max('p b m: release to half-open vowel, median (ms)', 40)
max('vowels of 60 ms+ next to p b m: lips still shut at their widest, p90', 0.15); min('f v: worst peak', 0.85)
min('rounding: share of sounds rounding 80 ms+ ahead (%)', 80); max('spikes (< 30 ms)', 0); max('opening speed max (1/s)', 30)
max('open-close cycles per second of speech', 4); max('opening left in pauses > 150 ms, worst', 0.05)
max('rest after last sound, worst (ms)', 100); max('last sound given its whole time slot: rest after it, worst (ms)', 100)
max('same words, short pieces vs whole: opening differs (p90)', 0.03); max('weights off 1 or negative, worst', 1e-4)

// edge cases: every track is finite, sums to 1 and is at rest outside
const u = (unit, t0, t1, stress) => ({ unit, t0, t1, stress })
const cases = {
  'no phones': [[], 0.5], 'no phones, no time': [[], 0], 'one vowel': [[u('aa', 0, 0.1, true)], 0.1], 'one closure': [[u('m', 0, 0.02)], 0.02],
  'closure at the very start': [[u('b', 0, 0.05), u('iy', 0.05, 0.2)], 0.3], 'closures across words': [[u('ae', 0.1, 0.2), u('p', 0.2, 0.26), u('b', 0.26, 0.31), u('aa', 0.31, 0.45)], 0.6],
  'm then f': [[u('ae', 0.1, 0.2), u('m', 0.2, 0.26), u('f', 0.26, 0.33), u('ao', 0.33, 0.45)], 0.6], 'phones past the end': [[u('aa', 0.1, 0.9), u('p', 0.9, 1.2)], 1],
  'empty and tiny segments': [[u('aa', 0.1, 0.1), u('p', 0.1, 0.102), u('t', 0.102, 0.104), u('s', 0.104, 0.3)], 0.4], 'last sounds never heard': [[u('aa', 0.1, 0.15), u('t', 0.4, 0.45), u('s', 0.45, 0.6)], 0.7]
}
for (const [name, [segs, dur]] of Object.entries(cases)) for (const rms of [null, new Float32Array(Math.round(dur * 100)).map((_, f) => f < 20 ? 0.1 : 0)]) {
  const tr = buildTrack(segs, dur, rms ? { rms } : {}), { sumErr } = curves(tr, dur)
  ok(`${name}${rms ? ' (with sound)' : ''}`, sumErr < 1e-4 && tr.weights.every(Number.isFinite) && tr.sample(-0.1).sil === 1 && tr.sample(dur + 0.1).sil === 1 && tr.segments.every(x => x.t1 >= x.t0 - 1e-9), sumErr < 1e-4 ? '' : sumErr)
}
const shut = (segs, d, a, b) => { const tr = buildTrack(segs, d); let m = 1; for (let t = a; t <= b; t += 0.005) m = Math.min(m, tr.sample(t).PP); return m }
ok('p then b across words is one closure', shut(cases['closures across words'][0], 0.6, 0.2, 0.31) > 0.95)
ok('closure at the start of a piece is shut from the first frame', shut(cases['closure at the very start'][0], 0.3, 0, 0.045) > 0.95)
// a short quiet word is not blown up, another playback level is allowed for on a long line
const c = load('clear'), top = (fx, k) => Math.max(...curves(buildTrack(fx.segs, fx.duration, { rms: fx.rms.map(x => x * k) }), fx.duration).c.open)
ok('"Clear," at a quarter of its level opens clearly less', top(c, 0.25) < 0.75 * top(c, 1), top(c, 0.25) / top(c, 1))
const l = load('mix2'), t0 = performance.now()
ok('a whole line played at a quarter of the level still opens', top(l, 0.25) > 0.7 * top(l, 1), top(l, 0.25) / top(l, 1))
for (let i = 0; i < 20; i++) buildTrack(l.segs, l.duration, { rms: l.rms })
ok('time per second of speech (ms) < 5', (performance.now() - t0) / 22 / l.duration < 5, (performance.now() - t0) / 22 / l.duration)
// the aligner path (no phones from the voice) still gives a track
const { analyzeBuffer } = await lib('lib', 'analysis.js')
const tr = await analyzeBuffer({ length: l.pcm.length, numberOfChannels: 1, sampleRate: l.rate, duration: l.duration, getChannelData: () => l.pcm }, l.text)
ok('aligner path', tr.mode === 'text' && curves(tr, l.duration).sumErr < 1e-4, tr.mode)
console.log(bad ? `${bad} missed` : 'all passed')
process.exitCode = bad ? 1 : 0
