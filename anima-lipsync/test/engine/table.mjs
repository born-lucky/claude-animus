// Error table of the phone timing on real af_heart audio.   node test/engine/table.mjs [fixture dir] [--worst]
// "landmark": against edges found in the sound itself (lib.mjs). "token": against Kokoro's token times minus their constant lag.
import { ids, load, landmarks, quantile, ROOT } from './lib.mjs'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2), dir = args.find(a => !a.startsWith('--')), worst = args.includes('--worst')
const UI = process.env.LIPSYNC_UI ? pathToFileURL(process.env.LIPSYNC_UI + '/') : new URL('lib/lipsync/', ROOT)   // e.g. another version to compare
const { createLipSync } = await import(new URL('index.js', UI))
const { unitsFromTokens, visemesOf } = await import(new URL('src/anima-app/ui/lipsync/phones.js', ROOT))
const ls = createLipSync({ worker: false, yieldEvery: 0 })

const CLASS = u => 'p b m'.split(' ').includes(u) ? 'p b m' : 'f v'.split(' ').includes(u) ? 'f v' : ['w', 'uw', 'uh', 'o', 'ao'].includes(u) ? 'round' : ['s', 'z', 'sh', 'zh'].includes(u) ? 's sh' : ['aa', 'ae', 'ah', 'ax', 'a', 'eh', 'e', 'ih', 'iy', 'er'].includes(u) ? 'vowel' : 'other'
/** Edit alignment of two unit lists -> { errors, pairs: [[i, j]] of matched places }. */
function edit(a, b) {
  const A = a.length, D = Array.from({ length: A + 1 }, (_, i) => { const r = new Float64Array(b.length + 1); r[0] = i; return r })
  for (let j = 1; j <= b.length; j++) D[0][j] = j
  for (let i = 1; i <= A; i++) for (let j = 1; j <= b.length; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1.1))
  const pairs = []; let errors = 0
  for (let i = A, j = b.length; i || j;) {
    if (i && j && Math.abs(D[i][j] - D[i - 1][j - 1] - (a[i - 1] === b[j - 1] ? 0 : 1.1)) < 1e-9) { i--; j--; pairs.push([i, j]); if (a[i] !== b[j]) errors++ }
    else { errors++; if (i && Math.abs(D[i][j] - D[i - 1][j] - 1) < 1e-9) i--; else j-- }
  }
  return { errors, pairs: pairs.reverse() }
}

