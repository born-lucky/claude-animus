// node --test test/engine/engine.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { Worker as Thread } from 'node:worker_threads'
import { ids, load, landmarks, quantile, bufferOf, ROOT } from './lib.mjs'

const UI = new URL('lib/lipsync/', ROOT)
const { createLipSync } = await import(new URL('index.js', UI))
const { unitsFromTokens, TOKEN_LAG } = await import(new URL('phones.js', UI))
const { normalize } = await import(new URL('g2p.js', UI))
const ls = createLipSync({ worker: false, yieldEvery: 0 })
const all = ids().map(id => load(id))
const units = (toks, lag = 0) => unitsFromTokens(toks.map(([c, a, b]) => [c, a, b]), 100, lag)
const seq = s => units([...s].map((c, i) => [c, i / 10, (i + 1) / 10])).units

test('all fixtures: mode phones, every unit kept, in order, inside the clip', async () => {
  assert.equal(all.length, 18)
  for (const fx of all) {
    const tr = await ls.analyze(fx.buffer, fx.text, { phones: fx.tokens, debug: true })
    assert.equal(tr.mode, 'phones', fx.id)
    assert.ok(tr.confidence <= 0 && tr.confidence >= -0.45)
    const got = tr.debug.timed, want = unitsFromTokens(fx.tokens, fx.buffer.duration).units
    assert.deepEqual(got.filter(s => s.unit !== 'sil').map(s => s.unit), want.map(u => u.unit), fx.id)
    let end = 0
    for (const s of got) { assert.ok(s.t0 >= end - 1e-9 && s.t1 > s.t0, fx.id); end = s.t1 }
    assert.ok(end <= fx.buffer.duration + 1e-9)
  }
})

test('lip closures and releases sit on the sound, and the lips are shut', async () => {
  const err = []; let n = 0, shut = 0
  for (const fx of all) {
    const tr = await ls.analyze(fx.buffer, fx.text, { phones: fx.tokens, debug: true }), marks = landmarks(fx).filter(m => m.cls === 'pbm')
    const got = tr.debug.timed.filter(s => 'pbm'.includes(s.unit))
    for (const m of marks) err.push(Math.min(...got.map(s => Math.abs((m.kind === 'close' ? s.t0 : s.t1) - m.t))))
    for (const m of marks.filter(m => m.kind === 'close')) {
      const o = marks.find(q => q.token === m.token && q.kind === 'open')
      n++; for (let t = m.t; t <= o.t; t += 0.005) if (tr.sample(t).PP > 0.9) { shut++; break }
    }
  }
  assert.ok(err.length > 40)
  assert.ok(quantile(err, 0.5) < 0.01 && quantile(err, 0.95) < 0.04, `median ${quantile(err, 0.5)} p95 ${quantile(err, 0.95)}`)
  assert.ok(shut / n >= 0.95, `${shut} of ${n}`)
})

test('real pauses rest the mouth, stop closures do not; the mouth rests soon after the voice ends', async () => {
  const of = async id => { const fx = all.find(f => f.id === id), tr = await ls.analyze(fx.buffer, null, { phones: fx.tokens, debug: true }); return { fx, tr, sil: tr.debug.timed.filter(s => s.unit === 'sil') } }
  assert.equal((await of('long1')).sil.length, 4)                      // four commas
  assert.equal((await of('round1')).sil.length, 0)                     // no pause, though b, t and ch close the mouth's sound
  assert.equal((await of('bmp2')).sil.length, 1)
  for (const fx of all) {
    const tr = await ls.analyze(fx.buffer, null, { phones: fx.tokens }), end = landmarks(fx).filter(m => m.cls === 'pause' && m.kind === 'end').at(-1).t
    assert.ok(tr.sample(Math.min(end + 0.1, tr.duration)).sil > 0.9, fx.id)
  }
})

test('tokens to units: affricates, diphthongs, syllabic l and n, flap, glottal stop, unknown signs, marks', () => {
  const names = s => seq(s).map(u => u.unit).join(' ')
  assert.equal(names('tʃˈeɪndʒ'), 't sh e ih n d zh')
  assert.equal(names('ʧʤ'), 't sh d zh')
  assert.equal(names('aʊɔɪoʊaɪ'), 'a uh ao ih o uh a ih')
  assert.equal(names('bˈʌʔn̩z'), 'b ah t n z')
  assert.equal(names('lˈɪɾəl'), 'l ih d ax l')
  assert.equal(names('lˈɪɾl̩'), 'l ih d l')
  assert.equal(names('b☃ʌ'), 'b ah')
  assert.deepEqual(units([['tʃ', 0, 0.1], ['ˈeɪ', 0.1, 0.4]]).units.map(u => u.unit), ['t', 'sh', 'e', 'ih'])   // several signs in one token
  const [m, e, ih] = seq('mˈeɪː')
  assert.deepEqual([m.stress, e.stress, ih.stress], [false, true, false])
  assert.deepEqual([m.t1, e.t0, e.t1, ih.t1].map(v => +v.toFixed(3)), [0.1, 0.1, 0.3, 0.5])   // the stress mark's time is the vowel's, the length mark's too
  assert.equal(seq('ˈmeɪ')[1].stress, true)                              // mark before the consonant: still the vowel
  const two = seq('ɐ bˈi')
  assert.equal(two[1].t0.toFixed(3), '0.100')                            // a space belongs to the next consonant
  assert.deepEqual(two.map(u => u.word), [0, 1, 1])
  assert.ok(Math.abs(units([['b', 1, 1.1]], TOKEN_LAG).units[0].t0 - (1 - TOKEN_LAG)) < 1e-9)
})

