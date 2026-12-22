const KO = window.KOTONE || {}
const KURL_B = KO.bridge || 'http://127.0.0.1:8765', KURL_S = KO.stage || 'http://127.0.0.1:8768', KURL_H = KO.hub || 'http://127.0.0.1:8770', KURL_L = KO.listen || 'http://127.0.0.1:8769'
const $ = id => document.getElementById(id)
const log = $('log'), inp = $('in'), status = $('status'), av = $('av'), head = $('top')
let live = null, target = null, rec = false, peekChat = null
const sleep = ms => new Promise(r => setTimeout(r, ms))
const E = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
const svg = (d, box = '0 0 16 16') => { const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', box); p.setAttribute('d', d); s.appendChild(p); return s }
const getJ = (url, ms = 8000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); return fetch(url, { signal: c.signal, cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))).finally(() => clearTimeout(t)) }

// Her mark: the picture if the hub serves it, else the silver A underneath.
{ const im = $('avImg'), drop = () => im.remove(); if (im) { if (im.complete && !im.naturalWidth) drop(); else im.addEventListener('error', drop) } }

// ---- markdown to DOM. Reply text only ever reaches the page through textContent / text nodes, never as HTML. ----
const INLINE = /(`+)([^`\n]+?)\1|\*\*([^*\n]+?)\*\*|(?<![\w*])\*([^*\s][^*\n]*?)\*(?![\w*])|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g
function inline(parent, s) {
  let i = 0, m; const re = new RegExp(INLINE.source, 'g')
  const link = (text, href) => { const a = E('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; parent.append(a) }
  while ((m = re.exec(s))) {
    if (m.index > i) parent.append(s.slice(i, m.index))
    if (m[2] != null) parent.append(E('code', '', m[2]))
    else if (m[3] != null) { const b = E('strong'); inline(b, m[3]); parent.append(b) }
    else if (m[4] != null) { const b = E('em'); inline(b, m[4]); parent.append(b) }
    else if (m[5] != null) link(m[5], m[6])
    else link(m[7], m[7])
    i = re.lastIndex
  }
  if (i < s.length) parent.append(s.slice(i))
}
const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
function mdDom(src) {
  const f = document.createDocumentFragment(), L = String(src == null ? '' : src).replace(/\r/g, '').split('\n')
  let i = 0, para = [], m
  const flush = () => { if (para.length) { const p = E('p'); inline(p, para.join('\n')); f.append(p); para = [] } }
  const ITEM = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/
  while (i < L.length) {
    const l = L[i]
    if ((m = l.match(/^\s*(```|~~~)\s*([\w+#.-]*)\s*$/))) {
      flush(); const buf = []; i++
      while (i < L.length && !L[i].trim().startsWith(m[1])) buf.push(L[i++])
      i++
      const pre = E('pre'); if (m[2]) pre.dataset.lang = m[2]; pre.append(E('code', '', buf.join('\n'))); f.append(pre); continue
    }
    if (!l.trim()) { flush(); i++; continue }
    if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*$/))) { flush(); const h = E(m[1].length <= 2 ? 'h3' : 'h4'); inline(h, m[2]); f.append(h); i++; continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); f.append(E('hr')); i++; continue }
    if (/^\s*>/.test(l)) { flush(); const buf = []; while (i < L.length && /^\s*>/.test(L[i])) buf.push(L[i++].replace(/^\s*>\s?/, '')); const q = E('blockquote'); inline(q, buf.join('\n')); f.append(q); continue }
    if (l.includes('|') && i + 1 < L.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[i + 1]) && L[i + 1].includes('|')) {
      flush(); const t = E('table'), row = (line, tag) => { const tr = E('tr'); for (const c of cells(line)) { const td = E(tag); inline(td, c); tr.append(td) } t.append(tr) }
      row(l, 'th'); i += 2
      while (i < L.length && L[i].includes('|') && L[i].trim()) row(L[i++], 'td')
      f.append(t); continue
    }
    if ((m = l.match(ITEM))) {
      flush()
      const listAt = base => {   // one list level; deeper items become a list inside the item above them
        const m0 = L[i].match(ITEM), ol = /\d/.test(m0[2]), list = E(ol ? 'ol' : 'ul'); let li = null
        if (ol && parseInt(m0[2]) !== 1) list.start = parseInt(m0[2])
        while (i < L.length) {
          const k = L[i].match(ITEM)
          if (k && li && k[1].length >= base + 2) li._subs.push(listAt(k[1].length))
          else if (k && k[1].length < base) break
          else if (k) { li = E('li'); li._t = k[3]; li._subs = []; list.append(li); i++ }
          else if (li && L[i].trim() && /^\s{2,}/.test(L[i]) && !/^\s*(```|~~~)/.test(L[i])) { li._t += '\n' + L[i].trim(); i++ }
          else if (!L[i].trim() && i + 1 < L.length && ITEM.test(L[i + 1])) i++
          else break
        }
        for (const x of list.children) { inline(x, x._t); x.append(...x._subs) }
        return list
      }
      f.append(listAt(m[1].length)); continue
    }
    para.push(l); i++
  }
  flush()
  return f
}
window.mdDom = mdDom

// ---- the conversation: at most CAP messages in the page, older ones come back as you scroll up ----
const CAP = 300, PAGE = 60
let older = []   // records not in the page right now, oldest first
const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 90
const toEnd = () => { log.scrollTop = log.scrollHeight }
function node(cls, content, recd) {
  const d = E('div', 'm ' + cls)
  if (content instanceof Node) d.append(content); else if (content != null) d.textContent = content
  if (recd) d._rec = recd
  return d
}
function add(cls, content, recd, force) {
  const stick = force || atEnd(), d = node(cls, content, recd)
  log.appendChild(d)
  if (stick) { trim(); toEnd() }
  return d
}
// Only trims while reading the newest lines, so nothing jumps under a reader who scrolled up.
function trim() {
  let n = log.childElementCount
  while (n > CAP) { const x = log.firstElementChild; if (x._rec) older.push(x._rec); x.remove(); n-- }
}
function sys(t, ok) { return add('sys' + (ok ? ' ok' : ''), t, { role: 'sys', text: t, ok: !!ok }) }
function staticTick(label, ok) { const s = E('div', 'st old ' + (ok ? 'sent rest' : 'fail')); if (ok) s.append(svg('M3 8.5l3.2 3.2L13 5')); s.append(label); s.style.cursor = 'default'; return s }
// A stored record -> the elements that show it.
function nodesFor(m) {
  if (m.role === 'me') return [node('me old', m.text, m)]
  if (m.role === 'kotone') return [node('kotone md old', mdDom(m.text), m)]
  if (m.role === 'sent') return [node('me old', m.text, m), staticTick((m.ok ? 'Sent to ' : 'Could not send to ') + (m.chat || 'chat'), m.ok)]
  if (m.role === 'divider') return [node('sys old', 'New conversation', m)]
  if (m.role === 'sys') return [node('sys old' + (m.ok ? ' ok' : ''), m.text, m)]
  return []
}
function render(m) { for (const n of nodesFor(m)) log.appendChild(n) }
function loadOlder() {
  if (!older.length || log.scrollTop > 160) return
  const part = older.splice(Math.max(0, older.length - PAGE)), h0 = log.scrollHeight, t0 = log.scrollTop, f = document.createDocumentFragment()
  for (const m of part) for (const n of nodesFor(m)) f.appendChild(n)
  log.insertBefore(f, log.firstChild)
  log.scrollTop = t0 + (log.scrollHeight - h0)
}
log.addEventListener('scroll', loadOlder, { passive: true })
const toolWords = { list: 'Looking at your chats', read: 'Reading ', send: 'Sending to ' }

// ---- status line: one dim line under the name ----
let down = false, work = ''
function showStatus() { status.textContent = down ? 'Reconnecting' : rec ? 'Listening…' : work }

// ---- sounds: WebAudio, decoded once. Silent when sound.chime is off, in game mode, or when the window is hidden.
// sound.uiSounds covers taps, send, listen, open and error; sound.lineBoop covers chat lines (her reply and other chats' lines).
// Never more than one sound per 250 ms: a second one waits its turn, a third is dropped.
const sfx = (() => {
  const names = ['open', 'tap', 'listen', 'listen-end', 'send', 'reply', 'error', 'line', 'hover', 'toggle', 'close']
  const rel = { tap: 0.6, hover: 0.3, toggle: 0.7, close: 0.8 }, lineKind = { reply: 1, line: 1 }, GAP = 250
  // Newer sounds: a missing file is silent and leaves no trace in the log.
  const optional = { hover: 1, toggle: 1, close: 1 }, HOVER_GAP = 120, hovered = []
  const bufs = {}, played = []
  let ctx = null, ready = null, set = { chime: true, ui: true, line: true, vol: 0.3 }, game = false, onAt = 0, gameAt = 0, lastAt = 0, waiting = false, lineN = 0, hoverAt = 0
  const get = (url, ms = 500) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); return fetch(url, { signal: c.signal, cache: 'no-store' }).finally(() => clearTimeout(t)) }
  async function allowed(name) {
    const now = Date.now(), jobs = []
    if (now - onAt > 5000) jobs.push(get(KURL_B + '/settings/data').then(r => r.json()).then(s => { const o = (s && s.sound) || {}; set = { chime: o.chime !== false, ui: o.uiSounds !== false, line: o.lineBoop !== false, vol: typeof o.chimeVolume === 'number' ? o.chimeVolume : 0.3 }; onAt = Date.now() }).catch(() => {}))
    if (now - gameAt > 1500) jobs.push(get(KURL_S + '/game').then(r => r.text()).then(t => { game = t.trim() === '1'; gameAt = Date.now() }).catch(() => { game = false }))
    if (jobs.length) await Promise.all(jobs)
    return set.chime && !game && (lineKind[name] ? set.line : set.ui)
  }
  function load() {
    if (ready) return ready
    try { ctx = new (window.AudioContext || window.webkitAudioContext)() } catch { return ready = Promise.resolve() }
    return ready = Promise.all(names.map(n => fetch(KURL_H + '/sounds/aero-' + n + '.wav').then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(a => ctx.decodeAudioData(a)).then(b => { bufs[n] = b }).catch(() => {})))
  }
  // Resolves to 'played', or the reason it stayed quiet ('off', 'hidden', 'suspended', 'missing', 'rate').
  async function play(name) {
    let why = 'missing'
    try {
      if (document.hidden) why = 'hidden'
      else if (!(await allowed(name))) why = 'off'
      else {
        await load()
        let key = name
        if (name === 'line') { const have = ['line', 'line-2', 'line-3'].filter(n => bufs[n]); key = have.length ? have[lineN++ % have.length] : 'line' }
        if (ctx && bufs[key]) {
          const wait = lastAt + GAP - Date.now()
          if (wait > 0 && waiting) why = 'rate'
          else {
            lastAt = Math.max(Date.now(), lastAt + GAP)
            if (wait > 0) { waiting = true; await sleep(wait); waiting = false }
            if (ctx.state !== 'running') await Promise.race([ctx.resume(), sleep(200)]).catch(() => {})
            if (ctx.state !== 'running') why = 'suspended'
            else if (document.hidden) why = 'hidden'
            else {
              const s = ctx.createBufferSource(), g = ctx.createGain()
              s.buffer = bufs[key]; g.gain.value = Math.max(0, Math.min(1, 0.5 * (rel[name] || 1) * (set.vol / 0.3))); s.connect(g); g.connect(ctx.destination); s.start()
              why = 'played'
            }
          }
        }
      }
    } catch { waiting = false }
    if (!(optional[name] && why === 'missing')) { played.push(name + ':' + why); if (played.length > 40) played.shift() }
    return why
  }
  // Hover tick: very quiet, at most one per 120 ms, never queued, never right after another sound.
  // Same switches as taps: silent when sound.chime or sound.uiSounds is off, in game mode, or when the window is hidden.
  async function hover() {
    let why = 'missing'
    try {
      const now = Date.now()
      if (document.hidden) why = 'hidden'
      else if (now - hoverAt < HOVER_GAP || now - lastAt < GAP) why = 'rate'
      else {
        hoverAt = now
        if (!(await allowed('hover'))) why = 'off'
        else {
          await load()
          if (ctx && bufs.hover) {
            if (ctx.state !== 'running' || document.hidden) why = 'suspended'
            else {
              const s = ctx.createBufferSource(), g = ctx.createGain()
              s.buffer = bufs.hover; g.gain.value = Math.max(0, Math.min(0.3, 0.5 * rel.hover * (set.vol / 0.3))); s.connect(g); g.connect(ctx.destination); s.start()
              why = 'played'
            }
          }
        }
      }
    } catch {}
    hovered.push(why); if (hovered.length > 40) hovered.shift()
    return why
  }
  // Only a real open chimes: not a reload of the same window, and not windows reopened in a quick loop.
  async function opened() {
    let again = false
    try {
      again = !!sessionStorage.getItem('kh-open'); sessionStorage.setItem('kh-open', '1')
      const last = +localStorage.getItem('kh-open-at') || 0; localStorage.setItem('kh-open-at', String(Date.now()))
      if (Date.now() - last < 20000) again = true
    } catch {}
    if (again) return
    if ((await play('open')) !== 'suspended') return
    // The browser holds audio until the first press: chime then, if it comes right away.
    const t0 = Date.now(), once = () => { removeEventListener('pointerdown', once, true); removeEventListener('keydown', once, true); if (Date.now() - t0 < 4000) play('open') }
    addEventListener('pointerdown', once, true); addEventListener('keydown', once, true)
  }
  load(); allowed('tap')
  return { play, hover, opened, played, hovered }
})()
window.sfx = sfx
// Hover tick on buttons, option rows and menu items (mouse only, not while moving inside the same control).
document.addEventListener('pointerover', e => {
  if (e.pointerType && e.pointerType !== 'mouse') return
  const t = e.target && e.target.closest ? e.target.closest('button, .row.act, .menu div') : null
  if (!t || t.disabled || (e.relatedTarget && t.contains(e.relatedTarget))) return
  sfx.hover()
}, { passive: true })

