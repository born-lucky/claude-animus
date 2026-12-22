// Anima hub: she tells the user by herself when a chat starts to need them or finishes. No model, no tokens.
// Pure logic: every outside call (chat list, bridge, stage, clock, files) is passed in, so unit tests run it with fake chats and a fake clock.
//   tick()  reads the chat states, finds what changed since last time, queues lines. Called every 20 s by hub.mjs.
//   pump()  sends at most one queued line per GAP to the bridge. Called every 2 s by hub.mjs.
// A chat row (chats.mjs watchStates): { id, title, state: 'needs'|'done'|'active'|'idle', key, needs, doing, last, cloud, cli, cwd, terminal, saidAt }
export const GAP = 8000            // at most one line per 8 s
export const GAME_SETTLE = 12000   // after a game: wait this long (the stage says its own catch-up 8 s after the game), then one line
export const BURST = 3             // this many of one kind waiting -> one collapsed line
export const NEEDS_FRESH = 24 * 36e5, DONE_FRESH = 30 * 60e3   // older changes are noted, not said
export const SAID_QUIET = 120e3    // a chat that spoke aloud itself this recently needs no "is done" line
const RETRIES = 5

const clip = (t, max) => { let s = String(t || '').replace(/\s+/g, ' ').trim(); if (s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…'; return s }
// One short sentence: the first sentence when it stands by itself, else the start of the text.
export const firstSentence = (t, max = 120) => {
  const s = clip(t, 600), m = s.match(/^.*?[.?!](?=\s|$)/)
  const out = clip(m && m[0].length >= 12 ? m[0] : s, max)
  return /[.?!…]$/.test(out) ? out : out + '.'
}
export const spokenTitle = t => clip(t, 44) || 'A chat'
const hash = s => { let h = 5381; s = String(s); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36) }

// The source the bridge gets with a line: it names the chat on the SENT FROM tab and makes the reply button answer that chat.
// Terminal chat: its session (the bridge finds the process). Any other chat: name + the link that opens it (empty when it has no cloud id; the stage then opens it by name).
export const sourceOf = c => c.terminal && c.cli
  ? { sid: c.cli, cwd: c.cwd || '', entry: 'cli' }
  : { entry: 'cloud-chat', cwd: 'cloud:' + String(c.title || '').replace(/\|/g, '/') + '|' + (c.cloud ? 'claude://claude.ai/code/' + c.cloud : '') }
export const hubSource = name => ({ entry: 'cloud-chat', cwd: 'cloud:' + name + '|kotone-hub' })

const names = list => { const n = list.slice(0, 4).map(p => spokenTitle(p.title)); return n.join(', ') + (list.length > 4 ? ' and ' + (list.length - 4) + ' more' : '') }
const needLine = p => spokenTitle(p.title) + ' needs you: ' + firstSentence(p.text)
const doneLine = p => spokenTitle(p.title) + ' is done' + (p.text ? ': ' + firstSentence(p.text) : '.')

export function createNotifier(d) {
  const now = d.now || Date.now, log = d.log || (() => {})
  let st = null, first = false
  try { st = d.load() } catch { st = null }
  if (!st || typeof st !== 'object' || !st.chats || typeof st.chats !== 'object') { st = { v: 1, chats: {}, pending: [] }; first = true }
  if (!Array.isArray(st.pending)) st.pending = []
  let lastSent = 0, sending = false, gameHeld = !!st.gameHeld, gameOffAt = 0, fails = 0
  const save = () => { try { d.store({ v: 1, at: now(), chats: st.chats, pending: st.pending, gameHeld }) } catch (e) { log('notify save err', e && e.message) } }
  const cfg = () => { let c = null; try { c = d.settings() } catch {} c = c || {}; return { needsYou: c.needsYou !== false, finished: c.finished !== false } }
  const sigOf = c => (c.state === 'needs' || c.state === 'done') ? hash(c.key || (c.state === 'needs' ? c.needs : c.doing) || '') : ''

  function tick() {
    let rows; try { rows = d.states() } catch (e) { log('notify states err', e && e.message); return { error: true } }
    if (!Array.isArray(rows)) return { error: true }
    const t = now(), on = cfg(); let changed = false, queued = 0
    const seen = new Set()
    for (const c of rows) {
      if (!c || !c.id || seen.has(c.id)) continue
      seen.add(c.id)
      if (d.own && d.own(c)) continue
      const k = sigOf(c), prev = st.chats[c.id]
      if (prev && prev.s === c.state && prev.k === k) continue
      st.chats[c.id] = { s: c.state, k }; changed = true
      if (first) continue                                    // first start ever: only note where every chat stands
      const had = st.pending.length; st.pending = st.pending.filter(p => p.id !== c.id)   // what was waiting for this chat is out of date now
      if (had !== st.pending.length) log('notify stale', c.title)
      const age = t - (c.last || 0)
      let kind = ''
      if (c.state === 'needs') { if (on.needsYou && age < NEEDS_FRESH) kind = 'needs' }
      else if (c.state === 'done' && prev) {                 // a chat first seen already finished says nothing
        if (on.finished && age < DONE_FRESH && !(c.saidAt && t - c.saidAt < SAID_QUIET)) kind = 'done'
      }
      if (!kind) continue
      st.pending.push({ id: c.id, kind, title: String(c.title || ''), text: String(kind === 'needs' ? c.needs : c.doing || '').slice(0, 600), source: sourceOf(c), at: t, cloud: c.cloud || '', cli: c.terminal && c.cli ? c.cli : '' })
      queued++; log('notify queued', kind, c.title)
    }
    // Chats that are gone for good do not pile up.
    const ids = Object.keys(st.chats)
    if (ids.length > 3000) { for (const id of ids) if (!seen.has(id)) delete st.chats[id]; changed = true }
    const base = first; if (seen.size) first = false          // an empty first read (chats not readable yet) is not a baseline
    if (changed || base) save()
    return { baseline: base, queued, pending: st.pending.length }
  }

  // The next thing to say: { text, source, force, take } (take = the waiting items it covers).
  function nextLine(all) {
    const needs = all.filter(p => p.kind === 'needs'), done = all.filter(p => p.kind === 'done'), me = hubSource(d.name ? d.name() : 'Anima')
    if (needs.length >= BURST) return { text: needs.length + ' chats need you: ' + names(needs) + '.', source: me, force: true, take: needs }
    if (needs.length) return { text: needLine(needs[0]), source: needs[0].source, force: true, take: [needs[0]] }
    if (done.length >= BURST) return { text: done.length + ' chats are done: ' + names(done) + '.', source: me, force: false, take: done }
    if (done.length) return { text: doneLine(done[0]), source: done[0].source, force: false, take: [done[0]] }
    return null
  }
  // After a game: everything that waited, in one line.
  function catchUp(all) {
    if (all.length === 1) return nextLine(all)
    const needs = all.filter(p => p.kind === 'needs'), done = all.filter(p => p.kind === 'done'), parts = []
    if (needs.length === 1) parts.push(spokenTitle(needs[0].title) + ' needs you'); else if (needs.length) parts.push(needs.length + ' chats need you: ' + names(needs))
    if (done.length === 1) parts.push(spokenTitle(done[0].title) + ' is done'); else if (done.length) parts.push(done.length + ' chats are done: ' + names(done))
    return { text: 'While you played: ' + parts.join('. ') + '.', source: needs.length === 1 ? needs[0].source : hubSource(d.name ? d.name() : 'Anima'), force: needs.length > 0, take: all }
  }

  async function pump() {
    if (sending) return { busy: true }
    const on = cfg(), n0 = st.pending.length
    st.pending = st.pending.filter(p => p.kind === 'needs' ? on.needsYou : on.finished)   // switched off while waiting
    if (st.pending.length !== n0) save()
    if (!st.pending.length) { if (gameHeld) { gameHeld = false; gameOffAt = 0; save() } return { idle: true } }
    const t = now()
    if (t - lastSent < GAP) return { wait: true }
    sending = true
    try {
      let game = false; try { game = !!(await d.game()) } catch { game = false }
      if (game) { if (!gameHeld) { gameHeld = true; save(); log('notify held: game') } gameOffAt = 0; return { game: true } }
      let line
      if (gameHeld) {
        if (!gameOffAt) { gameOffAt = t; return { settle: true } }
        if (t - gameOffAt < GAME_SETTLE) return { settle: true }
        line = catchUp(st.pending)
      } else line = nextLine(st.pending)
      if (!line) return { idle: true }
      const body = { text: line.text, source: line.source }; if (line.force) body.force = true
      // BRINGUP-1: a fresh need also brings that chat's window up on the main monitor (hub.mjs bring(): settings, off switch, 3 min per chat).
      // Once per line (not again on a retry). Several needs at once -> the hub window once, not N windows.
      if (!fails && d.bring) { const nd = line.take.filter(p => p.kind === 'needs'); if (nd.length) { try { d.bring(nd.length === 1 ? { id: nd[0].id, title: nd[0].title, cloud: nd[0].cloud || '', cli: nd[0].cli || '' } : { hub: true, count: nd.length }) } catch (e) { log('notify bring err', e && e.message) } } }
      let r = null; try { r = await d.say(body) } catch { r = null }
      lastSent = now()
      if (!r || r.ok !== true) {                              // bridge away: keep the line and try again, a few times
        if (++fails < RETRIES) { log('notify say failed, will retry', fails); return { failed: true } }
        log('notify say failed, dropped', line.text.slice(0, 60))
      } else log('notify said', (r.shown === false ? '(held: ' + (r.why || '') + ') ' : '') + line.text.slice(0, 80))
      fails = 0
      const took = new Set(line.take); st.pending = st.pending.filter(p => !took.has(p))
      if (gameHeld) { gameHeld = false; gameOffAt = 0 }
      save()
      return { said: body, result: r }
    } finally { sending = false }
  }
  return { tick, pump, pending: () => st.pending.slice(), state: () => st, isFirst: () => first }
}
