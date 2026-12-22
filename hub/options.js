// Options: the one settings view, pushed over the chat inside the Anima window.
// Kotone's settings live in the bridge (/settings, partial saves); the assistant's own (speak, model, messaging) in the hub (/api/prefs).
// Every change saves at once: the control moves first, and moves back if the save fails.
;(() => {
'use strict'
const K = window.KOTONE || {}
const B = K.bridge || 'http://127.0.0.1:8765', LSN = K.listen || 'http://127.0.0.1:8769', HUB = K.hub || ''
const E = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e }
const T = (t, c, s) => { const e = document.createElement(t); if (c) e.className = c; e.textContent = s; return e }
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const get = (o, k) => k.split('.').reduce((a, x) => (isObj(a) ? a[x] : undefined), o)
const set = (o, k, v) => { const ks = k.split('.'), last = ks.pop(); let a = o; for (const x of ks) a = isObj(a[x]) ? a[x] : (a[x] = {}); if (v === undefined) delete a[last]; else a[last] = v }
const fin = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

// Only these sections are ever sent to the bridge. The three position keys are never sent, except by "Back to corner".
const SECTIONS = ['assistant', 'stage', 'reply', 'listen', 'sound', 'voice', 'fun', 'style', 'reader', 'summon', 'updates']
const POS = ['posX', 'posY', 'posMonitor']
// Built-in defaults and ranges, used when the bridge has no /settings/schema (or does not list a key).
const DEF = {
  'assistant.name': 'Anima',
  'stage.enabled': true, 'stage.gameMode': true, 'stage.closeAiriWindows': true, 'stage.monitor': 'primary', 'stage.side': 'right', 'stage.scale': 1,
  'stage.subtitles': true, 'stage.subtitleSize': 22, 'stage.popup': 'always', 'stage.popupMid': false, 'stage.presence': 'always', 'stage.midText': true, 'stage.hushKey': '', 'stage.linger': 5, 'stage.autoHideSecs': 180, 'stage.glass': 0.55,
  'reply.enabled': true, 'reply.hotkey': 'Ctrl+Alt+R', 'reply.autoSendTerminal': true, 'reply.showSource': true,
  'listen.enabled': false, 'listen.ctrlTalk': true, 'listen.hold': false, 'listen.holdKey': 'RControlKey', 'listen.wake': false, 'listen.wakeWord': 'anima',
  'listen.autoSend': true, 'listen.waitSecs': 6, 'listen.talkPauseSend': false, 'listen.talkPauseSecs': 2, 'listen.mic': '', 'listen.model': 'small.en',
  'sound.chime': true, 'sound.chimeVolume': 0.3, 'sound.duck': true, 'sound.duckLevel': 0.08, 'sound.uiSounds': true, 'sound.lineBoop': true, 'sound.theme': 'christmas', 'sound.impacts': true,
  'reader.enabled': true, 'reader.web': true, 'summon.tray': 'avatar', 'summon.hotkey': '', 'updates.needsYou': true, 'updates.finished': true,
  'fun.dances': true, 'fun.sadPose': true, 'fun.canProp': true, 'fun.sparkles': true, 'fun.physics': true, 'fun.eyeFollow': true, 'fun.stretch': true, 'style.simplify': true, 'style.accent': 'icy',
  'voice.pitch': 1.06, 'voice.speed': 1.05, 'voice.mix.af_heart': 0.5, 'voice.mix.af_bella': 0.3, 'voice.mix.af_nicole': 0.2,
}
const RANGE = {
  'stage.scale': [0.6, 1.4, 0.05], 'stage.subtitleSize': [14, 36, 1], 'stage.linger': [2, 20, 1], 'stage.autoHideSecs': [0, 900, 30], 'listen.talkPauseSecs': [1, 6, 0.5], 'stage.glass': [0.2, 0.95, 0.05], 'listen.waitSecs': [3, 15, 1],
  'sound.chimeVolume': [0, 1, 0.05], 'sound.duckLevel': [0, 0.5, 0.02], 'voice.pitch': [0.85, 1.2, 0.01], 'voice.speed': [0.8, 1.3, 0.01],
  'voice.mix.af_heart': [0, 1, 0.01], 'voice.mix.af_bella': [0, 1, 0.01], 'voice.mix.af_nicole': [0, 1, 0.01],
}
const RESERVED = ['Ctrl+Alt+D'], HOLD_KEYS = ['RControlKey', 'RMenu', 'F8', 'F9', 'F10', 'Pause', 'Ctrl+Alt+Space']
let S = null, P = {}, SCH = null, monitors = [], mics = [], stack = [], rows = [], hints = [], buildId = ''
// Schema entry for a key. Accepts a flat map ("stage.scale": {...}) or nested sections.
const sch = k => { const a = SCH && (isObj(SCH[k]) ? SCH[k] : get(SCH, k)); return isObj(a) && ('type' in a || 'default' in a || 'min' in a || 'max' in a || 'options' in a) ? a : null }
const def = k => { const s = sch(k); return s && s.default !== undefined && s.default !== null ? s.default : DEF[k] }
const rng = k => { const s = sch(k) || {}, r = RANGE[k]; return [fin(s.min, r[0]), fin(s.max, r[1]), r[2]] }
const val = k => { if (k[0] === '@') return P[k.slice(1)]; const v = get(S, k); return v === undefined || v === null ? def(k) : v }

const svg = (d, n = 14, w = 1.5) => '<svg width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'
const chevR = svg('M9 5l7 7-7 7'), chevD = svg('M6 9l6 6 6-6', 12), chevL = svg('M15 5l-7 7 7 7', 18), tickI = svg('M5 12.5l4.5 4.5L19 7.5'), playI = svg('M8 5.5v13l10-6.5z')

// ---- status line (top right): the only place a save problem is shown ----
let msgT = 0
function say(text, err) { const m = document.getElementById('optMsg'); if (!m) return; m.textContent = text; m.className = 'show' + (err ? ' err' : ''); clearTimeout(msgT); msgT = setTimeout(() => { m.className = '' }, 2600) }
const fail = () => say("Couldn't save", true)

// ---- saving ----
const sent = []   // every body posted to the bridge, newest last (read by the test driver)
function postS(body) { sent.push(body); if (sent.length > 60) sent.shift(); return fetch(B + '/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => (r.ok ? r.json() : null)).then(j => (isObj(j) && !j.error ? j : null)).catch(() => null) }
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : String(a) === String(b))
let pend = new Map(), flushT = 0, chain = Promise.resolve()
function put(k, v, wait) {
  if (k[0] === '@') return putPref(k.slice(1), v)
  if (!pend.has(k)) pend.set(k, get(S, k))
  set(S, k, v); refresh()
  clearTimeout(flushT); flushT = setTimeout(() => { chain = chain.then(flush) }, wait ? 150 : 0)
}
async function flush() {
  if (!pend.size) return
  const batch = pend; pend = new Map()
  const body = {}
  for (const k of batch.keys()) { if (!SECTIONS.includes(k.split('.')[0])) continue; if (k.startsWith('voice.mix.')) set(body, 'voice.mix', { ...get(S, 'voice.mix') }); else set(body, k, get(S, k)) }
  const j = await postS(body)
  let bad = !j
  if (!j) { for (const [k, prev] of batch) if (!pend.has(k)) set(S, k, prev) }
  else {
    // The bridge answers with what it stored. A key it dropped or changed did not save: the control goes back.
    for (const k of batch.keys()) { if (pend.has(k)) continue; const got = get(j, k); if (got === undefined || (!k.startsWith('voice.mix.') && !same(got, get(body, k)))) bad = true }
    for (const k of pend.keys()) set(j, k, get(S, k))
    S = j
  }
  if (bad) fail()
  refresh()
}
let prefSeq = 0
function putPref(k, v) {
  const prev = P[k], n = ++prefSeq; P[k] = v; refresh()
  fetch('/api/prefs', { method: 'POST', body: JSON.stringify({ [k]: v }) }).then(r => (r.ok ? r.json() : Promise.reject())).then(j => { if (!isObj(j)) throw 0; if (n !== prefSeq) return; P = j; if (j[k] !== v) fail(); if (window.setSpeak) window.setSpeak(j.speak); refresh() }).catch(() => { if (n === prefSeq) P[k] = prev; fail(); refresh() })
}

// ---- controls (each has .refresh and data-k = the key it writes) ----
const shake = e => { e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake') }
const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
const pct = x => Math.round(x * 100) + '%'
function toggle(k) {
  const b = E('button', 'tg'); b.type = 'button'; b.setAttribute('role', 'switch'); b.dataset.k = k
  b.refresh = () => { const on = !!val(k); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)) }
  b.onclick = () => { put(k, !val(k)); if (window.sfx) window.sfx.play('toggle') }; b.refresh(); return b
}
function seg(k, opts) {
  const s = E('div', 'seg'); s.setAttribute('role', 'radiogroup'); s.dataset.k = k
  const idx = () => opts.findIndex(o => String(o[0]) === String(val(k)))
  s.refresh = () => { const i = idx(); [...s.children].forEach((b, n) => { b.classList.toggle('sel', n === i); b.setAttribute('aria-checked', String(n === i)); b.tabIndex = n === i || (i < 0 && n === 0) ? 0 : -1 }) }
  opts.forEach(([v, t]) => { const b = T('button', '', t); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.v = v; b.onclick = () => { if (String(val(k)) !== String(v) && window.sfx) window.sfx.play('toggle'); put(k, v) }; s.appendChild(b) })
  s.onkeydown = e => { const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0; if (!d) return; e.preventDefault(); const i = Math.max(0, Math.min(opts.length - 1, Math.max(0, idx()) + d)); put(k, opts[i][0]); s.children[i].focus() }
  s.refresh(); return s
}
function dropdown(k, list) {
  const b = E('button', 'dd'); b.type = 'button'; b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false'); b.dataset.k = k
  const sp = b.appendChild(E('span')); b.insertAdjacentHTML('beforeend', chevD)
  const find = L => { const cv = String(val(k)); return L.find(o => String(o[0]) === cv) || (cv.length > 2 && L.find(o => String(o[0]).toLowerCase().includes(cv.toLowerCase()))) || null }
  b.refresh = () => { const L = list(), cur = find(L); sp.textContent = cur ? cur[1] : String(val(k)) || (L[0] ? L[0][1] : '') }
  b.onclick = e => { e.stopPropagation(); if (b.getAttribute('aria-expanded') === 'true') return closeMenu(); const L = list(), cur = find(L); openMenu(b, L, cur ? cur[0] : val(k), v => put(k, v)) }
  b.refresh(); return b
}
function slider(k, fmt) {
  const [min, max, step] = rng(k), i = E('input'), v = E('span', 'v'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.dataset.k = k
  i.refresh = () => { const x = Math.min(max, Math.max(min, +val(k) || 0)); if (+i.value !== x) i.value = x; i.style.setProperty('--p', ((x - min) / (max - min) * 100) + '%'); const t = fmt ? fmt(x) : String(x); v.textContent = t; i.setAttribute('aria-valuetext', t) }
  i.oninput = () => put(k, +i.value, true)
  i.onkeydown = e => { if (e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); put(k, Math.round(Math.min(max, Math.max(min, +i.value + (e.key === 'ArrowRight' ? 1 : -1) * step * 10)) * 1000) / 1000, true) } }
  i.refresh(); return [v, i]
}
function nameInput(k) {
  const i = E('input', 'txt'); i.type = 'text'; i.maxLength = 16; i.spellcheck = false; i.autocomplete = 'off'; i.dataset.k = k
  i.refresh = () => { if (document.activeElement !== i) i.value = cap(String(val(k) || '')) }
  i.onchange = () => { const v = i.value.trim(); if (/^[A-Za-z]{3,16}$/.test(v)) { const n = k === 'assistant.name' ? cap(v) : v.toLowerCase(); i.value = cap(n); if (!same(n, val(k))) put(k, n) } else { shake(i); i.value = cap(String(val(k) || '')) } }
  i.onkeydown = e => { if (e.key === 'Enter') i.blur() }
  i.refresh(); return i
}
function openMenu(anchor, items, cur, pick) {
  closeMenu(); if (!items.length) return
  const m = E('div', 'menu'); m.id = 'optMenu'; m.setAttribute('role', 'listbox'); let kb = Math.max(0, items.findIndex(o => String(o[0]) === String(cur)))
  items.forEach(([v, t], i) => { const d = E('div', i === kb ? 'kb' : ''), on = String(v) === String(cur); d.id = 'optMenu' + i; d.setAttribute('role', 'option'); d.setAttribute('aria-selected', String(on)); d.appendChild(E('i', '', on ? tickI : '')); d.appendChild(T('span', '', t)); d.onclick = e => { e.stopPropagation(); closeMenu(); pick(v) }; m.appendChild(d) })
  view.appendChild(m); const r = anchor.getBoundingClientRect()
  m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + 'px'; m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px'
  m.anchor = anchor; anchor.setAttribute('aria-expanded', 'true'); anchor.setAttribute('aria-activedescendant', 'optMenu' + kb)
  m.kb = d => { kb = Math.max(0, Math.min(items.length - 1, kb + d)); [...m.children].forEach((c, i) => c.classList.toggle('kb', i === kb)); m.children[kb].scrollIntoView({ block: 'nearest' }); anchor.setAttribute('aria-activedescendant', 'optMenu' + kb) }
  m.pick = () => { const v = items[kb][0]; closeMenu(); pick(v) }
}
function closeMenu() { const m = document.getElementById('optMenu'); if (!m) return; if (m.anchor) { m.anchor.setAttribute('aria-expanded', 'false'); m.anchor.removeAttribute('aria-activedescendant') } m.remove() }
document.addEventListener('click', e => { if (!e.target.closest('#optMenu')) closeMenu() })

// ---- key recorders ----
// Names the stage understands (WinForms Keys) for the hold key; shown with friendlier words.
const CODE = { ControlRight: 'RControlKey', ControlLeft: 'LControlKey', AltRight: 'RMenu', AltLeft: 'LMenu', ShiftRight: 'RShiftKey', ShiftLeft: 'LShiftKey', Space: 'Space', Pause: 'Pause', CapsLock: 'Capital', ScrollLock: 'Scroll', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Backquote: 'Oemtilde' }
const KN = { RControlKey: 'Right Ctrl', LControlKey: 'Left Ctrl', ControlKey: 'Ctrl', RMenu: 'Right Alt', LMenu: 'Left Alt', Menu: 'Alt', RShiftKey: 'Right Shift', LShiftKey: 'Left Shift', Capital: 'Caps Lock', Scroll: 'Scroll Lock', Oemtilde: '`' }
const keyText = v => (v ? String(v).split('+').map(p => KN[p] || p).join(' + ') : 'None')
const holdName = e => { const c = e.code; let m; if (CODE[c]) return CODE[c]; if ((m = /^Key([A-Z])$/.exec(c))) return m[1]; if ((m = /^Digit(\d)$/.exec(c))) return 'D' + m[1]; if (/^F\d{1,2}$/.test(c)) return c; if ((m = /^Numpad(\d)$/.exec(c))) return 'NumPad' + m[1]; return null }
const plainCtrl = v => /^(?:[RL]?ControlKey|Ctrl|RCtrl)$/i.test(String(v || ''))
const isMod = e => ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)
// kind 'combo': Ctrl/Alt/Win plus one key (reply, summon). kind 'hold': one key, or modifiers plus a key.
// Backspace or Delete while recording: back to `clear` (the default, or empty for the summon shortcut). Escape: cancel.
function recorder(k, kind, clear, clash) {
  const b = E('button', 'keyrec'); b.type = 'button'; b.dataset.k = k; let lone = null
  const rec = () => b.classList.contains('rec'), stop = () => { b.classList.remove('rec'); lone = null; b.refresh() }
  b.refresh = () => { if (rec()) return; const v = val(k); b.textContent = keyText(v); b.classList.toggle('unset', !v) }
  b.onclick = () => { if (rec()) return; b.classList.add('rec'); b.classList.remove('unset'); b.textContent = 'Press keys' }
  b.onkeydown = e => {
    if (!rec()) return
    if (e.key === 'Tab') { stop(); return }
    e.preventDefault(); e.stopPropagation()
    if (e.key === 'Escape') return stop()
    if (e.key === 'Backspace' || e.key === 'Delete') { stop(); return put(k, clear) }
    if (isMod(e)) { lone = kind === 'hold' ? holdName(e) : null; return }
    lone = null
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', kind === 'combo' && e.metaKey && 'Win'].filter(Boolean)
    const key = kind === 'hold' ? holdName(e) : e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key
    const combo = key ? [...mods, key].join('+') : ''
    const ok = kind === 'hold' ? !!key : /^[A-Za-z0-9]{1,12}$/.test(key) && mods.some(m => m !== 'Shift') && !RESERVED.includes(combo) && combo !== 'Ctrl+Alt+Space' && !/^Ctrl\+Shift\+[A-Z]$/.test(combo) && !(clash && combo === val(clash))
    if (!ok) return shake(b)
    stop(); put(k, combo)
  }
  b.onkeyup = e => { if (rec() && kind === 'hold' && lone && isMod(e)) { e.preventDefault(); const v = lone; stop(); put(k, v) } }
  b.onblur = stop; b.refresh(); return b
}

