// The whole chain without an avatar: a line sent over HTTP, received, analysed, and sampled while it "plays".
import test from 'node:test'
import assert from 'node:assert/strict'
import { createReceiver, openness } from '../examples/receiver.mjs'
import { loadLine, sendLine, pack } from '../examples/send.mjs'

const wait = ms => new Promise(ok => setTimeout(ok, ms))
async function watch(id, opts) {
  const fx = loadLine(id), r = await createReceiver({ port: 0 }), frames = []
  try {
    const at = await sendLine(fx, r.port, opts), end = at + fx.samples / fx.rate * 1000
    while (Date.now() < end + 300) { const v = r.mouth(); frames.push({ t: (Date.now() - at) / 1000, open: openness(v), PP: v.PP, sil: v.sil }); await wait(8) }
  } finally { await r.close() }
  return { fx, frames }
}

for (const phones of [true, false]) test(`the mouth follows a sent line, ${phones ? 'with' : 'without'} phone times`, async () => {
  const { fx, frames } = await watch('bmp2', { phones }), secs = fx.samples / fx.rate
  const during = frames.filter(f => f.t > 0.1 && f.t < secs - 0.1)
  assert.ok(Math.max(...during.map(f => f.open)) > 0.5, 'opens while the voice speaks')
  assert.ok(frames.filter(f => f.t < -0.15).every(f => f.sil > 0.98), 'rests before the voice')
  assert.ok(frames.filter(f => f.t > secs + 0.1).every(f => f.sil > 0.98), 'rests after the voice')
  const lips = fx.tokens.filter(t => 'pbm'.includes(t[0]))
  assert.ok(lips.length >= 6)
  for (const [c, a, b] of lips) assert.ok(frames.some(f => f.t > a - 0.13 && f.t < b + 0.02 && f.PP > 0.9), `lips meet for ${c} at ${a} s`)
})

test('bad input is refused and does not stop the server', async () => {
  const r = await createReceiver({ port: 0 }), url = `http://127.0.0.1:${r.port}/voice`
  const post = (body, headers) => fetch(url, { method: 'POST', body, headers }).then(x => x.status)
  try {
    assert.equal(await post('not a message'), 400)
    assert.equal(await post(pack({ v: 1, kind: 'begin', line: 'a', sent: Date.now(), text: 'Hi.', pieces: 1 }), { Origin: 'https://example.com' }), 403)
    assert.equal(await post(pack({ v: 1, kind: 'begin', line: 'a', sent: Date.now(), text: 'Hi.', pieces: 1 })), 200)
    assert.equal((await fetch(url)).status, 404)
  } finally { await r.close() }
})
