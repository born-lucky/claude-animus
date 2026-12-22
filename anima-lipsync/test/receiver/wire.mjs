// Helpers for the /voice tests: build a message as a voice program sends it.
export const pack = (header, pcm) => {
  const h = Buffer.from(typeof header === 'string' ? header : JSON.stringify(header)), n = Buffer.alloc(4); n.writeUInt32LE(h.length)
  return Buffer.concat([n, h, pcm || Buffer.alloc(0)])
}
export const pcm = (samples, seed = 1) => { const b = Buffer.alloc(samples * 2); let x = seed; for (let i = 0; i < samples; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b.writeInt16LE((x >> 8 & 0xffff) - 32768, i * 2) } return b }
export const begin = (line, text, more) => ({ v: 1, kind: 'begin', line, sent: Date.now(), text, pieces: 1, ...more })
export const piece = (line, seq, samples, more) => ({ v: 1, kind: 'piece', line, sent: Date.now(), seq, text: 'Hello there.', rate: 24000, samples, at: Date.now() + 200, phones: null, last: false, ...more })
export const mark = (kind, line, more) => ({ v: 1, kind, line, sent: Date.now(), at: Date.now(), ...more })
