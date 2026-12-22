// Signal front end: mono mix, resampling to 16 kHz, log-mel frames. Pure JS, no allocation in the hot loops.

export const SR = 16000
export const HOP = 160        // 10 ms
export const WIN = 400        // 25 ms
export const NFFT = 512
export const NMEL = 32
export const FPS = SR / HOP

const hann = new Float32Array(WIN)
for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1))

// radix-2 FFT tables
const cosT = new Float32Array(NFFT / 2), sinT = new Float32Array(NFFT / 2), rev = new Uint16Array(NFFT)
for (let i = 0; i < NFFT / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / NFFT); sinT[i] = Math.sin(2 * Math.PI * i / NFFT) }
for (let i = 0, bits = Math.log2(NFFT); i < NFFT; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r }

function fft(re, im) {
  for (let i = 0; i < NFFT; i++) { const j = rev[i]; if (j > i) { const t = re[i]; re[i] = re[j]; re[j] = t } }
  im.fill(0)
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1, step = NFFT / size
    for (let i = 0; i < NFFT; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const c = cosT[k], s = sinT[k], a = i + j, b = a + half
        const tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
      }
    }
  }
}

// triangular mel filterbank, stored sparse
const melLo = new Uint16Array(NMEL), melW = []
{
  const mel = f => 2595 * Math.log10(1 + f / 700), inv = m => 700 * (10 ** (m / 2595) - 1)
  const lo = mel(80), hi = mel(7600), pts = []
  for (let i = 0; i < NMEL + 2; i++) pts.push(inv(lo + (hi - lo) * i / (NMEL + 1)) * NFFT / SR)
  for (let m = 0; m < NMEL; m++) {
    const a = pts[m], b = pts[m + 1], c = pts[m + 2], k0 = Math.ceil(a), k1 = Math.floor(c), w = []
    for (let k = k0; k <= k1; k++) w.push(Math.max(0, k <= b ? (k - a) / (b - a) : (c - k) / (c - b)))
    melLo[m] = k0; melW.push(Float32Array.from(w))
  }
}

const fre = new Float32Array(NFFT), fim = new Float32Array(NFFT)
/** log-mel of one 25 ms frame starting at x[off]; writes NMEL values to out[o..]. Returns frame RMS. */
export function melFrame(x, off, out, o) {
  let e = 0, prev = off > 0 ? x[off - 1] : 0
  for (let i = 0; i < WIN; i++) {
    const v = x[off + i] || 0
    e += v * v
    fre[i] = (v - 0.97 * prev) * hann[i]; prev = v
  }
  for (let i = WIN; i < NFFT; i++) fre[i] = 0
  fft(fre, fim)
  for (let k = 0; k <= NFFT / 2; k++) fre[k] = fre[k] * fre[k] + fim[k] * fim[k]
  for (let m = 0; m < NMEL; m++) {
    const w = melW[m], k0 = melLo[m]
    let s = 0
    for (let j = 0; j < w.length; j++) s += w[j] * fre[k0 + j]
    out[o + m] = Math.log(s + 1e-7)
  }
  return Math.sqrt(e / WIN)
}

/**
 * All frames of a 16 kHz signal. Frame f is centred at f * 10 ms (the signal is treated as zero outside).
 * Returns { n, mel: Float32Array(n * NMEL), rms: Float32Array(n) }.
 */
export function melFrames(x) {
  const n = Math.max(1, Math.round(x.length / HOP))
  const pad = new Float32Array(n * HOP + WIN)
  pad.set(x.subarray(0, Math.min(x.length, pad.length - WIN / 2)), WIN / 2)
  const mel = new Float32Array(n * NMEL), rms = new Float32Array(n)
  for (let f = 0; f < n; f++) rms[f] = melFrame(pad, f * HOP, mel, f * NMEL)
  return { n, mel, rms }
}

/** Loudness reference of an utterance: mean log-mel of its loud frames. Subtracting it removes playback gain. */
export function levelOf(mel, rms, n) {
  const sorted = Float32Array.from(rms.subarray(0, n)).sort()
  const thr = sorted[Math.floor(n * 0.8)] * 0.5
  let s = 0, c = 0
  for (let f = 0; f < n; f++) if (rms[f] >= thr) { for (let m = 0; m < NMEL; m++) s += mel[f * NMEL + m]; c += NMEL }
  return c ? s / c : 0
}

/**
 * Per-band reference of an utterance for models trained with band-mean normalisation: the mean log-mel of each band
 * over the loud frames (same frames as levelOf), pulled towards the training corpus' average shape when the clip is
 * short (tau = weight of that prior in frames). Subtracting it removes playback gain and most of what differs between
 * voices, microphones and codecs in the long run. Returns Float32Array(NMEL).
 */
export function bandRefOf(mel, rms, n, shape, tau) {
  const sorted = Float32Array.from(rms.subarray(0, n)).sort()
  const thr = sorted[Math.floor(n * 0.8)] * 0.5, ref = new Float32Array(NMEL)
  let c = 0
  for (let f = 0; f < n; f++) if (rms[f] >= thr) { for (let m = 0; m < NMEL; m++) ref[m] += mel[f * NMEL + m]; c++ }
  if (!c) return ref
  let level = 0
  for (let m = 0; m < NMEL; m++) { ref[m] /= c; level += ref[m] / NMEL }
  for (let m = 0; m < NMEL; m++) ref[m] = level + ((ref[m] - level) * c + tau * shape[m]) / (c + tau)
  return ref
}

// windowed-sinc resampler (Kaiser-ish via Blackman), any rate -> 16 kHz
const ZC = 10, OS = 32
let kernel = null
function getKernel() {
  if (kernel) return kernel
  const n = ZC * OS
  kernel = new Float32Array(n + 2)
  for (let i = 0; i <= n; i++) {
    const t = i / OS, w = 0.42 + 0.5 * Math.cos(Math.PI * t / ZC) + 0.08 * Math.cos(2 * Math.PI * t / ZC)
    kernel[i] = (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * w
  }
  return kernel
}
export function resample(x, from, to = SR) {
  if (from === to) return x
  const k = getKernel(), ratio = from / to
  const scale = Math.min(1, to / from) * 0.94        // cutoff relative to input Nyquist
  const n = Math.floor(x.length / ratio), out = new Float32Array(n)
  const half = ZC / scale, L = x.length
  for (let i = 0; i < n; i++) {
    const c = i * ratio
    const j0 = Math.max(0, Math.ceil(c - half)), j1 = Math.min(L - 1, Math.floor(c + half))
    let s = 0
    for (let j = j0; j <= j1; j++) {
      const p = Math.abs(j - c) * scale * OS, pi = p | 0, fr = p - pi
      s += x[j] * (k[pi] + (k[pi + 1] - k[pi]) * fr)
    }
    out[i] = s * scale
  }
  return out
}

/** Mono 16 kHz Float32Array from an AudioBuffer-like ({ numberOfChannels, sampleRate, getChannelData }). */
export function monoFrom(buf) {
  const n = buf.length, ch = buf.numberOfChannels
  let x = buf.getChannelData(0)
  if (ch > 1) {
    x = Float32Array.from(x)
    for (let c = 1; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] }
    for (let i = 0; i < n; i++) x[i] /= ch
  }
  return resample(x, buf.sampleRate, SR)
}
