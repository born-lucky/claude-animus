// Forced alignment: places a known phone sequence on the audio by Viterbi search over the acoustic
// model's posteriors. The search graph keeps every dictionary pronunciation of each word, an optional
// pause between words, and lets a unit be skipped at a cost, so the audio decides between variants
// and small G2P / TTS disagreements do not derail the rest of the line.
import { NU, PRIOR_LOG, DUR } from './model.js'
import { UNIT_INDEX, UNITS, isVowel } from './phones.js'

export const ALIGN = {
  priorScale: 0.3,     // how much of the class prior to divide out of the posteriors
  skip: 6,             // cost of skipping one unit of a pronunciation
  pause: 2.5,          // cost of entering a pause between words where the text has none
  pausePunct: 0,       // … where the text has punctuation
  stay: 0.5,           // weight of the duration model (cost of leaving a unit early / overstaying)
  decodeSwitch: 3,     // free decoding (no text): cost of changing unit
  alt: 1,              // per-frame cost of hearing a confusable alternative instead of the dictionary's unit
  mismatch: 0.45        // nats per frame the text may lose to free decoding before it is ignored
}
const SIL = UNIT_INDEX.sil
// Sounds a dictionary and a voice often disagree on (cot/caught, reduced vowels, flapped t): the
// aligner may hear the alternative instead, at a small cost per frame.
const ALT = { ao: ['aa'], aa: ['ao'], ax: ['ih', 'ah'], ih: ['ax'], ah: ['ax'], t: ['d'], iy: ['ih'], uw: ['uh'] }
const ALTS = UNITS.map(u => [UNIT_INDEX[u], ...(ALT[u] || []).map(a => UNIT_INDEX[a])])

/** Emission scores: scaled log-likelihoods, n x NU. */
export function emissions(logPost, n, p = ALIGN) {
  const e = new Float32Array(n * NU)
  for (let f = 0; f < n; f++) for (let u = 0; u < NU; u++) e[f * NU + u] = logPost[f * NU + u] - p.priorScale * PRIOR_LOG[u]
  return e
}

/**
 * tokens: output of g2p(). Returns segments [{ unit, f0, f1, word }] covering frames 0..n, or null
 * when the text has no phones.
 */
