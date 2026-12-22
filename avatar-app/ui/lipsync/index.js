// Anima lip sync: fully local, text-informed forced alignment with an audio-only fallback.
//
//   const ls = createLipSync({ audioContext })
//   const track = await ls.analyze(audioBuffer, text)   // text may be null
//   const track = await ls.analyze(audioBuffer, text, { phones })   // phones: Kokoro's tokens [[ipa, t0, t1], ...]
//   track.sample(t)   -> { sil, PP, FF, TH, DD, kk, CH, SS, nn, RR, aa, E, I, O, U }   (sums to 1)
//   ls.live(analyserNode).sample()
//   ls.fromText(text, seconds)
import { DUR } from './model.js'
import { g2p } from './g2p.js'
import { buildTrack, makeTrack, toVRM } from './track.js'
import { createLive } from './live.js'
import { VISEMES, UNIT_INDEX, UNIT_KIND } from './phones.js'
import { analyzeBuffer } from './analysis.js'

export { VISEMES, toVRM, g2p }

// The analysis runs in a module worker (worker.js) so a long line never blocks the page; if a worker cannot be made
// or fails to load, the same code runs here, yielding every `yieldEvery` ms.
function startWorker() {
  if (typeof Worker === 'undefined') return null
  try { return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }) } catch { return null }
}

export function createLipSync({ audioContext = null, yieldEvery = 8, worker: useWorker = true } = {}) {
  let worker = useWorker ? startWorker() : null
  const pending = new Map()
  let nextId = 1
  const local = (audioBuffer, text, opts) => analyzeBuffer(audioBuffer, text, { phones: opts.phones, yieldEvery, debug: !!opts.debug })
  if (worker) {
    const broken = () => {                                // never loaded (CSP, missing file) or crashed: finish here
      if (!worker) return
      try { worker.terminate() } catch {}
      worker = null
      for (const job of pending.values()) local(job.audioBuffer, job.text, { phones: job.phones }).then(job.resolve, job.reject)
      pending.clear()
    }
    worker.addEventListener('error', e => { if (e && e.preventDefault) e.preventDefault(); broken() })
    worker.addEventListener('messageerror', broken)
    worker.addEventListener('message', e => {
      const m = e.data || {}, job = pending.get(m.id)
      if (!job) return
      pending.delete(m.id)
      if (!m.ok) return job.reject(new Error(m.error || 'lip sync failed'))
      const tr = makeTrack(m.weights, m.weights.length / VISEMES.length, m.duration, m.segments, m.pre)
      tr.mode = m.mode; tr.confidence = m.confidence
      job.resolve(tr)
    })
    worker.postMessage({ type: 'warm' })                // dictionary + weights unpacked before the first line
  }

  /** Offline analysis of a whole clip. text is the spoken line, or null to go by ear alone; opts.phones: the voice's own phone times. */
  async function analyze(audioBuffer, text = null, opts = {}) {
    if (!worker || opts.debug) return local(audioBuffer, text, opts)
    // one mono copy goes to the worker (the AudioBuffer itself keeps its data for playback)
    const n = audioBuffer.length, ch = audioBuffer.numberOfChannels
    const mono = audioBuffer.getChannelData(0).slice()
    if (ch > 1) {
      for (let c = 1; c < ch; c++) { const d = audioBuffer.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] }
      for (let i = 0; i < n; i++) mono[i] /= ch
    }
    const phones = Array.isArray(opts.phones) ? opts.phones : null
    return new Promise((resolve, reject) => {
      const id = nextId++
      pending.set(id, { resolve, reject, audioBuffer, text, phones })
      worker.postMessage({ type: 'analyze', id, mono, sampleRate: audioBuffer.sampleRate, duration: audioBuffer.duration ?? n / audioBuffer.sampleRate, text: text == null ? null : String(text), phones }, [mono.buffer])
    })
  }

  /** Muted lines: a plausible track from text alone, stretched to `seconds`. */
  function fromText(text, seconds) {
    const tokens = g2p(text || '')
    const segs = []
    let t = 0.08
    for (const tk of tokens) {
      if (tk.pause) { t += tk.pause === 1 ? 0.16 : 0.32; continue }
      const p = tk.prons[0]
      p.units.forEach((u, i) => {
        const d = DUR[UNIT_INDEX[u]], isStress = i === p.stress
        const len = (d[0] + (isStress ? 0.6 * d[1] : UNIT_KIND[UNIT_INDEX[u]] === 'v' ? -0.2 * d[1] : 0)) / 100
        segs.push({ unit: u, t0: t, t1: t + len, stress: isStress }); t += len
      })
    }
    const end = t + 0.1
    const k = seconds > 0 && end > 0 ? seconds / end : 1
    for (const s of segs) { s.t0 *= k; s.t1 *= k }
    const track = buildTrack(segs, seconds > 0 ? seconds : end, {})
    track.mode = 'mime'
    return track
  }

  /** Real-time fallback for streamed audio. */
  const live = (analyserNode, opts) => createLive(analyserNode, opts)

  return { analyze, live, fromText, audioContext }
}
