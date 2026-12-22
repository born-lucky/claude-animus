// Offline analysis of one clip: audio (+ the spoken text) -> lip sync track. Pure JS, no DOM: it runs in the lip sync
// worker (worker.js) and, when no worker can be made, on the page itself (index.js).
import { monoFrom, melFrames } from './dsp.js'
import { posteriors, reference, NU } from './model.js'
import { emissions, alignLong, decode, envelope, snapToSound, snapLips, ALIGN, SNAP } from './align.js'
import { g2p } from './g2p.js'
import { buildTrack } from './track.js'
import { UNIT_INDEX, unitsFromTokens } from './phones.js'

const tick = () => new Promise(r => {
  if (typeof scheduler !== 'undefined' && scheduler.yield) scheduler.yield().then(r)
  else if (typeof MessageChannel !== 'undefined') { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r() }; c.port2.postMessage(0) }
  else setTimeout(r, 0)
})
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

const toSeconds = (segs, n) => segs.map(s => ({ unit: s.unit, word: s.word, stress: s.stress, t0: Math.max(0, (s.f0 - 0.5) / 100), t1: s.f1 >= n ? n / 100 : (s.f1 - 0.5) / 100 }))

/** Unpack the dictionary and the model weights now, so the first real line pays no start-up cost. */
export function warm() {
  g2p('hello world')
  posteriors(new Float32Array(32 * 2), 2, 0)
}

const mix = buf => {                                       // mono at the clip's own rate, without a copy when it already is
  const n = buf.length, ch = buf.numberOfChannels
  if (ch < 2) return buf.getChannelData(0)
  const x = Float32Array.from(buf.getChannelData(0))
  for (let c = 1; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] }
  for (let i = 0; i < n; i++) x[i] /= ch
  return x
}

/**
 * The voice's own phone times ([[ipa, t0, t1], ...] in seconds from the first sample) -> track of mode 'phones', or null when
 * they cannot be right for this sound (the caller then aligns the text). No acoustic model, no dictionary.
 */
function fromPhones(audioBuffer, phones, debug) {
  try {
    const duration = audioBuffer.duration ?? audioBuffer.length / audioBuffer.sampleRate
    const known = unitsFromTokens(phones, duration)
    if (!known) return null
    const env = envelope(mix(audioBuffer), audioBuffer.sampleRate)
    if (env.rms.reduce((m, v) => Math.max(m, v), 0) < 3e-4) return null      // silent clip
    const fit = snapToSound(known, env, duration)
    if (!fit) return null
    const track = buildTrack(fit.segs, duration, { rms: env.rms })
    track.mode = 'phones'
    track.confidence = -ALIGN.mismatch * (fit.asked - fit.found) / (fit.asked + 2)   // lip edges not heard; same scale as the aligner, 0 is best
    if (debug) track.debug = { timed: fit.segs, known }
    return track
  } catch { return null }
}

/**
 * audioBuffer: AudioBuffer-like ({ length, numberOfChannels, sampleRate, getChannelData, duration? }).
 * phones: the voice's own phone times if it gives them (see fromPhones); otherwise, or when they are bad, text is aligned.
 * yieldEvery: ms of work between yields to the event loop (0 = never; the worker does not need to).
 */
export async function analyzeBuffer(audioBuffer, text = null, { phones = null, yieldEvery = 0, debug = false } = {}) {
  const known = Array.isArray(phones) && phones.length ? fromPhones(audioBuffer, phones, debug) : null
  if (known) return known
  const x = monoFrom(audioBuffer)
  const { n, mel, rms } = melFrames(x)
  const level = reference(mel, rms, n)
  let peak = 0
  for (let f = 0; f < n; f++) if (rms[f] > peak) peak = rms[f]
  const duration = audioBuffer.duration ?? x.length / 16000
  if (peak < 3e-4) { const tr = buildTrack([], duration, {}); tr.mode = 'silent'; tr.confidence = 0; return tr }   // nothing audible: mouth stays shut
  // acoustic model in slices, yielding to the page so a long line never blocks a frame for long
  const post = new Float32Array(n * NU)
  let t0 = clock()
  for (let f = 0; f < n; f += 50) {
    post.set(posteriors(mel, n, level, f, Math.min(n, f + 50)), f * NU)
    if (yieldEvery && clock() - t0 > yieldEvery) { await tick(); t0 = clock() }
  }
  // a long stretch 50 dB under the peak is silence whatever the model thinks (digital silence has no
  // spectrum to read); its edges stay free, because a stop closure next to speech is just as quiet
  const SILU = UNIT_INDEX.sil, EDGE = 6
  for (let f = 0; f < n;) {
    if (rms[f] >= peak * 0.003) { f++; continue }
    let e = f
    while (e < n && rms[e] < peak * 0.003) e++
    if (e - f >= 20) for (let g = f === 0 ? 0 : f + EDGE; g < (e === n ? n : e - EDGE); g++) for (let u = 0; u < NU; u++) post[g * NU + u] = u === SILU ? 0 : -20
    f = e
  }
  const emit = emissions(post, n)
  const tokens = text && String(text).trim() ? g2p(text) : null
  let segs = null, mode = 'audio'
  const free = decode(emit, n)
  if (tokens && tokens.some(t => t.prons)) {
    let forced = null
    try { forced = alignLong(emit, n, tokens) } catch (e) { forced = null }   // out of memory, odd text: go by ear
    // if the text clearly is not what is being said, trust the ears
    if (forced && forced.score > free.score - ALIGN.mismatch) { segs = forced; mode = 'text' }
  }
  if (!segs) segs = free
  const timed = toSeconds(segs, n)
  if (mode === 'text') snapLips(timed, envelope(x, 16000), SNAP.openAtText)
  const track = buildTrack(timed, duration, { rms })
  track.mode = mode
  track.confidence = segs.score - free.score
  if (debug) track.debug = { post, n, segs, free, timed }
  return track
}
