// Unit tests of lib/voice.js with a fake clock:  node --test test/player/voice.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { createVoice, toFloat, T } from '../../lib/voice.js'
import { VISEMES } from '../../lib/lipsync/index.js'

const W0 = 1.8e12
// A page in miniature: the clock, the timers, the pump loop (a tick and a drawn frame every 8 ms), and a stub engine
// whose track is `aa` with a short closure every 200 ms, so the piece's own time can be read back from it.
function world({ delay = 5 } = {}) {
  let t = 1000, jump = 0, timers = [], id = 0, playing = false
  const w = { frames: [], starts: 0, stops: 0, readies: 0, firsts: 0, mimes: [], quiet: false, delay, states: [], hold: false, res: null }
  const clock = { now: () => t, wall: () => W0 + t + jump, later: (f, ms) => { timers.push({ id: ++id, at: t + ms, f }); return id }, cancel: i => { timers = timers.filter(x => x.id !== i) } }
  let talk = null, last = null
  const track = dur => ({ duration: dur, mode: 'phones', segments: [{ viseme: 'aa', t0: 0, t1: dur, units: ['aa'] }], sample(s, o) { w.local = s; assert.ok(s >= 0 && s <= dur, 'sampled outside the piece'); for (const v of VISEMES) o[v] = 0; o.aa = 1; return o } })
  w.lips = { analyzeVoice: (pcm, rate) => new Promise(ok => clock.later(() => ok(track(pcm.length / rate)), w.delay)), fromText: (x, d) => track(d),
    start(tr, now) { w.starts++; talk = { tr, now }; w.track = tr }, stop() { w.stops++; talk = null }, state: () => ({ talking: !!talk, visemes: talk ? last : null, cur: {} }) }
  w.v = createVoice({ lips: w.lips, ...clock, hooks: { ready() { w.readies++; w.res = 'due' }, first() { w.firsts++ }, mime: l => w.mimes.push(l), quiet: () => w.quiet } })
  w.now = () => t; w.wall = clock.wall; w.jump = ms => { jump += ms }
  w.run = async ms => {
    for (const end = t + ms; t < end;) {
      t++
      for (const x of timers.filter(x => x.at <= t)) { timers = timers.filter(y => y !== x); x.f() }
      await null; await null; await null; await null
      if (w.res === 'due' && !w.hold) { w.res = null; playing = true; w.v.start() }
      if (t % 8 === 0) {
        if (playing && !w.v.tick()) playing = false
        if (talk) last = talk.tr.sample(Math.max(0, talk.now()), {})
        w.frames.push({ t, aa: talk ? last.aa : 0, speaking: playing })
      }
    }
  }
  w.send = (kind, line, o = {}) => w.v.on({ v: 1, kind, line, sent: w.wall(), ...o })
  w.piece = (line, seq, inMs, secs, o = {}) => w.send('piece', line, { seq, text: 'x', rate: 1000, samples: secs * 1000, at: w.wall() + inMs, phones: null, last: true, audio: new ArrayBuffer(secs * 2000), ...o })
  w.at = x => w.frames.filter(f => f.t <= x).pop()
  w.maxStep = (a, b) => { let m = 0; const f = w.frames.filter(f => f.t >= a && f.t <= b); for (let i = 1; i < f.length; i++) m = Math.max(m, Math.abs(f[i].aa - f[i - 1].aa)); return m }
  return w
}
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg || ''} ${a} vs ${b}`)

test('s16 becomes float, from a buffer or an odd view of one', () => {
  const b = new Uint8Array([9, 0, 128, 255, 127]), f = toFloat(b.subarray(1))
  assert.equal(f[0], -1); near(f[1], 1, 1e-4); assert.equal(toFloat(new Int16Array([16384]).buffer)[0], 0.5); assert.equal(toFloat(undefined).length, 0)
})

test('on time: open from the first to the last sound, at rest around it, one track for the line', async () => {
  const w = world(), t0 = w.now()
  w.send('begin', 'a', { text: 'hello there', pieces: 1 }); w.piece('a', 0, 500, 1)
  await w.run(1400); w.send('end', 'a', { at: w.wall() + 100 }); await w.run(600)
  assert.equal(w.at(t0 + 490).aa, 0); assert.ok(w.at(t0 + 516).aa > 0.99); assert.ok(w.at(t0 + 1460).aa > 0.99)
  assert.equal(w.at(t0 + 1508).aa, 0); assert.equal(w.starts, 1); assert.equal(w.firsts, 1); assert.equal(w.stops, 1)
  assert.equal(w.at(t0 + 200).speaking, false); assert.equal(w.at(t0 + 300).speaking, true); assert.equal(w.at(t0 + 1520).speaking, false)
})

test('late analysis joins at the right point, eased in', async () => {
  const w = world({ delay: 400 }), t0 = w.now()
  w.piece('a', 0, 0, 1); await w.run(500)
  assert.equal(w.at(t0 + 395).aa, 0); assert.ok(w.at(t0 + 480).aa > 0.99); assert.ok(w.maxStep(t0, t0 + 500) < 0.35)
  near(w.local * 1000, w.now() - t0, 9, 'joined at')
})

test('sync: a small correction slews, a large one is a blended step', async () => {
  const w = world(), t0 = w.now()
  w.piece('a', 0, 0, 2); await w.run(200)
  w.send('sync', 'a', { seq: 0, at: W0 + t0 + 60 }); let prev = w.local, bad = 0
  for (let i = 0; i < 40; i++) { await w.run(8); const d = (w.local - prev) * 1000; if (d < 4 || d > 12) bad++; prev = w.local }
  assert.equal(bad, 0); near(w.local * 1000, w.now() - t0 - 60, 9, 'after the slew'); assert.equal(w.maxStep(t0 + 100, w.now()), 0)
  w.send('sync', 'a', { seq: 0, at: W0 + t0 + 300 }); await w.run(400)
  near(w.local * 1000, w.now() - t0 - 300, 9, 'after the step'); assert.ok(w.maxStep(t0 + 100, w.now()) < 0.35); assert.equal(w.starts, 1)
})

test('sync after an underrun moves the piece and what is queued behind it', async () => {
  const w = world(), t0 = w.now()
  w.send('begin', 'a', { text: 'x', pieces: 2 }); w.piece('a', 0, 100, 0.5, { last: false }); w.piece('a', 1, 600, 0.5); await w.run(50)
  w.send('sync', 'a', { seq: 0, at: W0 + t0 + 400 })
  assert.deepEqual(w.v.state().lines[0].pieces.map(p => Math.round(p.in + 50)), [400, 900])
  w.send('sync', 'a', { seq: 1, at: W0 + t0 + 950 }); await w.run(1500)
  assert.equal(w.at(t0 + 390).aa, 0); assert.ok(w.at(t0 + 440).aa > 0.99); assert.equal(w.at(t0 + 930).aa, 0); assert.ok(w.at(t0 + 990).aa > 0.99)
})

test('rest in a real gap, never past a piece\'s end; contiguous pieces do not overlap', async () => {
  const w = world(), t0 = w.now()
  w.piece('a', 0, 0, 0.4, { last: false }); w.piece('a', 1, 900, 0.4); await w.run(1300)
  assert.equal(w.at(t0 + 408).aa, 0); assert.equal(w.at(t0 + 890).aa, 0); assert.ok(w.at(t0 + 1000).aa > 0.99); assert.ok(w.at(t0 + 700).speaking); assert.equal(w.starts, 1)
})

test('stop, hush and an early end bring the mouth to rest within 100 ms', async () => {
  for (const how of ['stop', 'end', 'hush']) {
    const w = world(); w.piece('a', 0, 0, 3); await w.run(504); const t = w.now()
    if (how === 'hush') w.v.hush(); else w.send(how, 'a', { at: w.wall() })
    await w.run(200)
    assert.ok(w.at(t).aa > 0.99); assert.ok(w.at(t + 80).aa < 0.01, how); assert.ok(w.maxStep(t, t + 100) < 0.35, how); assert.equal(w.at(t + 100).speaking, false, how)
    if (how === 'hush') { w.piece('a', 1, 0, 1); await w.run(300); assert.equal(w.at(w.now()).aa, 0); assert.equal(w.readies, 1) }   // the voice keeps talking
  }
})

test('missing end: over shortly after the last piece, sooner when no more is due; a later piece picks the line up again', async () => {
  let w = world(), t0 = w.now(); w.piece('a', 0, 0, 0.5); await w.run(1200)
  assert.equal(w.at(t0 + 510).aa, 0); assert.ok(w.at(t0 + 700).speaking); assert.equal(w.at(t0 + 830).speaking, false)
  w = world(); t0 = w.now(); w.piece('a', 0, 0, 0.5, { last: false }); await w.run(2100)
  assert.ok(w.at(t0 + 1900).speaking); assert.equal(w.at(t0 + 2050).speaking, false)
  w.piece('a', 1, 0, 0.5); await w.run(200); assert.ok(w.at(w.now()).aa > 0.99)
})

test('an `at` far in the past or absurdly far ahead is dropped', async () => {
  const w = world(); w.piece('a', 0, -9000, 1); w.piece('a', 1, 9e6, 1); await w.run(3000)
  assert.equal(w.readies, 0); assert.equal(w.v.state().lines[0].pieces.length, 0)
})

test('a jump of the system clock does not move or freeze the mouth', async () => {
  for (const j of [3.6e6, -3.6e6]) {
    const w = world(), t0 = w.now(); w.piece('a', 0, 100, 1, { last: false }); await w.run(300); w.jump(j); await w.run(100)
    near(w.local * 1000, w.now() - t0 - 100, 9)
    w.piece('a', 1, 700, 0.5); await w.run(1500); assert.ok(w.at(t0 + 1300).aa > 0.99); assert.equal(w.at(t0 + 1610).aa, 0)
    // the clock is moved while a message is on its way
    const m = { v: 1, kind: 'piece', line: 'b', sent: w.wall(), seq: 0, rate: 1000, samples: 500, at: w.wall() + 200, last: true, audio: new ArrayBuffer(1000) }, t1 = w.now()
    w.jump(j); w.v.on(m); await w.run(900); assert.ok(w.at(t1 + 400).aa > 0.99); assert.equal(w.at(t1 + 710).aa, 0)
  }
})

test('back to back: short gap stays speaking, long gap goes idle and comes back', async () => {
  let w = world(), t0 = w.now()
  w.piece('a', 0, 0, 0.5); await w.run(480); w.send('end', 'a', { at: w.wall() + 20 }); w.send('begin', 'b', { text: 'second' }); await w.run(150); w.piece('b', 0, 150, 0.5); await w.run(500)
  assert.ok(w.frames.filter(f => f.t > t0 + 16 && f.t < t0 + 1200).every(f => f.speaking)); assert.equal(w.starts, 2); assert.equal(w.firsts, 2); assert.equal(w.at(t0 + 600).aa, 0); assert.ok(w.at(t0 + 850).aa > 0.99); assert.equal(w.readies, 1)
  w = world(); t0 = w.now()
  w.piece('a', 0, 0, 0.5); w.send('end', 'a', { at: w.wall() + 500 }); w.piece('b', 0, 2000, 0.5); await w.run(2600)
  assert.equal(w.at(t0 + 1000).speaking, false); assert.ok(w.at(t0 + 2100).aa > 0.99); assert.equal(w.readies, 2)
})

test('a new line that is already sounding takes over from one whose end never came', async () => {
  const w = world(); w.piece('a', 0, 0, 5); await w.run(500); w.piece('b', 0, 100, 0.5); await w.run(200)
  assert.equal(w.v.state().line, 'b'); await w.run(900); assert.equal(w.at(w.now()).speaking, false)
})

test('a mime of the same line is dropped before, during and just after; another line, or a later one, is not', async () => {
  const w = world(); w.send('begin', 'a', { text: 'Hello, the tests passed.', pieces: 1 })
  const same = { text: 'hello the tests passed', mime: true, secs: 5 }
  assert.equal(w.v.mime(same), true); assert.equal(w.v.mime({ text: 'something else', mime: true }), false)
  w.piece('a', 0, 100, 0.5); await w.run(300); assert.equal(w.v.mime(same), true)
  await w.run(1000); assert.equal(w.v.mime(same), true); await w.run(3000); assert.equal(w.v.mime(same), false)
  assert.equal(w.mimes.length, 0)
})

test('begin without a piece: the held mime plays after 4 s, shortened; a late piece still wins', async () => {
  const w = world(); w.send('begin', 'a', { text: 'hello', pieces: 1 }); await w.run(500)
  assert.equal(w.v.mime({ text: 'hello', mime: true, secs: 6 }), true); await w.run(3400); assert.equal(w.mimes.length, 0); await w.run(200)
  assert.equal(w.mimes.length, 1); near(w.mimes[0].secs, 2.5, 0.05); assert.equal(w.v.mime(w.mimes[0]), false)
  w.piece('a', 0, 0, 0.5); await w.run(100); assert.equal(w.readies, 1); assert.equal(w.v.mime({ text: 'hello', mime: true }), true)
})

test('called off before any sound: the waiting mime plays at once, a later one too', async () => {
  for (const kind of ['stop', 'end']) {
    const w = world(); w.send('begin', 'a', { text: 'hello', pieces: 2 }); await w.run(100); assert.equal(w.v.mime({ text: 'hello', mime: true, secs: 6 }), true)
    w.send(kind, 'a', { in: 0, at: w.now() }); assert.equal(w.mimes.length, 1); assert.equal(w.v.mime({ text: 'hello', mime: true, secs: 6 }), false)
  }
})

test('a hushed line stays quiet however long the voice goes on with it', async () => {
  const w = world(); w.send('begin', 'a', { text: 'hello', pieces: 9 }); w.piece('a', 0, 0, 1); await w.run(400); w.v.hush(); await w.run(4000)
  w.piece('a', 1, 0, 1); await w.run(2500); w.piece('a', 2, 0, 1); await w.run(300); assert.equal(w.at(w.now()).speaking, false)
})

test('a sync after the line seemed over: it is mouthed when it is really heard', async () => {
  const w = world(); w.piece('a', 0, 400, 0.45); await w.run(1300); assert.equal(w.at(w.now()).speaking, false)
  w.send('sync', 'a', { seq: 0, at: w.wall() + 115 }); await w.run(400); assert.ok(w.at(w.now()).aa > 0.99)
})

test('the mouth of a mime in progress is blended into the voice', async () => {
  const w = world(); const o = { aa: 0 }; for (const v of VISEMES) o[v] = 0; o.O = 1
  w.lips.start({ sample: (t, x = {}) => Object.assign(x, o) }, () => 0); await w.run(16)
  w.piece('a', 0, 0, 1); await w.run(8)
  const f = w.track.sample(0.001, {}); assert.ok(f.O > 0.5, 'still mostly the old shape ' + f.O); await w.run(100); assert.ok(w.at(w.now()).aa > 0.99)
})

test('a game: lines are not shown, also not after it while they still sound', async () => {
  const w = world(); w.quiet = true; w.send('begin', 'a', { text: 'x' }); w.quiet = false; w.piece('a', 0, 0, 1); await w.run(300); assert.equal(w.readies, 0)
  w.piece('b', 0, 0, 1); await w.run(100); w.v.hush('', true); await w.run(200); assert.equal(w.at(w.now()).speaking, false)
})

test('the page is busy when the line is due: it joins late, or not at all when it is over', async () => {
  let w = world(); w.hold = true; w.piece('a', 0, 0, 1); await w.run(500); w.hold = false; await w.run(100); assert.ok(w.at(w.now()).aa > 0.99)
  w = world(); w.hold = true; w.piece('a', 0, 0, 1); await w.run(2500); w.hold = false; await w.run(100); assert.equal(w.at(w.now()).speaking, false); assert.equal(w.starts, 0)
  w.piece('b', 0, 0, 1); await w.run(100); assert.ok(w.at(w.now()).aa > 0.99)
})