// ---- live events: one stream, reconnects with backoff, catches up on what it missed ----
const pendingEcho = new Set(), pendingDirect = new Set()
let seenAt = Date.now(), tries = 0, es = null, build = null, paintT = 0
function setBusy(b) {
  av.classList.toggle('think', b); head.classList.toggle('glint', b)
  if (b && !live) { live = add('kotone md wait', E('i', 'glint')); live._raw = '' }
  if (!b) { work = ''; if (live && !live._raw) { live.remove(); live = null } }
  showStatus()
}
function paint() { paintT = 0; if (!live) return; const stick = atEnd(); live.classList.remove('wait'); live.replaceChildren(mdDom(live._raw)); if (stick) toEnd() }
function onEvent(ev) {
  seenAt = Date.now()
  if (ev.type === 'busy') setBusy(!!ev.busy)
  if (ev.type === 'delta') { if (!live) { live = add('kotone md', ''); live._raw = '' } live._raw += ev.text; if (!paintT) paintT = requestAnimationFrame(paint) }
  if (ev.type === 'tool') { work = (toolWords[ev.name] || 'Working') + (ev.target || '') + '…'; showStatus() }
  if (ev.type === 'done') {
    const m = { role: 'kotone', text: ev.text }, stick = atEnd()
    if (live) { live.classList.remove('wait'); live._raw = ev.text; live._rec = m; live.replaceChildren(mdDom(ev.text)); if (stick) { trim(); toEnd() } } else add('kotone md', mdDom(ev.text), m)
    live = null; sfx.play('reply')
  }
  if (ev.type === 'user' && ev.echo !== false && !pendingEcho.delete(ev.text)) add('me', ev.text, { role: 'me', text: ev.text }, true)
  if (ev.type === 'sent' && !pendingDirect.delete(ev.text)) sys((ev.ok ? 'Sent to ' : 'Could not send to ') + (ev.chat || 'chat') + (ev.ok ? '' : ev.error ? ': ' + ev.error : ''), ev.ok)
  if (ev.type === 'error') { if (live) { live.remove(); live = null } sys(ev.text); sfx.play('error') }
  if (ev.type === 'cmd' && ev.text) add('kotone md', ev.text, { role: 'kotone', text: ev.text })   // INSTANT-1
  if (ev.type === 'ui') showView(ev.view)
  if (ev.type === 'divider') { log.replaceChildren(); older = []; live = null; sys('New conversation') }
}
// open-hub.ps1 -Options / -Talk on a window that is already open (hub POST /api/ui).
function showView(v) {
  if (v === 'options') { if (window.openOptions) window.openOptions(); return }
  if (window.closeOptions) window.closeOptions()
  const open = $('sheet').classList.contains('open')
  if (v === 'chats') { if (!open) openSheet(); return }
  if (open) closeSheet(true)
  if (v === 'talk') startMic(); else if (v === 'chat') inp.focus()
}
function connect() {
  es = new EventSource('/api/events')
  es.onopen = () => { const again = tries > 0 || down; tries = 0; if (down) { down = false; showStatus() } if (again) catchUp(); checkBuild() }
  es.onmessage = e => { let ev; try { ev = JSON.parse(e.data) } catch { return } onEvent(ev) }
  es.onerror = () => {
    es.close(); tries++
    if (!down) { down = true; showStatus() }
    setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(tries - 1, 4)))
  }
}
// After a gap: add whatever the hub stored while the stream was down. Typed text is never touched.
async function catchUp() {
  const since = seenAt
  try {
    const [h, s] = await Promise.all([getJ('/api/history?n=60'), getJ('/api/state')])
    if (!s.busy && live) { live.remove(); live = null }
    const mine = new Set([...log.querySelectorAll('.m.me')].slice(-6).map(d => d.textContent))
    for (const m of h) if (m.at > since && !(m.role === 'me' && mine.has(m.text))) for (const n of nodesFor(m)) log.appendChild(n)
    setBusy(!!s.busy); if (atEnd()) toEnd()
  } catch {}
}
// A new hub build reloads the page (the draft is kept, see below).
async function checkBuild() {
  try { const p = await getJ('/api/ping', 3000); if (p && typeof p.build === 'string') { if (build && p.build !== build) { saveDraft(); location.reload(); return } build = p.build } } catch {}
}
setInterval(() => { if (!document.hidden && !down) checkBuild() }, 30000)