function holdKey() { const s = sch('listen.holdKey'), opts = s ? (Array.isArray(s.options) && s.options.length ? s.options : null) : HOLD_KEYS; return opts ? dropdown('listen.holdKey', () => opts.map(v => [v, keyText(v)])) : recorder('listen.holdKey', 'hold', def('listen.holdKey')) }

// ---- rows, groups ----
let curPage = ''
function row(label, ctl, o = {}) {
  const r = E('div', 'row' + (o.cls ? ' ' + o.cls : '')); r.appendChild(T('div', 'l', label))
  for (const c of [].concat(ctl || [])) { r.appendChild(c); if (c.dataset && c.dataset.k && !c.getAttribute('aria-label')) c.setAttribute('aria-label', label) }
  r.when = o.when; r.pg = curPage; r.kw = (label + ' ' + (o.kw || '')).toLowerCase(); rows.push(r); return r
}
function group(title, list, hint) {
  const g = E('div', 'grp'); if (title) g.appendChild(T('div', 'gh', title))
  const c = E('div', 'card'); list.forEach(x => { c.appendChild(x); x.kw += ' ' + (title || '').toLowerCase() }); g.appendChild(c)
  if (hint) { const h = E('div', 'gn'); if (typeof hint === 'function') { h.refresh = () => hint(h); hints.push(h) } else h.textContent = hint; g.appendChild(h) }
  return g
}
function act(label, run, o = {}) {
  const r = row(label, o.icon ? E('span', 'chev', o.icon) : T('span', 'note', ''), { ...o, cls: 'act' + (o.cls ? ' ' + o.cls : '') }); r.tabIndex = 0; r.setAttribute('role', 'button')
  r.onclick = () => run(r); r.onkeydown = e => { if (e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); run(r) } }; return r
}
const link = (label, page, o) => act(label, () => push(page), { ...o, icon: chevR })
function note(r, text) { const n = r.querySelector('.note'); if (!n) return; n.textContent = text; clearTimeout(n.t); n.t = setTimeout(() => { n.textContent = '' }, 2200) }
function confirmRow(label, ask, goLabel, run, o = {}) {
  let t = 0
  const r = act(label, () => {
    if (r.querySelector('.confirm')) return
    const l = r.querySelector('.l'), c = E('div', 'confirm'), no = T('button', '', 'Cancel'), yes = T('button', 'go', goLabel); no.type = yes.type = 'button'; c.append(no, yes); l.textContent = ask; r.appendChild(c)
    const back = f => { clearTimeout(t); c.remove(); l.textContent = label; if (f === true) r.focus() }
    no.onclick = e => { e.stopPropagation(); back(true) }; yes.onclick = e => { e.stopPropagation(); back(true); run(r) }
    t = setTimeout(back, 5000); no.focus()
  }, o)
  return r
}
const sl = (label, k, fmt, o) => row(label, slider(k, fmt), o)

