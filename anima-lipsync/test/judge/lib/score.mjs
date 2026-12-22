// The judge. Input: a session (what was heard, frame by frame what was drawn). It never reads what the lip sync code says it does.
// session = { app, info:{poses}, lines:[{ id, group, voice:[{ fix, a, b, at }], cut?, start, next? }], frames:[[epochMs, gap, width, height, morphs, mode], ...] }
//   voice: samples a..b of a fixture whose first sample is heard at epoch ms `at`.  gap/width/height in mm of the inner lip rim.
import { truth, isVowel, isOpen, isRound, isLips, isTeeth } from './truth.mjs'

export const LIMITS = { closed: 0.08, frame: 1000 / 60 }   // lips count as shut under 8 % of her open mouth (Fcl_MTH_A = 1): 1.8 mm on the model, about half a pixel at her normal size
const med = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN
const pct = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN

/** Landmarks and envelope of a line on the wall clock (ms). */
export function heard(line) {
  const marks = [], phones = [], open = [], env = []; let vowels = 0
  const v0 = line.voice[0].at, stop = line.cut ?? Infinity
  line.voice.forEach((p, i) => {
    const t = truth(p.fix), off = p.at - p.a / t.rate * 1000, lo = p.a / t.rate, hi = p.b / t.rate, inn = x => x >= lo - 1e-6 && x < hi && off + x * 1000 < stop
    for (const m of t.marks) if (inn(Math.max(0, m.t)) && !(m.kind === 'end' && i < line.voice.length - 1)) marks.push({ ...m, t: off + m.t * 1000, t0: off + m.t0 * 1000, t1: off + m.t1 * 1000 })
    for (const q of t.phones) if (inn(q.t0)) { phones.push({ c: q.c, t0: off + q.t0 * 1000, t1: off + Math.min(q.t1, hi) * 1000 }); if (isVowel(q.c)) vowels++ }
    for (const q of t.open) if (inn(q.t0) && inn(q.t1)) open.push({ t0: off + q.t0 * 1000, t1: off + q.t1 * 1000 })
    for (let k = Math.round(lo * 100); k < Math.min(t.env.length, hi * 100); k++) { const j = Math.round((off + k * 10 - v0) / 10); if (j >= 0 && off + k * 10 < stop) env[j] = t.env[k] }
  })
  const lastP = line.voice.at(-1), lt = truth(lastP.fix)
  const end = Math.min(stop, lastP.at + (Math.min(lt.end, lastP.b / lt.rate) - lastP.a / lt.rate) * 1000)
  return { start: v0, end, marks, phones, open, vowels, env: Array.from(env, v => v || 0) }
}

// ---- the mouth a listener would roughly expect, only used to find which movement belongs to which sound
const GAP = { a: 1, æ: 1, ɑ: 1, ɐ: 0.7, ʌ: 0.7, ɔ: 0.8, o: 0.7, e: 0.6, ɛ: 0.6, ɜ: 0.45, ɚ: 0.4, ə: 0.45, ɪ: 0.3, i: 0.3, ᵻ: 0.3, u: 0.25, ʊ: 0.25, w: 0.15 }
const expectGap = c => c === '_' ? 0 : isLips(c) ? 0 : isTeeth(c) ? 0.1 : GAP[c] ?? 0.25
const expectWide = c => 'wuʊoɔ'.includes(c) ? 0 : 'iɪeɛszᵻæ'.includes(c) ? 1 : 0.6
const shutness = g => Math.exp(-g * g / 0.01)   // 1 = lips shut
function expected(h, from, n) {
  const g = new Float32Array(n), w = new Float32Array(n).fill(0.6)
  for (const p of h.phones) for (let k = Math.max(0, Math.round((p.t0 - from) / 10)); k < Math.min(n, Math.round((p.t1 - from) / 10)); k++) { g[k] = expectGap(p.c); w[k] = expectWide(p.c) }
  for (const m of h.marks) if (m.kind === 'closure') for (let k = Math.max(0, Math.round((m.t0 - from) / 10)); k <= Math.min(n - 1, Math.round((m.t1 - from) / 10)); k++) g[k] = 0
  const smooth = x => { const o = new Float32Array(n); for (let k = 0; k < n; k++) { let s = 0, c = 0; for (let j = -6; j <= 6; j++) if (k + j >= 0 && k + j < n) { const e = Math.exp(-j * j / 12.5); s += e * x[k + j]; c += e } o[k] = s / c } return o }
  const raw = smooth(g), top = Math.max(0.3, pct([...raw], 0.95)), sg = raw.map(v => Math.min(1, v / top)); return [sg, smooth(w), sg.map(shutness)]
}
/** Dynamic time warping, both ends fixed; for every index of A the matching index of B. The mouth may run at a third to three times
 *  the speed of the voice; it may only stand still where both are silent, so a sound can never be matched to a parked mouth. */
