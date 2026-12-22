// Acoustic models: a window of log-mel frames -> log-posterior of each phone unit.
// Small ReLU MLPs; weights ship as int8 in model-data.js and run as plain Float32 loops.
//   offline: 5 frames of past and 5 of future context (best accuracy)
//   live:    8 past, 2 future (20 ms look-ahead, for the real-time path)
import { MODEL, MODEL_LIVE } from './model-data.js'
import { NMEL, levelOf, bandRefOf } from './dsp.js'
import { UNITS } from './phones.js'

export const NU = UNITS.length

function create(M) {
  const [CL, CR] = M.ctx, SPAN = CL + CR + 1, IN = SPAN * NMEL
  let layers = null
  const load = () => layers || (layers = M.layers.map(l => {
    const bin = atob(l.w), w = new Float32Array(bin.length)
    for (let i = 0; i < bin.length; i++) { const v = bin.charCodeAt(i); w[i] = (v > 127 ? v - 256 : v) * l.scale }
    return { in: l.in, out: l.out, w, b: Float32Array.from(l.b), act: new Float32Array(l.out) }
  }))
  const inv = Float32Array.from(M.sd, s => 1 / s), mu = Float32Array.from(M.mu), x = new Float32Array(IN), off = new Float32Array(NMEL)
  /** What this model wants subtracted from every frame of a clip: one loudness level, or one value per band. */
  const reference = (mel, rms, n) => M.cmn ? bandRefOf(mel, rms, n, M.cmn.shape, M.cmn.tau) : levelOf(mel, rms, n)
  /**
   * mel: n frames of NMEL log-mel values; level: the clip's reference (see reference(); a number or one value per band).
   * Returns Float32Array((f1 - f0) * NU) of log-posteriors for frames f0..f1.
   */
  function posteriors(mel, n, level, f0 = 0, f1 = n) {
    const L = load(), out = new Float32Array((f1 - f0) * NU)
    for (let m = 0; m < NMEL; m++) off[m] = (typeof level === 'number' ? level : level[m]) + mu[m]
    for (let f = f0; f < f1; f++) {
      for (let c = 0; c < SPAN; c++) {
        const g = Math.min(n - 1, Math.max(0, f + c - CL)) * NMEL, o = c * NMEL
        for (let m = 0; m < NMEL; m++) x[o + m] = (mel[g + m] - off[m]) * inv[m]
      }
      let a = x
      for (let li = 0; li < L.length; li++) {
        const l = L[li], w = l.w, nin = l.in, act = l.act, lastLayer = li === L.length - 1
        for (let o = 0, p = 0; o < l.out; o++) {
          let s = l.b[o]
          for (let k = 0; k < nin; k++) s += a[k] * w[p++]
          act[o] = lastLayer || s > 0 ? s : 0
        }
        a = act
      }
      let mx = -Infinity
      for (let u = 0; u < NU; u++) if (a[u] > mx) mx = a[u]
      let z = 0
      for (let u = 0; u < NU; u++) z += Math.exp(a[u] - mx)
      const lz = mx + Math.log(z), base = (f - f0) * NU
      for (let u = 0; u < NU; u++) out[base + u] = a[u] - lz
    }
    return out
  }
  return { posteriors, reference, past: CL, future: CR, span: SPAN, priorLog: Float32Array.from(M.prior, p => Math.log(Math.max(p, 1e-4))), dur: M.dur }
}

export const offline = create(MODEL)
export const liveModel = create(MODEL_LIVE)
export const posteriors = offline.posteriors
export const reference = offline.reference
export const PRIOR_LOG = offline.priorLog
export const DUR = offline.dur                 // per unit [mean, sd] in 10 ms frames