// ---- actions ----
const jget = (url, ms = 2500) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); return fetch(url, { signal: c.signal, cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null).finally(() => clearTimeout(t)) }
// Keeps known sections only and never the position keys.
function clean(o) { const out = {}; for (const s of SECTIONS) if (isObj(o[s])) out[s] = { ...o[s] }; if (out.stage) for (const k of POS) delete out.stage[k]; return out }
const dbg = { sent, exported: null, previewed: '' }
async function corner(r) {
  const j = await postS({ stage: { posX: null, posY: null, posMonitor: null } })
  if (!j || POS.some(k => get(j, 'stage.' + k) != null)) return fail()
  for (const k of pend.keys()) set(j, k, get(S, k)); S = j; refresh(); note(r, 'Done')
}
function preview() {
  const names = ['aero-line', 'aero-reply']; let i = 0
  const go = () => { if (i >= names.length) return; const a = new Audio(HUB + '/sounds/' + names[i++] + '.wav'); a.volume = Math.min(1, Math.max(0.05, +val('sound.chimeVolume') || 0.3)); a.onerror = go; dbg.previewed = a.src; const p = a.play(); if (p && p.catch) p.catch(() => {}) }
  go()
}
async function exportS() {
  const d = await jget(B + '/settings/data'); if (!isObj(d)) return say("Couldn't export", true)
  const a = E('a'), url = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2) + '\n'], { type: 'application/json' }))
  a.href = url; a.download = 'settings.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); dbg.exported = d
}
async function importText(text) {
  let o = null; try { o = JSON.parse(String(text).replace(/^\uFEFF/, '')) } catch {}
  const body = isObj(o) ? clean(o) : {}
  if (!Object.keys(body).length) return say('Wrong file', true)
  const j = await postS(body); if (!j) return fail()
  S = j; refresh(); say('Imported')
}
async function resetS() {
  const d = await jget(B + '/settings/defaults'); if (!isObj(d)) return fail()
  const body = clean(d); if (body.stage && body.stage.gameMode === undefined) body.stage.gameMode = true
  const j = await postS(body); if (!j) return fail()
  S = j; refresh(); say('Reset')
}
const newChat = () => fetch('/api/new', { method: 'POST' }).then(r => { if (!r.ok) throw 0; say('Cleared') }).catch(() => say("Couldn't clear", true))
function testVoice(b) { b.disabled = true; chain = chain.then(flush).then(() => fetch(B + '/settings/test', { method: 'POST' })).catch(() => {}).finally(() => setTimeout(() => { b.disabled = false }, 800)) }