// ---- sending: every message shows "Sending", then a tick, or a gentle "Not sent" you can press to retry ----
function tick(after) { const s = E('div', 'st'); after.after(s); return s }
function setTick(s, state, label, retry) {
  const stick = atEnd()
  s.className = 'st ' + state; s.onclick = retry || null; s.replaceChildren()
  if (state === 'sending') s.append(E('span', 'glint under', 'Sending'))
  else if (state === 'sent') s.append(svg('M3 8.5l3.2 3.2L13 5'), label || 'Sent')
  else s.append((label || 'Not sent') + ' · ', E('u', '', 'Retry'))
  if (state === 'sent') setTimeout(() => s.classList.add('rest'), 2600)
  if (stick) toEnd()
}
const post = (url, o) => fetch(url, { method: 'POST', body: JSON.stringify(o) }).then(r => r.json())
async function send(text, via = 'type', to = target) {
  text = text.trim(); if (!text) return
  if (via !== 'voice' || partialOn || !inp.value.trim()) { endPartial(false); setInput(''); saveDraft() }
  const m = to ? { role: 'sent', text, chat: to.title, ok: true } : { role: 'me', text }
  const d = add('me', text, m, true), st = tick(d)
  setTick(st, 'sending'); toEnd()
  const shown = sleep(350)
  let r = { ok: false }
  try {
    if (to) { pendingDirect.add(text); work = 'Sending to ' + to.title + '…'; showStatus(); r = await post('/api/send', { id: to.id, text }) }
    else { pendingEcho.add(text); r = await post('/api/say', { text, via }) }
  } catch { r = { ok: false } }
  if (to) { work = ''; showStatus() }
  const ok = !!(r && r.ok)
  seenAt = Date.now()
  if (ok) { if (via === 'voice') sleep(450).then(() => sfx.play('send')); else sfx.play('send') }
  else { pendingEcho.delete(text); pendingDirect.delete(text); sfx.play('error') }
  await shown
  if (ok) setTick(st, 'sent', to ? 'Sent to ' + (r.chat || to.title) : 'Sent')
  else setTick(st, 'fail', to ? 'Could not reach ' + to.title : 'Not sent', () => { d.remove(); st.remove(); send(text, via, to) })
}
inp.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!partialOn) send(inp.value) }
  if (e.key === 'Escape') { if (rec) stopMic(); else if ($('sheet').classList.contains('open')) closeSheet() }
})
// The box grows with the message (up to 40% of the window, then it scrolls) and shrinks back after sending.
function grow() {
  const stick = atEnd(), max = Math.max(60, Math.round(innerHeight * 0.4))
  inp.style.height = 'auto'
  const h = inp.scrollHeight
  inp.style.height = Math.min(max, h) + 'px'; inp.style.overflowY = h > max ? 'auto' : 'hidden'
  if (stick) toEnd()
}
function setInput(v) { inp.value = v; grow(); syncIcon() }
// The draft survives a reload (new build) and a reconnect.
function saveDraft() { try { const v = partialOn ? '' : inp.value; if (v) sessionStorage.setItem('kh-draft', v); else sessionStorage.removeItem('kh-draft') } catch {} }
inp.addEventListener('input', () => { if (partialOn) endPartial(true); grow(); syncIcon(); saveDraft() }); addEventListener('resize', grow)

