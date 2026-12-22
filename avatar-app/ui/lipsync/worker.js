// Lip sync worker: runs analyzeBuffer off the page's main thread so a long line never stalls a frame.
//   { type: 'warm' }                                                  -> unpack dictionary + weights now
//   { type: 'analyze', id, mono: Float32Array, sampleRate, duration, text, phones }
//        -> { id, ok: true, weights, duration, segments, pre, mode, confidence }  (weights transferred)
//        -> { id, ok: false, error }
import { analyzeBuffer, warm } from './analysis.js'

self.onmessage = async e => {
  const m = e.data || {}
  if (m.type === 'warm') { try { warm() } catch {} return }
  if (m.type !== 'analyze') return
  try {
    const buf = { length: m.mono.length, numberOfChannels: 1, sampleRate: m.sampleRate, duration: m.duration, getChannelData: () => m.mono }
    const tr = await analyzeBuffer(buf, m.text, { phones: m.phones, yieldEvery: 0 })
    self.postMessage({ id: m.id, ok: true, weights: tr.weights, duration: tr.duration, segments: tr.segments, pre: tr.pre, mode: tr.mode, confidence: tr.confidence }, [tr.weights.buffer])
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: String(err && err.message || err) })
  }
}
