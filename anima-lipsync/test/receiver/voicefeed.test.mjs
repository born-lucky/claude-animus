// node --test test/receiver/voicefeed.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { createRequire } from 'node:module'
import { pack, pcm, begin, piece, mark } from './wire.mjs'
const require = createRequire(import.meta.url), V = require('../../lib/voicefeed.cjs'), { sameLine } = V
const now = Date.now(), P = (h, b) => V.parse(pack(h, b), now), X = 'The tests are all green now.', Y = 'Another line about something else.'
const feed = () => V.createFeed(sameLine)
const at = (kind, line, t, more) => kind === 'begin' ? begin(line, X, more) : kind === 'piece' ? piece(line, 0, 24000, { at: t, ...more }) : mark(kind, line, { at: t, ...more })

test('good messages', () => {
  const b = pcm(2400), { msg } = P({ ...piece('a', 0, 2400, { phones: [['h', 0, 0.05], ['ˈ', 0.05, 0.1]] }), extra: 1 }, b)
  assert.ok(msg.audio instanceof ArrayBuffer); assert.deepEqual(Buffer.from(msg.audio), b); assert.equal(msg.phones.length, 2); assert.equal(msg.extra, undefined)
  assert.equal(P(begin('a', X)).msg.text, X)
  for (const m of [mark('end', 'a'), mark('stop', 'a'), mark('sync', 'a', { seq: 0 })]) assert.equal(P(m).msg.kind, m.kind)
  const odd = Buffer.concat([Buffer.alloc(3), pack(piece('a', 0, 2400), b)]).subarray(3)   // any offset inside a pooled buffer
  assert.deepEqual(Buffer.from(V.parse(odd, now).msg.audio), b)
})
test('bad messages', () => {
  const b = pcm(100), p = more => P(piece('a', 0, 100, more), b)
  for (const [name, r] of Object.entries({
    empty: V.parse(Buffer.alloc(0), now), hugeN: V.parse(Buffer.from([255, 255, 255, 255, 1, 2, 3]), now), pastEnd: V.parse(Buffer.from([50, 0, 0, 0, 123, 125]), now),
    json: P('{nope'), nan: P('{"v":1,"kind":"end","line":"a","sent":1,"at":NaN}'), list: P('[1,2]'), nul: P('null'), utf8: V.parse(Buffer.from([2, 0, 0, 0, 0xff, 0xfe]), now),
    bigHeader: P(begin('a', X, { pad: 'x'.repeat(V.MAX_HEADER) })), v2: P(begin('a', X, { v: 2 })), kind: P(mark('dance', 'a')), proto: P(mark('constructor', 'a')),
    noLine: P(begin('', X)), longLine: P(begin('l'.repeat(101), X)), lineNl: P(begin('a\nb', X)), numLine: P(begin(5, X)), sent: P(begin('a', X, { sent: '1' })),
    text: P(begin('a', 5)), blank: P(begin('a', '  ')), pieces: P(begin('a', X, { pieces: -1 })), trailing: P(begin('a', X), b),
    rateLow: p({ rate: 7999 }), rateHigh: p({ rate: 48001 }), rateF: p({ rate: 24000.5 }), more: p({ samples: 101 }), less: p({ samples: 99 }), none: P(piece('a', 0, 0)), odd: P(piece('a', 0, 100), Buffer.concat([b, Buffer.alloc(1)])),
    seq: p({ seq: -1 }), last: p({ last: 1 }), old: p({ at: now - 61e3 }), far: p({ at: now + 601e3 }), secs: p({ at: now / 1000 }), inf: P(JSON.stringify(mark('end', 'a')).replace(/"at":\d+/, '"at":1e999')), syncSeq: P(mark('sync', 'a'))
  })) assert.ok(r.error && !r.msg, name)
})
test('bad phones are dropped, not the piece', () => {
  const b = pcm(24000), f = phones => { const r = P(piece('a', 0, 24000, { phones }), b); assert.ok(r.msg, r.error); return r.msg.phones }
  for (const x of [undefined, null, 'x', {}, [], [['a', 0]], [[1, 0, 1]], [['a', '0', 1]], [['a', 0, 9]], [['a', -5, 0]], [['a', 0.9, 0.1]], [['a'.repeat(17), 0, 1]], Array(6001).fill(['a', 0, 0.1])]) assert.equal(f(x), null)
  const dir = new URL('../../fixtures/', import.meta.url)
  for (const n of fs.readdirSync(dir).filter(n => n.endsWith('.json') && n !== 'corpus.json')) { const j = JSON.parse(fs.readFileSync(new URL(n, dir))); assert.deepEqual(V.cleanPhones(j.tokens, j.samples / j.rate), j.tokens, n) }
})
test('only local programs', () => {
  for (const [h, ok] of [[{ host: '127.0.0.1:8778' }, 1], [{ host: 'localhost' }, 1], [{ host: 'evil.com' }, 0], [{ host: '127.0.0.1.evil.com' }, 0], [{}, 0], [{ host: '127.0.0.1', origin: 'null' }, 0], [{ host: '127.0.0.1', origin: 'http://127.0.0.1' }, 0]]) assert.equal(V.allowed(h), !!ok, JSON.stringify(h))
})
test('no feed: every line is mimed as before', () => { const f = feed(); assert.equal(f.shown(X, 3, 0), 'mime'); assert.equal(f.covers(X, 0), false); assert.equal(f.busy(), false) })
test('begin, dock, piece', () => {
  const f = feed(); assert.ok(f.take(at('begin', 'a'), 0)); assert.equal(f.shown(X, 5, 100), 'hold'); assert.ok(f.covers(X, 100))
  assert.ok(f.take(at('piece', 'a', 900), 800)); assert.deepEqual(f.tick(4500), []); assert.ok(f.take(at('end', 'a', 2000), 1500)); assert.equal(f.busy(), false); assert.match(f.logs().join(), /^a: 1 pieces, none late, end$/)
})
test('begin, piece, dock', () => { const f = feed(); f.take(at('begin', 'a'), 0); f.take(at('piece', 'a', 300), 200); assert.equal(f.shown(Y, 5, 250), 'mime'); assert.equal(f.shown(X, 5, 300), 'voice') })
test('no piece within 4 s: the rest is mimed, once', () => {
  const f = feed(); f.take(at('begin', 'a'), 0); assert.equal(f.shown(X, 8, 500), 'hold'); assert.deepEqual(f.tick(3999), []); assert.deepEqual(f.tick(4000), [{ text: X, secs: 4.5 }]); assert.deepEqual(f.tick(4200), [])
  const g = feed(); g.take(at('begin', 'a'), 0); assert.equal(g.shown(X, 8, 4100), 'mime')   // the stage was late
  const s = feed(); s.take(at('begin', 'a'), 0); s.shown(X, 3, 0); assert.deepEqual(s.tick(4000), [])   // the words are gone already
  assert.ok(f.take(at('piece', 'a', 5000), 5000))   // a late piece still goes to the page
})
test('dock before begin', () => {
  const f = feed(); assert.equal(f.shown(X, 5, 0), 'mime'); assert.ok(f.take(at('begin', 'a'), 50, { shownAt: () => 0 })); f.take(at('piece', 'a', 500), 400)
  f.take(at('end', 'a', 1500), 1500); assert.equal(f.shown(X, 5, 30000), 'mime')   // that showing was taken; this is a new, text-only one
})
test('dock after the voice has ended', () => { const f = feed(); f.take(at('begin', 'a'), 0); f.take(at('piece', 'a', 200), 100); f.take(at('end', 'a', 1200), 1200); f.tick(20000); assert.equal(f.shown(X, 5, 20000), 'voice'); assert.equal(f.shown(X, 5, 45000), 'mime') })
test('the same sentence twice, then once without a voice', () => {
  const f = feed(); f.take(at('begin', 'a'), 0); f.take(at('piece', 'a', 200), 100); assert.equal(f.shown(X, 5, 150), 'voice'); f.take(at('end', 'a', 1200), 1200)
  f.take(at('begin', 'b'), 25000); assert.equal(f.shown(X, 5, 25050), 'hold'); f.take(at('piece', 'b', 25200), 25100); f.take(at('end', 'b', 26200), 26200); assert.equal(f.shown(X, 5, 50000), 'mime')
})
test('two lines back to back, the stage one behind', () => {
  const f = feed(); f.take(at('begin', 'a'), 0); f.take(at('piece', 'a', 200), 100); f.take(at('end', 'a', 1200), 1200); f.take({ ...at('begin', 'b'), text: Y }, 1250)
  assert.equal(f.shown(X, 5, 1300), 'voice'); f.take(at('piece', 'b', 1500), 1400); f.take(at('end', 'b', 2500), 2500); assert.equal(f.shown(Y, 5, 6300), 'voice')
})
test('long lines with the same first words take their own showing', () => {
  const a = 'I have finished the first part of the job.', b = 'I have finished the first part of the other job.', f = feed()
  f.take(begin('a', a), 0); f.take(begin('b', b), 10); f.take(at('piece', 'b', 100), 50); assert.equal(f.shown(b, 5, 60), 'voice'); assert.equal(f.shown(a, 5, 70), 'hold')
})
test('stop, hush, game', () => {
  const f = feed(); f.take(at('begin', 'a'), 0); f.shown(X, 8, 10); assert.ok(f.take(at('stop', 'a', 20), 20)); assert.deepEqual(f.tick(200).map(x => x.text), [X]); assert.deepEqual(f.tick(400), []);   // called off before any sound: a silent line after all
  assert.equal(f.take(at('piece', 'a', 60), 50), false)
  const h = feed(); h.take(at('begin', 'a'), 0); h.shown(X, 8, 10); h.hush('hush'); assert.equal(h.take(at('piece', 'a', 60), 50), false); assert.deepEqual(h.tick(4100), []); assert.ok(h.take(at('begin', 'b'), 100))
  const g = feed(); assert.equal(g.take(at('begin', 'a'), 0, { game: true }), false); assert.equal(g.take(at('piece', 'a', 60), 50, {}), false); assert.equal(g.shown(X, 5, 100), 'voice')
})
test('switched off at the begin: the line does not exist', () => { const f = feed(); assert.equal(f.take(at('begin', 'a'), 0, { off: true }), false); assert.equal(f.take(at('piece', 'a', 60), 50, {}), false); assert.equal(f.shown(X, 5, 100), 'mime'); f.tick(1e6); assert.deepEqual(f.logs(), []) })
test('repeats, lost begin, lost end, lateness', () => {
  const f = feed(); f.take(at('begin', 'a'), 0); assert.equal(f.take(at('begin', 'a'), 5), false); assert.ok(f.take(at('piece', 'a', 100), 230)); assert.equal(f.take(at('piece', 'a', 100), 240), false)
  f.tick(17000); assert.equal(f.busy(), false); assert.match(f.logs()[0], /1 late \(worst 130 ms\), no end/); f.tick(1e6); assert.equal(f.size(), 0)
  const g = feed(); assert.equal(g.take(mark('sync', 'q', { seq: 0 }), 0), false); assert.ok(g.take({ ...at('piece', 'q', 100), text: X }, 0)); assert.equal(g.shown(X, 5, 10), 'voice')
})
test('nothing piles up', () => { const f = feed(); for (let i = 0; i < 1000; i++) f.take(at('begin', 'n' + i), i); assert.ok(f.size() <= 200) })