// ---- voice: click mic to talk, click again (or pause) to finish. While listening, the words appear in the box as they are heard. ----
let partialOn = false, micGen = 0, partialUrl = 0
function syncIcon() { $('mic').dataset.i = (inp.value.trim() && !partialOn) ? 'send' : rec ? 'stop' : 'mic' }
// Her name: from the hub page (settings assistant.name); Options calls setAssistantName after a rename. The window title and the header say "Animus" (the app; open-hub.ps1 finds the window by the title). Her name is used where the user talks to her.
let NAME = /^[A-Za-z]{3,16}$/.test(KO.name || '') ? KO.name : 'Anima'
const hint = () => rec ? 'Listening…' : target ? 'Message ' + target.title : 'Talk to ' + NAME
window.setAssistantName = n => { if (!/^[A-Za-z]{3,16}$/.test(n || '')) return; NAME = n; if (inp.placeholder !== hint()) inp.placeholder = hint() }
window.setAssistantName(NAME)
function setRec(v) { rec = v; $('mic').classList.toggle('rec', v); $('bar').classList.toggle('rec', v); inp.placeholder = hint(); showStatus(); syncIcon() }
function showPartial(t) { partialOn = true; inp.classList.add('partial'); inp.value = t; grow(); inp.scrollTop = inp.scrollHeight; syncIcon() }
function endPartial(keep) { if (!partialOn) return; partialOn = false; inp.classList.remove('partial'); if (!keep) { inp.value = ''; grow() } syncIcon() }
// Polls the ear for the words so far (at most every 300 ms, only while listening). The hub proxy is tried first, then the ear itself.
async function pollPartial(gen) {
  const urls = ['/api/mic/partial', KURL_L + '/talk/partial']
  let misses = 0
  await sleep(300)
  while (rec && gen === micGen) {
    const t0 = Date.now()
    try {
      const j = await getJ(urls[partialUrl], 1500)
      misses = 0
      if (rec && gen === micGen && j && typeof j.text === 'string' && j.final !== true) {
        if (j.text.trim() && (partialOn || !inp.value)) showPartial(j.text.trim())
      }
    } catch { if (++misses === 2 && partialUrl === 0) { partialUrl = 1; misses = 0 } else if (misses >= 3) return }
    await sleep(Math.max(0, 320 - (Date.now() - t0)))
  }
}
async function startMic() {
  if (rec) return
  const gen = ++micGen
  setRec(true); sfx.play('listen'); pollPartial(gen)
  const r = await fetch('/api/mic').then(r => r.json()).catch(() => ({ text: '', reason: 'mic offline' }))
  setRec(false); endPartial(false)
  const failed = !r.text && r.reason && !/silence|cancel/.test(r.reason)
  if (r.text) { sfx.play('listen-end'); send(r.text, 'voice') }
  else if (failed) { sys(r.reason === 'busy' ? 'Mic is busy' : 'Mic is not running'); sfx.play('error') }
  else sfx.play('listen-end')
}
function stopMic() { fetch('/api/mic/stop').catch(() => {}) }
$('mic').onclick = () => { if (inp.value.trim() && !partialOn) return send(inp.value); if (rec) { sfx.play('tap'); stopMic() } else startMic() }