// ---- credits: sound sources and licences from /sounds/CREDITS.md. Text and links only, never HTML from the file. ----
function rich(el, s) {
  s = String(s).replace(/`/g, '').replace(/\*\*/g, '')
  const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)|<>]+)/g; let last = 0, m
  while ((m = re.exec(s))) { if (m.index > last) el.appendChild(document.createTextNode(s.slice(last, m.index))); const a = T('a', '', m[1] || m[3].replace(/^https?:\/\//, '')); a.href = m[2] || m[3]; a.target = '_blank'; a.rel = 'noopener noreferrer'; el.appendChild(a); last = re.lastIndex }
  if (last < s.length) el.appendChild(document.createTextNode(s.slice(last)))
  return el
}
function renderCredits(p, md) {
  let grp = null, card = null, lastRow = null, para = null, heads = 0
  for (const raw of String(md).split(/\r?\n/)) {
    const l = raw.trim(); if (!l) { card = null; para = null; continue }
    if (l.includes('-') && /^[\s:|-]+$/.test(l)) { if (lastRow) { lastRow.remove(); lastRow = null } continue }   // table rule: the row above it was the header
    if (l[0] === '|') {
      para = null
      const cells = l.replace(/^\||\|$/g, '').split('|').map(x => x.trim())
      if (!card) { if (!grp) { grp = E('div', 'grp'); p.appendChild(grp) } card = E('div', 'card'); grp.appendChild(card); grp = null }
      const r = E('div', 'row cr'); rich(r.appendChild(E('b')), cells[0]); const rest = cells.slice(1).filter(Boolean).join(' · '); if (rest) rich(r.appendChild(E('small')), rest)
      card.appendChild(r); lastRow = r; continue
    }
    card = null; lastRow = null
    if (l[0] === '#') { para = null; if (heads++) { grp = E('div', 'grp'); grp.appendChild(T('div', 'gh', l.replace(/^#+\s*/, ''))); p.appendChild(grp) } continue }
    if (para && !/^[-*]\s/.test(l)) rich(para, ' ' + l); else para = rich(p.appendChild(E('div', 'crp')), l.replace(/^[-*]\s+/, ''))
  }
}
async function loadCredits() {
  const p = document.getElementById('pCredits'); if (!p || p.done) return
  let md = null; try { const r = await fetch(HUB + '/sounds/CREDITS.md', { cache: 'no-store' }); if (r.ok) md = await r.text() } catch {}
  p.textContent = ''
  if (!md || !md.trim()) { p.appendChild(T('div', 'none show', 'No credits yet')); return }
  p.done = true; renderCredits(p, md); layout()
}

// ---- pages ----
const page = (id, title) => { const p = E('div', 'page off'); p.id = id; p.dataset.title = title; p.tabIndex = -1; p.inert = true; curPage = id; return p }
const kwOf = id => rows.filter(r => r.pg === id).map(r => r.kw).join(' ')
const buildText = b => { if (!/^\d{12,14}$/.test(b)) return b.slice(0, 24); const d = new Date(+b), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '.' + z(d.getMonth() + 1) + '.' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) }
function build() {
  rows = []; hints = []
  const voice = page('pVoice', 'Voice')
  voice.append(
    group('Blend', [sl('Heart', 'voice.mix.af_heart', pct), sl('Bella', 'voice.mix.af_bella', pct), sl('Nicole', 'voice.mix.af_nicole', pct)]),
    group('Delivery', [sl('Pitch', 'voice.pitch', x => x.toFixed(2)), sl('Speed', 'voice.speed', x => x.toFixed(2) + '×'), row('Casual style', toggle('style.simplify'))]),
  )
  const tb = T('button', 'bigbtn', 'Test voice'); tb.type = 'button'; tb.onclick = () => testVoice(tb); voice.appendChild(tb)

  const adv = page('pAdv', 'Advanced')
  const fi = E('input'); fi.type = 'file'; fi.accept = '.json,application/json'; fi.hidden = true; fi.id = 'optImport'
  fi.onchange = () => { const f = fi.files && fi.files[0]; fi.value = ''; if (!f) return; if (f.size > 90000) return say('Wrong file', true); f.text().then(importText).catch(() => say('Wrong file', true)) }
  adv.append(
    group('Avatar', [row('Tidy AIRI windows', toggle('stage.closeAiriWindows'))]),
    group('Settings', [act('Export settings', exportS), act('Import', () => fi.click()), confirmRow('Reset to defaults', 'Reset everything?', 'Reset', resetS, { cls: 'danger' })]),
    group('About', [link('Credits', 'pCredits', { kw: 'sounds licences' }), row('Version', T('span', 'note', buildId ? buildText(buildId) : 'Unknown'))]),
    fi,
  )
  const cred = page('pCredits', 'Credits')

  const root = page('pRoot', 'Options')
  root.append(
    searchBox,
    group('Anima', [
      row('Name', nameInput('assistant.name'), { kw: 'assistant rename wake word' }),
      row('Speak replies', toggle('@speak'), { kw: 'voice aloud' }),
      row('Model', seg('@model', [['haiku', 'Haiku'], ['sonnet', 'Sonnet'], ['opus', 'Opus']])),
      row('Can message chats', seg('@messaging', [['ask', 'Ask first'], ['all', 'Always']])),
      confirmRow('New conversation', 'Clear history?', 'Clear', newChat),
    ]),
    group('Appearing', [
      row('Presence', seg('stage.presence', [['always', 'Always'], ['speak', 'On speech'], ['min', 'Minimized']]), { kw: 'always there pop up bead minimize' }),
      row('Speaks for', dropdown('stage.popup', () => [['always', 'Every reply'], ['offscreen', "Chats I can't see"], ['never', 'Only when called']]), { kw: 'popup offscreen' }),
      row('Progress text', toggle('stage.midText'), { kw: 'mid turn updates silent' }),
      row('Speak progress', toggle('stage.popupMid'), { kw: 'mid turn updates voice' }),
      row('Read open chats', toggle('reader.enabled'), { kw: 'reader watch' }),
      row('Browser tabs', toggle('reader.web'), { when: 'reader.enabled', kw: 'claude.ai web' }),
      sl('Text stays', 'stage.linger', x => x + ' s', { kw: 'linger seconds pill' }),
      sl('Leaves after', 'stage.autoHideSecs', x => x ? (x < 60 ? x + ' s' : +(x / 60).toFixed(1) + ' min') : 'never', { kw: 'hide away disappear inactivity quiet' }),
      row('Hide in games', toggle('stage.gameMode'), { kw: 'game mode' }),
      row('Show avatar', toggle('stage.enabled'), { kw: 'avatar' }),
    ]),
    group('Updates', [
      row('Needs you', toggle('updates.needsYou'), { kw: 'notify waiting blocked question tell' }),
      row('Finished', toggle('updates.finished'), { kw: 'notify done status tell' }),
      // BRINGUP-1: a chat that needs you comes up on this monitor, in front, on top for ~20 s (settings.json bringup; also off with kotone\\bringup.off).
      row('Bring chats up', toggle('@bringup'), { kw: 'bring up window front topmost main monitor permission allow needs you' }),
      row('Bring to', seg('@bringupMonitor', [['primary', 'Main'], ['left', 'Left'], ['right', 'Right']]), { when: '@bringup', kw: 'bring up monitor screen display' }),
    ]),
    group('Place', [
      row('Monitor', dropdown('stage.monitor', () => [['primary', 'Primary'], ...monitors.map(m => [m.index, String(m.name || 'Display ' + (m.index + 1)) + (m.primary ? ' (primary)' : '')])]), { kw: 'screen display' }),
      row('Side', seg('stage.side', [['left', 'Left'], ['right', 'Right']])),
      sl('Size', 'stage.scale', pct, { kw: 'scale zoom' }),
      act('Back to corner', corner, { kw: 'position reset' }),
    ]),
    group('Look', [
      row('Glass', [T('span', 'e', 'Clear'), slider('stage.glass', pct)[1], T('span', 'e', 'Solid')], { kw: 'clear solid opacity' }),
      row('Accent', seg('style.accent', [['icy', 'Icy'], ['mint', 'Mint'], ['lavender', 'Lavender']]), { kw: 'colour color tint pastel ice blue' }),
      row('Subtitles', toggle('stage.subtitles')),
      sl('Text size', 'stage.subtitleSize', x => x + ' px', { when: 'stage.subtitles', kw: 'subtitle' }),
      row('Chat name tag', toggle('reply.showSource'), { kw: 'sent from source' }),
      row('Sparkles', toggle('fun.sparkles'), { kw: 'effect' }),
      row('Physics play', toggle('fun.physics'), { kw: 'ragdoll throw grab' }),
      row('Eye follow', toggle('fun.eyeFollow'), { kw: 'look eye head mouse track cursor' }),
      row('Stretch', toggle('fun.stretch'), { when: 'fun.physics', kw: 'rubber band pull tug' }),
    ]),
    group('Summon', [
      row('Tray click', seg('summon.tray', [['avatar', 'Avatar'], ['window', 'Window']])),
      row('Summon shortcut', recorder('summon.hotkey', 'combo', '', 'reply.hotkey'), { kw: 'hotkey' }),
      row('Reply shortcut', recorder('reply.hotkey', 'combo', def('reply.hotkey'), 'summon.hotkey'), { kw: 'hotkey' }),
      row('Hush shortcut', recorder('stage.hushKey', 'combo', '', 'reply.hotkey'), { kw: 'hotkey stop talking interrupt' }),
    ], 'Off in games'),
    group('Talking', [
      row('Wake word', toggle('listen.wake')),
      row('Tap Ctrl', toggle('listen.ctrlTalk'), { kw: 'talk' }),
      row('Hold a key', toggle('listen.hold'), { kw: 'talk push' }),
      row('Key', holdKey(), { when: 'listen.hold', kw: 'hold' }),
      row('Listen after she speaks', toggle('listen.enabled')),
      row('Send by itself', toggle('listen.autoSend'), { kw: 'auto send' }),
      row('Pause sends', toggle('listen.talkPauseSend'), { kw: 'stop talking silence send talk' }),
      sl('Pause length', 'listen.talkPauseSecs', x => x + ' s', { when: 'listen.talkPauseSend', kw: 'seconds silence' }),
      sl('Wait', 'listen.waitSecs', x => x + ' s', { kw: 'seconds' }),
      row('Microphone', dropdown('listen.mic', () => { const cv = String(val('listen.mic') || ''), L = mics.map(m => [m, m.replace(/^Microphone \((.*)\)$/, '$1')]); return L.length ? L : cv ? [[cv, cv]] : [] }), { kw: 'mic input' }),
      row('Accuracy', seg('listen.model', [['tiny.en', 'Fast'], ['base.en', 'Balanced'], ['small.en', 'Best']]), { kw: 'model' }),
    ], h => { const w = !!val('listen.hold') && plainCtrl(val('listen.holdKey')); h.textContent = w ? 'Also your Discord key?' : ''; h.className = 'gn' + (w ? ' warn' : '') }),
    group(null, [link('Voice', 'pVoice', { kw: kwOf('pVoice') })]),
    group('Sound', [
      row('Sounds', toggle('sound.chime'), { kw: 'chime' }),
      row('Chat boop', toggle('sound.lineBoop'), { when: 'sound.chime', kw: 'bell line' }),
      row('Button sounds', toggle('sound.uiSounds'), { when: 'sound.chime', kw: 'ui taps' }),
      row('Sound set', seg('sound.theme', [['christmas', 'Christmas'], ['frost', 'Frost'], ['plain', 'Plain']]), { when: 'sound.chime', kw: 'theme bells christmas' }),
      row('Impact sounds', toggle('sound.impacts'), { when: 'sound.chime', kw: 'impacts hit wall throw' }),
      sl('Volume', 'sound.chimeVolume', pct, { when: 'sound.chime' }),
      act('Preview', preview, { when: 'sound.chime', icon: playI, kw: 'play boop' }),
      row('Quiet other apps', toggle('sound.duck'), { kw: 'duck lower' }),
      sl('Level', 'sound.duckLevel', pct, { when: 'sound.duck', kw: 'duck' }),
    ]),
    group('Reply', [
      row('Reply button', toggle('reply.enabled')),
      row('Send in terminal', toggle('reply.autoSendTerminal'), { when: 'reply.enabled', kw: 'auto' }),
    ]),
    group('Fun', [row('Dances', toggle('fun.dances')), row('Sad pose', toggle('fun.sadPose')), row('Energy can', toggle('fun.canProp'), { kw: 'prop' })]),
    group(null, [link('Advanced', 'pAdv', { kw: kwOf('pAdv') })]),
  )
  const none = T('div', 'none', 'No results'); none.id = 'optNone'; root.appendChild(none)
  return [root, voice, adv, cred]
}
function layout() {
  let any = false
  view.querySelectorAll('.card').forEach(c => {
    let first = true
    for (const r of c.children) { const vis = !r.classList.contains('hide') && !r.classList.contains('nomatch'); r.classList.toggle('first', vis && first); if (vis) first = false }
    c.parentNode.classList.toggle('gone', first); if (!first && c.closest('#pRoot')) any = true
  })
  const n = document.getElementById('optNone'); if (n) n.classList.toggle('show', !any)
}
function refresh() {
  for (const r of rows) { if (r.when) r.classList.toggle('hide', !r.when.split('&').every(k => !!val(k))); for (const c of r.children) if (c.refresh) c.refresh() }
  for (const h of hints) h.refresh()
  if (window.setAssistantName) window.setAssistantName(val('assistant.name'))
  if (S) accent(val('style.accent'))
  layout()
}
// AERONEO: style.accent picks the pastel of the whole window (hub.html :root[data-accent])
// DIRECTOR-1: 'icy' is the default; anything unknown is icy.
function accent(a) { document.documentElement.dataset.accent = a === 'lavender' || a === 'mint' ? a : 'icy' }
function filter() {
  const q = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  for (const r of rows) if (r.pg === 'pRoot') r.classList.toggle('nomatch', !q.every(w => r.kw.includes(w)))
  layout()
}

// ---- the view and its navigation ----
const searchBox = E('div', 'osearch', '<input id="optSearch" type="search" placeholder="Search" aria-label="Search" autocomplete="off" spellcheck="false">'), search = searchBox.firstChild; search.oninput = () => filter()
const view = E('div', 'opt'); view.setAttribute('role', 'dialog'); view.setAttribute('aria-label', 'Options'); view.tabIndex = -1; view.inert = true
view.innerHTML = '<div class="ohead"><button class="obk" id="optBack" type="button" aria-label="Back">' + chevL + '</button><b id="optTitle">Options</b><span id="optMsg" role="status" aria-live="polite"></span></div>'
  + '<div class="pages" id="optPages"></div>'
document.body.appendChild(view)
const pages = view.querySelector('#optPages'), titleEl = view.querySelector('#optTitle')
const openers = {}
function show() {
  stack.forEach((id, i) => { const p = document.getElementById(id), top = i === stack.length - 1; p.classList.remove('off'); p.classList.toggle('back', !top); p.inert = !top })
  titleEl.textContent = document.getElementById(stack[stack.length - 1]).dataset.title
  view.classList.toggle('sub', stack.length > 1)
}
function push(id) { const p = document.getElementById(id); if (!p || stack.includes(id)) return; closeMenu(); openers[id] = document.activeElement; stack.push(id); show(); p.focus({ preventScroll: true }); if (id === 'pCredits') loadCredits() }
function pop(quiet) {
  closeMenu()
  if (stack.length <= 1) { if (quiet !== true && stack.length && window.sfx) window.sfx.play('close'); view.classList.remove('open'); view.inert = true; stack = []; const i = document.getElementById('in'); if (i) i.focus(); return }
  const id = stack.pop(), p = document.getElementById(id); p.classList.add('off'); p.classList.remove('back'); p.inert = true; show()
  const o = openers[id]; if (o && o.isConnected) o.focus({ preventScroll: true })
}
view.querySelector('#optBack').onclick = pop
let opening = false
window.openOptions = async sub => {
  if (opening) return; opening = true
  try {
    const [s, p, sc, pg] = await Promise.all([jget(B + '/settings/data'), jget('/api/prefs'), jget(B + '/settings/schema'), jget('/api/ping')])
    if (!isObj(s)) { const st = document.getElementById('status'); if (st) { st.textContent = 'Options are offline'; setTimeout(() => { if (st.textContent === 'Options are offline') st.textContent = '' }, 2500) } return }
    S = s; P = isObj(p) ? p : {}; SCH = isObj(sc) ? (isObj(sc.keys) ? sc.keys : isObj(sc.schema) ? sc.schema : sc) : null; buildId = pg && pg.build != null ? String(pg.build) : ''; pend = new Map()
    jget(B + '/settings/monitors', 9000).then(m => { if (Array.isArray(m)) { monitors = m; refresh() } })
    jget(LSN + '/mics').then(m => { const a = Array.isArray(m) ? m : m && Array.isArray(m.mics) ? m.mics : []; mics = a.map(x => (typeof x === 'string' ? x : x && x.name)).filter(Boolean); refresh() })
    closeMenu(); pages.textContent = ''; build().forEach(x => pages.appendChild(x)); search.value = ''; refresh(); filter()
    stack = ['pRoot']; show(); view.inert = false; view.classList.add('open')
    if (typeof sub === 'string') push(sub); else setTimeout(() => { if (stack.length === 1) view.focus({ preventScroll: true }) }, 60)
  } finally { opening = false }
}
window.closeOptions = () => { while (stack.length) pop(true) }
window.__opt = Object.assign(dbg, { state: () => S, prefs: () => P, idle: () => new Promise(r => setTimeout(r, 200)).then(() => chain), importText })
document.addEventListener('keydown', e => {
  if (!view.classList.contains('open')) return
  const m = document.getElementById('optMenu')
  if (m) {
    if (e.key === 'ArrowDown') { m.kb(1); e.preventDefault() } else if (e.key === 'ArrowUp') { m.kb(-1); e.preventDefault() } else if (e.key === 'Enter') { m.pick(); e.preventDefault() } else if (e.key === 'Escape') { closeMenu(); e.preventDefault(); e.stopImmediatePropagation() } else if (e.key === 'Tab') closeMenu()
    return
  }
  if (e.key === 'Escape' && !document.querySelector('.keyrec.rec')) { e.preventDefault(); e.stopImmediatePropagation(); if (search.value && stack.length === 1) { search.value = ''; filter(); return } pop() }
}, true)
jget(B + '/settings/data').then(s => { if (isObj(s) && isObj(s.style)) accent(s.style.accent) })
if (location.hash === '#options') setTimeout(() => window.openOptions(), 0)
})()
