// Real-time, audio-only lip sync for streamed audio: reads the newest samples from an AnalyserNode,
// runs the same acoustic model as the offline path on them and smooths the result per viseme.
import { resample, melFrame, SR, HOP, WIN, NMEL } from './dsp.js'
import { liveModel, NU } from './model.js'
import { VISEMES, UNIT_VISEME, UNIT_INDEX, UNITS } from './phones.js'

const NV = VISEMES.length, SPAN = liveModel.span, CONTEXT = liveModel.past
const NEED = (SPAN - 1) * HOP + WIN + 8          // 16 kHz samples needed for one decision
export const LIVE = { attack: 0.028, release: 0.035, attackPP: 0.008, gate: 0.035, sharpen: 2.2, openMin: 0.55, snapPP: 0.45 }
const VOWELS = ['aa', 'E', 'I', 'O', 'U'].map(v => VISEMES.indexOf(v))

export function createLive(analyser, opts = {}) {
  const P = { ...LIVE, ...opts }
  const ctx = analyser.context, sr = ctx.sampleRate
  const want = Math.ceil((NEED + 40) * sr / SR)
  let tap = analyser
  if (analyser.fftSize < want) {
    // our own tap with a long enough window; an AnalyserNode is pulled by the graph even with no output
    tap = ctx.createAnalyser()
    tap.fftSize = Math.min(32768, 2 ** Math.ceil(Math.log2(want)))
    tap.smoothingTimeConstant = 0
    analyser.connect(tap)
  }
  const buf = new Float32Array(tap.fftSize)
  const mel = new Float32Array(SPAN * NMEL), rmsF = new Float32Array(SPAN)
  const w = new Float32Array(NV), target = new Float32Array(NV), out = {}
  w[0] = 1
  let level = null, peak = 1e-3, last = null, lastT = -1, seen = 0
  const now = opts.now || (() => ctx.currentTime)

  function decide() {
    tap.getFloatTimeDomainData(buf)
    const x = resample(buf, sr, SR), off = x.length - NEED
    if (off < 0) return null
    for (let c = 0; c < SPAN; c++) rmsF[c] = melFrame(x, off + c * HOP, mel, c * NMEL)
    const r = rmsF[CONTEXT]
    let recent = 0
    for (let c = 0; c < SPAN; c++) recent = Math.max(recent, rmsF[c])
    peak = Math.max(peak * 0.9995, recent)
    // loudness reference: slow average of the mean log-mel of loud frames (matches dsp.levelOf)
    for (let c = SPAN - 1; c < SPAN; c++) if (rmsF[c] > 0.3 * peak) {
      let s = 0
      for (let m = 0; m < NMEL; m++) s += mel[c * NMEL + m]
      s /= NMEL
      seen++; level = level == null ? s : level + (s - level) * Math.max(0.01, 1 / seen)
    }
    target.fill(0)
    if (level == null || recent < P.gate * peak || recent < 2e-4) { target[0] = 1; return target }   // quiet all around: a pause (a stop closure has sound next to it)
    const lp = liveModel.posteriors(mel, SPAN, level, CONTEXT, CONTEXT + 1)
    let h = 0
    for (let u = 0; u < NU; u++) { const p = Math.exp(lp[u]); if (u === UNIT_INDEX.h) h = p; else target[UNIT_VISEME[u]] += p }
    let vs = 0
    for (const v of VOWELS) vs += target[v]
    if (vs > 0) for (const v of VOWELS) target[v] += h * target[v] / vs; else target[VISEMES.indexOf('aa')] += h
    if (target[1] > P.snapPP) { target.fill(0); target[1] = 1; return target }      // p / b / m: shut the lips, no half measures
    let z = 0
    for (let v = 0; v < NV; v++) { target[v] = Math.pow(target[v], P.sharpen); z += target[v] }
    const open = P.openMin + (1 - P.openMin) * Math.min(1, r / (0.5 * peak))
    for (let v = 0; v < NV; v++) target[v] /= z
    for (const v of VOWELS) { const t = target[v]; target[v] = t * open; target[0] += t * (1 - open) }
    return target
  }

  return {
    /** Current viseme weights. Call once per animation frame. */
    sample() {
      const t = now()
      if (last && t - lastT < 0.004) return last
      const dt = lastT < 0 ? 0.016 : Math.min(0.1, Math.max(0.001, t - lastT))
      lastT = t
      const tg = decide()
      if (tg) {
        // one rate for the whole mouth (keeps the weights summing to 1): lips shut fast, open at the
        // attack rate, relax to rest at the release rate
        const tau = tg[1] === 1 ? P.attackPP : tg[0] > w[0] ? P.release : P.attack, k = 1 - Math.exp(-dt / tau)
        for (let v = 0; v < NV; v++) w[v] += (tg[v] - w[v]) * k
      }
      for (let v = 0; v < NV; v++) out[VISEMES[v]] = w[v]
      last = out
      return out
    },
    /** Seconds the result trails the analyser's input (look-ahead + window). Delay the audible path by this for exact sync. */
    latency: (liveModel.future * HOP + WIN / 2) / SR,
    /** Detach the internal tap. */
    close() { if (tap !== analyser) try { analyser.disconnect(tap) } catch {} }
  }
}
