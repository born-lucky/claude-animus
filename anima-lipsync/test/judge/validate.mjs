// Is the judge right? Feeds it made-up mouth curves whose faults are known. Run: node test/judge/validate.mjs
import { truth, truthSpread, isVowel, isLips, isTeeth } from './lib/truth.mjs'
import { scoreSession, summary, heard } from './lib/score.mjs'
export const IDS = 'short1 short2 bmp1 bmp2 fv1 round1 wide1 mix1 mix2 num1 num2 name1 pause1 long1 quick1 sh1 q1'.split(' ')
const OPEN = 22.1, info = { poses: { neutral: [0.5, 28.8, 0.9], Fcl_MTH_A: [22.1 + 0.5, 37.5, 22.1] } }
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
// A mouth of its own making (straight ramps between sound middles, not the smooth curve the judge expects), then bent as asked.
function session({ shift = 0, scale = 1, lose = 0, hang = 0, stopEarly = 0, spikes = 0, noise = 0.01, still = false } = {}) {
  const s = { app: 'synthetic', info, lines: [], frames: [] }; let clock = 1e6, lost = 0, all = 0
  for (const id of IDS) {
    const t = truth(id), start = clock, at = start + 250, line = { id, group: 'corpus', start, voice: [{ fix: id, a: 0, b: t.pcm.length, at }] }, h = heard(line), key = [[h.start - 60, 0, 29]]
    const size = c => ({ a: 1, æ: 0.95, ɑ: 1, ɐ: 0.6, ʌ: 0.7, ɔ: 0.8, o: 0.65, ɛ: 0.55, e: 0.5 }[c] ?? (isVowel(c) ? 0.35 : isTeeth(c) ? 0.12 : 0.28)), wide = c => 'wuʊoɔ'.includes(c) ? 10 : 'iɪeɛsz'.includes(c) ? 42 : 34
    for (const m of h.marks) if (m.kind === 'closure') { all += m.n; const miss = rnd() < lose; if (miss) lost += m.n; const v = miss ? 0.3 : 0, r = Math.min(15, (m.t1 - m.t0) / 3); key.push([m.t0 - r, m.edge === 'open' ? v : 0.35, 31], [m.t0 + r, v, 30], [m.t1 - r, v, 30], [m.t1 + r, m.edge === 'shut' ? v : 0.35, 31]) }
    for (const m of h.marks) if (m.kind === 'teeth') key.push([m.t0 - 10, 0.35, 34], [m.t0 + 10, 0.12, 34], [m.t1 - 10, 0.12, 34], [m.t1 + 10, 0.35, 34]); else if (m.kind === 'start') key.push([m.t - 25, 0, 29], [m.t + 25, 0.24, 34])
    const taken = t0 => h.marks.some(m => (m.kind === 'closure' || m.kind === 'teeth') && t0 > m.t0 - 20 && t0 < m.t1 + 20 || m.kind === 'start' && t0 > m.t0 && t0 < m.t + 25)
    for (const p of h.phones) { if (isLips(p.c) || isTeeth(p.c) || p.c === '_' && p.t1 >= h.end) continue; const v = h.marks.find(m => m.kind === 'vowel' && m.t0 === p.t0), c = v ? v.t : (p.t0 + p.t1) / 2; if (!taken(c)) key.push([c, p.c === '_' ? (p.t1 - p.t0 > 80 ? 0 : 0.2) : size(p.c), wide(p.c)]) }
    if (hang) for (let q = 0; q * 150 < hang; q++) key.push([h.end + q * 150 + 40, q % 2 ? 0.1 : 0.7, 34]); key.push([h.end + hang, 0, 29])
    key.sort((a, b) => a[0] - b[0])
    const val = (x, j) => { if (x <= key[0][0]) return key[0][j]; for (let i = 1; i < key.length; i++) if (x <= key[i][0]) { const [a, b] = [key[i - 1], key[i]]; return a[j] + (b[j] - a[j]) * (x - a[0]) / Math.max(1e-6, b[0] - a[0]) } return key.at(-1)[j] }
    const stop = h.start + (h.end + hang - h.start) * scale + shift + 700; line.next = stop + 200
    for (let x = start - 620 + rnd() * 16; x < stop + 180; x += 1000 / 60 + (rnd() - 0.5) * 3) {
      const src = h.start + (x - shift - h.start) / scale; let g = still ? 0 : val(src, 1); if (stopEarly && src > h.end - stopEarly) g = 0
      if (spikes && rnd() < spikes && x > h.start && x < h.end) g = g > 0.4 ? 0 : g + 0.5
      s.frames.push([x, Math.max(0, g * OPEN + 0.5 * (g > 0) + (rnd() - 0.5) * 2 * noise * OPEN), still ? 29 : val(src, 2), 0, {}, 'synthetic'])
    }
    s.lines.push(line); clock = stop + 900
  }
  s.lost = 100 * lost / all; return s
}
export const run = o => { const s = session(o), rows = scoreSession(s); return { s, rows, sum: summary(rows) } }
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('validate.mjs')) {
  console.log('Truth: landmarks per kind, left-over offset to the token plan, and how far they move with other detector settings (ms)'); console.table(truthSpread(['clear', ...IDS]))
  const out = {}, bad = [], want = (name, what, got, lo, hi) => { const ok = got >= lo && got <= hi; if (!ok) bad.push(name); (out[name] ??= {})[what] = `${got} (${lo}..${hi})${ok ? '' : ' WRONG'}` }
  let r = run({}); want('true mouth', 'bias', r.sum.sync.bias, -12, 12); want('true mouth', 'p95', r.sum.sync.p95, 0, 45); want('true mouth', 'lips', r.sum.lips.shutPct, 98, 100); want('true mouth', 'rest', r.sum.rest.median, -60, 40); want('true mouth', 'spikes', r.sum.calm.spikesPerMin, 0, 2); want('true mouth', 'open-close per s', r.sum.calm.cyclesPerSec, 1.5, 6); const b0 = r.sum.sync.bias, l0 = r.sum.lineLag.median
  for (const d of [50, -80]) { r = run({ shift: d }); want(`shift ${d}`, 'bias', r.sum.sync.bias, d + b0 - 6, d + b0 + 6); want(`shift ${d}`, 'line lag', r.sum.lineLag.median, d + l0 - 8, d + l0 + 8); want(`shift ${d}`, 'median', r.sum.sync.median, Math.abs(d) - 14, Math.abs(d) + 14) }
  r = run({ lose: 0.3 }); want('30 % closures lost', 'lips', r.sum.lips.shutPct, +(97 - r.s.lost).toFixed(1), +(103 - r.s.lost).toFixed(1))
  r = run({ hang: 900 }); want('mouth goes on 900 ms', 'rest', r.sum.rest.median, 760, 960); want('mouth goes on 900 ms', 'bias', r.sum.sync.bias, b0 - 8, b0 + 8)
  r = run({ stopEarly: 500 }); want('mouth stops 500 ms early', 'rest', r.sum.rest.median, -640, -440)
  r = run({ spikes: 0.02 }); want('flicker in 2 % of frames', 'spikes', r.sum.calm.spikesPerMin, 45, 90)
  r = run({ still: true }); want('mouth never opens', 'measured', r.sum.sync.measured, 0, 3); want('mouth never opens', 'vowels', r.sum.vowelsShownPct, 0, 2)
  // the old fault: the line stretched over a guessed length. The true error of a landmark at u ms is (scale - 1) * u.
  for (const k of [1.3, 0.8]) { r = run({ scale: k }); const d = r.rows.flatMap(x => x.marks.filter(m => m.err !== null && ['closure', 'teeth', 'vowel', 'start'].includes(m.kind)).map(m => Math.abs(m.err - (k - 1) * m.t))); d.sort((a, b) => a - b); want(`stretched x${k}`, 'miss median', Math.round(d[d.length >> 1]), 0, 25); want(`stretched x${k}`, 'miss p90', Math.round(d[Math.floor(d.length * 0.9)]), 0, 120) }
  console.table(out); console.log(bad.length ? 'VALIDATION FAILED: ' + [...new Set(bad)].join(', ') : 'validation passed'); process.exit(bad.length ? 1 : 0)
}
