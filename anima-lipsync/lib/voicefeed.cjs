// VOICE-1: the voice that is really heard (another program's player) feeds her mouth through POST /voice.
// Pure parsing and bookkeeping only (no Electron, no clock of its own), so it can be tested in plain node.
// Body = 4-byte little-endian header length N, N bytes UTF-8 JSON, then (piece only) raw PCM s16le mono.
'use strict'

const MAX_BODY = 8 * 1024 * 1024, MAX_HEADER = 256 * 1024
const PAST_MS = 60e3, AHEAD_MS = 10 * 60e3   // an `at` outside this window around now is a mistake, not a prediction
const GRACE_MS = 4000      // `begin` came but no piece within this long: the mime may play after all
const KEEP_MS = 60e3       // how long after its end a line still waits for the stage to show its words
const IDLE_MS = 15000      // no `end` this long after the last sound: the line is over anyway
const JUST_MS = 2000       // the stage's line came this shortly before the `begin`: it is the same showing
const KINDS = ['begin', 'piece', 'sync', 'end', 'stop']

const flat = t => String(t || '').replace(/\s+/g, ' ').trim()
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi
const str = (v, max) => typeof v === 'string' && v.length <= max

// Only this PC's own programs: a web page always sends Origin on a POST, and a rebound name shows in Host.
const allowed = h => h.origin === undefined && /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(h.host || '')

// Phone times come from the model's plan and may start after the trimmed sound's end, where t1 is cut to that end (so t0 > t1); anything wilder = no phones.
function cleanPhones(p, dur) {
  if (!Array.isArray(p) || !p.length || p.length > 6000) return null
  for (const x of p) {
    if (!Array.isArray(x) || x.length !== 3 || !str(x[0], 16) || !Number.isFinite(x[1]) || !Number.isFinite(x[2])) return null
    if (x[1] < -2 || x[2] < -2 || x[1] > dur + 2 || x[2] > dur + 2 || x[2] < x[1] && x[2] < dur - 0.01) return null
  }
  return p.map(x => [x[0], x[1], x[2]])
}

// Buffer -> { msg } (known fields only; audio as its own ArrayBuffer) or { error }.
function parse(buf, now) {
  const bad = error => ({ error })
  if (buf.length < 6) return bad('short')
  const n = buf.readUInt32LE(0)
  if (n < 2 || n > MAX_HEADER || n > buf.length - 4) return bad('header size')
  let j; try { j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(4, 4 + n))) } catch { return bad('header') }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.v !== 1 || !KINDS.includes(j.kind)) return bad('kind')
  if (!str(j.line, 100) || !j.line || /[\u0000-\u001f\u007f]/.test(j.line)) return bad('line')
  if (!Number.isFinite(j.sent)) return bad('sent')
  const bytes = buf.length - 4 - n, m = { v: 1, kind: j.kind, line: j.line, sent: j.sent }
  if (j.kind !== 'piece' && bytes) return bad('trailing bytes')
  if (j.kind === 'begin') {
    if (!str(j.text, 20000) || !j.text.trim() || !int(j.pieces, 0, 10000)) return bad('begin')
    return { msg: { ...m, text: j.text, pieces: j.pieces } }
  }
  if (!Number.isFinite(j.at) || j.at < now - PAST_MS || j.at > now + AHEAD_MS) return bad('at')
  m.at = j.at
  if (j.kind === 'end' || j.kind === 'stop') return { msg: m }
  if (!int(j.seq, 0, 9999)) return bad('seq')
  m.seq = j.seq
  if (j.kind === 'sync') return { msg: m }
  if (!str(j.text, 20000) || typeof j.last !== 'boolean') return bad('piece')
  if (!int(j.rate, 8000, 48000)) return bad('rate')
  if (!int(j.samples, 1, MAX_BODY / 2) || j.samples * 2 !== bytes) return bad('samples')
  const from = buf.byteOffset + 4 + n
  return { msg: { ...m, text: j.text, rate: j.rate, samples: j.samples, phones: cleanPhones(j.phones, j.samples / j.rate), last: j.last, audio: buf.buffer.slice(from, from + bytes) } }
}