// ---- header buttons ----
let speak = true
function setSpeak(v) { speak = v; $('spk').classList.toggle('on', v); $('w1').style.display = $('w2').style.display = v ? '' : 'none' }
$('spk').onclick = () => fetch('/api/speak', { method: 'POST', body: JSON.stringify({ on: !speak }) }).then(r => r.json()).then(j => setSpeak(j.speak))
$('optBtn').onclick = () => { sfx.play('tap'); window.openOptions && window.openOptions() }

// ---- chats sheet: what needs you first (and what it needs), then what is active, then recent ----
const list = $('list'), peekEl = $('peek')
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd' }
const note = (box, t) => box.replaceChildren(E('div', 'm sys', t))
function chatRow(c, line, cls) {
  const d = E('button', 'c' + (cls ? ' ' + cls : '') + (c.status === 'working' ? ' work' : '') + (c.canSend || c.cloud || c.cli || String(c.id).startsWith('cli_') ? '' : ' nolink'))
  const ct = E('div', 'ct'); ct.append(E('b', '', c.title), E('time', '', c.ago || (c.last ? ago(c.last) : ''))); d.append(ct)
  if (line) d.append(E('small', '', line))
  d.onclick = () => peek(c, d); return d
}
function section(name, n, cls) { const h = E('div', 'sec' + (cls ? ' ' + cls : ''), name); h.append(E('span', '', String(n))); return h }
let listMode = 'brief', listSig = '', listTop = 0, lineSig = null, sheetT = 0, peekSig = ''
// A line boop when another chat says something new while the sheet is open (first load is silent).
function boopIfNew(chats) {
  const now = new Map(chats.map(c => [String(c.id), (c.preview || '') + '|' + (c.needs || '')]))
  if (lineSig) { let n = 0; for (const [k, v] of now) if (v && lineSig.has(k) && lineSig.get(k) !== v) n++; if (n) sfx.play('line') }
  lineSig = now
}
function fillAll(chats) {
  const f = document.createDocumentFragment()
  for (const c of chats) f.append(chatRow(c, (c.needs ? 'Needs you · ' : '') + (c.doing || c.preview || ''), c.needs ? 'needs' : ''))
  if (chats.length) list.replaceChildren(f); else note(list, 'Could not load your chats')
}
function fillBrief(b) {
  const needs = b.needs || [], active = b.active || [], recent = b.recent || [], f = document.createDocumentFragment()
  if (!peekChat || peekEl.style.display === 'none') $('sheetSub').textContent = needs.length ? (needs.length === 1 ? '1 needs you' : needs.length + ' need you') : active.length ? active.length + ' active' : ''
  if (needs.length) { f.append(section('Needs you', needs.length, 'rose')); for (const c of needs) f.append(chatRow(c, c.needs || 'Waiting for you', 'needs')) }
  if (active.length) { f.append(section('Active', active.length)); for (const c of active) f.append(chatRow(c, c.preview || c.doing || (c.status === 'idle' ? 'Idle' : ''))) }
  if (recent.length) { f.append(section('Recent', recent.length)); for (const c of recent) f.append(chatRow(c, c.preview || c.doing || '')) }
  if (!needs.length && !active.length && !recent.length) f.append(E('div', 'm sys', 'Nothing going on'))
  const all = E('button', 'c more', 'All chats'); all.onclick = () => { listMode = 'all'; listSig = ''; loadList() }; f.append(all)
  list.replaceChildren(f)
}
// Loads the list; redraws only when something changed, and keeps the scroll position.
async function loadList(quiet) {
  if (!quiet && !list.childElementCount) note(list, 'Loading…')
  let b = null
  if (listMode === 'brief') { b = await getJ('/api/brief').catch(() => null); if (!b || !Array.isArray(b.needs)) { listMode = 'all'; b = null } }
  const chats = b ? [...b.needs, ...(b.active || []), ...(b.recent || [])] : await getJ('/api/chats?n=40').catch(() => [])
  const sig = listMode + JSON.stringify(b ? [b.needs, b.active, b.recent] : chats)
  boopIfNew(chats)
  if (sig === listSig && list.childElementCount) return
  listSig = sig
  const top = list.scrollTop
  if (b) fillBrief(b); else fillAll(chats)
  list.scrollTop = top
}
function sheetPoll() {
  clearTimeout(sheetT)
  sheetT = setTimeout(async () => {
    if (!$('sheet').classList.contains('open')) return
    if (!document.hidden) { if (peekEl.style.display === 'none') await loadList(true); else await refreshPeek() }
    sheetPoll()
  }, 5000)
}
function openSheet() { $('sheet').classList.add('open'); listMode = 'brief'; showList(false); loadList(); sheetPoll() }
function showList(back) {
  const was = peekEl.style.display !== 'none'
  list.style.display = ''; peekEl.style.display = 'none'; $('peekFoot').style.display = 'none'; $('sheetBack').style.display = 'none'; $('sheetTitle').textContent = 'Your chats'
  if (back && was) { list.classList.remove('enter'); void list.offsetWidth; list.classList.add('enter'); list.scrollTop = listTop; listSig = ''; lineSig = null; loadList(true) }
}
const peekKey = r => (r.messages || []).length + '|' + (((r.messages || []).slice(-1)[0] || {}).text || '').length
function peekNode(m, fresh) { return m.role === 'user' ? node('me' + (fresh ? ' new' : ''), m.text) : node('kotone md' + (fresh ? ' new' : ''), mdDom(m.text)) }
// A chat opens as a transcript, growing out of its row.
async function peek(c, row) {
  peekChat = c; listTop = list.scrollTop
  const y = row ? Math.round(row.getBoundingClientRect().top + row.offsetHeight / 2 - list.getBoundingClientRect().top) : 0
  list.style.display = 'none'; peekEl.style.display = ''; $('sheetBack').style.display = ''
  peekEl.style.transformOrigin = '50% ' + y + 'px'; peekEl.classList.remove('enter'); void peekEl.offsetWidth; peekEl.classList.add('enter')
  $('sheetTitle').textContent = c.title; $('sheetSub').textContent = c.needs || c.doing || ''
  note(peekEl, 'Loading…'); peekSig = ''
  const r = await getJ('/api/chat?n=40&id=' + encodeURIComponent(c.id)).catch(() => ({ note: 'Could not open this chat' }))
  if (peekChat !== c) return
  const f = document.createDocumentFragment()
  if (r.note) f.append(E('div', 'm sys', r.note))
  for (const m of r.messages || []) f.append(peekNode(m))
  peekEl.replaceChildren(f); peekEl._n = (r.messages || []).length; peekSig = peekKey(r)
  peekEl.scrollTop = peekEl.scrollHeight
  $('peekFoot').style.display = (c.canSend === undefined ? c.cloud : c.canSend) ? '' : 'none'
}
// While a transcript is open: new lines of that chat are added at the end, with a line boop.
async function refreshPeek() {
  const c = peekChat; if (!c) return
  const r = await getJ('/api/chat?n=40&id=' + encodeURIComponent(c.id)).catch(() => null)
  if (!r || peekChat !== c || peekEl.style.display === 'none' || !Array.isArray(r.messages)) return
  const key = peekKey(r); if (key === peekSig) return
  const more = r.messages.length - (peekEl._n || 0), stick = peekEl.scrollHeight - peekEl.scrollTop - peekEl.clientHeight < 90
  peekSig = key
  if (more <= 0 || r.messages.length >= 40) return
  let said = false
  for (const m of r.messages.slice(-more)) { peekEl.append(peekNode(m, true)); if (m.role !== 'user') said = true }
  peekEl._n = r.messages.length
  if (stick) peekEl.scrollTop = peekEl.scrollHeight
  if (said) sfx.play('line')
}
function closeSheet(quiet) { const was = $('sheet').classList.contains('open'); $('sheet').classList.remove('open'); clearTimeout(sheetT); inp.focus(); if (was && quiet !== true) sfx.play('close') }
$('chatsBtn').onclick = openSheet; $('sheetX').onclick = () => closeSheet(); $('sheetBack').onclick = () => showList(true)
$('useChat').onclick = () => { target = peekChat; $('toName').textContent = target.title; $('to').classList.add('show'); inp.placeholder = hint(); closeSheet(true); inp.focus() }
$('toX').onclick = () => { target = null; $('to').classList.remove('show'); inp.placeholder = hint(); inp.focus() }
addEventListener('keydown', e => { if (e.key === 'Escape' && e.target !== inp && $('sheet').classList.contains('open') && !document.querySelector('.opt.open')) { if (peekEl.style.display !== 'none') showList(true); else closeSheet() } })