export function align(emit, n, tokens, p = ALIGN, o = {}) {
  // ---- graph ----
  const unit = [], preds = [], cost = [], wordOf = []
  const node = (u, w) => { unit.push(u); preds.push([]); cost.push([]); wordOf.push(w); return unit.length - 1 }
  const link = (a, b, c = 0) => { preds[b].push(a); cost[b].push(c) }
  const lead = node(SIL, -1)
  let exits = [[lead, 0]], starts = [lead], pendingPause = false, any = false, w = 0
  const entries = new Set([lead])
  for (const t of tokens) {
    if (t.pause) { pendingPause = true; continue }
    const from = exits.slice()
    if (any) {                                           // optional pause between words
      const s = node(SIL, -1)
      for (const [e, c] of exits) link(e, s, c + (pendingPause ? p.pausePunct : p.pause))
      from.push([s, 0])
    }
    const nextExits = []
    for (const pron of t.prons) {
      let prevNodes = from                                // [node, extra cost] pairs that may precede the next unit
      for (let i = 0; i < pron.units.length; i++) {
        const k = node(UNIT_INDEX[pron.units[i]], w)
        for (const [a, c] of prevNodes) link(a, k, c)
        if (!any) entries.add(k)
        // the next unit may follow k, or skip k (follow k's predecessors at a cost)
        const skipCost = pron.units.length > 1 ? p.skip : Infinity
        prevNodes = [[k, 0], ...(skipCost < Infinity ? prevNodes.filter(([, c]) => c === 0 || i === 0).map(([a, c]) => [a, c + skipCost]) : [])]
      }
      for (const pn of prevNodes) nextExits.push(pn)
    }
    exits = nextExits; any = true; pendingPause = false; w++
  }
  if (!any) return null
  const tail = node(SIL, -1)
  for (const [e, c] of exits) link(e, tail, c)
  const N = unit.length
  // open end (a window of a long line): the audio may stop anywhere in the text
  const finals = o.openEnd ? new Set(unit.keys()) : new Set([tail, ...exits.filter(([, c]) => c === 0).map(([e]) => e)])
  const useAlt = p.alt < 50
  const em = (row, k) => {
    const a = ALTS[unit[k]]
    let e = emit[row + a[0]]
    if (useAlt) for (let j = 1; j < a.length; j++) { const v = emit[row + a[j]] - p.alt; if (v > e) e = v }
    return e
  }
  // ---- Viterbi ----
  // duration model: leaving a unit before its typical minimum costs extra (applied on entry to the next)
  const NEG = -1e30
  let cur = new Float32Array(N).fill(NEG), nxt = new Float32Array(N)
  const back = new Int32Array(n * N), since = new Int32Array(N), sinceN = new Int32Array(N)
  for (const k of entries) cur[k] = em(0, k)
  for (let k = 0; k < N; k++) since[k] = 0
  const minDur = unit.map(u => u === SIL ? 1 : Math.max(2, Math.round(DUR[u][0] - 1.5 * DUR[u][1])))
  for (let f = 1; f < n; f++) {
    const row = f * NU, brow = f * N
    for (let k = 0; k < N; k++) {
      let best = cur[k], arg = k                         // stay
      const pk = preds[k], ck = cost[k]
      for (let j = 0; j < pk.length; j++) {
        const a = pk[j]
        if (cur[a] <= NEG) continue
        const stayed = f - since[a]
        const early = stayed < minDur[a] ? p.stay * (minDur[a] - stayed) : 0
        const s = cur[a] - ck[j] - early
        if (s > best) { best = s; arg = a }
      }
      nxt[k] = best > NEG ? best + em(row, k) : NEG
      back[brow + k] = arg
      sinceN[k] = arg === k ? since[k] : f
    }
    const t = cur; cur = nxt; nxt = t
    since.set(sinceN)
  }
  let end = -1, bestEnd = NEG
  for (const k of finals) if (cur[k] > bestEnd) { bestEnd = cur[k]; end = k }
  if (end < 0) return null
  const path = new Int32Array(n)
  for (let f = n - 1, k = end; f >= 0; f--) { path[f] = k; if (f) k = back[f * N + k] }
  const segs = []
  for (let f = 0; f < n; f++) {
    if (segs.length && segs.at(-1).node === path[f]) segs.at(-1).f1 = f + 1
    else segs.push({ node: path[f], unit: UNITS[unit[path[f]]], f0: f, f1: f + 1, word: wordOf[path[f]] })
  }
  if (o.cum) {                                           // the path's running score, frame by frame (same sums as the search)
    const cum = new Float64Array(n)
    let s = em(0, path[0]), entered = 0
    cum[0] = s
    for (let f = 1; f < n; f++) {
      const k = path[f], a = path[f - 1]
      if (k !== a) {
        const j = preds[k].indexOf(a), stayed = f - entered
        s -= (j >= 0 ? cost[k][j] : 0) + (stayed < minDur[a] ? p.stay * (minDur[a] - stayed) : 0)
        entered = f
      }
      s += em(f * NU, k)
      cum[f] = s
    }
    segs.cum = cum
  }
  if (useAlt) for (const s of segs) {                    // which of the confusable units was it, over the whole segment
    const a = ALTS[unit[s.node]]
    if (a.length < 2) continue
    let best = -Infinity
    for (let j = 0; j < a.length; j++) {
      let sum = j ? -p.alt * (s.f1 - s.f0) : 0
      for (let f = s.f0; f < s.f1; f++) sum += emit[f * NU + a[j]]
      if (sum > best) { best = sum; s.unit = UNITS[a[j]] }
    }
  }
  segs.score = bestEnd / n
  return segs
}

// Long lines: the search above keeps a back-pointer per frame and graph node, O(frames x nodes) memory (a 10 min
// line would need gigabytes). Past LONG frames (or that many cells) the line is aligned in overlapping windows of
// WIN frames: each window gets the next stretch of text with an open end, keeps its path up to a pause (or a word
// boundary) at least MARGIN frames before its end, and the next window starts there. Memory stays one window's worth.
export const LONG = { frames: 3000, cells: 8e6, win: 2500, margin: 500, textFactor: 2 }
const graphSize = tokens => { let k = 2; for (const t of tokens) if (t.prons) for (const pr of t.prons) k += pr.units.length + 1; return k }
const expectedFrames = t => !t.prons || !t.prons.length ? 0 : t.prons[0].units.reduce((s, u) => s + DUR[UNIT_INDEX[u]][0], 0)

