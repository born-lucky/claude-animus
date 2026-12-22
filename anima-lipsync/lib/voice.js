// VOICE-1: her mouth on the voice heard from another process (a voice program plays the sound, see README.md: begin / piece /
// sync / end / stop). Each piece of a spoken line is analysed as it arrives and laid on the line's clock; the mouth gets
// one composite track per line, sampled at the moment being heard. No DOM and no three.js here, and the clock is passed
// in, so tests run it in node.
//   const v = createVoice({ lips, hooks: { ready, mime, first, quiet, log } })
//   v.on(message)    // from the main process: { kind, line, sent, ..., audio }
//   v.mime(l)        // a silent mime wants to play: true = not now (this line is really spoken; kept or dropped)
//   hooks.ready()    // a line is about to be heard: the page calls v.start(), then v.tick() until it returns false
//   v.hush()         // the mouth rests for the remainder of the line
import { VISEMES } from './lipsync/index.js'

export const T = {
  LEAD: 250,        // the page is told this long before the first sound (state 'speaking', eyes to the front)
  NEAR: 130,        // her resting smile gives way this long before the first sound
  EASE: 60,         // any change that would show as a jump is blended over this time
  FRAME: 20,        // the last blended value is on her face before the mouth is handed back
  TAIL: 30,         // the last moments of a piece go to rest, so nothing is cut off open
  SLEW: 0.3, SMALL: 80,   // a correction up to SMALL ms is caught up at SLEW ms per ms; a larger one is a blended step
  SILENCE: 250,     // how long a larger step may wait for a silent moment
  HOLD: 600,        // a gap between two lines up to this long stays in the speaking state
  GRACE: 300, GAP: 1500,   // without `end`: over this long after the last piece, or after the newest one while more are due
  NO_PIECE: 4000,   // `begin` without a piece: the mime may play
  KEEP: 2000,       // a mime of the same words is dropped until this long after the line (after that the main process decides: voicefeed.js)
  AHEAD: 120000, PAST: 1000,   // an `at` outside these bounds is not believable
}

// The same comparison as sameLine in voicefeed.cjs; two texts with the same words are the same line.
export function sameLine(a, b) {
  const n = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const x = n(a), y = n(b); if (!x || !y) return false
  return x === y || (x.length > 24 && y.length > 24 && (x.startsWith(y.slice(0, 24)) || y.startsWith(x.slice(0, 24))))
}

export function toFloat(audio) {   // s16le bytes (ArrayBuffer or a view of one) -> Float32Array
  if (!audio) return new Float32Array(0)
  const b = audio instanceof ArrayBuffer ? new Uint8Array(audio) : new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength)
  const n = b.length >> 1, out = new Float32Array(n), d = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let i = 0; i < n; i++) out[i] = d.getInt16(i * 2, true) / 32768
  return out
}

const rest = o => { for (const v of VISEMES) o[v] = 0; o.sil = 1; return o }
const mix = (o, x, k) => { for (const v of VISEMES) o[v] += ((x[v] || 0) - o[v]) * k; return o }
const smooth = x => (x = Math.max(0, Math.min(1, x)), x * x * (3 - 2 * x))