test('bad phones fall back to the aligner and never throw', async () => {
  const fx = all.find(f => f.id === 'mix1'), T = fx.tokens
  const bad = {
    empty: [], none: null, text: 'abc', object: { a: 1 }, junk: [1, 2, 3], nulls: [null], nan: [['b', NaN, 1]], marks: [[' ', 0, 1], ['.', 1, 2]],
    backwards: [...T].reverse(), shuffled: [T[5], T[2], ...T.slice(6)], long: T.map(([c, a, b]) => [c, a * 4, b * 4]), short: T.map(([c, a, b]) => [c, a / 4, b / 4]),
    late: T.map(([c, a, b]) => [c, a + 60, b + 60])
  }
  for (const [name, phones] of Object.entries(bad)) assert.equal((await ls.analyze(fx.buffer, fx.text, { phones })).mode, 'text', name)
  assert.equal((await ls.analyze(bufferOf(new Float32Array(24000), 24000), 'Hi', { phones: [['h', 0, 0.2], ['a', 0.2, 0.5]] })).mode, 'silent')
  for (const n of [1, 10, 500]) await ls.analyze(bufferOf(new Float32Array(n).fill(0.1), 24000), 'Hi', { phones: [['h', 0, 0.01], ['a', 0.01, 0.02]] })
})

test('without phones: "Clear," alone and the other lines are aligned near the token times', async () => {
  for (const fx of all) {
    const tr = await ls.analyze(fx.buffer, fx.text, { debug: true })
    assert.equal(tr.mode, 'text', fx.id)
  }
  const fx = all.find(f => f.id === 'clear'), got = (await ls.analyze(fx.buffer, 'Clear,', { debug: true })).debug.timed.filter(s => s.unit !== 'sil')
  assert.deepEqual(got.map(s => s.unit), ['k', 'l', 'ih', 'r'])
  unitsFromTokens(fx.tokens, fx.buffer.duration).units.forEach((u, i) => assert.ok(Math.abs(u.t0 - got[i].t0) < 0.08, `${u.unit} ${u.t0} ${got[i].t0}`))
})

test('numbers are read the way the voice reads them', () => {
  const words = t => normalize(t).map(x => x.word || '|').join(' ')
  assert.equal(words('In 2026, at 8:05'), 'in two thousand twenty six | at eight zero five')
  assert.equal(words('since 1999'), 'since nineteen hundred ninety nine')
  assert.equal(words('it is -5 out'), 'it is minus five out')
  assert.equal(words('3-5 minutes, a pop-up - fine'), 'three | five minutes | a pop-up | fine')
})

test('worker and page give the same track; a dying worker hands its phones back to the page', async () => {
  const boot = `const { parentPort } = require('node:worker_threads'); globalThis.self = { postMessage: (m, t) => parentPort.postMessage(m, t) };
    const q = []; parentPort.on('message', d => self.onmessage ? self.onmessage({ data: d }) : q.push(d));
    import(${JSON.stringify(new URL('worker.js', UI).href)}).then(() => q.forEach(d => self.onmessage({ data: d })))`
  let dead = false
  const threads = []
  globalThis.Worker = class {
    constructor() { this.on = {}; if (!dead) { this.t = new Thread(boot, { eval: true }); threads.push(this.t); this.t.on('message', data => this.on.message({ data })) } }
    addEventListener(k, fn) { this.on[k] = fn }
    postMessage(m, tr) { if (dead) setTimeout(() => this.on.error({})); else this.t.postMessage(m, tr) }
    terminate() { this.t?.terminate() }
  }
  try {
    const fx = all.find(f => f.id === 'pause1')
    for (const phones of [fx.tokens, null]) {
      dead = false
      const here = await ls.analyze(fx.buffer, fx.text, { phones }), threaded = createLipSync({}), there = await threaded.analyze(fx.buffer, fx.text, { phones })
      dead = true
      const back = await createLipSync({}).analyze(fx.buffer, fx.text, { phones })
      for (const tr of [there, back]) {
        assert.equal(tr.mode, phones ? 'phones' : 'text'); assert.equal(tr.confidence, here.confidence)
        assert.deepEqual(tr.segments, here.segments); assert.deepEqual(tr.weights, here.weights)
      }
    }
  } finally { delete globalThis.Worker; await Promise.all(threads.map(t => t.terminate())) }
})