// ---- COPY-1: a small copy button on every message (hers and yours, here and in an opened chat). The text itself can be marked and copied too.
const COPY_D = 'M6.5 5.5h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zM3.5 10.5h-.2a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .8-.8h6.4a.8.8 0 0 1 .8.8v.2', TICK_D = 'M3.5 8.5l3 3 6-6.5'
async function toClip(t) {
  try { await navigator.clipboard.writeText(t); return true } catch {}
  const a = E('textarea'), had = document.activeElement; a.value = t; a.style.cssText = 'position:fixed;left:-99px;top:0;width:9px;height:9px;opacity:0'; document.body.append(a); a.select()
  let ok = false; try { ok = document.execCommand('copy') } catch {} a.remove(); if (had && had.focus) had.focus({ preventScroll: true }); return ok
}
function copyBtn(m) {
  if (m === live || !m.matches('.me,.kotone') || m.matches('.wait') || m.querySelector(':scope>.cp')) return
  const b = E('button', 'cp'); b.type = 'button'; b.title = 'Copy'; b.setAttribute('aria-label', 'Copy message'); b.append(svg(COPY_D)); let t = 0
  b.onclick = async e => { e.stopPropagation(); const ok = await toClip(m.innerText.trim()); b.classList.toggle('ok', ok); b.title = ok ? 'Copied' : 'Could not copy'; b.replaceChildren(svg(ok ? TICK_D : COPY_D), E('span', '', b.title)); clearTimeout(t); t = setTimeout(() => { b.classList.remove('ok'); b.title = 'Copy'; b.replaceChildren(svg(COPY_D)) }, 1300) }
  m.append(b)
}
{ const seen = new MutationObserver(l => { const s = new Set(); for (const r of l) { const m = r.target.closest('.m'); if (m) s.add(m); for (const n of r.addedNodes) if (n.classList && n.classList.contains('m')) s.add(n) } s.forEach(copyBtn) })
  for (const box of [log, $('peek')]) seen.observe(box, { childList: true, subtree: true }) }

// ---- start ----
try { const d = sessionStorage.getItem('kh-draft'); if (d) setInput(d) } catch {}
syncIcon()
getJ('/api/state').then(s => setSpeak(s.speak)).catch(() => {})
getJ('/api/ping', 3000).then(p => { if (p && typeof p.build === 'string') build = p.build }).catch(() => {})
getJ('/api/history?n=2000').catch(() => []).then(h => {
  if (!Array.isArray(h)) h = []
  older = h.slice(0, Math.max(0, h.length - PAGE))
  h.slice(-PAGE).forEach(render); toEnd(); connect()
})
inp.focus()
if (new URLSearchParams(location.search).has('talk')) startMic(); else sfx.opened()