const STEPS = [[1, 1, 0], [1, 2, 0.06], [2, 1, 0.06], [1, 3, 0.14], [3, 1, 0.14]]
function warp(A, B) {
  const n = A[0].length, m = B[0].length, D = new Float64Array(n * m).fill(1e9), S = new Uint8Array(n * m), C = new Float64Array(n * m)
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const k = i * m + j, c = C[k] = Math.abs(A[0][i] - B[0][j]) + 0.4 * Math.abs(A[1][i] - B[1][j]) + 0.5 * Math.abs(A[2][i] - B[2][j])
    if (!i && !j) { D[k] = c; continue }
    STEPS.forEach(([a, b, extra], q) => { if (i < a || j < b) return; const p = k - a * m - b, v = D[p] + (a > 1 || b > 1 ? (c + C[k - (a > 1 ? m : 0) - (b > 1 ? 1 : 0)]) * Math.max(a, b) / 2 : c) + extra; if (v < D[k]) { D[k] = v; S[k] = q } })
    if (A[2][i] > 0.9 && B[2][j] > 0.5) { if (i && D[k - m] + c + 0.01 < D[k]) { D[k] = D[k - m] + c + 0.01; S[k] = 5 } if (j && D[k - 1] + c + 0.01 < D[k]) { D[k] = D[k - 1] + c + 0.01; S[k] = 6 } }
  }
  if (D[n * m - 1] >= 1e9) return null
  const pts = []; let i = n - 1, j = m - 1
  for (;;) { pts.push([i, j]); if (!i && !j) break; const s = S[i * m + j], [a, b] = s === 5 ? [1, 0] : s === 6 ? [0, 1] : STEPS[s]; i -= a; j -= b }
  pts.reverse(); const out = new Float64Array(n); let q = 0
  for (let i = 0; i < n; i++) { while (q < pts.length - 2 && pts[q + 1][0] <= i) q++; const [a, b] = [pts[q], pts[q + 1] ?? pts[q]]; out[i] = b[0] === a[0] ? a[1] : a[1] + (b[1] - a[1]) * (i - a[0]) / (b[0] - a[0]) }
  return out
}