// Which spoken lines are under way, and which of the stage's lines (/dock) belong to them.
// Each spoken line takes one showing on the stage: that one is not mimed, a later text-only line with the same words is.
function createFeed(sameLine) {
  let lines = []   // { id, text, at, seqs, late, worst, sound (its last sample), until, closed: '', quiet: '', taken, hold }
  const same = (a, b) => flat(a) === flat(b) || sameLine(a, b)
  const voiced = l => l.seqs.size > 0
  const failed = (l, now) => !voiced(l) && !l.quiet && (!!l.closed || now - l.at >= GRACE_MS)   // announced, but no sound came (or it was called off before any)
  const logs = []
  function close(l, how, until) {
    if (l.closed) return
    l.closed = how; l.until = until; if (voiced(l) || l.quiet) l.hold = null; if (l.quiet === 'off') return
    logs.push(`${l.id.slice(0, 40)}: ${l.seqs.size} pieces, ${l.late ? `${l.late} late (worst ${Math.round(l.worst)} ms)` : 'none late'}, ${how}${l.quiet ? ', quiet: ' + l.quiet : ''}`)
  }
  function open(id, text, now, quiet, shownAt) {
    const l = { id, text, at: now, seqs: new Set(), late: 0, worst: 0, sound: 0, until: now + KEEP_MS, closed: '', quiet, hold: null, taken: now - shownAt < JUST_MS }
    lines.push(l); if (lines.length > 200) lines.shift()
    return l
  }
  return {
    // One message -> forward it to the page or not. ctx: off / game = the switches right now, shownAt(text) = when a mime of this text last started.
    take(m, now, ctx = {}) {
      let l = lines.find(x => x.id === m.line)
      if (!l) {
        if (m.kind !== 'begin' && m.kind !== 'piece') return false
        l = open(m.line, m.text, now, ctx.off ? 'off' : ctx.game ? 'game' : '', ctx.shownAt ? ctx.shownAt(m.text) : -Infinity)
        l.begun = m.kind === 'begin'
      } else if (m.kind === 'begin') return false   // a repeated post
      else if (m.kind === 'piece' && !l.begun && !l.seqs.has(m.seq)) l.text += ' ' + m.text   // its `begin` got lost: the pieces give the words
      if (ctx.game && !l.quiet) l.quiet = 'game'
      if (l.closed === 'stop') return false
      if (m.kind === 'piece') {
        if (l.seqs.has(m.seq)) return false
        l.seqs.add(m.seq); l.hold = null; l.sound = Math.max(l.sound, m.at + m.samples / m.rate * 1000)
        if (!l.closed) l.until = Math.max(l.sound, now) + IDLE_MS
        if (m.at < now) { l.late++; l.worst = Math.max(l.worst, now - m.at) }
      }
      if (m.kind === 'end' || m.kind === 'stop') close(l, m.kind, Math.max(now, m.at) + KEEP_MS)
      return !l.quiet
    },
    // The stage shows a line. 'mime' = no voice for it, as ever; 'voice' = the real sound moves her mouth; 'hold' = the voice is announced, wait for it.
    shown(text, secs, now) {
      const hits = lines.filter(l => !l.taken && l.quiet !== 'off' && now < l.until && (l.closed ? flat(l.text) === flat(text) : same(l.text, text)))   // once it is over only its own words belong to it
      const exact = hits.filter(l => flat(l.text) === flat(text))
      for (const l of exact.length ? exact : hits) {
        l.taken = true
        if (failed(l, now)) continue
        if (voiced(l) || l.closed || l.quiet) return 'voice'
        l.hold = { text, secs, at: now }
        return 'hold'
      }
      return 'mime'
    },
    // Her own queue is about to mime a line that is being spoken (or was just announced).
    covers(text, now) { return lines.some(l => !l.closed && l.quiet !== 'off' && !failed(l, now) && same(l.text, text)) },
    // Hushed, or a game: the lines under way stay quiet to their end.
    hush(why) { for (const l of lines) if (!l.closed) { l.quiet = l.quiet || why; l.hold = null } },
    // Call now and then while busy(): -> held lines whose voice never came, to be mimed for the time they still show.
    tick(now) {
      const out = []
      for (const l of lines) {
        if (l.hold && failed(l, now)) { const h = l.hold; l.hold = null; const left = h.secs - (now - h.at) / 1000; if (left >= 1) out.push({ text: h.text, secs: left }) }
        if (!l.closed && now >= l.until) close(l, 'no end', now + KEEP_MS)
      }
      lines = lines.filter(l => !l.closed || now < l.until)
      return out
    },
    busy: () => lines.some(l => !l.closed),
    logs: () => logs.splice(0),
    size: () => lines.length
  }
}

// Two texts are the same spoken line when their letters and digits agree, or the first 24 of them in longer lines.
function sameLine(a, b) {
  const n = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const x = n(a), y = n(b); if (!x || !y) return false
  return x === y || (x.length > 24 && y.length > 24 && (x.startsWith(y.slice(0, 24)) || y.startsWith(x.slice(0, 24))))
}

module.exports = { sameLine, flat, parse, allowed, cleanPhones, createFeed, MAX_BODY, MAX_HEADER, GRACE_MS, KEEP_MS }
