/* ===== AGENTS ===== owner: R1 "Studio › Now: roster + live pane" (board/DECISION.md wave 3, board/1-agents.md 2.4).
   Studio › Now: every Claude session on this PC as a small anima, with a live pane for the one you pick.
   Draws into #agentsroot through Animus.view('agents', {show, hide, subtitle, actions, filters}).

   Server (agents.mjs, agents-stream.mjs):
     GET  /api/agents                 {ok, at, cli, say, totals, agents:[Agent]}          on show, then every 10 s while shown
     GET  /api/agents/agent?id=       {ok, agent: Agent + {taskFull, card, children, steps}}   on pick, on Report, after a change
     GET  /api/agents/stream?id=&n=   SSE: {id, backlog:[step]} then {step}                the Live tab (EventSource, one at a time)
     POST /api/agents/act             {id, do:'stop'|'open'|'talk'|'rate', confirm?, text?, value?}
     SSE  /api/events {type:'agents', totals, changed:[Agent], gone:[id]}               through Animus.on('sse')
   List: groups Needs you · Working · Resting · Finished today (folded); helpers nest under their parent.
         Each card is a drag source: data-drag {kind:'agent', id, title, text}.
   Pane: head (orb, name, state, task: click opens the whole prompt, model, tokens, Claude Cursor colour), tabs Live · Report,
         foot (message box when the agent takes messages, Open in terminal, Stop with an inline confirm; chats are watch-only).
   Live: words as text, tools as one-line rows ticked by their result (same id), a click opens the result. Sticks to the bottom
         like the feed until you scroll up. Keeps up to 5,000 steps in memory and at most 400 rows in the DOM
         ("Show earlier" pages back, "Jump to latest" returns).
   Keys (plain, never while typing): ↑ ↓ pick the previous / next agent, Esc cancels a confirm or goes back from the pane.
   Sounds: agent-needs (someone starts needing you), agent-done (someone finishes), reveal (the whole task, the report), tap.
   Animus.badge('agents', needsYou) follows the totals, shown or not.
   Animus.go('agents', {id}) opens Now with that agent picked.
   ============================================================================================ */