/** Score one line. open = her open mouth in mm. */
export function scoreLine(line, frames, open) {
  const h = heard(line), thr = LIMITS.closed * open, until = Math.min(line.next ?? Infinity, h.end + 15000)
  const F = frames.filter(f => f[0] >= line.start - 600 && f[0] < until)
  const r = { id: line.id, group: line.group, marks: [], voiceSec: (h.end - h.start) / 1000 }
  if (F.length < 10) return { ...r, error: 'no frames' }
  const T = F.map(f => f[0]), G = F.map(f => Math.max(0, f[1]))
  const at = (X, t) => { let a = 0, b = T.length - 1; if (t <= T[0]) return X[0]; if (t >= T[b]) return X[b]; while (b - a > 1) { const c = (a + b) >> 1; if (T[c] <= t) a = c; else b = c } return X[a] + (X[b] - X[a]) * (t - T[a]) / Math.max(1e-6, T[b] - T[a]) }
  const W = F.map(f => f[2])
  // ---- rest: the mouth before the line, and when it is back there
  const idle = med(G.filter((_, i) => T[i] < line.start - 20)), calm = Math.max(thr, Number.isFinite(idle) ? idle : 0) + 0.05 * open
  let last = -1; for (let i = 0; i < T.length; i++) if (T[i] >= line.start && G[i] > calm) last = i
  r.moved = last >= 0
  r.restMs = last < 0 ? null : (T[Math.min(last + 1, T.length - 1)] - h.end)
  r.restOpen = last === T.length - 1   // never came to rest before the next line
  // ---- which mouth movement belongs to which sound
  const from = Math.min(h.start - 300, line.start - 300), obsEnd = Math.min(T.at(-1), Math.max(h.end, last >= 0 ? T[last] : 0) + 300)
  const nA = Math.round((h.end + 300 - from) / 10), nB = Math.max(20, Math.round((obsEnd - from) / 10))
  const gb = Float32Array.from({ length: nB }, (_, k) => at(G, from + k * 10)), wb = Float32Array.from({ length: nB }, (_, k) => at(W, from + k * 10))
  const g95 = Math.max(pct([...gb], 0.95), 0.15 * open), w0 = pct([...wb], 0.05), w1 = Math.max(w0 + 1, pct([...wb], 0.95))
  const gn = gb.map(v => Math.min(1, v / g95)), map = warp(expected(h, from, nA), [gn, wb.map(v => Math.max(0, Math.min(1, (v - w0) / (w1 - w0)))), gn.map(shutness)]) ?? Float64Array.from({ length: nA }, (_, k) => k * (nB - 1) / (nA - 1))
  const mapped = t => { const k = Math.max(0, Math.min(nA - 1, (t - from) / 10)), i = Math.floor(k); return from + 10 * (map[i] + (map[Math.min(nA - 1, i + 1)] - map[i]) * (k - i)) }
  const STEP = 2.5, look = (X, a, b) => Float32Array.from({ length: Math.max(1, Math.round((b - a) / STEP)) }, (_, k) => at(X, a + k * STEP))
  /** half-level hump (sign 1) or dip (sign -1) of X near c: { t0, t1, left, right } in ms, or null when there is none */
  const bump = (X, c0, c1, reach, sign, least, side = 180) => {
    const a = c0 - reach - side, x = look(X, a, c1 + reach + side).map(v => v * sign), i0 = Math.round((c0 - reach - a) / STEP), i1 = Math.min(x.length - 1, Math.round((c1 + reach - a) / STEP)), mid = ((c0 + c1) / 2 - a) / STEP
    let m = i0; for (let k = i0; k <= i1; k++) if (x[k] > x[m] + 1e-3 || Math.abs(x[k] - x[m]) <= 1e-3 && Math.abs(k - mid) < Math.abs(m - mid)) m = k
    const s = Math.round(side / STEP); let L = 1e9, R = 1e9; for (let k = m; k >= Math.max(0, m - s); k--) L = Math.min(L, x[k]); for (let k = m; k <= Math.min(x.length - 1, m + s); k++) R = Math.min(R, x[k])
    const l = x[m] - L, q = x[m] - R, okL = l >= least, okR = q >= least; if (!okL && !okR) return null
    const lvl = x[m] - Math.min(okL ? l : 1e9, okR ? q : 1e9) / 2; let i = m, j = m; while (i > 0 && x[i] > lvl) i--; while (j < x.length - 1 && x[j] > lvl) j++
    return { t0: a + i * STEP, t1: a + j * STEP, left: okL, right: okR, top: x[m] * sign }
  }
  for (const m of h.marks) {
    const o = { kind: m.kind, phones: m.phones.join(''), n: m.n, t: m.t - h.start, err: null }
    const c0 = mapped(m.t0), c1 = mapped(m.t1)
    if (m.kind === 'closure' || m.kind === 'teeth') {
      const e = bump(G, c0, c1, 60, -1, 0.1 * open)
      if (e) { const edge = m.edge === 'mid' && !(e.left && e.right) ? e.left ? 'shut' : 'open' : m.edge; o.err = (edge === 'open' ? e.right ? e.t1 - m.t1 : NaN : edge === 'shut' ? e.left ? e.t0 - m.t0 : NaN : (e.t0 + e.t1) / 2 - (m.t0 + m.t1) / 2) }
      if (!Number.isFinite(o.err)) o.err = null
      if (m.kind === 'closure') {
        const run = (a, b) => { let best = 0, k = 0; for (let i = 0; i < T.length; i++) if (T[i] >= a && T[i] <= b) { k = G[i] <= thr ? k + 1 : 0; best = Math.max(best, k) } return best }
        o.low = Math.min(...G.filter((_, i) => T[i] >= m.t0 - 8 && T[i] <= m.t1 + 8), 99) / open
        o.shut = run(m.t0 - 8, m.t1 + 8); o.shutAnywhere = run(c0 - 80, c1 + 80)
      }
    } else if (m.kind === 'vowel') {
      const c = mapped(m.t), e = bump(G, c, c, 70, 1, 0.1 * open); if (e && e.left && e.right) o.err = (e.t0 + e.t1) / 2 - m.t
      if (e && !(e.left && e.right)) o.err = null
    } else if (m.kind === 'round') {
      const c = mapped(m.t), e = bump(W, c, c + 60, 80, -1, 4); if (e && e.left) o.err = e.t0 - m.t
    } else if (m.kind === 'start') {
      const c = mapped(m.t), a = c - 200, x = look(G, a, c + 250); let lo = 0; const top = Math.max(...x.slice(80))
      for (let k = 0; k < 110; k++) if (x[k] <= x[lo] + 0.01 * open) lo = k
      if (top - x[lo] >= 0.12 * open) { const lvl = x[lo] + 0.12 * open; let k = lo; while (k < x.length - 1 && x[k] < lvl) k++; o.err = a + k * STEP - m.t }
    } else if (m.kind === 'end') { o.err = null }
    r.marks.push(o)
  }
  // ---- whole line: mouth opening against the loudness of the vowels
  const n = h.env.length, e = h.env, mean = a => a.reduce((x, y) => x + y, 0) / a.length; let best = -2, lag = 0; const ro = []
  const corr = d => { const y = Array.from({ length: n }, (_, k) => at(G, h.start + k * 10 + d)), me = mean(e), my = mean(y); let a = 0, b = 0, c = 0; for (let k = 0; k < n; k++) { const u = e[k] - me, v = y[k] - my; a += u * v; b += u * u; c += v * v } return a / Math.sqrt(b * c + 1e-9) }
  const far = Math.min(1000, Math.round((h.end - h.start) * 0.03) * 10)   // a short line cannot tell a large lag from a different word
  for (let d = -far; d <= far; d += 10) { const c = corr(d); ro.push(c); if (c > best) { best = c; lag = d } }
  const k = (lag + far) / 10; if (k > 0 && k < ro.length - 1) { const [a, b, c] = [ro[k - 1], ro[k], ro[k + 1]], q = a - 2 * b + c; if (q) lag += 10 * 0.5 * (a - c) / q }
  r.lagMs = Math.round(lag); r.lagR = +best.toFixed(2); r.r0 = +corr(0).toFixed(2)
  // ---- calmness while she speaks
  const lipsAt = h.marks.filter(m => m.kind === 'closure' || m.kind === 'teeth').map(m => mapped((m.t0 + m.t1) / 2))   // one short dip there is a real p, b, m, f or v
  const S = F.map((f, i) => i).filter(i => T[i] >= h.start && T[i] <= h.end); let dir = 1, ext = G[S[0]] ?? 0, turns = 0, spikes = 0
  for (const i of S) { const g = G[i]; if (dir > 0 ? g > ext : g < ext) ext = g; else if (Math.abs(g - ext) > thr) { turns++; dir = -dir; ext = g }
    if (i > 0 && i < G.length - 1) { const a = g - G[i - 1], b = g - G[i + 1]; if (a * b > 0 && Math.min(Math.abs(a), Math.abs(b)) > 0.3 * open && !(a < 0 && lipsAt.some(t => Math.abs(t - T[i]) < 60))) spikes++ } }
  r.cyclesPerSec = +(turns / 2 / r.voiceSec).toFixed(2); r.vowelsPerSec = +(h.vowels / r.voiceSec).toFixed(2); r.spikes = spikes
  r.vowelsShown = h.open.filter(v => Math.max(0, ...G.filter((_, i) => T[i] >= v.t0 - 40 && T[i] <= v.t1 + 40)) >= 0.25 * open).length; r.vowelsOpen = h.open.length
  const dt = S.slice(1).map((i, q) => T[i] - T[S[q]]); r.fps = +(1000 / mean(dt)).toFixed(1); r.worstFrameMs = Math.max(...dt)
  r.idleGap = +(idle / open).toFixed(3); r.peak = +(Math.max(...S.map(i => G[i])) / open).toFixed(2); r.modes = [...new Set(F.map(f => f[5]).filter(Boolean))].join('+')
  return r
}