export function alignLong(emit, n, tokens, p = ALIGN, L = LONG) {
  if (n <= L.frames && n * graphSize(tokens) <= L.cells) return align(emit, n, tokens, p)
  // word i (as align counts them: every non-pause token) -> index in tokens
  const wordTok = []; tokens.forEach((t, i) => { if (!t.pause) wordTok.push(i) })
  const out = []
  let f0 = 0, ti = 0, w0 = 0, total = 0
  while (f0 < n) {
    const nWin = Math.min(L.win, n - f0), last = f0 + nWin >= n
    // the next stretch of text: about textFactor times what this many frames would hold at a typical pace
    let tj = ti, want = nWin * L.textFactor + 100, have = 0
    while (tj < tokens.length && have < want) have += expectedFrames(tokens[tj++])
    const sub = tokens.slice(ti, tj), allText = tj >= tokens.length
    const em = emit.subarray(f0 * NU, (f0 + nWin) * NU)
    const segs = sub.some(t => t.prons) ? align(em, nWin, sub, p, { openEnd: !(last && allText), cum: true }) : null
    if (!segs) {                                          // no text left: the rest is the free decoding's business
      const rest = decode(em, nWin, p)
      for (const s of rest) out.push({ unit: s.unit, f0: s.f0 + f0, f1: s.f1 + f0, word: -1 })
      total += rest.score * nWin
      f0 += nWin; continue
    }
    let cut = nWin
    if (!last) {
      const lim = nWin - L.margin
      const words = segs.filter(s => s.word >= 0)
      const lastWord = words.length ? words.at(-1).word : -1
      const nWords = sub.filter(t => !t.pause).length
      if (lastWord === nWords - 1 && words.at(-1).f1 <= lim) cut = words.at(-1).f1   // ran out of text early
      else {
        const pause = segs.filter(s => s.word < 0 && s.f0 > 0 && (s.f0 + s.f1) / 2 < lim && (s.f0 + s.f1) / 2 > nWin * 0.3).at(-1)
        if (pause) cut = Math.round((pause.f0 + pause.f1) / 2)
        else {
          const b = segs.filter((s, i) => i > 0 && s.word >= 0 && s.word !== segs[i - 1].word && s.f0 < lim && s.f0 > nWin * 0.3).at(-1)
          cut = b ? b.f0 : lim
        }
      }
    }
    cut = Math.max(1, Math.min(nWin, cut))
    let lastW = -1
    for (const s of segs) {
      if (s.f0 >= cut) break
      out.push({ node: s.node, unit: s.unit, f0: s.f0 + f0, f1: Math.min(s.f1, cut) + f0, word: s.word >= 0 ? s.word + w0 : -1 })
      if (s.word > lastW) lastW = s.word
    }
    total += segs.cum[cut - 1]
    // resume after the last word this window kept
    const nextWord = w0 + lastW + 1
    ti = nextWord < wordTok.length ? wordTok[nextWord] : tokens.length
    w0 = nextWord
    f0 += cut
  }
  // merge neighbours split by a window edge
  const segs = []
  for (const s of out) { const l = segs.at(-1); if (l && l.unit === s.unit && l.word === s.word && l.f1 === s.f0) l.f1 = s.f1; else segs.push(s) }
  segs.score = total / n
  return segs
}

/** No text: best unit sequence by ear alone (Viterbi over a free phone loop with a switching cost). */
export function decode(emit, n, p = ALIGN) {
  let cur = new Float32Array(NU), nxt = new Float32Array(NU)
  const back = new Uint8Array(n * NU)
  for (let u = 0; u < NU; u++) cur[u] = emit[u]
  for (let f = 1; f < n; f++) {
    let bu = 0
    for (let u = 1; u < NU; u++) if (cur[u] > cur[bu]) bu = u
    const sw = cur[bu] - p.decodeSwitch
    for (let u = 0; u < NU; u++) {
      if (cur[u] >= sw) { nxt[u] = cur[u]; back[f * NU + u] = u } else { nxt[u] = sw; back[f * NU + u] = bu }
      nxt[u] += emit[f * NU + u]
    }
    const t = cur; cur = nxt; nxt = t
  }
  let k = 0
  for (let u = 1; u < NU; u++) if (cur[u] > cur[k]) k = u
  const score = cur[k] / n
  const path = new Uint8Array(n)
  for (let f = n - 1; f >= 0; f--) { path[f] = k; if (f) k = back[f * NU + k] }
  const segs = []
  for (let f = 0; f < n; f++) {
    if (segs.length && segs.at(-1).u === path[f]) segs.at(-1).f1 = f + 1
    else segs.push({ u: path[f], unit: UNITS[path[f]], f0: f, f1: f + 1, word: -1 })
  }
  segs.score = score
  return segs
}