(() => {
  'use strict';
  const A = window.Animus; if (!A || !A.view) return;
  const ui = A.ui || {};
  const esc = ui.esc || (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const getJSON = u => fetch(u).then(r => r.json());
  const post = (u, b) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  const sound = (n, el) => { try { if (ui.play) ui.play(n, el || null); } catch (e) { console.warn('[agents] sound', n, e); } };
  const toast = (t, o) => { try { if (ui.toast) ui.toast(t, o); } catch (e) { console.warn('[agents] toast', e); } };
  const reduced = () => { try { return ui.reduced ? !!ui.reduced() : matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const icon = k => (ui.icons && ui.icons[k]) || '';
  const $root = () => document.getElementById('agentsroot');
  const $wrap = () => document.getElementById('agentswrap');

  const DOM_MAX = 400, KEEP = 5000, PAGE = 200, BACKLOG = 2000, POLL = 10000;
  const STATE_LABEL = { working: 'Working', 'needs-you': 'Needs you', idle: 'Resting', done: 'Done', failed: 'Failed', stopped: 'Stopped' };
  const KIND_LABEL = { chat: 'Chat', worker: 'Worker', helper: 'Helper', cloud: 'Cloud' };
  const FINISHED = ['done', 'failed', 'stopped'];
  const GROUPS = [
    { k: 'needs', label: 'Needs you', has: a => a.state === 'needs-you' },
    { k: 'working', label: 'Working', has: a => a.state === 'working' },
    { k: 'resting', label: 'Resting', has: a => a.state === 'idle' },
    { k: 'finished', label: 'Finished today', has: a => FINISHED.includes(a.state) },
  ];

  const S = {
    shown: false, loaded: false, err: '', cli: 'unknown', say: '', totals: null,
    list: [], byId: new Map(),
    filter: localStorage.getItem('agents:filter') || 'all',
    open: { finished: localStorage.getItem('agents:finished') === 'open' },
    sel: null, picked: false, tab: 'live', confirm: false, taskOpen: false, busy: '',
    detail: null, detailFor: null, detailSeq: 0,
    es: null, streamFor: null, streamState: 'idle',
    rows: [], res: new Map(), ws: 0, we: 0, stick: true, prog: 0, queue: [], raf: 0, newBelow: 0,
    pollT: 0, detailT: 0, ro: null, lastHtml: '', want: null,
    prof: null, profAt: 0, custom: false, form: null, lib: false, libSet: '', libEdit: null, libNewSet: false, libQ: '',
  };

  /* ---------- small helpers ---------- */
  const ms = v => { if (!v) return 0; const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? t : 0; };
  const dur = d => {
    d = Math.max(0, d / 1000);
    if (d < 60) return Math.round(d) + 's';
    if (d < 3600) return Math.round(d / 60) + 'm';
    if (d < 86400) { const h = Math.floor(d / 3600), m = Math.round((d % 3600) / 60); return h + 'h' + (m ? ' ' + m + 'm' : ''); }
    return Math.round(d / 86400) + 'd';
  };
  const since = a => { const t = ms(a.since) || ms(a.startedAt) || ms(a.lastAt); return t ? dur(Date.now() - t) : ''; };
  const clock = t => { const d = new Date(ms(t)); return isNaN(d) || !ms(t) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const isToday = a => Math.max(ms(a.since), ms(a.lastAt)) >= today0();
  const fmtN = n => { n = +n || 0; const x = Math.abs(n); return x >= 1e6 ? (n / 1e6).toFixed(x >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : x >= 1e3 ? (n / 1e3).toFixed(x >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(Math.round(n)); };
  const tokensOf = t => t == null ? 0 : typeof t === 'number' ? t : typeof t === 'object' ? Object.values(t).reduce((s, v) => s + (+v || 0), 0) : +t || 0;
  const model = m => { const x = String(m || '').match(/(opus|sonnet|haiku|fable)[-_ ]?(\d+)(?:[-_.](\d{1,2}))?(?!\d)/i); return x ? x[1][0].toUpperCase() + x[1].slice(1).toLowerCase() + ' ' + x[2] + (x[3] ? '.' + x[3] : '') : String(m || '').replace(/^claude-/, ''); };
  // a colour from data goes into a custom property only when it is a plain colour (no url(), no ;)
  const safeColour = c => { const s = String(c || '').trim(); return /^#[0-9a-f]{3,8}$/i.test(s) || /^(rgb|hsl)a?\([\d\s.,%/]+\)$/i.test(s) ? s : ''; };
  const colourOf = a => safeColour(a && a.cursor && a.cursor.color) || safeColour(a && a.studio && a.studio.color);
  const typing = el => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  const top = () => S.list.filter(a => a.kind !== 'helper' || !S.byId.has(a.parent));
  const kids = id => S.list.filter(a => a.kind === 'helper' && a.parent === id);
  const projects = () => { const m = new Map(); for (const a of top()) if (a.project) m.set(a.project, (m.get(a.project) || 0) + 1); return [...m]; };
  const shownOf = a => FINISHED.includes(a.state) ? isToday(a) : true;
  const passes = (a, f = S.filter) => {
    if (f === 'all') return true;
    if (f === 'needs') return a.state === 'needs-you';
    if (f === 'working') return a.state === 'working';
    if (f === 'done') return FINISHED.includes(a.state) && isToday(a);
    if (f.startsWith('p:')) return a.project === f.slice(2);
    return true;
  };
  const totals = () => S.totals || S.list.reduce((t, a) => { if (a.kind === 'helper') return t; const k = a.state === 'needs-you' ? 'needsYou' : a.state; t[k] = (t[k] || 0) + 1; return t; }, {});

  /* ---------- data ---------- */
  function setRoster(list) {
    S.list = Array.isArray(list) ? list : []; S.byId = new Map(S.list.map(a => [a.id, a]));
  }
  function applyChange(m) {
    const before = new Map(S.byId);
    if (m.totals) S.totals = m.totals;
    const gone = new Set(Array.isArray(m.gone) ? m.gone : []);
    let list = S.list.filter(a => !gone.has(a.id));
    for (const c of Array.isArray(m.changed) ? m.changed : []) {
      if (!c || !c.id) continue;
      const i = list.findIndex(a => a.id === c.id);
      if (i >= 0) list[i] = c; else if (c.parent) { const p = list.findIndex(a => a.id === c.parent); let j = p; while (j >= 0 && j + 1 < list.length && list[j + 1].parent === c.parent) j++; list.splice(p >= 0 ? j + 1 : list.length, 0, c); } else list.unshift(c);
    }
    setRoster(list);
    // sounds: only for a change you can see happen (the app is open), once per transition
    const open = (A.state && A.state().mode) === 'stage';
    let need = false, done = false;
    for (const c of Array.isArray(m.changed) ? m.changed : []) {
      const o = before.get(c && c.id); if (!o || c.kind === 'helper') continue;
      if (c.state === 'needs-you' && o.state !== 'needs-you') need = true;
      else if (c.state === 'done' && o.state !== 'done') done = true;
    }
    if (open && need) sound('agent-needs'); else if (open && done) sound('agent-done');
    badge();
    if (S.sel && (gone.has(S.sel) || (m.changed || []).some(c => c && c.id === S.sel))) { if (S.tab === 'report' || !S.detail) loadDetailSoon(); }
    if (S.shown) { draw(); A.refresh && A.refresh(); if (S.custom && !S.form) drawCustom(); }
  }
  function badge() { const t = totals(); try { A.badge('agents', +t.needsYou || 0); } catch (e) { console.warn('[agents] badge', e); } }

  async function load(first) {
    try {
      const j = await getJSON('/api/agents');
      if (!j || j.ok === false) throw new Error((j && j.error) || 'no answer');
      S.err = ''; S.cli = j.cli || 'unknown'; S.say = j.say || ''; S.totals = j.totals || null; setRoster(j.agents);
    } catch (e) { S.err = /unavailable|503/.test(String(e.message)) ? 'off' : 'down'; console.warn('[agents] roster', e.message); }
    S.loaded = true; badge();
    if (!S.shown) return;
    if (first) pickFirst();
    draw(); A.refresh && A.refresh();
  }
  function pickFirst() {
    if (S.want && S.byId.has(S.want)) { select(S.want, true); S.want = null; return; }
    if (S.sel && S.byId.has(S.sel)) { if (!S.es && S.tab === 'live') openStream(); return; }
    const first = orderedVisible()[0];
    if (first) select(first.id, true, true); else S.sel = null;
  }
  const loadDetailSoon = () => { clearTimeout(S.detailT); S.detailT = setTimeout(() => loadDetail(), 600); };
  async function loadDetail() {
    const id = S.sel; if (!id) return;
    const seq = ++S.detailSeq;
    try {
      const j = await getJSON('/api/agents/agent?id=' + encodeURIComponent(id));
      if (seq !== S.detailSeq || S.sel !== id) return;
      S.detail = j && j.ok ? j.agent : null; S.detailFor = id;
    } catch (e) { console.warn('[agents] detail', e.message); if (seq === S.detailSeq) S.detail = null; }
    if (!S.shown) return;
    drawHead(); drawFoot();
    if (S.tab === 'report') drawReport();
    if (S.streamState === 'none' && S.detail && Array.isArray(S.detail.steps) && !S.rows.length) { addSteps(S.detail.steps); flush(); }
  }

  /* ---------- the live stream ---------- */
  function closeStream() {
    if (S.es) { try { S.es.close(); } catch (e) { console.warn('[agents] close stream', e); } }
    S.es = null; S.streamFor = null;
  }
  function resetRows() { S.rows = []; S.res = new Map(); S.ws = 0; S.we = 0; S.queue = []; S.newBelow = 0; S.stick = true; }
  function openStream() {
    const a = S.byId.get(S.sel); closeStream(); resetRows();
    if (!a) return;
    const id = a.id;
    if (!/^[su]:/.test(id)) { S.streamState = 'none'; drawLive(); return; }       // a Studio worker the CLI has not listed yet: no transcript
    S.streamState = 'loading'; drawLive();
    const es = new EventSource('/api/agents/stream?id=' + encodeURIComponent(id) + '&n=' + BACKLOG);
    S.es = es; S.streamFor = id;
    es.onmessage = e => {
      if (S.es !== es) return;
      let m; try { m = JSON.parse(e.data); } catch (x) { console.warn('[agents] stream line', x.message); return; }
      if (Array.isArray(m.backlog)) { resetRows(); S.streamState = 'live'; addSteps(m.backlog); drawLive(); return; }
      if (m.step) { S.streamState = 'live'; S.queue.push(m.step); if (!S.raf) S.raf = requestAnimationFrame(flushQueue); }
    };
    es.onerror = () => {
      if (S.es !== es) return;
      if (es.readyState === 2) { S.streamState = S.rows.length ? 'ended' : 'none'; closeStream(); if (!S.rows.length && S.detail && S.detail.id === id) addSteps(S.detail.steps || []); drawLive(); }
    };
  }
  function flushQueue() { S.raf = 0; if (!S.queue.length) return; const q = S.queue; S.queue = []; addSteps(q); flush(); }

  // steps -> rows. A result with a known tool id ticks that row instead of making its own.
  const toolIds = new Set();
  function addSteps(steps) {
    if (!S.rows.length) toolIds.clear();
    for (const s of steps || []) {
      if (!s || typeof s !== 'object') continue;
      if (s.kind === 'result') {
        if (s.id && toolIds.has(s.id)) { S.res.set(s.id, s); S.pendingTicks = (S.pendingTicks || new Set()).add(s.id); continue; }
        if (!String(s.text || '').trim()) continue;
      }
      if ((s.kind === 'tool' || s.kind === 'helper') && s.id) toolIds.add(s.id);
      S.rows.push(s);
    }
    if (S.rows.length > KEEP) { const cut = S.rows.length - KEEP; S.rows.splice(0, cut); S.ws = Math.max(0, S.ws - cut); S.we = Math.max(0, S.we - cut); }
  }
  function tickOf(s) {
    const r = s.id ? S.res.get(s.id) : null;
    if (r) return r.ok === false ? (r.denied ? 'denied' : 'bad') : 'ok';
    if (s.ok === true) return 'ok'; if (s.ok === false) return 'bad';
    return 'wait';
  }
  const TICK = {
    ok: '<svg viewBox="0 0 16 16" aria-label="done"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bad: '<svg viewBox="0 0 16 16" aria-label="error"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    denied: '<svg viewBox="0 0 16 16" aria-label="refused"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4.4 11.6l7.2-7.2" stroke="currentColor" stroke-width="1.7"/></svg>',
    wait: '<i class="ag-spin" aria-label="running"></i>',
  };
  function rowHTML(s, i) {
    const at = clock(s.at), tm = at ? `<time>${at}</time>` : '';
    if (s.kind === 'say') return `<div class="ag-row say" data-i="${i}"><p>${esc(s.text)}</p>${tm}</div>`;
    if (s.kind === 'user') return `<div class="ag-row user" data-i="${i}"><span class="ag-who">You</span><p>${esc(s.text)}</p>${tm}</div>`;
    if (s.kind === 'tool' || s.kind === 'helper') {
      const t = tickOf(s), r = s.id ? S.res.get(s.id) : null;
      const sub = s.cmd ? `<code>${esc(s.cmd)}</code>` : s.file ? `<code>${esc(s.file)}</code>` : '';
      return `<div class="ag-row tool t-${t}${s.kind === 'helper' ? ' helper' : ''}${r && r.text ? ' has-res' : ''}" data-i="${i}"${s.id ? ` data-tid="${esc(s.id)}"` : ''}>`
        + `<button class="ag-tl" data-agact="res" aria-expanded="false"><span class="ag-tick">${TICK[t]}</span><span class="ag-tx">${esc(s.text || s.tool || 'Tool')}</span><span class="ag-tn">${esc(s.kind === 'helper' ? 'Helper' : s.tool || '')}</span>${tm}</button>`
        + `<div class="ag-res" hidden>${sub}${r && r.text ? `<pre>${esc(r.text)}</pre>` : ''}</div></div>`;
    }
    if (s.kind === 'result') return `<div class="ag-row res${s.ok === false ? ' t-bad' : ''}" data-i="${i}"><pre>${esc(s.text)}</pre>${tm}</div>`;
    return `<div class="ag-row say" data-i="${i}"><p>${esc(s.text || '')}</p>${tm}</div>`;
  }
  const liveEl = () => { const r = $root(); return r && r.querySelector('.ag-live'); };
  const rowsEl = () => { const r = $root(); return r && r.querySelector('.ag-rows'); };
  function toBottom() { const l = liveEl(); if (!l) return; S.prog = Date.now(); l.scrollTop = l.scrollHeight; }
  // the whole window again: the newest DOM_MAX rows
  function drawRows() {
    const box = rowsEl(); if (!box) return;
    S.we = S.rows.length; S.ws = Math.max(0, S.we - DOM_MAX); S.newBelow = 0; S.pendingTicks = null;
    let h = ''; for (let i = S.ws; i < S.we; i++) h += rowHTML(S.rows[i], i);
    box.innerHTML = h; S.stick = true; edges(); toBottom();
    try { performance.mark('agents-live-drawn'); } catch (e) { console.warn('[agents] mark', e); }
  }
  // new rows since the last flush: appended while you sit at the bottom, counted while you read further up
  function flush() {
    const box = rowsEl(); if (!box) return;
    if (S.pendingTicks) {
      for (const id of S.pendingTicks) {
        const row = box.querySelector(`.ag-row[data-tid="${CSS.escape(id)}"]`); if (!row) continue;
        const i = +row.dataset.i, s = S.rows[i]; if (!s) continue;
        const open = !row.querySelector('.ag-res').hidden;
        row.outerHTML = rowHTML(s, i);
        if (open) { const n = box.querySelector(`.ag-row[data-i="${i}"]`); if (n) { n.querySelector('.ag-res').hidden = false; n.querySelector('.ag-tl').setAttribute('aria-expanded', 'true'); n.classList.add('open'); } }
      }
      S.pendingTicks = null;
    }
    if (S.we >= S.rows.length) { edges(); if (S.stick) toBottom(); return; }
    if (!S.stick && S.we - S.ws >= DOM_MAX) { S.newBelow = S.rows.length - S.we; edges(); return; }
    let h = ''; const from = S.we;
    for (let i = from; i < S.rows.length; i++) h += rowHTML(S.rows[i], i);
    box.insertAdjacentHTML('beforeend', h); S.we = S.rows.length;
    let extra = (S.we - S.ws) - DOM_MAX;
    if (extra > 0) {
      const l = liveEl(), before = l ? l.scrollHeight : 0;
      while (extra-- > 0 && box.firstElementChild) { box.firstElementChild.remove(); S.ws++; }
      if (!S.stick && l) { S.prog = Date.now(); l.scrollTop -= before - l.scrollHeight; }
    }
    S.newBelow = 0; edges();
    if (S.stick) toBottom();
  }
  function earlier() {
    const box = rowsEl(), l = liveEl(); if (!box || !l || S.ws <= 0) return;
    const from = Math.max(0, S.ws - PAGE); let h = '';
    for (let i = from; i < S.ws; i++) h += rowHTML(S.rows[i], i);
    const before = l.scrollHeight; box.insertAdjacentHTML('afterbegin', h); S.ws = from;
    S.prog = Date.now(); l.scrollTop += l.scrollHeight - before;
    while (S.we - S.ws > DOM_MAX && box.lastElementChild) { box.lastElementChild.remove(); S.we--; }
    S.stick = false; edges();
  }
  function edges() {
    const r = $root(); if (!r) return;
    const e = r.querySelector('.ag-earlier'), j = r.querySelector('.ag-latest');
    if (e) { e.hidden = S.ws <= 0; e.textContent = `Show earlier steps (${S.ws})`; }
    if (j) { const n = S.rows.length - S.we; j.hidden = S.stick && !n; j.querySelector('span').textContent = n ? `${n} new` : 'Latest'; }
  }

  /* ---------- drawing ---------- */
  // every agent wears its profile picture (agent-profiles.mjs), else Anima's icon. Tiles, never circles.
  const picOf = a => (a && a.profile && a.profile.img) || '';
  const nameOf = a => (a && a.profile && a.profile.customName) || (a && a.name) || 'Claude';
  const orb = (a, big) => { const pr = a && a.profile, c = safeColour(pr && pr.color) || colourOf(a), img = picOf(a);
    return `<span class="ag-orb${big ? ' big' : ''}${img ? ' pic' : ''}"${c ? ` style="--ag-c:${esc(c)}"` : ''}${pr && pr.name ? ` title="${esc(pr.name)}"` : ''}><img src="${img ? esc(img) : '/ui/anima-icon-64.png'}" alt="" draggable="false" loading="lazy"></span>`; };
  function cardHTML(a, helper) {
    const line = a.state === 'needs-you' ? (a.waitingFor || a.doing || 'Waiting for you') : a.doing || a.task || (a.state === 'idle' ? 'Waiting for its next message' : '');
    const drag = esc(JSON.stringify({ kind: 'agent', id: a.id, title: a.name || 'Agent', text: line || '', state: a.state, project: a.project || '' }));
    return `<div class="ag-card s-${esc(a.state)} k-${esc(a.kind)}${helper ? ' helper' : ''}${a.id === S.sel ? ' sel' : ''}" role="button" tabindex="0" aria-pressed="${a.id === S.sel}" data-agid="${esc(a.id)}" data-drag="${drag}">`
      + orb(a)
      + `<div class="ag-main"><div class="ag-l1"><b class="ag-name">${esc(nameOf(a))}</b><span class="ag-kind">${KIND_LABEL[a.kind] || esc(a.kind)}</span>`
      + `${a.project && !helper ? `<span class="ag-proj">${esc(a.project)}</span>` : ''}<span class="ag-time" title="${esc(STATE_LABEL[a.state] || a.state)}">${since(a)}</span></div>`
      + `<div class="ag-doing">${esc(line)}</div></div></div>`;
  }
  function orderedVisible() {
    const out = [];
    for (const g of GROUPS) {
      if (g.k === 'finished' && !S.open.finished && S.filter !== 'done') continue;
      for (const a of top()) if (g.has(a) && passes(a) && shownOf(a)) { out.push(a); for (const k of kids(a.id)) out.push(k); }
    }
    return out;
  }
  function listHTML() {
    let h = '';
    if (S.say) h += `<div class="ag-say"><img src="/ui/anima-icon-64.png" alt="" draggable="false"><p>${esc(S.say)}</p></div>`;
    let any = false;
    for (const g of GROUPS) {
      const list = top().filter(a => g.has(a) && passes(a) && shownOf(a));
      if (!list.length) continue; any = true;
      const fold = g.k === 'finished' && S.filter !== 'done', open = !fold || S.open.finished;
      h += `<section class="ag-group g-${g.k}${open ? '' : ' folded'}">`
        + (fold ? `<button class="ag-gh" data-agact="fold" aria-expanded="${open}">` : '<div class="ag-gh">')
        + `<span>${g.label}</span><i>${list.length}</i>${fold ? `<svg class="ag-chev" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>` : '</div>'}`;
      if (open) for (const a of list) {
        const k = kids(a.id);
        h += k.length ? `<div class="ag-fam">${cardHTML(a)}<div class="ag-kids">${k.map(x => cardHTML(x, true)).join('')}</div></div>` : cardHTML(a);
      }
      h += '</section>';
    }
    if (!any) h += `<div class="ag-none">${S.filter === 'all' ? 'Nobody here right now.' : 'No one matches this chip.'}</div>`;
    return h;
  }
  function emptyHTML() {
    const why = S.err === 'off' ? ['The roster is not running', 'The Animus server was started without its agents part.']
      : S.err === 'down' ? ['Cannot reach the roster', 'Animus will try again in a moment.']
      : S.cli === 'missing' ? ['Claude Code was not found', 'Install Claude Code, or point Animus at it in Settings. Sessions show up here by themselves.']
      : ['No Claude sessions right now', 'Start a chat or a worker in any project. It shows up here as a small anima, with what it is doing right now.'];
    return `<div class="ag-empty">${orb({}, true)}<b>${why[0]}</b><p>${why[1]}</p></div>`;
  }
  function paneHTML() {
    return `<div class="ag-phead"></div><div class="ag-cwrap" data-nodrag hidden></div><div class="ag-need" hidden></div>`
      + `<div class="ag-tabs" role="tablist"><button role="tab" data-agtab="live">Live</button><button role="tab" data-agtab="report">Report</button></div>`
      + `<div class="ag-body"><div class="ag-live" data-nodrag><button class="ag-earlier" data-agact="earlier" hidden></button><div class="ag-rows" aria-live="polite"></div><div class="ag-lnote" hidden></div></div>`
      + `<div class="ag-report" hidden></div>`
      + `<button class="ag-latest" data-agact="latest" hidden><svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Latest</span></button></div>`
      + `<div class="ag-foot"></div>`;
  }
  // the frame is drawn once; after that only its parts change, so a running stream and the scroll position survive a roster update
  function draw() {
    const r = $root(); if (!r || !S.shown) return;
    if (!S.loaded) { if (!r.querySelector('.ag')) r.innerHTML = '<div class="ag ag-loading"><div class="ag-list"><div class="ag-skel"></div><div class="ag-skel"></div><div class="ag-skel"></div></div></div>'; return; }
    const none = !top().length;
    if (none) { closeStream(); S.sel = null; if (S.lastHtml !== 'empty') { r.innerHTML = `<div class="ag ag-zero">${emptyHTML()}</div>`; S.lastHtml = 'empty'; } return; }
    let root = r.querySelector('.ag:not(.ag-zero):not(.ag-loading)');
    if (!root) {
      r.innerHTML = `<div class="ag"><div class="ag-list" role="list"></div><div class="ag-pane"></div></div>`;
      root = r.firstElementChild; S.lastHtml = ''; wire(root);
    }
    root.classList.toggle('picked', !!S.picked);
    const lh = listHTML(), list = root.querySelector('.ag-list');
    if (lh !== S.lastHtml) { const st = list.scrollTop; list.innerHTML = lh; list.scrollTop = st; S.lastHtml = lh; }
    const pane = root.querySelector('.ag-pane');
    if (S.lib) { root.classList.add('picked'); if (pane.dataset.for !== 'lib') { pane.innerHTML = '<div class="ag-lib" data-nodrag></div>'; pane.dataset.for = 'lib'; } drawLib(); return; }
    if (!S.sel || !S.byId.has(S.sel)) { pane.innerHTML = `<div class="ag-pick">${orb({}, true)}<b>Pick an agent</b><p>Its words and tools stream here as it works.</p></div>`; pane.dataset.for = ''; return; }
    if (pane.dataset.for !== S.sel) { pane.innerHTML = paneHTML(); pane.dataset.for = S.sel; if (S.ro) { S.ro.disconnect(); S.ro.observe(pane); S.ro.observe(pane.querySelector('.ag-rows')); } drawLive(); }
    drawHead(); drawTabs(); drawFoot();
  }
  function drawHead() {
    const r = $root(), h = r && r.querySelector('.ag-phead'); if (!h) return;
    const a = S.byId.get(S.sel); if (!a) return;
    const d = S.detail && S.detailFor === a.id ? S.detail : null;
    const task = (d && d.taskFull) || a.task || '', tk = tokensOf(a.tokens), c = a.cursor && safeColour(a.cursor.color);
    const meta = [a.kind === 'helper' && a.parent && S.byId.get(a.parent) ? `<button class="ag-up" data-agact="parent">Helper of ${esc(S.byId.get(a.parent).name)}</button>` : '',
      a.project ? `<span>${esc(a.project)}</span>` : '', a.model ? `<span>${esc(model(a.model))}</span>` : '', tk ? `<span>${fmtN(tk)} tokens</span>` : '',
      a.startedAt ? `<span>started ${clock(a.startedAt)}</span>` : '',
      c ? `<span class="ag-cur" title="Its Claude Cursor colour"><i style="--ag-c:${esc(c)}"></i>Cursor</span>` : ''].filter(Boolean).join('');
    h.innerHTML = `<button class="icon-btn ag-back" data-agact="back" title="Back to the list" aria-label="Back">${icon('back')}</button>${orb(a, true)}`
      + `<div class="ag-ph"><div class="ag-pt"><h2>${esc(nameOf(a))}</h2><span class="ag-pill s-${esc(a.state)}">${STATE_LABEL[a.state] || esc(a.state)}</span><span class="ag-kind">${KIND_LABEL[a.kind] || ''}</span></div>`
      + (task ? `<button class="ag-task${S.taskOpen ? ' open' : ''}" data-agact="task" aria-expanded="${S.taskOpen}" title="${S.taskOpen ? 'Fold' : 'Show the whole task'}">${esc(task)}</button>` : '')
      + profHTML(a)
      + `<div class="ag-meta">${meta}<button class="ag-cbtn${S.custom ? ' on' : ''}" data-agact="custom" aria-expanded="${S.custom}">${S.custom ? 'Close customize' : 'Customize'}</button></div></div>`;
    const n = r.querySelector('.ag-need');
    if (n) { n.hidden = a.state !== 'needs-you'; n.innerHTML = a.state === 'needs-you' ? `<b>Needs you</b><span>${esc(a.waitingFor || 'Waiting for your answer')}</span>` : ''; }
  }
  function drawTabs() {
    const r = $root(); if (!r) return;
    r.querySelectorAll('[data-agtab]').forEach(b => { const on = b.dataset.agtab === S.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const live = r.querySelector('.ag-live'), rep = r.querySelector('.ag-report'); if (!live || !rep) return;
    live.hidden = S.tab !== 'live'; rep.hidden = S.tab !== 'report';
    if (S.tab === 'report') { r.querySelector('.ag-latest').hidden = true; drawReport(); } else edges();
  }
  function drawLive() {
    const r = $root(); if (!r) return;
    const note = r.querySelector('.ag-lnote'); if (!note) return;
    const a = S.byId.get(S.sel);
    const msg = S.streamState === 'loading' && !S.rows.length ? 'Reading its transcript…'
      : S.streamState === 'none' && !S.rows.length ? (a && a.state === 'working' ? 'No transcript yet. Its steps show up here once it writes one.' : 'There is no transcript to show for this one.')
      : !S.rows.length ? (a && a.state === 'working' ? 'Waiting for its first step…' : 'Nothing said yet.') : '';
    note.hidden = !msg; note.textContent = msg;
    drawRows();
  }
  function fact(label, value, cls) { return `<div class="ag-fact${cls ? ' ' + cls : ''}"><span>${label}</span><b>${value}</b></div>`; }
  const THUMB = (up, on) => `<svg viewBox="0 0 24 24" class="${up ? '' : 'down'}"><path d="M7 11v9H4v-9zM7 11l4-7c1.6 0 2.6 1.2 2.2 2.8L12.6 10H18a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7" fill="${on ? 'currentColor' : 'none'}" fill-opacity="${on ? '.16' : '0'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
  function drawReport() {
    const r = $root(), box = r && r.querySelector('.ag-report'); if (!box) return;
    const a = S.byId.get(S.sel); if (!a) return;
    const d = S.detail && S.detailFor === a.id ? S.detail : null, c = d && d.card;
    if (!d) { box.innerHTML = '<div class="ag-rload">Putting its report together…</div>'; return; }
    const rating = (c && c.rating) || a.rating || null;
    const ENDED = { replied: 'Replied to you', interrupted: 'You stopped it', failed: 'Its last step failed', working: 'Still working', stopped: 'Stopped', empty: 'Nothing yet' };
    const checked = !c ? '—' : c.checked === true ? (c.checkedOk === false ? 'Checked, failing' : 'Checked') : c.checked === false ? 'Not checked' : 'Nothing to check';
    const ck = !c ? '' : c.checked === true && c.checkedOk !== false ? 'good' : c.checked === false || c.checkedOk === false ? 'warn' : '';
    const cost = !c || c.cost == null || !Number.isFinite(+c.cost) ? '—' : +c.cost === 0 ? '$0' : +c.cost < 0.01 ? '<$0.01' : '$' + (+c.cost).toFixed(2);
    const files = c && Array.isArray(c.files) ? c.files : [];
    box.innerHTML = `<div class="ag-card2"><div class="ag-rh"><b>Report card</b><span>${esc(ENDED[(c && c.ended) || ''] || STATE_LABEL[a.state] || '')}</span></div>`
      + `<div class="ag-facts">${fact('Tests and checks', checked, ck)}${fact('Tool errors', c ? +c.errors || 0 : '—', c && c.errors ? 'warn' : '')}${fact('Needed you', !c ? '—' : +c.neededYou ? `${+c.neededYou} time${+c.neededYou > 1 ? 's' : ''}` : 'Never')}`
      + `${fact('Files edited', c ? +c.filesEdited || 0 : '—')}${fact('Took', c && c.durationMs ? dur(c.durationMs) : '—')}${fact('Cost', cost)}</div>`
      + (c && c.denials ? `<p class="ag-rnote">${c.denials} tool use${c.denials > 1 ? 's were' : ' was'} refused.</p>` : '')
      + (files.length ? `<div class="ag-files"><span>Files</span>${files.slice(0, 12).map(f => `<code title="${esc(f)}">${esc(String(f).split(/[\\/]/).pop())}</code>`).join('')}${files.length > 12 ? `<em>+${files.length - 12} more</em>` : ''}</div>` : '')
      + `<div class="ag-rate"><span>Was this good work?</span><button class="ag-th${rating === 'up' ? ' on' : ''}" data-agrate="up" aria-pressed="${rating === 'up'}" title="Good work">${THUMB(true, rating === 'up')}</button>`
      + `<button class="ag-th${rating === 'down' ? ' on' : ''}" data-agrate="down" aria-pressed="${rating === 'down'}" title="Not good">${THUMB(false, rating === 'down')}</button></div></div>`;
  }
  function drawFoot() {
    const r = $root(), f = r && r.querySelector('.ag-foot'); if (!f) return;
    const a = S.byId.get(S.sel); if (!a) { f.innerHTML = ''; return; }
    const can = a.can || {};
    if (S.confirm && can.stop) {
      f.innerHTML = `<div class="ag-confirm" role="alertdialog" aria-label="Stop ${esc(a.name)}"><p>Stop <b>${esc(a.name)}</b>? Its work so far is kept.</p>`
        + `<button class="btn" data-agact="keep">Keep working</button><button class="btn ag-stopnow" data-agact="stopnow"${S.busy === 'stop' ? ' disabled' : ''}>${S.busy === 'stop' ? 'Stopping…' : 'Stop'}</button></div>`;
      const b = f.querySelector('[data-agact="keep"]'); if (b) b.focus({ preventScroll: true });
      return;
    }
    const watch = a.kind === 'chat' ? 'A chat is watch-only here. Answer it in its own window.' : a.kind === 'helper' ? 'A helper follows its parent.' : !can.talk && !can.open && !can.stop ? 'Nothing to do here: it has finished.' : '';
    const keep = f.querySelector('textarea'), val = keep ? keep.value : '';
    f.innerHTML = (can.talk ? `<div class="ag-talk"><textarea rows="1" placeholder="Message ${esc(a.name)}…" aria-label="Message"></textarea><button class="btn" data-agact="send"${S.busy === 'talk' ? ' disabled' : ''}>${icon('send')}Send</button></div>` : watch ? `<p class="ag-watch">${esc(watch)}</p>` : '<span class="ag-sp"></span>')
      + (can.open ? `<button class="btn" data-agact="open"${S.busy === 'open' ? ' disabled' : ''}>${icon('open')}Open in terminal</button>` : '')
      + (can.stop ? `<button class="btn ag-stop" data-agact="stop">Stop</button>` : '');
    const t = f.querySelector('textarea'); if (t && val) t.value = val;
  }

  /* ---------- profiles: who each agent is (agent-profiles.mjs) ---------- */
  const SWATCHES = ['#2a86b8', '#5fb4d9', '#1f9e8a', '#6f86d6', '#8a9bb0', '#3a5a78'];
  const firstPara = t => String(t || '').split(/\n\s*\n/)[0];
  function profHTML(a) {
    const pr = a.profile; if (!pr || !(pr.name || pr.role || pr.about || pr.note)) return '';
    const after = pr.member && pr.name && pr.name !== nameOf(a)
      ? `<span class="ag-pk">${esc(pr.lead || 'Profile')}</span><b>${esc(pr.name)}</b>`
      : pr.member && pr.set ? `<span class="ag-pk">${esc(pr.set)}</span>` : '';
    return `<div class="ag-prof">${after || pr.role ? `<div class="ag-pn">${after}${pr.role ? `<span class="ag-prole">${esc(pr.role)}</span>` : ''}</div>` : ''}`
      + (pr.about ? `<p class="ag-about">${esc(firstPara(pr.about))}</p>` : '')
      + (pr.note ? `<p class="ag-pnote">${esc(pr.note)}</p>` : '') + '</div>';
  }
  async function loadProfiles(force) {
    if (S.prof && !force && Date.now() - S.profAt < 30000) return S.prof;
    try { const j = await getJSON('/api/agents/profiles'); if (j && j.ok) { S.prof = j; S.profAt = Date.now(); } }
    catch (e) { console.warn('[agents] profiles', e.message); }
    return S.prof;
  }
  const allMembers = () => S.prof ? S.prof.sets.flatMap(s => s.members.map(m => ({ ...m, ref: `${s.id}/${m.slug}`, setLabel: s.label }))) : [];
  // a picture from disk, cut to a centred square and made small (256 px JPEG) before it leaves the page
  function pickImage() {
    return new Promise(done => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
      inp.addEventListener('change', () => {
        const f = inp.files && inp.files[0]; if (!f) return done(null);
        const url = URL.createObjectURL(f), img = new Image();
        img.onload = () => {
          const n = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas'); c.width = c.height = 256;
          c.getContext('2d').drawImage(img, (img.naturalWidth - n) / 2, (img.naturalHeight - n) / 2, n, n, 0, 0, 256, 256);
          URL.revokeObjectURL(url); done(c.toDataURL('image/jpeg', 0.9));
        };
        img.onerror = () => { URL.revokeObjectURL(url); toast('That file is not a picture Animus can read.'); done(null); };
        img.src = url;
      });
      inp.click();
    });
  }
  function gridHTML() {
    const f = S.form, q = String(f.q || '').toLowerCase().trim();
    const list = allMembers().filter(m => !q || (m.name + ' ' + m.role).toLowerCase().includes(q));
    const tile = (ref, img, name, role) => `<button class="ag-mt${f.member === ref ? ' on' : ''}" data-agmember="${esc(ref)}" title="${esc(role || name)}">`
      + (img ? `<img src="${esc(img)}" alt="" draggable="false" loading="lazy">` : '<i class="ag-mt-none"></i>') + `<span>${esc(name)}</span></button>`;
    return tile('', '', 'Automatic', 'Follows the agent\u2019s name') + list.map(m => tile(m.ref, m.img, m.name, m.role)).join('')
      + (!list.length && q ? '<p class="ag-mnone">No profile matches.</p>' : '');
  }
  function drawGrid() { const g = document.querySelector('#agentsroot .ag-mgrid'); if (g && S.form) g.innerHTML = gridHTML(); }
  async function drawCustom() {
    const r = $root(), w = r && r.querySelector('.ag-cwrap'); if (!w) return;
    const a = S.byId.get(S.sel);
    if (!S.custom || !a) { w.hidden = true; w.innerHTML = ''; return; }
    if (!S.prof) { w.hidden = false; w.innerHTML = '<p class="ag-rload">Reading profiles…</p>'; await loadProfiles(); if (!S.custom) return; }
    const pr = a.profile || {};
    if (!S.form) S.form = { name: pr.custom ? (pr.customName || '') : '', member: pr.pinned || '', color: pr.color || '', note: pr.note || '', picture: undefined, q: '' };
    const f = S.form;
    const chosen = f.member ? allMembers().find(m => m.ref === f.member) : null;
    const preview = f.picture || (f.picture === '' ? (chosen ? chosen.img : '') : (chosen ? chosen.img : picOf(a))) || '/ui/anima-icon-64.png';
    w.hidden = false;
    w.innerHTML = `<div class="ag-cust"><div class="ag-ctop"><span class="ag-cprev"${safeColour(f.color) ? ` style="--ag-c:${esc(f.color)}"` : ''}><img src="${esc(preview)}" alt="" draggable="false"></span>`
      + `<label class="ag-cf"><span>Name</span><input data-cf="name" maxlength="80" value="${esc(f.name)}" placeholder="${esc(a.name || 'Claude')}"></label></div>`
      + `<div class="ag-cl">Profile${S.prof && S.prof.sets.length ? '' : ' <em>(none yet: add some under Profiles)</em>'}</div>`
      + (allMembers().length > 12 ? `<input class="ag-cq" data-cf="q" value="${esc(f.q || '')}" placeholder="Find a profile">` : '')
      + `<div class="ag-mgrid">${gridHTML()}</div>`
      + `<div class="ag-cl">Picture</div><div class="ag-crow"><button class="btn" data-agact="cupload">Upload a picture</button>`
      + `<button class="btn" data-agact="cnopic">Use the profile\u2019s picture</button></div>`
      + `<div class="ag-cl">Colour</div><div class="ag-sw"><button class="ag-swn${!f.color ? ' on' : ''}" data-agcolor="" title="No colour">None</button>`
      + SWATCHES.map(c => `<button class="ag-swc${f.color === c ? ' on' : ''}" data-agcolor="${c}" style="--ag-c:${c}" title="${c}" aria-label="Colour ${c}"></button>`).join('') + '</div>'
      + `<label class="ag-cf"><span>Note</span><textarea data-cf="note" rows="2" maxlength="400" placeholder="Anything you want to remember about this agent">${esc(f.note)}</textarea></label>`
      + `<div class="ag-crow ag-cend"><button class="btn primary" data-agact="csave">Save</button>${pr.custom ? '<button class="btn" data-agact="creset">Back to automatic</button>' : ''}<button class="btn" data-agact="ccancel">Cancel</button></div></div>`;
  }
  async function saveCustom(el, reset) {
    const a = S.byId.get(S.sel); if (!a) return;
    sound('tap', el);
    const f = S.form || {}, body = reset ? { id: a.id, clear: true } : { id: a.id, name: f.name || '', member: f.member || '', color: f.color || '', note: f.note || '' };
    if (!reset && f.picture !== undefined) body.picture = f.picture;
    let j = null; try { j = await post('/api/agents/profile', body); } catch (e) { j = { ok: false, error: e.message }; }
    if (!j || !j.ok) { toast(`Not saved: ${(j && j.error) || 'no answer'}`); return; }
    S.custom = false; S.form = null; toast(reset ? 'Back to its automatic profile.' : 'Saved. Every open view updates.');
    load(false); drawCustom(); drawHead();
  }

  /* ---------- the Profiles library: your sets and who is wearing each profile right now ---------- */
  const libSet = () => S.prof && (S.prof.sets.find(s => s.id === S.libSet) || S.prof.sets[0]);
  const libMembers = () => { const s = libSet(); return s ? s.members : []; };
  const bearers = ref => S.list.filter(a => a.profile && a.profile.member === ref && !FINISHED.includes(a.state));
  function libGridHTML() {
    const s = libSet(); if (!s) return '';
    const q = String(S.libQ || '').toLowerCase().trim();
    const list = s.members.filter(m => !q || (m.name + ' ' + m.role).toLowerCase().includes(q));
    // the ones wearing a profile right now come first
    list.sort((x, y) => bearers(`${s.id}/${y.slug}`).length - bearers(`${s.id}/${x.slug}`).length);
    return list.map(m => {
      const b = bearers(`${s.id}/${m.slug}`);
      return `<div class="ag-lc${b.length ? ' live' : ''}"><button class="ag-lpic" data-agledit="${esc(m.slug)}" title="Edit">${m.img ? `<img src="${esc(m.img)}" alt="" draggable="false" loading="lazy">` : '<i class="ag-mt-none"></i>'}</button>`
        + `<div class="ag-lt"><b>${esc(m.name)}</b>${m.role ? `<span>${esc(m.role)}</span>` : ''}`
        + (b.length ? `<div class="ag-lbear">${b.slice(0, 3).map(x => `<button data-aglbear="${esc(x.id)}" class="s-${esc(x.state)}">${esc(STATE_LABEL[x.state] || x.state)}: ${esc(String(x.name).slice(0, 40))}</button>`).join('')}</div>` : '')
        + `</div></div>`;
    }).join('') || '<p class="ag-mnone">No profiles in this set yet.</p>';
  }
  function drawLibGrid() { const g = document.querySelector('#agentsroot .ag-lgrid'); if (g) g.innerHTML = libGridHTML(); }
  function drawLib() {
    const box = document.querySelector('#agentsroot .ag-lib'); if (!box) return;
    if (!S.prof) { box.innerHTML = '<p class="ag-rload">Reading profiles…</p>'; return; }
    // someone is typing in a form here: only the grid below it changes
    const ae = document.activeElement; if (ae && box.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.closest('.ag-ledit')) { drawLibGrid(); return; }
    const sets = S.prof.sets, s = libSet(), e = S.libEdit;
    const live = sets.reduce((n, x) => n + x.members.filter(m => bearers(`${x.id}/${m.slug}`).length).length, 0);
    let h = `<div class="ag-lhead"><div><h2>Profiles</h2><p>Who your agents are. An agent whose name starts with a profile\u2019s name (for example \u201cCaptain Nova: research\u201d) wears its picture and role by itself. Pick or change one for any agent with Customize.</p></div>`
      + `<button class="icon-btn" data-agact="libclose" title="Close" aria-label="Close">${icon('close') || '\u00d7'}</button></div>`
      + `<div class="ag-lsets">${sets.map(x => `<button class="chip${s && x.id === s.id ? ' on' : ''}" data-aglset="${esc(x.id)}">${esc(x.label)} <span class="cn">${x.members.length}</span></button>`).join('')}`
      + `<button class="chip" data-agact="libnewset">New set</button>${s ? '<button class="chip" data-agact="libadd">Add profile</button>' : ''}</div>`;
    if (S.libNewSet) h += `<div class="ag-cust ag-ledit"><label class="ag-cf"><span>Set name</span><input id="ag-newset" maxlength="40" placeholder="My crew"></label>`
      + `<label class="ag-cf"><span>Name starts (optional)</span><input id="ag-newsetp" maxlength="80" placeholder="for example: Agent, Crew"></label>`
      + `<div class="ag-crow ag-cend"><button class="btn primary" data-agact="libsetsave">Make the set</button><button class="btn" data-agact="libcancel">Cancel</button></div></div>`;
    if (e) h += `<div class="ag-cust ag-ledit"><div class="ag-ctop"><span class="ag-cprev"><img src="${esc(e.picture || e.img || '/ui/anima-icon-64.png')}" alt="" draggable="false"></span>`
      + `<label class="ag-cf"><span>Name</span><input data-lf="name" maxlength="80" value="${esc(e.name)}" placeholder="Captain Nova"></label></div>`
      + `<label class="ag-cf"><span>Role</span><input data-lf="role" maxlength="80" value="${esc(e.role)}" placeholder="What it is good at"></label>`
      + `<label class="ag-cf"><span>Also matches</span><input data-lf="match" maxlength="200" value="${esc(e.match)}" placeholder="Other names, comma separated"></label>`
      + `<label class="ag-cf"><span>Who they are</span><textarea data-lf="about" rows="4" maxlength="1200">${esc(e.about)}</textarea></label>`
      + `<div class="ag-crow ag-cend"><button class="btn" data-agact="libpic">${e.img || e.picture ? 'Change picture' : 'Add a picture'}</button><span class="ag-sp"></span>`
      + `<button class="btn primary" data-agact="libsave">${e.slug ? 'Save' : 'Add'}</button><button class="btn" data-agact="libcancel">Cancel</button></div></div>`;
    h += s && s.members.length > 12 ? `<input class="ag-cq" data-lq value="${esc(S.libQ || '')}" placeholder="Find a profile in ${esc(s.label)}">` : '';
    h += !sets.length ? '<div class="ag-pick"><b>No profiles yet</b><p>Make a set, then add the people or characters your agents are named after, each with a picture.</p></div>'
      : `<p class="ag-lnow">${live ? `${live} worn right now` : 'Nobody is wearing one right now'}</p><div class="ag-lgrid">${libGridHTML()}</div>`;
    const keep = document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset && document.activeElement.dataset.lq != null;
    box.innerHTML = h;
    if (keep) { const el = box.querySelector('[data-lq]'); if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (x) {} } }
  }
  async function saveMember(el) {
    const e = S.libEdit; if (!e) return;
    if (!String(e.name || '').trim()) { toast('Give it a name first.'); return; }
    sound('tap', el);
    const body = { set: e.set || (libSet() && libSet().id), name: e.name, role: e.role, match: e.match, about: e.about };
    if (e.slug) body.slug = e.slug; if (e.picture) body.picture = e.picture;
    let j = null; try { j = await post('/api/agents/member', body); } catch (x) { j = { ok: false, error: x.message }; }
    if (!j || !j.ok) { toast(`Not saved: ${(j && j.error) || 'no answer'}`); return; }
    S.libEdit = null; await loadProfiles(true); load(false); drawLib(); toast('Saved.');
  }
  async function saveSet(el) {
    const box = document.querySelector('#agentsroot .ag-lib'); if (!box) return;
    const label = (box.querySelector('#ag-newset') || {}).value || '', pre = (box.querySelector('#ag-newsetp') || {}).value || '';
    if (!label.trim()) { toast('Name the set first.'); return; }
    sound('tap', el);
    let j = null; try { j = await post('/api/agents/set', { label, prefixes: pre.split(',').map(x => x.trim()).filter(Boolean) }); } catch (x) { j = { ok: false, error: x.message }; }
    if (!j || !j.ok) { toast(`Not made: ${(j && j.error) || 'no answer'}`); return; }
    S.libNewSet = false; S.libSet = j.id; await loadProfiles(true); drawLib();
  }

  /* ---------- picking ---------- */
  function select(id, quiet, auto) {
    if (!S.byId.has(id)) return;
    const changed = S.sel !== id;
    S.sel = id; S.confirm = false;
    if (!auto) S.picked = true;
    if (changed) { S.taskOpen = false; S.detail = null; S.detailFor = null; S.custom = false; S.form = null; if (S.tab !== 'report') S.tab = 'live'; }
    if (S.lib) { S.lib = false; const p = document.querySelector('#agentsroot .ag-pane'); if (p) p.dataset.for = ''; }
    if (!quiet) sound('tap', document.querySelector(`.ag-card[data-agid="${CSS.escape(id)}"]`));
    if (S.shown) draw();
    if (changed || !S.es) { if (S.tab === 'live' || !S.es) openStream(); loadDetail(); }
    const el = document.querySelector(`.ag-card[data-agid="${CSS.escape(id)}"]`);
    if (el && !auto) el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  }
  function step(dir) {
    const l = orderedVisible(); if (!l.length) return;
    const i = l.findIndex(a => a.id === S.sel);
    const n = l[Math.max(0, Math.min(l.length - 1, i < 0 ? 0 : i + dir))]; if (n && n.id !== S.sel) select(n.id);
  }

  /* ---------- actions ---------- */
  async function act(what, extra) {
    const a = S.byId.get(S.sel); if (!a) return null;
    S.busy = what; drawFoot();
    let j = null;
    try { j = await post('/api/agents/act', Object.assign({ id: a.id, do: what }, extra || {})); }
    catch (e) { console.warn('[agents] act', what, e.message); j = { ok: false, error: e.message }; }
    S.busy = ''; return j || { ok: false };
  }
  async function onAct(k, el) {
    const a = S.byId.get(S.sel);
    switch (k) {
      case 'fold': S.open.finished = !S.open.finished; localStorage.setItem('agents:finished', S.open.finished ? 'open' : 'closed'); sound(S.open.finished ? 'reveal' : 'tap', el); draw(); return;
      case 'back': S.picked = false; S.confirm = false; sound('back', el); draw(); return;
      case 'task': S.taskOpen = !S.taskOpen; sound(S.taskOpen ? 'reveal' : 'tap', el); drawHead(); return;
      case 'parent': if (a && a.parent) select(a.parent); return;
      case 'earlier': sound('tap', el); earlier(); return;
      case 'latest': sound('tap', el); S.stick = true; drawRows(); return;
      case 'res': {
        const row = el.closest('.ag-row'), box = row && row.querySelector('.ag-res'); if (!box) return;
        if (!box.innerHTML.trim()) return;
        box.hidden = !box.hidden; el.setAttribute('aria-expanded', !box.hidden); row.classList.toggle('open', !box.hidden);
        sound(box.hidden ? 'tap' : 'reveal', el);
        if (!box.hidden && S.stick) { const l = liveEl(); if (l && row === rowsEl().lastElementChild) toBottom(); }
        return;
      }
      case 'custom': S.custom = !S.custom; S.form = null; sound(S.custom ? 'reveal' : 'tap', el); drawHead(); drawCustom(); return;
      case 'ccancel': S.custom = false; S.form = null; sound('tap', el); drawHead(); drawCustom(); return;
      case 'csave': return saveCustom(el, false);
      case 'creset': return saveCustom(el, true);
      case 'cupload': { const d = await pickImage(); if (d && S.form) { S.form.picture = d; drawCustom(); } return; }
      case 'cnopic': if (S.form) { S.form.picture = ''; drawCustom(); } return;
      case 'libclose': S.lib = false; S.libEdit = null; S.libNewSet = false; sound('back', el); { const p = el.closest('.ag-pane'); if (p) p.dataset.for = ''; } draw(); A.refresh && A.refresh(); return;
      case 'libadd': S.libNewSet = false; S.libEdit = { set: libSet() ? libSet().id : '', slug: '', name: '', role: '', match: '', about: '', img: '' }; sound('reveal', el); drawLib(); return;
      case 'libcancel': S.libEdit = null; S.libNewSet = false; sound('tap', el); el.blur(); drawLib(); return;
      case 'libpic': { const d = await pickImage(); if (d && S.libEdit) { S.libEdit.picture = d; const i = document.querySelector('#agentsroot .ag-ledit .ag-cprev img'); if (i) i.src = d; } return; }
      case 'libsave': return saveMember(el);
      case 'libnewset': S.libNewSet = true; S.libEdit = null; sound('reveal', el); drawLib(); return;
      case 'libsetsave': return saveSet(el);
      case 'stop': S.confirm = true; sound('tap', el); drawFoot(); return;
      case 'keep': S.confirm = false; sound('tap', el); drawFoot(); return;
      case 'stopnow': {
        sound('tap', el);
        const j = await act('stop', { confirm: true });
        S.confirm = false; drawFoot();
        toast(j.ok ? `Stopping ${a ? a.name : 'it'}. Its work is kept.` : `Could not stop it: ${j.say || j.error || 'no answer'}`);
        return;
      }
      case 'open': {
        sound('tap', el);
        const j = await act('open'); drawFoot();
        toast(j.ok ? (j.deferred ? 'It opens once it is free.' : 'Opening it in a terminal…') : `Could not open it: ${j.say || j.error || 'no answer'}`);
        return;
      }
      case 'send': {
        const t = el.closest('.ag-talk').querySelector('textarea'), text = t.value.trim(); if (!text) { t.focus(); return; }
        sound('tap', el);
        const j = await act('talk', { text });
        if (j.ok) { t.value = ''; toast('Sent.'); } else toast(`Not sent: ${j.say || j.error || 'no answer'}`);
        drawFoot(); return;
      }
      default:
    }
  }
  async function rate(v, el) {
    const a = S.byId.get(S.sel); if (!a) return;
    const cur = (S.detail && S.detail.card && S.detail.card.rating) || a.rating || null, next = cur === v ? null : v;
    sound('tap', el);
    if (S.detail && S.detail.card) S.detail.card.rating = next; a.rating = next; drawReport();
    try { const j = await post('/api/agents/act', { id: a.id, do: 'rate', value: next }); if (!j || !j.ok) throw new Error((j && j.error) || 'no answer'); }
    catch (e) { console.warn('[agents] rate', e.message); toast('Could not save that rating.'); }
  }

  /* ---------- events ---------- */
  function wire(root) {
    root.addEventListener('click', e => {
      const t = e.target;
      const tab = t.closest('[data-agtab]');
      if (tab) { if (S.tab !== tab.dataset.agtab) { S.tab = tab.dataset.agtab; const rep = S.tab === 'report'; sound(rep ? 'reveal' : 'tap', tab); if (rep) loadDetail(); else if (!S.es && S.streamState !== 'none') openStream(); drawTabs(); } return; }
      const rt = t.closest('[data-agrate]'); if (rt) return rate(rt.dataset.agrate, rt);
      const mb = t.closest('[data-agmember]'); if (mb && S.form) { S.form.member = mb.dataset.agmember; sound('tap', mb); drawCustom(); return; }
      const sw = t.closest('[data-agcolor]'); if (sw && S.form) { S.form.color = sw.dataset.agcolor; sound('tap', sw); drawCustom(); return; }
      const ls = t.closest('[data-aglset]'); if (ls) { S.libSet = ls.dataset.aglset; S.libEdit = null; S.libQ = ''; sound('chip', ls); drawLib(); return; }
      const le = t.closest('[data-agledit]'); if (le) { const m = libMembers().find(x => x.slug === le.dataset.agledit); if (m) { S.libNewSet = false; S.libEdit = { set: libSet().id, slug: m.slug, name: m.name, role: m.role, match: (m.match || []).join(', '), about: m.about, img: m.img }; sound('reveal', le); if (document.activeElement) document.activeElement.blur(); drawLib(); const l = le.closest('.ag-lib') || document.querySelector('#agentsroot .ag-lib'); if (l) l.scrollTop = 0; } return; }
      const lb = t.closest('[data-aglbear]'); if (lb) { select(lb.dataset.aglbear); return; }
      const ac = t.closest('[data-agact]'); if (ac) return onAct(ac.dataset.agact, ac);
      const c = t.closest('.ag-card[data-agid]'); if (c) { if (c.dataset.agid !== S.sel || !S.picked) select(c.dataset.agid); return; }
    });
    root.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !typing(e.target)) { const c = e.target.closest && e.target.closest('.ag-card[data-agid]'); if (c) { e.preventDefault(); select(c.dataset.agid); } }
      if (e.key === 'Enter' && e.target.tagName === 'TEXTAREA' && e.target.closest('.ag-talk') && !e.shiftKey && !e.altKey) { e.preventDefault(); const b = root.querySelector('[data-agact="send"]'); if (b) onAct('send', b); }
    });
    root.addEventListener('input', e => {
      const d = e.target.dataset || {};
      if (d.cf && S.form) { S.form[d.cf] = e.target.value; if (d.cf === 'q') drawGrid(); return; }
      if (d.lf && S.libEdit) { S.libEdit[d.lf] = e.target.value; return; }
      if (d.lq != null) { S.libQ = e.target.value; drawLibGrid(); }
    });
    root.addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA') { e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px'; } });
    root.addEventListener('scroll', e => {
      const l = e.target; if (!l.classList || !l.classList.contains('ag-live')) return;
      if (Date.now() - S.prog < 120) return;
      const was = S.stick; S.stick = l.scrollHeight - l.scrollTop - l.clientHeight < 80;
      if (S.stick && !was && S.we < S.rows.length) flush();
      if (was !== S.stick) edges();
    }, { capture: true, passive: true });
    root.addEventListener('wheel', () => { S.prog = 0; }, { capture: true, passive: true });
    if (S.ro) S.ro.disconnect();
    S.ro = new ResizeObserver(() => { if (S.stick && S.tab === 'live') toBottom(); });   // rows that grow (a result opened, fonts) keep the bottom
    S.ro.observe(root.querySelector('.ag-pane'));
  }
  // keys: ↑ ↓ pick, Esc cancels the confirm or leaves the pane (narrow). Never while typing, never with a modifier.
  addEventListener('keydown', e => {
    if (!S.shown || typing(e.target) || e.altKey || e.metaKey) return;
    if (e.ctrlKey || e.shiftKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (e.target.closest && e.target.closest('.ag-live, .ag-report, #filters')) return;
      e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Escape') {
      if (S.confirm) { e.preventDefault(); S.confirm = false; drawFoot(); }
      else if (S.picked && matchMedia('(max-width: 940px)').matches) { e.preventDefault(); S.picked = false; draw(); }
    }
  }, true);
  document.addEventListener('click', e => {
    const c = e.target.closest && e.target.closest('#filters [data-agf]'); if (!c || !S.shown) return;
    S.filter = c.dataset.agf; localStorage.setItem('agents:filter', S.filter); sound('chip', c);
    draw(); A.refresh && A.refresh();
    if (S.sel && !orderedVisible().some(a => a.id === S.sel)) { const f = orderedVisible()[0]; if (f) select(f.id, true, true); }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-aglib]'); if (!b || !S.shown) return;
    S.lib = !S.lib; S.libEdit = null; S.libNewSet = false; sound(S.lib ? 'reveal' : 'back', b);
    if (S.lib) { draw(); loadProfiles(true).then(() => { if (!S.libSet && S.prof && S.prof.sets[0]) S.libSet = S.prof.sets[0].id; draw(); A.refresh && A.refresh(); }); }
    else { const p = document.querySelector('#agentsroot .ag-pane'); if (p) p.dataset.for = ''; draw(); A.refresh && A.refresh(); }
  });
  A.on('sse', m => { if (m && m.type === 'agents') applyChange(m); });
  A.on('go', d => { if (!d || d.view !== 'agents' || !d.arg || !d.arg.id) return; if (S.byId.has(d.arg.id)) select(d.arg.id, true); else S.want = d.arg.id; });
  A.on('stage', d => { if (d && d.open && !S.shown) load(false); });

  /* ---------- the view ---------- */
  A.view('agents', {
    show() {
      if (S.shown) return;
      S.shown = true; const w = $wrap(); if (w) w.classList.add('ag-host');
      draw(); load(true);
      clearInterval(S.pollT); S.pollT = setInterval(() => { if (!document.hidden) load(false); }, POLL);
    },
    hide() {
      S.shown = false; clearInterval(S.pollT); S.pollT = 0; clearTimeout(S.detailT); closeStream(); S.streamState = 'idle';
      if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
      const r = $root(), p = r && r.querySelector('.ag-pane'); if (p) p.dataset.for = '';
    },
    subtitle() {
      if (!S.loaded) return 'Every Claude session on this PC';
      const t = totals(), parts = [];
      if (t.needsYou) parts.push(`${t.needsYou} need${t.needsYou > 1 ? '' : 's'} you`);
      if (t.working) parts.push(`${t.working} working`);
      if (t.idle) parts.push(`${t.idle} resting`);
      return parts.join(' · ') || 'Nobody is working right now';
    },
    actions() { return `<button class="btn ag-libbtn${S.lib ? ' on' : ''}" data-aglib aria-pressed="${S.lib}" title="Who your agents are: pictures, names, roles">Profiles</button>`; },
    filters() {
      if (!S.loaded || !top().length) return '';
      const t = top(), n = f => t.filter(a => passes(a, f) && shownOf(a)).length;
      const chip = (k, label, c) => `<button class="chip${S.filter === k ? ' on' : ''}" data-agf="${esc(k)}">${esc(label)}${c != null ? ` <span class="cn">${c}</span>` : ''}</button>`;
      let h = chip('all', 'All', n('all')) + chip('needs', 'Needs you', n('needs')) + chip('working', 'Working', n('working')) + chip('done', 'Done today', n('done'));
      // per project: the busiest four (one row), none when narrow; a project chip that is on stays even when it falls out
      const ps = projects().sort((a, b) => b[1] - a[1]), keep = ps.slice(0, 4);
      if (S.filter.startsWith('p:') && !keep.some(x => 'p:' + x[0] === S.filter)) { const on = ps.find(x => 'p:' + x[0] === S.filter); if (on) keep.push(on); }
      if (ps.length > 1 && !matchMedia('(max-width: 940px)').matches) h += keep.map(([p, c]) => chip('p:' + p, p, c)).join('');
      return h;
    },
  });
  // the badge is right before the view is ever opened
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(() => { if (!S.loaded) load(false); }, 400);
})();