const TIMED = ['closure', 'teeth', 'vowel', 'start']   // rounding is listed on its own: lips round early in natural speech, so its onset has no sharp true time
export function summary(rows) {
  const ok = rows.filter(r => !r.error), M = ok.flatMap(r => r.marks), stat = (list) => { const e = list.filter(m => m.err !== null).map(m => m.err), a = e.map(Math.abs); return { n: list.length, measured: e.length, median: Math.round(med(a)), p95: Math.round(pct(a, 0.95)), bias: Math.round(med(e)) } }
  const kinds = Object.fromEntries([...TIMED, 'round'].map(k => [k, stat(M.filter(m => m.kind === k))]))
  const C = M.filter(m => m.kind === 'closure'), count = f => C.reduce((s, m) => s + (f(m) ? m.n : 0), 0), nC = count(() => true), share = x => +(100 * x / Math.max(1, nC)).toFixed(1)
  const rest = ok.filter(r => r.restMs !== null).map(r => r.restMs), sec = ok.reduce((s, r) => s + r.voiceSec, 0)
  return {
    lines: ok.length, voiceSec: +sec.toFixed(1), failed: rows.filter(r => r.error).map(r => r.id),
    sync: stat(M.filter(m => TIMED.includes(m.kind))), kinds,
    lineLag: { median: Math.round(med(ok.map(r => r.lagMs))), absMedian: Math.round(med(ok.map(r => Math.abs(r.lagMs)))), worst: ok.reduce((a, r) => Math.abs(r.lagMs) > Math.abs(a) ? r.lagMs : a, 0), rAtZero: +med(ok.map(r => r.r0)).toFixed(2), rBest: +med(ok.map(r => r.lagR)).toFixed(2) },
    lips: { phones: nC, shutPct: share(count(m => m.shut >= 1)), shut2Pct: share(count(m => m.shut >= 2)), at4Pct: share(count(m => m.low <= 0.04)), at15Pct: share(count(m => m.low <= 0.15)), anyTimePct: share(count(m => m.shutAnywhere >= 1)) },
    vowelsShownPct: +(100 * ok.reduce((s, r) => s + r.vowelsShown, 0) / Math.max(1, ok.reduce((s, r) => s + r.vowelsOpen, 0))).toFixed(1),
    rest: { median: Math.round(med(rest)), max: Math.round(Math.max(...rest)), min: Math.round(Math.min(...rest)), within100: rest.filter(v => Math.abs(v) <= 100).length, of: rest.length },
    calm: { cyclesPerSec: +med(ok.map(r => r.cyclesPerSec)).toFixed(2), vowelsPerSec: +med(ok.map(r => r.vowelsPerSec)).toFixed(2), spikesPerMin: +(60 * ok.reduce((s, r) => s + r.spikes, 0) / sec).toFixed(1) },
    fps: +med(ok.map(r => r.fps)).toFixed(1), worstFrameMs: Math.max(...ok.map(r => r.worstFrameMs)), modes: [...new Set(ok.map(r => r.modes))].join(', ')
  }
}
export const scoreSession = s => s.lines.filter(l => l.voice.length).map(l => scoreLine(l, s.frames, s.info.poses.Fcl_MTH_A[0] - s.info.poses.neutral[0]))