// ---------- known phone times (Kokoro's tokens): set the audible edges on the sound ----------
// Measured on af_heart: the token times, minus their constant lag, are already within about 10 ms of most edges, and the
// acoustic model above does not improve on that. What helps is cheap: steps in the 600-3500 Hz energy, which falls when the
// lips close and jumps when they open, and the level itself, which shows where the voice really stops.
export const SNAP = {
  reach: 0.035,        // how far a boundary may move (s)
  reachTeeth: 0.06,    // the same for f and v: their token times are less exact
  step: 8,             // smallest energy step that counts as an edge (dB)
  openAt: { p: -0.034, b: -0.009, m: -0.009, f: 0.018, v: 0.018 },  // where the opening is heard, from the end of the token (p: the rest is breath)
  openAtText: { p: -0.034, b: -0.015, m: -0.015, f: 0, v: 0 },      // the same for the aligner's segments
  minClosed: 0.03,     // shortest lip closure (s)
  quiet: 36,           // dB under the loud parts: no voice
  pause: 0.06,         // shortest silence that rests the mouth, at punctuation
  pauseWord: 0.12,     // ... between two words without any
  stopGap: 0.07        // silence right before a stop's burst is its closure, not a pause
}
const ENV_FPS = 400
const STOPS = new Set(['p', 'b', 't', 'd', 'k', 'g'])
const LIPS = new Set(['p', 'b', 'm', 'f', 'v'])
const opensInto = u => isVowel(u) || u === 'l' || u === 'r' || u === 'y' || u === 'w'

/** Energy of a mono signal in dB every 2.5 ms (10 ms window): mid = 600-3500 Hz, all = everything; rms = 10 ms frames for buildTrack. */
export function envelope(x, sr) {
  const n = Math.max(1, Math.floor(x.length * ENV_FPS / sr)), L = x.length, hop = sr / ENV_FPS, half = 2 * hop
  const biquad = (hz, high) => {                         // 2nd order Butterworth
    const w = 2 * Math.PI * hz / sr, c = Math.cos(w), a = Math.sin(w) / Math.SQRT2, a0 = 1 + a, b = (high ? 1 + c : 1 - c) / a0
    return [b / 2, high ? -b : b, -2 * c / a0, (1 - a) / a0]
  }
  const [h0, h1, h2, h3] = biquad(600, true), [l0, l1, l2, l3] = biquad(3500, false)
  const sum = new Float64Array(L + 1), sumMid = new Float64Array(L + 1)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0
  for (let i = 0; i < L; i++) {
    const v = x[i]
    const y = h0 * (v + x2) + h1 * x1 - h2 * y1 - h3 * y2
    const z = l0 * (y + y2) + l1 * y1 - l2 * z1 - l3 * z2
    x2 = x1; x1 = v; y2 = y1; y1 = y; z2 = z1; z1 = z
    sum[i + 1] = sum[i] + v * v; sumMid[i + 1] = sumMid[i] + z * z
  }
  const mean = (s, c, h) => { const a = Math.max(0, Math.round(c - h)), b = Math.min(L, Math.round(c + h)); return b > a ? (s[b] - s[a]) / (b - a) : 0 }
  const mid = new Float32Array(n), all = new Float32Array(n), rms = new Float32Array(Math.max(1, Math.round(L * 100 / sr)))
  for (let f = 0; f < n; f++) { mid[f] = 10 * Math.log10(mean(sumMid, f * hop, half) + 1e-10); all[f] = 10 * Math.log10(mean(sum, f * hop, half) + 1e-10) }
  for (let f = 0; f < rms.length; f++) rms[f] = Math.sqrt(mean(sum, f * sr / 100, sr / 80))
  const ref = Float32Array.from(all).sort()[Math.floor(n * 0.95)]
  return { n, mid, all, rms, ref }
}

/**
 * Moves the closing and opening of p b m f v next to vowels onto the energy step nearest to where they are expected (in place).
 * segs: timed units in order; openAt: see SNAP; breaks: indices with a possible pause before them. Returns { asked, found }.
 */
