// The sending side in JavaScript: the smallest voice program. It "plays" a recorded test line (no sound is made).
//   node examples/send.mjs [fixture id] [port]
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

const DIR = new URL('../fixtures/', import.meta.url)
export function loadLine(id) {
  const info = JSON.parse(fs.readFileSync(new URL(`${id}.json`, DIR), 'utf8')), b = fs.readFileSync(new URL(`${id}.wav`, DIR))
  let p = 12; while (b.toString('latin1', p, p + 4) !== 'data') p += 8 + b.readUInt32LE(p + 4)
  return { ...info, pcm: b.subarray(p + 8) }   // s16le, mono
}

/** One message: header length (4 bytes, little endian), JSON header, then the samples of a piece. */
export function pack(header, pcm = Buffer.alloc(0)) {
  const json = Buffer.from(JSON.stringify(header)), size = Buffer.alloc(4)
  size.writeUInt32LE(json.length)
  return Buffer.concat([size, json, pcm])
}

/** Announces the line as heard `lead` ms from now. Returns when that is, in epoch ms. */
export async function sendLine(fx, port = 8778, { lead = 400, phones = true } = {}) {
  const line = `demo-${process.pid}-${Date.now()}`
  const post = async (kind, fields, pcm) => {
    const r = await fetch(`http://127.0.0.1:${port}/voice`, { method: 'POST', body: pack({ v: 1, kind, line, sent: Date.now(), ...fields }, pcm) })
    if (r.status !== 200) throw new Error(`${kind}: ${r.status} ${await r.text()}`)
  }
  const at = Date.now() + lead
  await post('begin', { text: fx.text, pieces: 1 })
  await post('piece', { seq: 0, text: fx.text, rate: fx.rate, samples: fx.pcm.length / 2, at, phones: phones ? fx.tokens : null, last: true }, fx.pcm)
  await post('sync', { seq: 0, at })                                   // a real player sends this when the sound really starts
  await post('end', { at: at + fx.pcm.length / 2 / fx.rate * 1000 })
  return at
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await sendLine(loadLine(process.argv[2] || 'bmp2'), Number(process.argv[3]) || 8778)
}