export function createVoice({ lips, hooks = {}, now = () => performance.now(), wall = () => Date.now(), later = (f, ms) => setTimeout(f, ms), cancel = id => clearTimeout(id) }) {
  const lines = new Map()   // id -> line; kept for KEEP after it is over, for v.mime()
  let cur = null, active = false, asked = false, timer = null, order = 0, holdFrom = 0, offset = wall() - now()
  const tmp = {}

  // ---- clock: epoch ms -> page clock, once, on arrival (a later jump of the system clock changes nothing) ----
  function place(at, sent) {
    if (!Number.isFinite(at)) return null
    const w = wall(), t = now(), jumped = Math.abs(w - t - offset) > 1000, lag = w - sent
    offset = w - t
    const base = lag < -50 || jumped && lag > 1000 ? sent : w   // the clock was moved while the message was on its way
    const p = t + at - base
    return p > t + T.AHEAD ? null : p
  }

  // ---- pieces on the line's clock ----
  const off = (p, t) => p.skew ? Math.sign(p.skew) * Math.max(0, Math.abs(p.skew) - T.SLEW * (t - p.skewAt)) : 0
  const goal = p => p.step ? p.step.start : p.start
  const pieces = l => [...l.pieces.values()].sort((a, b) => a.seq - b.seq)
  const firstAt = l => Math.min(...pieces(l).map(goal))
  const lastEnd = l => Math.max(...pieces(l).map(p => goal(p) + p.dur * 1000))
  const complete = l => { const ps = pieces(l); return ps.some(p => p.last) || l.count > 0 && ps.length >= l.count }
  const overAt = l => l.endAt != null ? Math.min(l.endAt, lastEnd(l) + 1000) : lastEnd(l) + (complete(l) ? T.GRACE : T.GAP)

  function raw(l, t, o) {   // what the mouth should show at page time t, before blending
    rest(o)
    if (l.cut) return o
    let under = false
    for (const p of l.sorted) {
      if (!p.track) continue
      const s = p.start + off(p, t), e = Math.min(s + p.dur * 1000, l.endAt ?? Infinity), pre = (p.track.pre || 0) * 1000   // the mouth moves a little before the sound
      if (t < s - pre || t >= e) continue
      p.track.sample((t - s) / 1000, tmp)
      mix(o, tmp, Math.min(1, (e - t) / T.TAIL) * (under ? smooth((t - s + pre) / (pre || T.TAIL)) : 1))
      under = true
    }
    return o
  }
  function value(l, t, o) {
    raw(l, t, o)
    if (l.fade && t < l.fade.t + T.EASE) { const k = 1 - smooth((t - l.fade.t) / T.EASE); mix(o, l.fade.from, k) }
    return o
  }
  function change(l, fn) {   // a change of the line that may show: blend from what is on her face now
    const t = now(), shown = value(l, t, {}), before = raw(l, t, {})
    fn()
    const after = raw(l, t, {})
    if (VISEMES.some(v => Math.abs(before[v] - after[v]) > 0.02)) l.fade = { from: shown, t }
  }
  function composite(l, t0) {
    const rel = p => (p.start - t0) / 1000
    return {
      get duration() { return Math.max(0, (lastEnd(l) - t0) / 1000) },
      get segments() { return l.sorted.flatMap(p => p.track ? (p.track.segments || []).map(s => ({ ...s, t0: s.t0 + rel(p), t1: s.t1 + rel(p) })) : []) },
      get mode() { const p = l.sorted.find(p => p.track); return p && p.track.mode || 'voice' },
      sample: (t, o = {}) => value(l, t0 + t * 1000, o)
    }
  }
  function move(l, p, to) {
    const t = now(), at = p.start + off(p, t), d = to - at
    if (Math.abs(to - goal(p)) < 1 && !p.step) return
    if (t < at && t < to) { p.start = to; p.skew = 0; p.step = null }
    else if (Math.abs(d) <= T.SMALL) { p.start = to; p.skew = -d; p.skewAt = t; p.step = null }
    else if (t < at || t < to) change(l, () => { p.start = to; p.skew = 0; p.step = null })   // not heard yet, or heard already: no waiting
    else p.step = { start: to, by: t + T.SILENCE }
  }
  function steps(l, t) {
    for (const p of l.sorted) if (p.step && (t >= p.step.by || raw(l, t, {}).sil > 0.8)) change(l, () => { p.start = p.step.start; p.skew = 0; p.step = null })
  }

  // ---- messages ----
  function lineOf(m) {
    let l = lines.get(m.line)
    if (!l) { l = { id: m.line, order: ++order, text: '', given: false, count: 0, at: now(), pieces: new Map(), sorted: [], endAt: null, over: 0, cut: false, fade: null, held: null, silent: false, nodded: false }; lines.set(m.line, l); if (hooks.quiet && hooks.quiet()) l.cut = true }
    return l
  }
  async function analyse(p, pcm, rate, phones) {
    try {
      if (lips.analyzeVoice) return await lips.analyzeVoice(pcm, rate, p.text, phones)
      return await lips.analyze({ length: pcm.length, numberOfChannels: 1, sampleRate: rate, duration: p.dur, getChannelData: () => pcm }, p.text)
    } catch (e) { if (hooks.log) hooks.log('voice: analysis failed', e && e.message); try { return lips.fromText(p.text, p.dur) } catch { return null } }
  }
  function onPiece(l, m) {
    if (!l.given) l.text = (l.text + ' ' + (m.text || '')).trim()   // `begin` was missed: the words so far
    if (l.cut || l.pieces.has(m.seq)) return
    const pcm = toFloat(m.audio), rate = m.rate > 0 ? m.rate : 24000, dur = (pcm.length || m.samples || 0) / rate, start = place(m.at, m.sent)
    if (start == null || !(dur > 0) || start + dur * 1000 < now() - T.PAST) { if (hooks.log) hooks.log('voice: piece dropped', m.line, m.seq); return }
    const p = { seq: m.seq, text: m.text || '', start, dur, last: !!m.last, track: null, skew: 0, skewAt: 0, step: null, synced: false, readyAt: 0 }
    l.pieces.set(m.seq, p); l.sorted = pieces(l); l.over = 0; l.held = null; l.silent = false
    analyse(p, pcm, rate, m.phones || null).then(tr => { if (tr && !l.cut) change(l, () => { p.track = tr; p.readyAt = now() }) })
  }
  function onSync(l, m) {
    const p = l.pieces.get(m.seq), to = place(m.at, m.sent)
    if (!p || to == null || l.cut) return
    const d = to - goal(p)
    move(l, p, to); p.synced = true
    if (to + p.dur * 1000 > now()) l.over = 0   // the speakers opened late: the line is still to be heard
    let prev = p   // one stream: what was queued behind it is late by the same amount, until its own sync says otherwise
    if (d > 0) for (const q of l.sorted) if (q.seq > p.seq && !q.synced) { const lap = goal(prev) + prev.dur * 1000 - goal(q); if (lap > 0) move(l, q, goal(q) + Math.min(d, lap)); prev = q }
  }
  function cut(l) { l.held = null; if (!l.cut) change(l, () => { l.cut = true }) }
  function on(m) {
    if (!m || typeof m !== 'object' || !m.line) return
    if (m.kind === 'begin') { const l = lineOf(m); l.text = String(m.text || ''); l.given = true; l.count = Number(m.pieces) || 0 }
    else if (m.kind === 'piece') onPiece(lineOf(m), m)
    else {
      const l = lines.get(m.line); if (!l) return
      if (m.kind === 'sync') onSync(l, m)
      else if ((m.kind === 'stop' || m.kind === 'end') && !l.pieces.size && !l.cut) { release(l); finish(l) }   // announced, but no sound came: a silent line after all
      else if (m.kind === 'stop') cut(l)
      else if (m.kind === 'end') { const at = place(m.at, m.sent) ?? now(); change(l, () => { l.endAt = at }) }
    }
    check()
  }

  // ---- which line, and when ----
  const live = l => !l.cut && !l.over && l.pieces.size > 0
  const heard = l => { const t = now(); return live(l) && t < overAt(l) && t < lastEnd(l) }
  function next(within) {   // the line to play now: the newest one already sounding, else the first one due
    const t = now(), c = [...lines.values()].filter(l => l !== cur && heard(l) && firstAt(l) <= t + within).sort((a, b) => firstAt(a) - firstAt(b))
    return c.filter(l => firstAt(l) <= t).pop() || c[0] || null
  }
  function finish(l) { if (!l.over) l.over = now() }
  function play(l, from) {
    const t0 = now()
    if (from && from.sil < 0.98) l.fade = { from, t: t0 }
    cur = l
    lips.start(composite(l, t0), () => (now() - t0) / 1000)
  }
  function onFace() {   // the mouth as it is now, in visemes (a mime being replaced, or one still easing back)
    const s = lips.state ? lips.state() : null, o = rest({}); if (!s) return null
    if (s.visemes) return mix(o, s.visemes, 1)
    const c = s.cur || {}; o.aa = c.aa || 0; o.I = c.ih || 0; o.U = c.ou || 0; o.E = c.ee || 0; o.O = c.oh || 0
    o.sil = Math.max(0, 1 - o.aa - o.I - o.U - o.E - o.O); return o
  }
  function start() {
    asked = false
    const from = onFace(), l = next(T.LEAD + 50)
    active = true; holdFrom = now()
    if (l) play(l, from); else if (lips.state && lips.state().talking) lips.stop()
  }
  function tick() {   // every few ms while the page is in the speaking state; false: nothing more to say
    if (!active) return false
    const t = now(); offset = wall() - t
    check()
    if (cur) {
      steps(cur, t)
      if (!cur.nodded && !cur.cut && t >= firstAt(cur)) { cur.nodded = true; if (hooks.first) hooks.first() }
      const fading = cur.fade && t < cur.fade.t + T.EASE + T.FRAME
      const n = next(0)
      if (n && (n.order > cur.order || cur.cut)) { const from = value(cur, t, {}); finish(cur); play(n, from); return true }
      if (cur.cut ? !fading : t >= overAt(cur) && !fading) { finish(cur); holdFrom = t; cur = null }
      else return true
    }
    const n = next(T.HOLD)
    if (n) { play(n, null); return true }
    if (t - holdFrom < T.HOLD && [...lines.values()].some(l => !l.cut && !l.over && !l.silent && !l.pieces.size && l.endAt == null && t - l.at < T.NO_PIECE)) return true   // the next line has begun: its first piece is on the way
    active = false; lips.stop(); check()
    return false
  }
  function check() {   // jobs outside a playing line: ask the page for its turn, let a held mime go, forget old lines
    const t = now(); let due = Infinity
    if (timer != null) { cancel(timer); timer = null }
    for (const l of [...lines.values()]) {
      if (l !== cur && !l.over && (l.cut || l.pieces.size && t >= overAt(l) || l.endAt != null && !l.pieces.size && t >= l.endAt)) finish(l)
      if (!l.over && !l.pieces.size && !l.silent) {
        if (t < l.at + T.NO_PIECE) due = Math.min(due, l.at + T.NO_PIECE)
        else release(l)
      }
      if (l !== cur && live(l)) due = Math.min(due, Math.max(t + 1, firstAt(l) - T.LEAD))
      if (l !== cur && (l.over ? t - l.over > (l.cut ? 60000 : T.KEEP) : !l.pieces.size && t - l.at > 60000)) lines.delete(l.id)
    }
    if (active || asked) return
    if (next(T.LEAD)) { asked = true; if (hooks.ready) hooks.ready(); return }
    if (due < Infinity) timer = later(() => { timer = null; check() }, Math.max(1, due - t))
  }

  function release(l) {   // no sound for this line: the mime that waited for it may play, for the time its words still show
    const h = l.held, t = now(); l.silent = true; l.held = null
    if (h) { const secs = h.l.secs ? h.l.secs - (t - h.t) / 1000 : 0; if (!h.l.secs || secs > 0.8) hooks.mime && hooks.mime(h.l.secs ? { ...h.l, secs } : h.l) }
  }
  function mime(l) {
    const t = now()
    for (const x of lines.values()) {
      if (x.silent || !sameLine(x.text, l.text) || x.over && t - x.over > T.KEEP) continue
      if (!x.pieces.size && !x.cut && !x.over) x.held = { l, t }   // it may still turn out to be silent
      return true
    }
    return false
  }
  function hush(text, all) {   // text: the mime playing now, when it is one. all: a game started
    const l0 = cur || next(T.LEAD)
    for (const l of lines.values()) if (!l.over && (l === l0 || all || text && sameLine(text, l.text))) cut(l)
    check()
  }
  return {
    on, mime, hush, start, tick,
    soon: () => !cur || now() > firstAt(cur) - T.NEAR,   // false while she only waits for the first sound: the smile may stay
    state: () => {
      const t = now(), show = l => ({ line: l.id, text: l.text, cut: l.cut, over: !!l.over, held: !!l.held, silent: l.silent, end: l.endAt == null ? null : +(l.endAt - t).toFixed(1),
        pieces: l.sorted.map(p => ({ seq: p.seq, in: +(p.start + off(p, t) - t).toFixed(1), dur: p.dur, ready: !!p.track, skew: +off(p, t).toFixed(1), mode: p.track && p.track.mode })) })
      return { active, asked, line: cur && cur.id, lines: [...lines.values()].map(show) }
    }
  }
}