export function snapLips(segs, env, openAt, breaks = new Set(), S = SNAP) {
  const { n, mid, ref } = env, K = segs.length, floor = ref - 45
  const edge = (t, sign, reach) => {                      // strongest rise (+1) or fall (-1) near t, nearer ones preferred
    let best = S.step, found = null
    for (let f = Math.max(4, Math.ceil((t - reach) * ENV_FPS)), e = Math.min(n - 5, (t + reach) * ENV_FPS); f <= e; f++) {
      let up = 0, dn = 0
      for (let i = 1; i <= 4; i++) { up += Math.max(floor, mid[f + i]); dn += Math.max(floor, mid[f - i]) }
      const d = (f / ENV_FPS - t) / (2 * reach), v = sign * (up - dn) / 4 * (1 - d * d)
      if (v > best) { best = v; found = f / ENV_FPS }
    }
    return found
  }
  let asked = 0, found = 0
  for (let i = 0; i < K; i++) {
    const s = segs[i]
    if (!LIPS.has(s.unit)) continue
    const prev = segs[i - 1], next = segs[i + 1], reach = s.unit === 'f' || s.unit === 'v' ? S.reachTeeth : S.reach
    if (prev && isVowel(prev.unit) && !breaks.has(i)) {
      asked++
      const t = edge(s.t0, -1, reach)
      if (t != null) { found++; s.t0 = prev.t1 = Math.max(prev.t0 + 0.02, t) }
    }
    if (next && opensInto(next.unit) && !breaks.has(i + 1)) {
      asked++
      const want = Math.max(s.t0 + S.minClosed, s.t1 + openAt[s.unit]), t = edge(want, 1, reach)
      if (t != null) found++
      s.t1 = next.t0 = Math.max(s.t0 + S.minClosed, Math.min(next.t1 - 0.02, t ?? want))
    }
  }
  return { asked, found }
}

/**
 * known: { units, breaks } from unitsFromTokens(); env: envelope(). Returns { segs, found, asked } (segs: [{ unit, t0, t1, stress, word }]
 * with 'sil' for real pauses, found / asked: lip edges heard / expected), or null when the times cannot belong to this sound.
 */
export function snapToSound({ units, breaks }, env, duration, S = SNAP) {
  const { n, all, ref } = env, K = units.length
  if (!Number.isFinite(ref)) return null   // broken samples
  // quiet stretches [from, to] in seconds
  const quiet = []
  for (let f = 0; f < n;) {
    if (all[f] >= ref - S.quiet) { f++; continue }
    let e = f
    while (e < n && all[e] < ref - S.quiet) e++
    if (e - f >= 12) quiet.push([f / ENV_FPS, e >= n ? duration : e / ENV_FPS])
    f = e
  }
  const soundStart = quiet.length && quiet[0][0] === 0 ? quiet[0][1] : 0
  const soundEnd = quiet.length && quiet.at(-1)[1] >= duration ? quiet.at(-1)[0] : duration
  if (units[K - 1].t1 < soundEnd - 0.6 || units[K - 1].t0 > duration + 0.1 || units[0].t0 > soundStart + 0.6) return null
  const segs = units.map(u => ({ ...u }))
  const { asked, found } = snapLips(segs, env, S.openAt, breaks, S)
  // ---- pauses, and both ends of the speech ----
  const out = []
  const first = segs[0], last = segs[K - 1]
  const lead = STOPS.has(first.unit) ? soundStart - S.stopGap : soundStart - 0.01
  first.t0 = Math.max(0, Math.min(lead, first.t1 - S.minClosed))
  for (let i = 0; i < K; i++) {
    const s = segs[i], next = segs[i + 1]
    out.push(s)
    if (!next) break
    if (next.word === s.word) continue
    let q = null
    for (const [a, b] of quiet) {
      const lo = Math.max(a, s.t0 + S.minClosed), hi = Math.min(b, next.t1) - (STOPS.has(next.unit) ? S.stopGap : 0)
      if (hi - lo >= (breaks.has(i + 1) ? S.pause : S.pauseWord) && (!q || hi - lo > q[1] - q[0])) q = [lo, hi]
    }
    if (!q) continue
    s.t1 = q[0]; next.t0 = q[1]; next.t1 = Math.max(next.t1, q[1] + S.minClosed)
    out.push({ unit: 'sil', t0: q[0], t1: q[1], word: -1 })
  }
  last.t1 = Math.max(last.t0 + S.minClosed, Math.min(duration, soundEnd))
  for (let i = 1; i < out.length; i++) {                  // a moved edge pushes what follows; no sound is lost
    const s = out[i]
    if (s.t0 < out[i - 1].t1) s.t0 = out[i - 1].t1
    if (s.t1 < s.t0 + 0.01) s.t1 = Math.min(Math.max(duration, s.t0), s.t0 + 0.01)
  }
  return { segs: out.filter(s => s.t1 > s.t0), found, asked }
}
