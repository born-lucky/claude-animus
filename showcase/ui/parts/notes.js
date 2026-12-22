// owner: Wave-3 NOTES UI task (T4): the Notes view (#noteswrap > #notes), registered with
//   Animus.view('notes', {show, hide, subtitle, actions, filters, search:{placeholder, value, onInput}})
// Three glass columns: rail (vault, Today, scopes, tags) · list (notes or search hits) · reader / editor.
// Reads  GET /api/notes/status · home · list · search · note · file      (shapes: PLAN2.md 2.6)
// Writes POST /api/notes/vault · save · delete · daily · open · rescan   and POST /api/anima/say {text} for "Send to Anima".
// Listens to SSE {type:'notes-index'} and {type:'note'}, and to the bus events 'go' {view:'notes', arg:{path}|{new:true}} and
// 'note-from' {kind:'item',id,title} | {kind:'commit',repo,hash,title}  (opens the editor with that link attached).
// Markdown is drawn only through Animus.md (parts/md.js, escape-first). Everything else is written with H() (escaped).
// Wave 3 R5: rows and backlinks are drag sources (data-drag {kind:'note', path, title}); the list takes dropped cards (a new note
//   with the link, through the 'note-from' flow) and so does the reader / editor (while editing: the link joins the open note; a
//   dropped note adds a [[wikilink]]). "Remind me" and "Learn this" in the reader: POST /api/mind/add {kind:'todo'|'learn', ...,
//   src:{type:'note', ref}}; Learn's cue is the heading your selection is under, else the note's title.
// Keys: Esc leaves the editor / the add-a-line box; Enter in the add-a-line box sends it. No Ctrl/Shift binds.
(() => {
  'use strict';
  const A = window.Animus; if (!A || !A.view) return;
  const LS = { home: 'notesHome', scope: 'notesScope', sel: 'notesSel', draft: 'notesDraft:' };
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  const S = {
    shown: false, state: 'idle',             // idle | ok | novault | missing | error
    status: null, home: null, cached: false,
    scope: ['animus', 'recent', 'all'].includes(lsGet(LS.scope)) ? lsGet(LS.scope) : 'animus', tag: '',
    list: { key: '', notes: [], more: false, loading: false },
    q: '', hits: null, searching: false, partial: false, qseq: 0, qT: 0,
    sel: lsGet(LS.sel) || '', note: null, noteState: 'none', nseq: 0,      // none | loading | ok | error
    edit: null, pane: 'list', line: false, picker: false, busy: false, homeT: 0, seq: 0, painted: false, delArm: 0,
  };
  const root = () => document.getElementById('notes');
  const $n = sel => { const r = root(); return r ? r.querySelector(sel) : null; };
  const H = s => String(s == null ? '' : s).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
  const ic = k => { try { return (typeof I === 'object' && I[k]) || ''; } catch { return ''; } };
  const icon = () => { try { if (typeof EICON === 'string') return EICON; } catch {} return '<img class="amark eicon" src="/ui/anima-icon-256.png" alt="" draggable="false">'; };
  const say = (t, o) => { try { typeof toast === 'function' && toast(t, o); } catch {} };
  const tap = el => { try { typeof play === 'function' && play('tap', el); } catch {} };
  const head = () => { try { typeof renderHead === 'function' && typeof view !== 'undefined' && view === 'notes' && renderHead(); } catch {} };
  const num = n => (+n || 0).toLocaleString('en-US');
  const narrow = () => window.matchMedia('(max-width:940px)').matches;

  /* ---------- time ---------- */
  const rel = d => {
    const dt = new Date(d); if (!d || isNaN(dt)) return ''; const s = (Date.now() - dt) / 1000;
    if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago';
    if (s < 86400 * 7) return Math.round(s / 86400) + ' d ago';
    return dt.toLocaleDateString('en-US', dt.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const full = d => { const dt = new Date(d); return !d || isNaN(dt) ? '' : dt.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const dayName = d => { const dt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? d + 'T12:00:00' : d); return !d || isNaN(dt) ? 'Today' : dt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };

  /* ---------- server ---------- */
  async function jget(url) { const r = await fetch(url); let j = null; try { j = await r.json(); } catch {} if (!j) j = { ok: false, error: 'HTTP ' + r.status }; j._status = r.status; return j; }
  async function jpost(url, body) {
    try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); let j = null; try { j = await r.json(); } catch {} if (!j) j = { ok: r.ok }; j._status = r.status; return j; }
    catch { return { ok: false, error: 'offline', _status: 0 }; }
  }
  const WHY = { 'outside-folder': 'Only notes in the Animus folder can be changed here', 'bad-path': 'That note name cannot be used', 'no-vault': 'Pick a vault first', 'no-daily': 'There is no daily note for today yet', offline: 'Animus is not answering' };
  const why = (r, fallback) => (r && WHY[r.error]) || fallback;

  async function refresh(quiet) {
    const my = ++S.seq;
    let st, hm;
    try { [st, hm] = await Promise.all([jget('/api/notes/status'), jget('/api/notes/home')]); }
    catch { if (my !== S.seq) return; if (!S.home) { S.state = 'error'; draw(); head(); } return; }
    if (my !== S.seq) return;
    if (st._status === 404 || st._status === 501 || st._status === 503 || st.error === 'notes-unavailable') { S.state = 'missing'; S.home = null; lsSet(LS.home, null); draw(); head(); return; }
    if (!st.ok) { if (!S.home || !quiet) { S.state = 'error'; draw(); head(); } return; }
    S.status = st;
    if (!st.configured || !st.vault) { S.state = 'novault'; S.home = null; S.note = null; lsSet(LS.home, null); draw(); head(); return; }
    S.state = 'ok';
    if (hm && hm.ok) { S.home = hm; S.cached = false; try { lsSet(LS.home, JSON.stringify({ vault: st.vault.name, folder: st.folder, home: hm })); } catch {} }
    else if (!S.home) { S.state = 'error'; draw(); head(); return; }
    syncList(S.list.key !== listKey() || S.list.notes.length <= 60);
    const el = root();
    if (el && !el.querySelector(':scope > .nrail')) draw(); else { drawRail(); drawList(); }   // first answer without a cached home: build the columns now
    head();
    if (!S.edit) { if (S.sel && S.noteState === 'none') openNote(S.sel, { quiet: true, keepPane: true }); else if (!S.sel) autoOpen(); else if (S.noteState !== 'loading' && !S.note) drawReader(); }
  }
  const later = (ms = 500) => { clearTimeout(S.homeT); S.homeT = setTimeout(() => { if (S.shown) refresh(true); }, ms); };

  /* ---------- the list (scope / tag) ---------- */
  const listKey = () => S.tag ? 'tag:' + S.tag : S.scope;
  function syncList(force) {
    const key = listKey(), h = S.home;
    if (!h) return;
    if (!S.tag && S.scope === 'animus') S.list = { key, notes: (h.animus || []).slice(), more: (h.counts && h.counts.animus || 0) > (h.animus || []).length, loading: false };
    else if (!S.tag && S.scope === 'recent') S.list = { key, notes: (h.recent || []).slice(), more: false, loading: false };
    else if (force || S.list.key !== key) { S.list = { key, notes: S.list.key === key ? S.list.notes : [], more: S.list.key === key && S.list.more, loading: true }; loadList(false); }
  }
  async function loadList(older) {
    const key = listKey(), last = older ? S.list.notes[S.list.notes.length - 1] : null;
    const qs = new URLSearchParams({ scope: S.tag || S.scope === 'all' || S.scope === 'recent' ? 'vault' : 'animus', n: '60' });
    if (S.tag) qs.set('tag', S.tag); if (last) qs.set('before', last.mtime);
    S.list.loading = true; if (older) drawList();
    let r = null; try { r = await jget('/api/notes/list?' + qs); } catch {}
    if (key !== listKey()) return;
    S.list.loading = false;
    if (r && r.ok) { const seen = new Set(older ? S.list.notes.map(n => n.path) : []); S.list.notes = (older ? S.list.notes : []).concat((r.notes || []).filter(n => !seen.has(n.path))); S.list.more = !!r.more; }
    else if (!older) S.list.error = true;
    drawList(); if (!S.sel && !S.edit) autoOpen();
  }
  function setScope(scope, tag) {
    S.scope = scope || S.scope; S.tag = tag || ''; lsSet(LS.scope, S.scope);
    if (S.q) { S.q = ''; S.hits = null; S.searching = false; ++S.qseq; const q = document.getElementById('q'); if (q && typeof view !== 'undefined' && view === 'notes') q.value = ''; }
    S.pane = 'list'; syncList(true); drawRail(); drawList(); paneSync();
  }

  /* ---------- search: index hits first, then the deep pass fades in ---------- */
  function onSearch(v) {
    S.q = String(v || ''); clearTimeout(S.qT);
    const q = S.q.trim();
    if (!q) { ++S.qseq; S.hits = null; S.searching = false; drawList(); return; }
    S.searching = true; if (S.hits === null) { S.hits = []; } drawList(true);
    S.qT = setTimeout(() => runSearch(q), 140);
  }
  async function runSearch(q) {
    const my = ++S.qseq; S.pane = 'list'; paneSync();
    let r = null; try { r = await jget('/api/notes/search?n=40&deep=0&q=' + encodeURIComponent(q)); } catch {}
    if (my !== S.qseq) return;
    S.hits = (r && r.ok && r.hits) || []; S.partial = false; drawList();
    let d = null; try { d = await jget('/api/notes/search?n=40&deep=1&q=' + encodeURIComponent(q)); } catch {}
    if (my !== S.qseq) return;
    S.searching = false;
    if (d && d.ok) { const have = new Set(S.hits.map(h => h.path)); const extra = (d.hits || []).filter(h => !have.has(h.path)).map(h => Object.assign({ _deep: true }, h)); S.hits = S.hits.concat(extra); S.partial = !!d.partial; }
    drawList();
  }

  /* ---------- one note ---------- */
  async function openNote(path, o = {}) {
    if (!path) return;
    if (S.edit && !o.force) { if (dirty()) { saveDraft(true); say('Draft kept'); } S.edit = null; head(); }
    const my = ++S.nseq, same = S.note && S.note.path === path;
    S.sel = path; lsSet(LS.sel, path); if (!o.keepPane) S.pane = 'reader';
    if (!same) { S.note = null; S.noteState = 'loading'; }
    markSel(); if (!same) drawReader(); paneSync();
    let r = null; try { r = await jget('/api/notes/note?path=' + encodeURIComponent(path)); } catch {}
    if (my !== S.nseq) return;
    if (r && r.ok && r.note) { S.note = r.note; S.noteState = 'ok'; }
    else if (o.quiet && r && r._status === 404) { S.sel = ''; lsSet(LS.sel, null); S.note = null; S.noteState = 'none'; markSel(); if (!narrow()) return autoOpen(); }
    else { S.note = null; S.noteState = 'error'; }
    if (!S.edit) { drawReader(); if (!same && !o.quiet) { const el = $n('.nread'); if (el) el.scrollTop = 0; } }
  }
  function autoOpen() {                                                     // wide layouts never show an empty reader when there is something to read
    if (S.sel || S.edit || S.picker || narrow()) { if (!S.sel && !S.edit) drawReader(); return; }
    const first = (S.hits && S.hits[0]) || S.list.notes[0] || (S.home && ((S.home.animus || [])[0] || (S.home.recent || [])[0]));
    if (first) openNote(first.path, { quiet: true, keepPane: true }); else drawReader();
  }
  const stripFront = t => String(t || '').replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, '');
  // the body without its frontmatter and without the leading "# Title" line (the title has its own place in the reader and the editor)
  function bodyOf(note) {
    let b = stripFront(note.body).replace(/^\s*\n/, '');
    const m = /^#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/.exec(b);
    if (m && m[1].trim().toLowerCase() === String(note.title || '').trim().toLowerCase()) b = b.slice(m[0].length).replace(/^\s*\n/, '');
    return b;
  }

  /* ---------- editor ---------- */
  const draftKey = p => LS.draft + (p || 'new');
  const parseTags = s => [...new Set(String(s || '').split(/[,\s]+/).map(t => t.replace(/^#/, '').trim()).filter(Boolean))].slice(0, 24);
  function readForm() {
    const e = S.edit; if (!e) return;
    const t = $n('.netitle'), b = $n('.nebody'), g = $n('.netags');
    if (t) e.title = t.value; if (b) e.body = b.value; if (g) e.tags = g.value;
  }
  const dirty = () => { const e = S.edit; if (!e) return false; readForm(); return e.title !== e.t0 || e.body !== e.b0 || e.tags !== e.g0 || e.links.length !== e.l0; };
  let draftT = 0;
  function saveDraft(now) {
    clearTimeout(draftT);
    const w = () => { const e = S.edit; if (!e) return; readForm(); if (!dirty()) return lsSet(draftKey(e.path), null); lsSet(draftKey(e.path), JSON.stringify({ title: e.title, body: e.body, tags: e.tags, links: e.links, baseMtime: e.baseMtime, at: Date.now() })); };
    now ? w() : (draftT = setTimeout(w, 300));
  }
  function startEdit(note, extra = {}) {
    if (S.edit && dirty()) saveDraft(true);
    const e = note
      ? { path: note.path, title: note.title || '', body: bodyOf(note), tags: (note.tags || []).join(', '), links: (note.animusLinks || []).map(l => ({ type: l.type, ref: l.ref, title: l.title || '' })), baseMtime: note.mtime, isNew: false }
      : { path: '', title: extra.title || '', body: extra.body || '', tags: 'animus', links: [], baseMtime: null, isNew: true };
    e.t0 = e.title; e.b0 = e.body; e.g0 = e.tags; e.l0 = e.links.length; e.conflict = null; e.restored = false; e.saving = false;
    let d = null; try { d = JSON.parse(lsGet(draftKey(e.path)) || 'null'); } catch {}
    if (d && typeof d === 'object' && !extra.fresh) { e.title = String(d.title || ''); e.body = String(d.body || ''); e.tags = String(d.tags || ''); if (Array.isArray(d.links)) e.links = d.links.filter(l => l && l.type && l.ref).map(l => ({ type: String(l.type), ref: String(l.ref), title: String(l.title || '') })); e.restored = true; }
    if (extra.link && !e.links.some(l => l.type === extra.link.type && l.ref === extra.link.ref)) e.links.push(extra.link);
    if (extra.title && !e.title) e.title = extra.title;
    S.edit = e; S.picker = false; S.pane = 'reader'; S.delArm = 0;
    drawReader(); paneSync(); head(); markSel();
    const f = $n(e.isNew && !e.title ? '.netitle' : '.nebody'); if (f) { try { f.focus({ preventScroll: true }); if (f.tagName === 'TEXTAREA') f.setSelectionRange(f.value.length, f.value.length); } catch {} }
  }
  function cancelEdit(discard) {
    const e = S.edit; if (!e) return;
    if (!discard && dirty()) { saveDraft(true); const key = draftKey(e.path); say('Draft kept', { action: 'Discard', fn: () => { lsSet(key, null); say('Draft discarded'); } }); }
    else { clearTimeout(draftT); lsSet(draftKey(e.path), null); }
    S.edit = null; if (!S.sel) S.pane = 'list';
    drawReader(); paneSync(); head(); markSel();
    if (!S.sel) autoOpen();
  }
  async function saveEdit(mine) {
    const e = S.edit; if (!e || e.saving) return;
    readForm();
    const title = e.title.trim();
    if (!title) { const t = $n('.netitle'); if (t) { t.focus(); t.classList.add('bad'); } return say('Give the note a title'); }
    e.saving = true; syncSaveBtn();
    const body = { title, body: e.body, tags: parseTags(e.tags), links: e.links };
    if (e.path) body.path = e.path;
    const base = mine && e.conflict ? e.conflict.mtime : e.baseMtime; if (base) body.baseMtime = base;
    const r = await jpost('/api/notes/save', body);
    if (S.edit !== e) return;
    e.saving = false;
    if (r._status === 409 || r.error === 'conflict') { e.conflict = r.note || { mtime: null }; saveDraft(true); drawReader(); return; }
    if (!r.ok || !r.note) { syncSaveBtn(); return say(why(r, 'Could not save the note')); }
    clearTimeout(draftT); lsSet(draftKey(e.path), null);
    S.edit = null; S.note = null; S.noteState = 'none'; head(); tap();
    say(r.created ? 'Note created in your vault' : 'Saved');
    if (r.created && !S.tag && !S.q) { S.scope = 'animus'; lsSet(LS.scope, 'animus'); }
    await openNote(r.note.path, { force: true });
    later(60);
  }
  async function loadTheirs() {
    const e = S.edit; if (!e || !e.path) return;
    const r = await jget('/api/notes/note?path=' + encodeURIComponent(e.path)).catch(() => null);
    if (S.edit !== e) return;
    if (!r || !r.ok || !r.note) return say('Could not read the note');
    lsSet(draftKey(e.path), null); S.note = r.note; S.noteState = 'ok';
    startEdit(r.note, { fresh: true });
  }
  async function removeNote() {
    const e = S.edit; if (!e || !e.path) return;
    if (Date.now() - S.delArm > 4000) { S.delArm = Date.now(); const b = $n('[data-n="delete"]'); if (b) { b.classList.add('arm'); b.lastChild.textContent = ' Really delete?'; setTimeout(() => { if (b.isConnected && Date.now() - S.delArm >= 3900) { b.classList.remove('arm'); b.lastChild.textContent = ' Delete'; } }, 4000); } return; }
    const r = await jpost('/api/notes/delete', { path: e.path });
    if (!r.ok) return say(why(r, 'Could not delete the note'));
    lsSet(draftKey(e.path), null); S.edit = null; S.sel = ''; lsSet(LS.sel, null); S.note = null; S.noteState = 'none'; S.pane = 'list';
    S.list.notes = S.list.notes.filter(n => n.path !== e.path);
    say('Moved to the trash folder in your vault'); head(); drawList(); drawReader(); paneSync(); later(60);
  }
  function syncSaveBtn() { const e = S.edit, b = $n(e && e.conflict ? '[data-n="mine"]' : '[data-n="save"]'); if (b && e) { b.disabled = !!e.saving; b.classList.toggle('busy', !!e.saving); } }

  /* ---------- actions ---------- */
  async function openIn(body, okText) {
    const r = await jpost('/api/notes/open', Object.assign({ how: 'obsidian' }, body));
    say(r.ok ? okText || 'Opening in Obsidian' : why(r, 'Could not open Obsidian'));
  }
  async function sendNote() {
    const n = S.note; if (!n) return;
    const text = `Note "${n.title}" (${n.path}):\n\n${bodyOf(n).slice(0, 6000)}`;
    const r = await jpost('/api/anima/say', { text });
    if (r && r.ok) { say('Sent to Anima'); tap(); }
    else say(r && r.error === 'hub-down' ? 'Anima is not running' : 'Could not send');
  }
  // "Remind me" / "Learn this": one item in Mind that points back to this note
  let learnPick = null;                                                     // the heading under the selection, taken when the button is pressed
  function headingOfSelection() {
    const md = $n('.nread .md'), sel = getSelection(); if (!md || !sel || !sel.rangeCount || sel.isCollapsed) return null;
    let node = sel.getRangeAt(0).startContainer; if (node.nodeType !== 1) node = node.parentElement;
    if (!node || !md.contains(node)) return null;
    let h = node.closest('h1,h2,h3,h4,h5,h6');
    if (!h) { let n = node; while (n && n.parentElement !== md) n = n.parentElement; while (n && !/^H[1-6]$/.test(n.tagName)) n = n.previousElementSibling; h = n; }
    if (!h || !md.contains(h)) return null;
    const lv = +h.tagName[1], out = [];
    for (let n = h.nextElementSibling; n && !(/^H[1-6]$/.test(n.tagName) && +n.tagName[1] <= lv); n = n.nextElementSibling) out.push(n.textContent.trim());
    return { cue: h.textContent.trim(), answer: out.filter(Boolean).join('\n').slice(0, 2000) };
  }
  async function toMind(kind) {
    const n = S.note; if (!n || S.busy) return;
    const title = String(n.title || n.path).slice(0, 300);
    let body;
    if (kind === 'todo') body = { kind: 'todo', title, src: { type: 'note', ref: n.path } };
    else {
      const h = learnPick, cue = (h && h.cue) || title;
      const answer = h ? h.answer : bodyOf(n).replace(/^#+\s.*$/gm, '').replace(/\s+\n/g, '\n').trim().slice(0, 600);
      body = { kind: 'learn', title: cue, cue, answer, src: { type: 'note', ref: n.path + (h ? '#' + h.cue.slice(0, 120) : '') } };
    }
    learnPick = null; S.busy = true;
    const r = await jpost('/api/mind/add', body); S.busy = false;
    if (r && r.ok) { say(kind === 'todo' ? 'Added to your to-dos' : `Added to Learn: “${body.cue.slice(0, 60)}”`, { action: 'Show', fn: () => { try { A.go('mind'); } catch (e) { console.warn('[notes] go mind', e); } } }); try { if (typeof play !== 'function') return; if (kind === 'learn') play('remember'); else play('save'); } catch (e) { console.warn('[notes] sound', e); } }
    else say(r && (r._status === 503 || r._status === 404) ? 'Mind is not running in this version of Animus' : 'Could not add it');
  }
  async function addLine() {
    const inp = $n('.nline input'); if (!inp) return; const text = inp.value.trim(); if (!text || S.busy) return;
    S.busy = true; const r = await jpost('/api/notes/daily', { text }); S.busy = false;
    if (r.ok) { S.line = false; say("Added to today's note"); tap(); if (S.home && S.home.daily) S.home.daily.exists = true; drawRail(); later(200); if (S.sel && r.path === S.sel) openNote(S.sel, { quiet: true, keepPane: true }); }
    else if (r.error === 'no-daily') { if (S.home) S.home.daily = Object.assign({}, S.home.daily, { exists: false, path: r.path || (S.home.daily || {}).path }); S.line = false; drawRail(); say(WHY['no-daily']); }
    else say(why(r, 'Could not add the line'));
  }
  async function pickVault() {
    const r0 = root(); if (!r0 || S.busy) return;
    const on = r0.querySelector('.nvrow.on'), folder = (r0.querySelector('.nvfolder') || {}).value, pathIn = r0.querySelector('.nvpath');
    const body = {}; if (on) body.id = on.dataset.id; else if (pathIn && pathIn.value.trim()) body.path = pathIn.value.trim(); else return say('Pick a vault');
    if (folder && folder.trim()) body.folder = folder.trim();
    S.busy = true; const b = r0.querySelector('[data-n="vault-use"]'); if (b) b.classList.add('busy');
    const r = await jpost('/api/notes/vault', body); S.busy = false;
    if (!r.ok) { if (b) b.classList.remove('busy'); return say(why(r, 'That vault could not be opened')); }
    S.picker = false; S.sel = ''; lsSet(LS.sel, null); S.note = null; S.noteState = 'none'; S.home = null; S.list = { key: '', notes: [], more: false, loading: false }; lsSet(LS.home, null);
    S.status = r; S.state = r.configured && r.vault ? 'ok' : 'novault'; draw(); head(); refresh();
  }
  function linkGo(l) {
    const go = (v, arg) => { if (typeof A.go === 'function') A.go(v, arg); else { try { setView(v); A.emit('go', { view: v, arg }); } catch {} } };
    if (l.type === 'item') go('feed', { id: l.ref });
    else if (l.type === 'commit') { const at = String(l.ref).lastIndexOf('@'); go('changes', at > 0 ? { id: `c:${l.ref.slice(0, at)}:${l.ref.slice(at + 1)}`, repo: l.ref.slice(0, at), hash: l.ref.slice(at + 1) } : { id: l.ref }); }
    else if (l.type === 'chat') { if (/^https?:\/\//i.test(l.ref)) { try { openUrl(l.ref); say('Opening the chat'); } catch {} } else go('anima', { chat: l.ref }); }
  }

  /* ---------- drawing ---------- */
  const tagChips = (tags, max) => (tags || []).slice(0, max).map(t => `<i class="ntag">#${H(t)}</i>`).join('') + ((tags || []).length > max ? `<i class="ntag more">+${tags.length - max}</i>` : '');
  function hl(text, q) {                                                    // escaped text with the query marked
    text = String(text || ''); const words = String(q || '').trim().split(/\s+/).filter(w => w.length > 1).slice(0, 6);
    if (!words.length) return H(text);
    const re = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'ig');
    return text.split(re).map((p, i) => i % 2 ? `<mark>${H(p)}</mark>` : H(p)).join('');
  }
  const dragOf = n => H(JSON.stringify({ kind: 'note', path: n.path, title: n.title || n.path.split('/').pop().replace(/\.md$/i, '') || 'Note' }));
  function row(n, q) {
    const where = n.where && n.where !== 'title' ? { tag: 'tag', path: 'path', text: 'in the text' }[n.where] || '' : '';
    return `<button class="nrow${n.path === S.sel && !(S.edit && S.edit.isNew) ? ' on' : ''}${n._deep ? ' deep' : ''}" data-n="open" data-path="${H(n.path)}" title="${H(n.path)}" data-drag="${dragOf(n)}">
      <b>${q ? hl(n.title, q) : H(n.title || 'Untitled')}</b>
      <span class="nx">${q && n.snippet ? hl(n.snippet, q) : H(n.excerpt || '')}</span>
      <span class="nm"><span class="ntg">${n.animus ? '<i class="nown">Animus</i>' : ''}${tagChips(n.tags, 3)}</span><span class="nt">${where ? `<i class="nwhere">${where}</i>` : ''}<time title="${H(full(n.mtime))}">${H(rel(n.mtime))}</time></span></span>
    </button>`;
  }
  function empty(kind) {
    const T = {
      loading: ['Opening your notes', 'Reading the vault index.'],
      missing: ['Notes are not ready yet', 'The notes reader is not running in this version of Animus yet.'],
      error: ['Notes could not be read', 'The vault did not answer just now.'],
    }[kind];
    return `<div class="nempty ${kind}">${icon()}<b>${T[0]}</b><span>${T[1]}</span>${kind === 'loading' ? '<i class="nload"><i></i></i>' : '<div class="erow"><button class="btn" data-n="retry">Try again</button></div>'}</div>`;
  }
  function pickerCard(first) {
    const st = S.status || {}, vaults = st.vaults || [], cur = st.vault && st.vault.id, pre = cur || (vaults.find(v => v.open) || vaults[0] || {}).id;
    return `<section class="ncard npick">
      <div class="ncap">${first ? 'Connect your notes' : 'Change vault'}</div>
      <h2>${first ? 'Which Obsidian vault is yours?' : 'Pick another vault'}</h2>
      <p>Animus reads the vault so you can browse and search it here. It only ever writes inside one folder of its own; every other note stays exactly as Obsidian left it.</p>
      ${vaults.length ? `<div class="nvlist" role="radiogroup" aria-label="Vaults">${vaults.map(v => `<button class="nvrow${v.id === pre ? ' on' : ''}" role="radio" aria-checked="${v.id === pre}" data-n="vault-row" data-id="${H(v.id)}"><i class="nradio"></i><span><b>${H(v.name)}</b><small>${H(v.path)}</small></span>${v.open ? '<i class="nown">Open now</i>' : ''}</button>`).join('')}</div>`
        : `<div class="nnone">Obsidian was not found on this PC. You can still point Animus at a folder of markdown notes.</div><label class="nfield"><span>Folder path</span><input class="nvpath" spellcheck="false" placeholder="C:\\Users\\you\\Documents\\Vault"></label>`}
      <label class="nfield"><span>Folder for Animus notes</span><input class="nvfolder" spellcheck="false" maxlength="80" value="${H(st.folder || 'Animus')}"></label>
      <div class="nprow">${first ? '' : '<button class="btn" data-n="vault-cancel">Cancel</button>'}<button class="btn primary" data-n="vault-use">Use this vault</button></div>
    </section>`;
  }
  function draw() {
    const el = root(); if (!el) return;
    if (S.state === 'missing' || S.state === 'error' || (S.state === 'idle' && !S.home)) { el.className = 'nsolo'; el.innerHTML = empty(S.state === 'idle' ? 'loading' : S.state); return; }
    if (S.state === 'novault') { el.className = 'nsolo'; el.innerHTML = pickerCard(true); return; }
    if (!el.querySelector(':scope > .nrail')) { el.className = 'nwrap'; el.innerHTML = '<aside class="nrail"></aside><section class="nlist"></section><section class="nread"></section>'; }
    drawRail(); drawList(); drawReader(); paneSync();
  }
  function paneSync() { const el = root(); if (el && el.classList.contains('nwrap')) el.dataset.pane = S.pane; }
  function index() { return (S.status && S.status.index) || (S.home && S.home.index) || {}; }
  function drawRail() {
    const el = $n('.nrail'); if (!el || !S.home) return;
    const h = S.home, ix = index(), st = S.status, d = h.daily || {}, c = h.counts || {};
    const scanning = ix.state === 'scanning', pct = scanning && ix.total ? Math.max(2, Math.min(100, ix.done / ix.total * 100)) : 0;
    const name = (st && st.vault && st.vault.name) || S.vaultName || 'Vault';
    const sc = (k, label, n) => `<button class="nscope${!S.tag && !S.q && S.scope === k ? ' on' : ''}" data-n="scope" data-scope="${k}"><span>${label}</span>${n != null ? `<i>${num(n)}</i>` : ''}</button>`;
    el.innerHTML = `
      <div class="nvault${scanning ? ' scanning' : ''}${ix.state === 'error' ? ' err' : ''}">
        <button class="nvname" data-n="vault-change" title="Change vault">${ic('folder')}<span><b>${H(name)}</b><small>${ix.state === 'error' ? 'The vault could not be read' : scanning ? `Indexing ${num(ix.done)} of ${num(ix.total)}` : `${num(c.vault != null ? c.vault : ix.files)} notes`}</small></span></button>
        <button class="icon-btn" data-n="rescan" title="Look for changes now">${ic('refresh')}</button>
        <i class="nprog"><i style="width:${pct.toFixed(1)}%"></i></i>
      </div>
      <section class="ntoday${d.exists ? '' : ' none'}">
        <div class="ncap">Today</div>
        ${d.exists
          ? `<button class="ntd" data-n="open" data-path="${H(d.path)}" title="Read today's note"><b>${H(dayName(d.date))}</b><span>${H(d.excerpt || 'Nothing written yet.')}</span></button>
             ${S.line ? `<div class="nline"><input maxlength="500" placeholder="A line for today" aria-label="A line for today's note"><button class="icon-btn" data-n="line-send" title="Add it">${ic('send')}</button></div>`
               : `<div class="ntacts"><button class="chip" data-n="daily-open" title="Open in Obsidian">${ic('open')}<span>Open in Obsidian</span></button><button class="chip" data-n="line" title="Add a line">${ic('plus')}<span>Add a line</span></button></div>`}`
          : `<div class="ntd none"><b>${H(dayName(d.date))}</b><span>No daily note yet. Animus never creates it for you.</span></div>
             <div class="ntacts"><button class="chip" data-n="daily-open" title="Create today's note in Obsidian">${ic('plus')}<span>Create today's note in Obsidian</span></button></div>`}
      </section>
      <nav class="nscopes" aria-label="Which notes">
        ${sc('animus', 'Animus notes', c.animus != null ? c.animus : (h.animus || []).length)}${sc('recent', 'Recent')}${sc('all', 'All', c.vault)}
      </nav>
      ${(h.tags || []).length ? `<div class="ntagbox"><div class="ncap">Tags</div><div class="ntags">${h.tags.slice(0, 20).map(t => `<button class="chip${S.tag === t.tag ? ' on' : ''}" data-n="tag" data-tag="${H(t.tag)}">#${H(t.tag)} <span class="cn">${num(t.n)}</span></button>`).join('')}</div></div>` : ''}`;
    if (S.line) { const i = el.querySelector('.nline input'); if (i) { try { i.focus({ preventScroll: true }); } catch {} } }
  }
  function drawList(keepScroll) {
    const el = $n('.nlist'); if (!el) return;
    const q = S.q.trim(), sc = el.querySelector('.nrows'), top = sc ? sc.scrollTop : 0;
    let headH, rows;
    if (q) {
      const hits = S.hits || [];
      headH = `<b>Search</b><span>${S.searching && !hits.length ? 'Looking…' : `${num(hits.length)} ${hits.length === 1 ? 'note' : 'notes'}${S.partial ? ' so far' : ''}`}</span>`;
      rows = hits.map(n => row(n, q)).join('') || (S.searching ? '' : `<div class="nnone"><b>Nothing found</b><span>No note mentions “${H(q)}”.</span></div>`);
      if (S.partial && !S.searching) rows += '<div class="nfoot">The vault is large: these are the newest matches.</div>';
    } else {
      const L = S.list, label = S.tag ? '#' + S.tag : { animus: 'Animus notes', recent: 'Recent', all: 'All notes' }[S.scope];
      headH = `<b>${H(label)}</b><span>${L.loading && !L.notes.length ? '' : S.tag || S.scope !== 'animus' ? (L.notes.length ? `${num(L.notes.length)}${L.more ? '+' : ''}` : '') : num((S.home && S.home.counts && S.home.counts.animus) || L.notes.length)}</span>${S.tag ? `<button class="chip ghost" data-n="tag-clear">${ic('x')} Clear</button>` : ''}`;
      rows = L.notes.map(n => row(n)).join('');
      if (!rows) rows = L.loading ? '<div class="nskel"><i></i><i></i><i></i><i></i></div>'
        : S.scope === 'animus' && !S.tag ? `<div class="nnone"><b>No Animus notes yet</b><span>Notes you write here are saved as plain markdown in the “${H((S.status && S.status.folder) || 'Animus')}” folder of your vault.</span><button class="btn" data-n="new">${ic('plus')} New note</button></div>`
        : '<div class="nnone"><b>Nothing here</b><span>No notes match.</span></div>';
      else if (L.more) rows += `<button class="nmore${L.loading ? ' busy' : ''}" data-n="older">${L.loading ? 'Loading…' : 'Show older notes'}</button>`;
    }
    el.innerHTML = `<div class="nlhead${S.searching ? ' searching' : ''}">${headH}<i class="nsearching" title="Still searching the text of your notes"></i></div><div class="nrows">${rows}</div>`;
    if (keepScroll || top) { const s2 = el.querySelector('.nrows'); if (s2) s2.scrollTop = top; }
  }
  function markSel() { const el = $n('.nlist'); if (!el) return; for (const b of el.querySelectorAll('.nrow')) b.classList.toggle('on', b.dataset.path === S.sel && !(S.edit && S.edit.isNew)); }
  function linkCards(links) {
    const kind = { item: ['Output', 'doc'], commit: ['Version', 'branch'], chat: ['Chat', 'chat'] };
    return links.map((l, i) => {
      const k = kind[l.type] || ['Link', 'link']; let sub = l.type === 'commit' ? String(l.ref).replace(/@([0-9a-f]{7})[0-9a-f]*$/i, ' · $1') : l.type === 'chat' ? String(l.ref).replace(/^https?:\/\//, '').slice(0, 60) : '';
      if (l.type === 'item') { try { const it = items.find(x => x.id === l.ref); if (it) sub = (KIND[it.kind] || 'Output') + (it.from ? ' from ' + it.from : ''); } catch {} }
      return `<button class="nlink" data-n="link" data-i="${i}">${ic(k[1])}<span><b>${H(l.title || l.ref)}</b><small>${H(sub)}</small></span><i class="nk">${k[0]}</i></button>`;
    }).join('');
  }
  function drawReader() {
    const el = $n('.nread'); if (!el) return;
    if (S.picker) { el.innerHTML = pickerCard(false); return; }
    if (S.edit) return drawEditor(el);
    const n = S.note;
    if (!n) {
      el.innerHTML = S.noteState === 'loading' ? '<div class="ncard nnote"><div class="nskel big"><i></i><i></i><i></i><i></i><i></i></div></div>'
        : S.noteState === 'error' ? `<div class="nempty">${icon()}<b>That note could not be opened</b><span>It may have been moved or renamed in Obsidian.</span><div class="erow"><button class="btn" data-n="back">Back to the list</button></div></div>`
        : `<div class="nempty">${icon()}<b>Pick a note</b><span>Or start a new one. It is saved as plain markdown in your vault.</span><div class="erow"><button class="btn" data-n="new">${ic('plus')} New note</button></div></div>`;
      return;
    }
    const linkMap = new Map(); for (const l of n.links || []) if (l && l.target) linkMap.set(String(l.target).toLowerCase().replace(/\.md$/, ''), l.path || null);
    const resolveLink = t => { const k = String(t).toLowerCase().replace(/\.md$/, ''); return linkMap.has(k) ? linkMap.get(k) : linkMap.get(k.split('/').pop()) || null; };
    let html = ''; try { html = A.md ? A.md(bodyOf(n), { resolveLink, fileUrl: p => '/api/notes/file?path=' + encodeURIComponent(p) }) : `<pre>${H(bodyOf(n))}</pre>`; } catch (e) { console.error(e); html = `<pre>${H(bodyOf(n))}</pre>`; }
    const crumb = [(S.status && S.status.vault && S.status.vault.name) || 'Vault'].concat(n.path.split('/')).map((p, i, a) => `<span${i === a.length - 1 ? ' class="last"' : ''}>${H(p)}</span>`).join('<i>›</i>');
    const links = n.animusLinks || [], back = n.backlinks || [];
    el.innerHTML = `<article class="ncard nnote" data-path="${H(n.path)}">
      <div class="nhead">
        <div class="ncrumbrow"><button class="chip nback" data-n="back">${ic('left')} Notes</button><div class="ncrumb" title="${H(n.path)}">${crumb}</div></div>
        <h2>${H(n.title || 'Untitled')}</h2>
        <div class="nmeta">${n.animus ? '<i class="nown">Animus</i>' : ''}${(n.tags || []).map(t => `<button class="ntag" data-n="tag" data-tag="${H(t)}">#${H(t)}</button>`).join('')}<time title="${H(full(n.mtime))}">Edited ${H(rel(n.mtime))}</time></div>
        <div class="nacts">
          <button class="btn" data-n="obsidian">${ic('open')} Open in Obsidian</button>
          ${n.editable ? `<button class="btn" data-n="edit">${ic('pen')} Edit</button>` : ''}
          <button class="btn" data-n="send">${ic('send')} Send to Anima</button>
          <button class="btn" data-n="remind" title="A to-do that points back to this note">${ic('task')} Remind me</button>
          <button class="btn" data-n="learn" title="A card to remember: the heading you selected, else the title">${ic('mind')} Learn this</button>
        </div>
      </div>
      <div class="md">${html || '<p class="nblank">This note is empty.</p>'}</div>
      ${n.truncated ? '<div class="ntrunc">This note is very long. Open it in Obsidian to read the rest.</div>' : ''}
      ${links.length ? `<section class="nsec"><div class="ncap">Linked</div><div class="nlinks">${linkCards(links)}</div></section>` : ''}
      ${back.length ? `<section class="nsec"><div class="ncap">Backlinks <i>${back.length}</i></div><div class="nbacks">${back.map(b => `<button class="nbl" data-n="open" data-path="${H(b.path)}" data-drag="${dragOf(b)}"><b>${H(b.title)}</b><span>${H(b.excerpt || '')}</span><time>${H(rel(b.mtime))}</time></button>`).join('')}</div></section>` : ''}
    </article>`;
    for (const a of el.querySelectorAll('.md a')) { a.tabIndex = 0; a.setAttribute('role', 'link'); if (a.dataset.href) a.title = a.dataset.href; }
  }
  function drawEditor(el) {
    const e = S.edit, folder = (S.status && S.status.folder) || 'Animus', c = e.conflict;
    el.innerHTML = `<form class="ncard nedit" autocomplete="off">
      <div class="nehead"><button type="button" class="chip nback" data-n="cancel">${ic('left')} Notes</button><div class="ncap">${e.isNew ? 'New note' : 'Editing'}</div>${e.restored ? '<i class="nrest">Draft restored</i>' : ''}</div>
      ${c ? `<div class="nconf" role="alert"><div><b>Changed in Obsidian</b><span>This note was edited ${c.mtime ? H(rel(c.mtime)) : 'somewhere else'} while you were writing. Your text is safe here.</span></div><button type="button" class="btn" data-n="theirs">Load theirs</button><button type="button" class="btn primary" data-n="mine">Keep mine</button></div>` : ''}
      <input class="netitle" maxlength="120" placeholder="Title" aria-label="Title" value="${H(e.title)}">
      <textarea class="nebody" spellcheck="true" placeholder="Write in plain markdown. [[Links]] to other notes work." aria-label="Note text">${H(e.body)}</textarea>
      <label class="nfield"><span>Tags</span><input class="netags" spellcheck="false" placeholder="idea, design" value="${H(e.tags)}"></label>
      ${e.links.length ? `<div class="nfield nelinks"><span>Linked</span><div>${e.links.map((l, i) => `<i class="nchip">${ic(l.type === 'commit' ? 'branch' : l.type === 'chat' ? 'chat' : 'doc')}<span>${H(l.title || l.ref)}</span><button type="button" data-n="unlink" data-i="${i}" title="Remove this link">${ic('x')}</button></i>`).join('')}</div></div>` : ''}
      <div class="nefoot">
        <span class="nehint">${e.isNew ? `Saved as a markdown file in “${H(folder)}” in your vault` : H(e.path)}</span>
        ${e.isNew ? '' : `<button type="button" class="btn quiet" data-n="delete">${ic('trash')}<span> Delete</span></button>`}
        <button type="button" class="btn" data-n="cancel">Cancel</button>
        ${c ? '' : '<button type="button" class="btn primary" data-n="save">Save</button>'}
      </div>
    </form>`;
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    if (!S.shown) return;
    const t = e.target.closest && e.target.closest('[data-n]'); 
    const inView = e.target.closest && (e.target.closest('#notes') || e.target.closest('#vactions'));
    if (!inView) return;
    if (!t) {                                                               // links inside the rendered note
      const a = e.target.closest('.md a, .md .mdtag'); if (!a) return;
      if (a.dataset.href) { try { openUrl(a.dataset.href); say('Opening the link'); } catch {} }
      else if (a.dataset.path) openNote(a.dataset.path);
      else if (a.dataset.wl) { const title = a.dataset.wl.split('/').pop(); say(`“${title}” is not in your vault yet`, { action: 'Create', fn: () => startEdit(null, { title }) }); }
      else if (a.dataset.tag) setScope(null, a.dataset.tag);
      return;
    }
    const k = t.dataset.n;
    if (k === 'open') { tap(t); openNote(t.dataset.path); }
    else if (k === 'new') { tap(t); startEdit(null); }
    else if (k === 'edit') { if (S.note && S.note.editable) startEdit(S.note); }
    else if (k === 'cancel') cancelEdit(false);
    else if (k === 'save') saveEdit(false);
    else if (k === 'mine') saveEdit(true);
    else if (k === 'theirs') loadTheirs();
    else if (k === 'delete') removeNote();
    else if (k === 'unlink') { readForm(); S.edit.links.splice(+t.dataset.i, 1); saveDraft(true); drawReader(); }
    else if (k === 'back') { S.pane = 'list'; if (S.noteState === 'error') { S.sel = ''; lsSet(LS.sel, null); S.noteState = 'none'; drawReader(); markSel(); } paneSync(); }
    else if (k === 'scope') { tap(t); setScope(t.dataset.scope, ''); }
    else if (k === 'tag') { tap(t); setScope(null, S.tag === t.dataset.tag ? '' : t.dataset.tag); }
    else if (k === 'tag-clear') setScope(null, '');
    else if (k === 'older') loadList(true);
    else if (k === 'obsidian') { if (S.note) openIn({ path: S.note.path }); }
    else if (k === 'vault-open') openIn({}, 'Opening your vault in Obsidian');
    else if (k === 'daily-open') openIn({ daily: true }, S.home && S.home.daily && S.home.daily.exists ? "Opening today's note in Obsidian" : "Creating today's note in Obsidian").then(() => later(2500));
    else if (k === 'line') { S.line = true; drawRail(); }
    else if (k === 'line-send') addLine();
    else if (k === 'send') sendNote();
    else if (k === 'remind') toMind('todo');
    else if (k === 'learn') toMind('learn');
    else if (k === 'link') { const l = S.note && (S.note.animusLinks || [])[+t.dataset.i]; if (l) { tap(t); linkGo(l); } }
    else if (k === 'rescan') { t.classList.add('spin'); jpost('/api/notes/rescan').then(r => { say(r.ok ? 'Looking for changes' : 'Could not rescan'); setTimeout(() => t.classList.remove('spin'), 900); later(900); }); }
    else if (k === 'retry') { S.state = 'idle'; draw(); refresh(); }
    else if (k === 'vault-change') { if (S.edit && dirty()) saveDraft(true); S.edit = null; S.picker = true; S.pane = 'reader'; drawReader(); paneSync(); head(); }
    else if (k === 'vault-cancel') { S.picker = false; drawReader(); if (!S.note) { S.pane = 'list'; paneSync(); autoOpen(); } }
    else if (k === 'vault-row') { for (const b of root().querySelectorAll('.nvrow')) { const on = b === t; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } }
    else if (k === 'vault-use') pickVault();
  });
  document.addEventListener('pointerdown', e => { if (S.shown && e.target.closest && e.target.closest('#notes [data-n="learn"]')) learnPick = headingOfSelection(); }, true);
  document.addEventListener('keydown', e => { if (S.shown && (e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#notes [data-n="learn"]')) learnPick = headingOfSelection(); }, true);
  document.addEventListener('input', e => {
    if (!S.shown || !S.edit || !e.target.closest || !e.target.closest('#notes .nedit')) return;
    e.target.classList.remove('bad'); saveDraft(false);
  });
  document.addEventListener('submit', e => { if (e.target.closest && e.target.closest('#notes')) e.preventDefault(); });
  // typing inside the view never reaches the app's own key handler (it would close the window on Esc or steal "/")
  document.addEventListener('keydown', e => {
    if (!S.shown || e.ctrlKey || e.metaKey || e.altKey) return;
    const inNotes = e.target.closest && e.target.closest('#notes'), field = inNotes && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.key === 'Escape' && (S.edit || S.line || S.picker)) {
      if (!inNotes && e.target !== document.body) return;
      e.preventDefault(); e.stopPropagation();
      if (S.line && !S.edit) { S.line = false; drawRail(); } else if (S.edit) cancelEdit(false); else if (S.status && S.status.configured) { S.picker = false; drawReader(); autoOpen(); }
      return;
    }
    if (!inNotes) return;
    if (field) {
      e.stopPropagation();
      if (e.key === 'Enter' && e.target.closest('.nline')) { e.preventDefault(); addLine(); }
      else if (e.key === 'Enter' && e.target.classList.contains('netitle')) { e.preventDefault(); const b = $n('.nebody'); if (b) b.focus(); }
      else if (e.key === 'Enter' && e.target.closest('.npick')) { e.preventDefault(); pickVault(); }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.md a')) { e.preventDefault(); e.target.click(); }
  }, true);
  document.addEventListener('error', e => {                                 // a picture that is not in the vault: a quiet label instead of a broken image
    const t = e.target; if (!t || t.tagName !== 'IMG' || !t.classList.contains('mdimg') || !t.closest('#notes')) return;
    const s = document.createElement('span'); s.className = 'mdnoimg'; s.textContent = t.alt || 'picture'; t.replaceWith(s);
  }, true);
  window.addEventListener('beforeunload', () => { if (S.edit && dirty()) saveDraft(true); });

  A.on('sse', m => {
    if (!m) return;
    if (m.type === 'notes-index') {
      const ix = Object.assign({}, index(), { state: m.state, done: m.done, total: m.total, files: m.files });
      if (S.status) S.status.index = ix; if (S.home) S.home.index = ix;
      if (!S.shown) return;
      const v = $n('.nvault');
      if (v && m.state === 'scanning') {                                    // just the chip: no redraw while the scan ticks
        v.classList.add('scanning'); const sm = v.querySelector('small'), bar = v.querySelector('.nprog i');
        if (sm) sm.textContent = `Indexing ${num(m.done)} of ${num(m.total)}`; if (bar) bar.style.width = (m.total ? Math.max(2, Math.min(100, m.done / m.total * 100)) : 0).toFixed(1) + '%';
      } else drawRail();
      head(); if (m.state === 'ready') later(150); else if (S.state !== 'ok') later(300);
    } else if (m.type === 'note') {
      if (!S.shown) return;
      if (m.op === 'delete') { S.list.notes = S.list.notes.filter(n => n.path !== m.path); if (m.path === S.sel && !S.edit) { S.sel = ''; lsSet(LS.sel, null); S.note = null; S.noteState = 'none'; drawReader(); } drawList(true); }
      else if (m.path === S.sel && !S.edit && !(S.note && m.note && m.note.mtime === S.note.mtime)) openNote(S.sel, { quiet: true, keepPane: true });
      later(500);
    }
  });
  A.on('go', d => {
    if (!d || d.view !== 'notes') return; const a = d.arg || {};
    if (a.path) openNote(a.path); else if (a.new) startEdit(null, { title: a.title || '' });
  });
  A.on('note-from', d => {
    if (!d) return;
    const link = d.kind === 'commit' ? { type: 'commit', ref: `${d.repo}@${d.hash}`, title: String(d.title || '') } : d.kind === 'chat' ? { type: 'chat', ref: String(d.ref || d.url || d.id || ''), title: String(d.title || '') } : { type: 'item', ref: String(d.id), title: String(d.title || '') };
    if (!link.ref) return;
    try { if (typeof view !== 'undefined' && view !== 'notes') { if (typeof A.go === 'function') A.go('notes'); else setView('notes'); } } catch {}
    const open = left => {
      if (S.state === 'ok' || (S.home && S.state === 'idle')) startEdit(null, { link, title: d.title ? String(d.title).slice(0, 110) : '' });
      else if (S.state === 'novault') say('Pick your vault first, then make the note');
      else if (S.state === 'idle' && left > 0) setTimeout(() => open(left - 1), 250);
      else say('Notes are not available right now');
    };
    open(20);
  });

  /* ---------- drop targets (parts/drag.js): cards become notes ---------- */
  const LINKS = ['item', 'commit', 'post', 'chat'];
  const linkOf = p => p.kind === 'commit' ? { type: 'commit', ref: `${p.repo}@${p.hash}`, title: String(p.title || '') }
    : p.kind === 'chat' ? { type: 'chat', ref: String(p.ref || p.url || p.id || ''), title: String(p.title || '') } : { type: 'item', ref: String(p.id || ''), title: String(p.title || '') };
  const fromOf = p => p.kind === 'commit' ? { kind: 'commit', repo: p.repo, hash: p.hash, title: p.title || '' } : p.kind === 'chat' ? { kind: 'chat', ref: p.ref || p.url || p.id, title: p.title || '' } : { kind: 'item', id: p.id, title: p.title || '' };
  const linkable = p => !!p && LINKS.includes(p.kind) && (p.kind === 'commit' ? !!(p.repo && p.hash) : !!(p.id || p.ref || p.url));
  function newFrom(p) { if (typeof A.noteFrom === 'function') A.noteFrom(fromOf(p)); else A.emit('note-from', fromOf(p)); }
  function dropOnReader(p) {
    const e = S.edit;
    if (!e) return newFrom(p);
    readForm();
    if (p.kind === 'note') {                                                // a note dropped into the editor: a [[link]] at the caret
      const name = String(p.path || p.title || '').replace(/\.md$/i, ''), b = $n('.nebody'); if (!name) return;
      const at = b && document.activeElement === b ? b.selectionStart : e.body.length, ins = `[[${name}]]`;
      e.body = e.body.slice(0, at) + ins + e.body.slice(at); saveDraft(true); drawReader(); return say('Link added');
    }
    const l = linkOf(p); if (!l.ref) return;
    if (!e.links.some(x => x.type === l.type && x.ref === l.ref)) e.links.push(l);
    saveDraft(true); drawReader(); say('Linked to this note');
  }
  function targets() {
    A.drop.target('#notes .nlist', { accepts: linkable, label: 'New note about this', onDrop: p => newFrom(p) });
    A.drop.target('#notes .nread', { accepts: p => linkable(p) || (!!p && p.kind === 'note' && !!S.edit), label: '', onDrop: p => dropOnReader(p) });
    const t = A.drop.targets[A.drop.targets.length - 1];
    if (t) Object.defineProperty(t, 'label', { get: () => (S.edit ? 'Link to this note' : 'New note about this'), configurable: true });
  }
  if (A.drop && A.drag) targets();
  else if (A.drop) { const off = A.on('drop-target', () => { if (!A.drag) return; off(); targets(); }); }

  /* ---------- the view ---------- */
  const SEARCH = { placeholder: 'Search notes', value: () => S.q, onInput: v => onSearch(v) };
  const impl = {
    show() {
      const first = !S.shown; S.shown = true;
      const el = root(); if (!el) return;
      if (first) { try { performance.mark('notes-show'); } catch {} }
      if (!S.home && S.state === 'idle') {                                  // fast paint: the last home answer, straight from localStorage
        try { const c = JSON.parse(lsGet(LS.home) || 'null'); if (c && c.home && c.home.ok) { S.home = c.home; S.cached = true; S.vaultName = c.vault; syncList(true); } } catch {}
      }
      if (first || !el.firstChild) draw();
      if (first && !S.painted) { S.painted = true; requestAnimationFrame(() => { try { performance.mark('notes-painted'); performance.measure('notes-first-paint', 'notes-show', 'notes-painted'); } catch {} }); }
      if (first) refresh(!!S.home);
    },
    hide() { if (S.edit && dirty()) saveDraft(true); S.shown = false; S.line = false; clearTimeout(S.homeT); clearTimeout(S.qT); },
    subtitle() {
      if (S.state === 'missing') return 'Your Obsidian vault and your Animus notes';
      if (S.state === 'novault') return 'Pick your Obsidian vault';
      if (S.state === 'error') return 'The vault did not answer';
      const ix = index(), c = (S.home && S.home.counts) || {}, name = (S.status && S.status.vault && S.status.vault.name) || S.vaultName || '';
      if (ix.state === 'scanning' && ix.total) return `Indexing ${num(ix.done)} of ${num(ix.total)}`;
      if (!S.home) return 'Your Obsidian vault and your Animus notes';
      return [window.matchMedia('(max-width:1100px)').matches ? '' : name, `${num(c.vault != null ? c.vault : ix.files)} notes`, `${num(c.animus || 0)} in Animus`].filter(Boolean).join(' · ');
    },
    actions() {
      if (S.state !== 'ok' && !S.home) return '';
      return `<button class="btn${S.edit ? '' : ' primary'}" data-n="new">${ic('plus')}<span class="lbl"> New note</span></button><button class="btn nvo" data-n="vault-open" title="Open vault in Obsidian">${ic('open')}<span class="lbl"> Open vault in Obsidian</span></button>`;
    },
    filters() { return ''; },
    get search() { return S.state === 'novault' || S.state === 'missing' || S.state === 'error' ? null : SEARCH; },   // no vault, nothing to search
  };
  A.notes = { open: p => { try { if (typeof A.go === 'function') A.go('notes', { path: p }); else { setView('notes'); openNote(p); } } catch {} }, state: () => S };
  try { document.body.classList.add('has-notes'); } catch {}            // the shell's "getting ready" placeholder steps aside
  A.view('notes', impl);
})();