// "as sent": token times untouched; "lag": only the constant lag removed; "phones": what the engine does with them; "text": no phones
const modes = args.includes('--text-only') ? ['text'] : ['as sent', 'lag', 'phones', 'text']
const err = {}, add = (mode, row, e) => ((err[row] ??= {})[mode] ??= []).push(e * 1000)
const lines = [], cost = {}, shut = {}
await ls.analyze(load(ids(dir)[0], dir).buffer, 'warm up')
for (const id of ids(dir)) {
  const fx = load(id, dir), marks = landmarks(fx), ref = unitsFromTokens(fx.tokens, fx.buffer.duration).units
  const unitOf = {}; let k = 0
  fx.tokens.forEach(([c], i) => { const r = unitsFromTokens([[c, 0, 0.1]], 1); if (r) { unitOf[i] = k; k += r.units.length } })
  for (const mode of modes) {
    const t = performance.now()
    let tr
    const plain = mode === 'as sent' ? 0 : mode === 'lag' ? 0.054 : null
    if (plain != null) tr = { mode, debug: { timed: unitsFromTokens(fx.tokens, fx.buffer.duration, plain).units } }
    else for (let r = 0; r < 3; r++) tr = await ls.analyze(fx.buffer, fx.text, { phones: mode === 'phones' ? fx.tokens : null, debug: true })
    const c = cost[mode] ??= { ms: 0, s: 0 }; c.ms += (performance.now() - t) / 3; c.s += fx.buffer.duration
    if (plain == null && tr.mode !== mode) console.log('NOTE', id, 'asked for', mode, 'got', tr.mode)
    const timed = tr.debug.timed ?? tr.debug.segs.map(s => ({ unit: s.unit, t0: (s.f0 - 0.5) / 100, t1: (s.f1 - 0.5) / 100 }))
    const got = timed.filter(s => s.unit !== 'sil')
    const e = edit(ref.map(u => u.unit), got.map(u => u.unit)), at = new Map(e.pairs)
    const vis = edit(visemesOf(ref.map(u => u.unit)), visemesOf(got.map(u => u.unit))), off = []
    for (const [i, j] of e.pairs) if (mode === 'text' && ref[i].unit === got[j].unit) { const d = got[j].t0 - ref[i].t0; add(mode, `token     ${CLASS(ref[i].unit)} start`, d); off.push(Math.abs(d)) }
    if (plain == null) for (const m of marks) if (m.cls === 'pbm' && m.kind === 'close') {        // are the lips shut while the sound is
      const o = marks.find(q => q.token === m.token && q.kind === 'open'), k = shut[mode] ??= { n: 0, ok: 0 }
      let top = 0
      for (let t = m.t; t <= o.t; t += 0.005) top = Math.max(top, tr.sample(t).PP)
      k.n++; if (top > 0.9) k.ok++
    }
    for (const m of marks) {
      if (m.cls === 'pause') {
        if (plain != null) continue                        // tokens name no pauses
        const sil = [...timed.filter(s => s.unit === 'sil'), { t0: got.at(-1).t1, t1: Infinity }], ds = sil.map(s => (m.kind === 'end' ? s.t0 : s.t1) - m.t)
        add(mode, `landmark  pause ${m.kind === 'end' ? 'voice ends' : 'pbtdkg'.includes(m.before) ? 'voice returns (stop)' : 'voice returns'}`, ds.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), Infinity))
        continue
      }
      const j = at.get(unitOf[m.token])
      if (j == null || CLASS(got[j].unit) !== CLASS(ref[unitOf[m.token]].unit)) { add(mode, `landmark  ${m.cls} ${m.kind}`, Infinity); continue }
      const d = (m.kind === 'close' ? got[j].t0 : got[j].t1) - m.t
      add(mode, `landmark  ${m.cls} ${m.kind}`, d)
      if (worst && Math.abs(d) > 0.04) console.log('  far', mode, id, m.cls, m.kind, fx.tokens.slice(Math.max(0, m.token - 4), m.token + 5).map(x => x[0]).join(''), 'sound', m.t.toFixed(3), 'ours', (m.t + d).toFixed(3))
    }
    lines.push({ mode, id, n: ref.length, wrong: e.errors, wrongVis: vis.errors, far: off.length ? quantile(off, 0.95) * 1000 : 0 })
    if (worst && mode === 'text' && e.errors) console.log('  text', id, 'voice:', ref.map(u => u.unit).join(' '), '\n       ours:', got.map(u => u.unit).join(' '))
  }
}
const f = v => (Number.isFinite(v) ? v.toFixed(0) : 'miss').padStart(6)
console.log('\n' + 'boundary error (ms)'.padEnd(34) + modes.map(m => `${m}: n   bias  |med|  |p95|`.padStart(34)).join(''))
for (const row of Object.keys(err).sort()) console.log(row.padEnd(34) + modes.map(m => { const a = err[row][m]; if (!a) return ''.padStart(34); const b = a.map(Math.abs); return (String(a.length).padStart(16) + f(quantile(a, 0.5)) + f(quantile(b, 0.5)) + f(quantile(b, 0.95))) }).join(''))
for (const m of modes.filter(m => cost[m] && shut[m])) {
  const L = lines.filter(l => l.mode === m), n = L.reduce((s, l) => s + l.n, 0)
  console.log(`\n${m}: wrong phones ${(100 * L.reduce((s, l) => s + l.wrong, 0) / n).toFixed(1)} %, wrong visemes ${(100 * L.reduce((s, l) => s + l.wrongVis, 0) / n).toFixed(1)} % of ${n}; lips shut in ${shut[m].ok} of ${shut[m].n} p b m; analysis ${(cost[m].ms / cost[m].s).toFixed(1)} ms per second of audio`)
  if (m === 'text') console.log('  worst lines: ' + L.sort((a, b) => b.wrong / b.n - a.wrong / a.n).slice(0, 6).map(l => `${l.id} ${l.wrong}/${l.n} wrong, p95 ${l.far.toFixed(0)} ms`).join('; '))
}
