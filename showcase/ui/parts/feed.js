// owner: T5 Feed UI (PLAN2 3.4), R3 "Feed of what matters" (board/DECISION.md wave 3). The Feed as the one timeline: notes,
// versions, chats, worker events, usage rows and mind events from /api/timeline sit between the output posts, through the
// Animus.feedExt hook. Outputs stay in `items` (index.html).
// Feed rule: state pins, events flow. The Today band (#today, sticky above #feed inside #feedwrap) holds what is open now, in a
// fixed order with counts: Needs you (GET /api/needs: every chat) · To do · Goals · Remember that? (GET /api/mind/today), plus a slim
// "N to review" row. Its buttons POST /api/mind/act|grade; the SSE {type:'mind'} that follows redraws the band and the item's
// timeline cards in place, keeping the distance from the bottom (scroll holds). Band cards are drag sources (kind task|goal);
// the band, its To do / Goals / Remember tabs and the day dividers are drop targets (POST /api/mind/add, channel 'drop').
//   Animus.feedExt = { list(view, q) -> Post[] (oldest first), html(post) -> string, chips() -> [{k,label,n}] }
//   Cards are <article class="post tpost" data-id data-type> and only ever use data-tact (never data-act).
(() => {
  const A = window.Animus = window.Animus || {};
  const TYPES = ['note', 'commit', 'chat', 'worker', 'usage', 'mind'];
  const LABEL = { note: 'Notes', commit: 'Versions', chat: 'Chats', worker: 'Workers', usage: 'Usage', mind: 'Mind' };
  const KINDTAG = { note: 'Note', commit: 'Version', chat: 'Chat', worker: 'Worker', usage: 'Usage', mind: 'Mind' };
  const NOCHIP = new Set(['mind']);                                      // mind events flow in All; what matters is in the Today band (no "For you" chip)
  const WEV = { start: 'Started', done: 'Done', 'needs-you': 'Needs you', failed: 'Failed', progress: 'Progress', task: 'Task' };
  const LOUD = k => k === 'needs-you' || k === 'failed';                 // these never fold and never go quiet
  const PAGE = 80, CACHE = 'tl.cache', SINCE = 'tl.since';

  const posts = new Map();                                               // id -> Post
  const st = { loaded: false, loading: false, failAt: 0, counts: {}, more: {}, busy: {}, typed: new Set(), q: '', qt: 0, open: new Set(), hl: null };
  // Unseen: only what arrived after the first time this feed was ever loaded (a 14 day backfill must not light up the whole feed).
  let since = +localStorage.getItem(SINCE) || 0;

  /* ---------- small helpers (globals of the main script are read defensively: this file must not break the page) ---------- */
  const g = { get view() { return typeof view !== 'undefined' ? view : 'feed'; }, get mode() { return typeof mode !== 'undefined' ? mode : 'hidden'; },
    get ftype() { return typeof ftype !== 'undefined' ? ftype : 'all'; }, get seen() { return typeof seen !== 'undefined' ? seen : new Set(); } };
  const onFeed = () => g.mode === 'stage' && (g.view === 'feed' || g.view === 'saved');
  const h = s => esc(s);
  const ic = n => (typeof I !== 'undefined' && I[n]) || '';
  const tm = iso => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const full = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const dayKey = iso => new Date(iso).toDateString();
  const num = n => { n = +n || 0; return n >= 1e9 ? (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n); };
  const money = c => c == null || isNaN(c) ? '' : '$' + (+c).toFixed(+c >= 100 ? 0 : 2);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const tap = el => { try { play('tap', el); } catch {} };
  const say = (t, o) => { try { toast(t, o); } catch {} };
  const post = (p, body) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const go = (v, arg) => { if (typeof A.go === 'function') return A.go(v, arg); try { setView(v); } catch {} A.emit && A.emit('go', { view: v, arg }); };
  const mark = () => (typeof extSince !== 'undefined' && extSince) || since;      // the shell keeps the same mark (extSince); ours covers a shell without it
  const isUnseen = p => !!mark() && +new Date(p.at) > mark() && !g.seen.has(p.id);
  const foldable = p => p.type === 'worker' && !p.pinned && !LOUD((p.ref || {}).kind);

  // redraw through the shell (keeps scroll, redraws the chips); bursts collapse into one redraw
  let chT = 0;
  function changed(now) {
    clearTimeout(chT);
    const run = () => { if (g.mode !== 'stage') return; try { if (typeof A.feedChanged === 'function') A.feedChanged(); else if (onFeed()) { renderFilters(); renderFeed(true); } else renderFilters(); } catch (e) { console.error('feed', e); } };
    if (now) run(); else chT = setTimeout(run, 90);
  }
  const chipsOnly = () => { try { if (g.mode === 'stage' && g.view !== 'gallery') renderFilters(); } catch {} };

  /* ---------- store ---------- */
  function put(p) {
    if (!p || typeof p.id !== 'string' || !TYPES.includes(p.type) || !p.at) return null;
    const old = posts.get(p.id); p.ref = p.ref || {}; posts.set(p.id, p); return old || null;
  }
  let cacheT = 0;
  function saveCache() {
    clearTimeout(cacheT);
    cacheT = setTimeout(() => { try { localStorage.setItem(CACHE, JSON.stringify([...posts.values()].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 40))); } catch {} }, 1500);
  }
  const oldest = t => { let o = ''; for (const p of posts.values()) if ((!t || p.type === t) && (!o || p.at < o)) o = p.at; return o; };

  async function fetchPage(qs, key) {
    if (st.busy[key]) return null; st.busy[key] = true;
    try {
      const r = await fetch('/api/timeline?' + qs, { cache: 'no-store' }); if (!r.ok) throw new Error('timeline ' + r.status);
      const j = await r.json(); if (!j || !j.ok || !Array.isArray(j.posts)) throw new Error('timeline');
      for (const p of j.posts) put(p);
      return j;
    } catch { st.failAt = Date.now(); return null; } finally { st.busy[key] = false; }
  }
  async function ensure() {
    if (st.loaded || st.loading || Date.now() - st.failAt < 30000) return;
    st.loading = true;
    const [j, pins] = await Promise.all([fetchPage(`n=${PAGE}`, 'all'), fetchPage('pinned=1&n=200', 'pins')]);
    st.loading = false;
    if (!j) return;
    if (!since) { since = Date.now(); localStorage.setItem(SINCE, String(since)); }       // first ever load: everything so far counts as seen
    st.loaded = true; st.counts = j.counts || {}; st.more.all = !!j.more;
    // drop cached posts the server no longer has inside the window it just answered for
    if (j.posts.length) { const lo = j.posts[j.posts.length - 1].at, ids = new Set(j.posts.map(p => p.id)); for (const p of [...posts.values()]) if (p.at >= lo && !ids.has(p.id) && !(p.pinned && pins)) posts.delete(p.id); }
    saveCache(); changed(true);
  }
  // a type chip shows that type alone: make sure a full page of it is here
  async function ensureType(t) {
    if (!st.loaded || st.typed.has(t) || !TYPES.includes(t)) return; st.typed.add(t);
    const j = await fetchPage(`types=${t}&n=${PAGE}`, t); if (!j) { st.typed.delete(t); return; }
    st.more[t] = !!j.more; changed();
  }
  // older pages when the scroll reaches the top; the shell keeps the place (distance from the bottom)
  async function older() {
    if (!st.loaded || g.view !== 'feed' || g.mode !== 'stage') return;
    const t = TYPES.includes(g.ftype) ? g.ftype : '', key = t || 'all';
    if (g.ftype === 'output' || st.more[key] === false || st.busy[key] || (t && !st.typed.has(t))) return;
    const before = oldest(t); if (!before) return;
    const fw = document.getElementById('feedwrap'); fw && fw.classList.add('tl-loading');
    const n0 = posts.size, j = await fetchPage(`${t ? 'types=' + t + '&' : ''}before=${encodeURIComponent(before)}&n=${PAGE}`, key);
    fw && fw.classList.remove('tl-loading');
    if (!j) return;
    st.more[key] = !!j.more && posts.size > n0;                          // a page that brought nothing new ends the paging
    if (posts.size > n0) changed(true);
  }
  function search(q) {
    if (q === st.q) return; st.q = q; clearTimeout(st.qt);
    if (q.length < 2 || !st.loaded) return;
    st.qt = setTimeout(async () => { const n0 = posts.size, j = await fetchPage(`q=${encodeURIComponent(q)}&n=${PAGE}`, 'q'); if (j && posts.size > n0 && st.q === q) changed(); }, 260);
  }

  /* ---------- list: what the shell merges with the outputs ---------- */
  const hay = p => `${p.title || ''} ${p.text || ''} ${p.from || ''} ${Object.values(p.ref || {}).filter(v => typeof v !== 'object').join(' ')} ${(p.ref.tags || []).join(' ')}`.toLowerCase();
  function list(v, q) {
    v = v || g.view; if (v !== 'feed' && v !== 'saved') return [];
    const ft = g.ftype; if (ft === 'output') return [];
    q = String(q || '').trim().toLowerCase();
    if (TYPES.includes(ft)) ensureType(ft);
    search(q);
    let a = [...posts.values()].filter(p => (v !== 'saved' || p.pinned) && (ft === 'all' || p.type === ft) && (!q || hay(p).includes(q)));
    a.sort((x, y) => x.at < y.at ? -1 : x.at > y.at ? 1 : 0);
    if (v !== 'feed' || q || ft === 'worker') return a;
    // fold runs of 3+ quiet worker rows (same day, nothing else between them, not even an output)
    let outs = []; try { if (ft === 'all') outs = visible().map(i => i.at).sort(); } catch {}
    const between = (lo, hi) => outs.some(t => t > lo && t < hi);
    const out = []; let run = [];
    const flush = () => {
      if (run.length >= 3) {
        const f = { id: `a:fold:${run[0].id}:${run.length}`, type: 'worker', at: run[run.length - 1].at, fold: run, key: run[0].id, ref: {} };
        if (g.seen.has(f.id)) { for (const m of run) if (!g.seen.has(m.id)) { try { markSeen(m.id); } catch {} } }      // looking at the folded row counts for all of them
        out.push(f);
      } else out.push(...run);
      run = [];
    };
    for (const p of a) {
      if (foldable(p) && (!run.length || (dayKey(run[run.length - 1].at) === dayKey(p.at) && !between(run[run.length - 1].at, p.at)))) { run.push(p); continue; }
      flush(); if (foldable(p)) run.push(p); else out.push(p);
    }
    flush();
    return out;
  }
  function chips() {
    const saved = g.view === 'saved', n = {};
    if (saved) for (const p of posts.values()) { if (p.pinned) n[p.type] = (n[p.type] || 0) + 1; }
    else for (const t of TYPES) { let have = 0; for (const p of posts.values()) if (p.type === t) have++; n[t] = Math.max(+st.counts[t] || 0, have); }
    return TYPES.filter(t => !NOCHIP.has(t) && (n[t] || g.ftype === t)).map(t => ({ k: t, label: LABEL[t], n: n[t] || 0 }));
  }

  /* ---------- cards ---------- */
  const glyph = (name, cls = '') => `<span class="tg ${cls}">${ic(name)}</span>`;
  const head = (p, name, who, extra = '') => `<div class="phead">${glyph(name)}<span class="who"><b>${h(who)}</b>${extra ? ' · ' + extra : ''} · <span title="${h(full(p.at))}">${tm(p.at)}</span></span>${p.pinned && g.view !== 'saved' ? `<span class="pinmark">${ic('save')}Saved</span>` : ''}<span class="k">${KINDTAG[p.type]}</span></div>`;
  const btn = (tact, icon, label, cls = '') => `<button data-tact="${tact}" class="${cls}" title="${h(label)}">${ic(icon)}<span class="lbl"> ${h(label)}</span></button>`;
  const saveBtn = p => `<button data-tact="pin" class="${p.pinned ? 'saved' : ''}" title="Save for later">${ic('save')}<span class="lbl"> ${p.pinned ? 'Saved' : 'Save'}</span></button>`;
  const cls = (p, more = '') => `post tpost t-${p.type} ${more} ${isUnseen(p) ? 'unseen' : ''} ${p.pinned ? 'pinned' : ''} ${st.hl === p.id ? 'hl' : ''}`.replace(/\s+/g, ' ').trim();
  const art = (p, more, inner) => `<article class="${cls(p, more)}" data-id="${h(p.id)}" data-type="${p.type}">${inner}</article>`;

  function noteCard(p) {
    const r = p.ref, tags = (r.tags || []).slice(0, 6);
    const folder = String(r.path || '').split('/').slice(0, -1).join(' / ');
    return art(p, '', `${head(p, 'doc', r.animus ? 'Animus note' : (p.from || 'Vault note'), r.op === 'created' ? 'new' : 'edited')}
      <h3>${h(p.title || String(r.path || 'Note').split('/').pop().replace(/\.md$/i, ''))}</h3>
      ${p.text ? `<div class="pnote tclamp">${h(p.text)}</div>` : ''}
      ${tags.length || folder ? `<div class="tmeta">${tags.map(t => `<span class="ttag">#${h(String(t).replace(/^#/, ''))}</span>`).join('')}${folder ? `<span class="tpath" title="${h(r.path)}">${h(folder)}</span>` : ''}</div>` : ''}
      <div class="pact">${btn('note', 'doc', 'Open note', 'prim')}${saveBtn(p)}${btn('obsidian', 'open', 'Open in Obsidian')}</div>`);
  }
  function whoLine(w, from) {
    if (!w || !w.kind) return from ? `by ${h(from)}` : '';
    if (/claude|ai|agent|worker/i.test(w.kind)) return `by ${h(w.model ? String(w.model).replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()) : 'Claude')}`;
    return `by ${h(from && from !== 'Animus' ? from : 'you')}`;
  }
  function commitCard(p) {
    const r = p.ref, name = String(r.name || p.title || 'Version'), seq = r.seq ? 'v' + r.seq : (name.match(/^v\d+/) || [''])[0];
    const title = seq ? name.replace(/^v\d+\s*·\s*/, '') : name;
    const who = whoLine(r.who, p.from && p.from !== r.repo ? p.from : '');
    return art(p, '', `${head(p, 'branch', r.repo || p.from || 'Repo', r.branch ? h(r.branch) : '')}
      <h3>${seq ? `<span class="tver">${h(seq)}</span>` : ''}${h(title)}</h3>
      ${p.text && p.text !== title ? `<div class="pnote tclamp">${h(p.text)}</div>` : ''}
      <div class="tmeta"><span class="tstat"><b class="add">+${+r.ins || 0}</b><b class="del">−${+r.del || 0}</b></span>${r.filesCount != null ? `<span>${plural(+r.filesCount, 'file')}</span>` : ''}${who ? `<span>${who}</span>` : ''}${r.short ? `<span class="tmono">${h(r.short)}</span>` : ''}</div>
      <div class="pact">${btn('changes', 'diff', 'See changes', 'prim')}${saveBtn(p)}${btn('mknote', ic('note') ? 'note' : 'pen', 'Make a note about this')}${r.who && r.who.link ? btn('chat', 'chat', 'Go to the chat') : ''}</div>`);
  }
  function chatCard(p) {
    const r = p.ref, mins = r.firstAt && r.lastAt ? Math.round((new Date(r.lastAt) - new Date(r.firstAt)) / 60000) : 0;
    return art(p, '', `${head(p, 'chat', p.from || 'Anima')}
      <h3>${h(p.title || 'Talked with Anima')}</h3>
      ${p.text ? `<div class="pnote tquote tclamp">${h(p.text)}</div>` : ''}
      <div class="tmeta"><span>${plural(+r.n || 1, 'message')}</span>${mins > 0 ? `<span>${mins} min</span>` : ''}</div>
      <div class="pact">${btn('anima', 'chat', 'Open Anima', 'prim')}${saveBtn(p)}</div>`);
  }
  // slim rows: one line, the whole row is the button
  const srow = (tact, inner, title = '') => `<button class="srow" data-tact="${tact}"${title ? ` title="${h(title)}"` : ''}>${inner}</button>`;
  function workerInner(p) {
    const r = p.ref, k = r.kind || 'progress';
    return `<i class="wdot ${h(k)}"></i><b>${h(r.who || p.from || 'Worker')}</b><span class="ev">${h(WEV[k] || k)}</span><span class="tx">${h(p.text || r.task || p.title || '')}</span><span class="rt" title="${h(full(p.at))}">${r.project ? h(r.project) + ' · ' : ''}${tm(p.at)}</span>`;
  }
  function workerRow(p) {
    const k = p.ref.kind || 'progress';
    return art(p, `slim w-${h(k)}`, srow('studio', workerInner(p), LOUD(k) ? 'Open Studio' : ''));
  }
  function foldRow(p) {
    const run = p.fold, open = st.open.has(p.key), by = {}, proj = new Set(), unseen = run.some(isUnseen);
    for (const m of run) { const k = m.ref.kind || 'progress'; by[k] = (by[k] || 0) + 1; if (m.ref.project) proj.add(m.ref.project); }
    const sum = ['done', 'start', 'task', 'progress'].filter(k => by[k]).map(k => `${by[k]} ${WEV[k].toLowerCase()}`).join(' · ');
    const projs = [...proj]; const where = projs.length > 2 ? `${projs.length} projects` : projs.join(', ');
    const headRow = srow('fold', `${glyph('studio', 'sm')}<b>${run.length} worker events</b><span class="tx">${h(sum)}${where ? ` <span class="dimtx">in ${h(where)}</span>` : ''}</span><span class="rt">${tm(run[0].at)} to ${tm(p.at)}</span><span class="chev">${ic(open ? 'x' : 'right')}</span>`, open ? 'Fold' : 'Show all');
    const body = open ? `<div class="fbody">${run.map(m => `<div class="frow ${isUnseen(m) ? 'unseen' : ''}" data-mid="${h(m.id)}">${srow('studio', workerInner(m))}</div>`).join('')}</div>` : '';
    return `<article class="post tpost t-worker slim fold ${open ? 'open' : ''} ${unseen ? 'unseen' : ''}" data-id="${h(p.id)}" data-type="worker" data-fold="${h(p.key)}">${headRow}${body}</article>`;
  }
  function usageRow(p) {
    const r = p.ref, ms = r.kind === 'milestone';
    const bits = [r.tokens != null ? `${num(r.tokens)} tokens` : '', money(r.cost), r.sessions ? plural(+r.sessions, 'session') : ''].filter(Boolean).join(' · ');
    // day rows sit under their own day divider, so the short label reads best; the server's own titles are for search and the Saved shelf
    const title = ms ? (p.title && !/^Usage$/.test(p.title) ? p.title : `Passed ${num(r.threshold)} tokens`) : 'Usage';
    return art(p, `slim ${ms ? 'u-ms' : ''}`, srow('usage', `${glyph(ms ? 'spark' : 'chart', 'sm')}<b>${h(title)}</b><span class="tx">${h(ms && p.text ? p.text : bits)}</span><span class="rt" title="${h(full(p.at))}">${tm(p.at)}</span>`, 'Open Usage'));
  }
  function manyRow(p) {
    return art(p, 'slim', srow('notes', `${glyph('doc', 'sm')}<b>${h(p.title || `${num(p.ref.n)} notes changed`)}</b><span class="tx">${h(p.text || 'in your vault')}</span><span class="rt" title="${h(full(p.at))}">${tm(p.at)}</span>`, 'Open Notes'));
  }
  function html(p) {
    try {
      if (p.fold) return foldRow(p);
      switch (p.type) {
        case 'note': return p.ref.op === 'many' ? manyRow(p) : noteCard(p);
        case 'commit': return commitCard(p);
        case 'chat': return chatCard(p);
        case 'worker': return workerRow(p);
        case 'usage': return usageRow(p);
        case 'mind': return mindCard(p);
      }
    } catch (e) { console.error('feed card', e); }
    return '';
  }

  /* ---------- R3: mind events in the timeline and the Today band ---------- */
  // what the band and the mind cards know: today's answer, the agents needing you, and every item seen (id -> item, kept live over SSE)
  const M = { today: null, needs: [], card: false, items: new Map(), seg: '', fold: localStorage.getItem('today.fold') === '1', off: false, busy: new Set(), t: 0, failAt: 0 };
  const DAYK = () => new Date().toDateString();
  const answered = (() => { try { const o = JSON.parse(localStorage.getItem('today.answered') || '{}'); return o.day === DAYK() ? new Set(o.ids || []) : new Set(); } catch (e) { return new Set(); } })();
  const keepAnswered = () => { try { localStorage.setItem('today.answered', JSON.stringify({ day: DAYK(), ids: [...answered] })); } catch (e) { console.warn('feed: answered not kept', e); } };
  const MCHIP = { todo: 'To do', goal: 'Goal', recall: 'Remember', learn: 'Learned', brief: 'Today', habit: 'Habit' };
  const OPCHIP = { done: 'Done', pick: 'Remember this?', learn: 'Learned', snooze: 'Later', yes: 'Kept today' };
  const SRCNAME = { note: 'Note', commit: 'Version', chat: 'Chat', item: 'Feed', worker: 'Agent', repo: 'Repo', manual: 'You', post: 'Feed' };
  const SRCICON = { note: 'doc', commit: 'branch', chat: 'chat', item: 'feed', worker: 'studio', repo: 'branch', manual: 'pen', post: 'feed' };
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';
  const sfx = (n, el) => { try { play(n, el); } catch (e) { console.warn('feed: sound', n, e); } };
  const itemOf = id => M.items.get(id) || null;
  const isPriv = it => !!(it && it.private);
  const ttl = (it, fallback = '') => isPriv(it) ? '' : String((it && it.title) || fallback || '');
  const dueText = ms => {
    if (!ms) return '';
    const d = new Date(ms), now = Date.now(), t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    if (ms < now - 60000) return d.toDateString() === new Date().toDateString() ? `was due ${t}` : 'overdue';
    return d.toDateString() === new Date().toDateString() ? `due ${t}` : `due ${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`;
  };
  const agoDays = ms => { const d = Math.round((Date.now() - ms) / 864e5); return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? `${d} days ago` : d < 730 ? `${Math.round(d / 30)} months ago` : `${Math.round(d / 365)} years ago`; };
  const srcName = src => { const r = String((src && src.ref) || ''); const base = r.split(/[\\/#]/).filter(Boolean).slice(-1)[0] || ''; return base.replace(/\.md$/i, '') || SRCNAME[src && src.type] || 'You'; };
  const mbtn = (act, id, label, cls = '', icon = '') => `<button class="mb ${cls}" data-mact="${act}" data-mid="${h(id)}"${M.busy.has(id) ? ' disabled' : ''}>${icon}<span>${h(label)}</span></button>`;
  const dragOf = (kind, it) => h(JSON.stringify({ kind, id: it.id, title: ttl(it, kind === 'goal' ? 'Goal' : 'To-do') || 'Private item', icon: kind === 'goal' ? 'mind' : 'task', mind: true }));
  const privLine = '<span class="mpriv">Private item</span>';

  // the buttons an item has while it is open (the same in the band and in the timeline)
  function mindActs(it, pick) {
    if (!it || it.state !== 'active') return '';
    if (it.kind === 'todo') return mbtn('done', it.id, 'Done', 'prim', CHECK) + mbtn('later', it.id, 'Later') + mbtn('tomorrow', it.id, 'Tomorrow');
    if (it.kind === 'recall' && pick && !answered.has(it.id)) return mbtn('still', it.id, 'Still with me', 'prim') + mbtn('forgot', it.id, 'Had forgotten') + mbtn('never', it.id, "Don't show again");
    if (it.kind === 'goal') return mbtn('goal', it.id, 'Open in Mind', 'prim');
    if (it.kind === 'learn') return mbtn('review', it.id, 'Review', 'prim');
    return '';
  }
  const srcMini = it => { const s = it.src || {}; return `<div class="msrc">${glyph(SRCICON[s.type] || 'doc', 'sm')}<span><b>${h(srcName(s))}</b><small>${h(SRCNAME[s.type] || 'Saved')} · ${h(agoDays(s.at || it.created))}</small></span></div>`; };

  // a mind post in the timeline: a typed card with a chip; private items show no title
  function mindCard(p) {
    const r = p.ref || {};
    if (r.kind === 'brief') {
      return art(p, 'mcard', `<div class="phead">${glyph('mind')}<span class="who"><b>Mind</b> · <span title="${h(full(p.at))}">${tm(p.at)}</span></span><span class="mchip c-goal">Today</span></div><h3>${h(p.title || 'A clear day.')}</h3><div class="pact">${btn('mind', 'mind', 'Open Mind', 'prim')}</div>`);
    }
    const it = itemOf(r.itemId) || { id: r.itemId, kind: r.kind, state: r.state, private: !!r.private, title: p.title };
    const priv = !!(r.private || isPriv(it)), chip = OPCHIP[r.op] || MCHIP[r.kind] || 'Mind';
    let latest = true; for (const q of posts.values()) if (q.type === 'mind' && q.ref && q.ref.itemId === r.itemId && q.at > p.at) { latest = false; break; }
    const acts = latest ? mindActs(it, r.op === 'pick') : '';
    const done = it.state === 'done' || r.op === 'done';
    const meta = [latest && it.kind === 'todo' && it.state === 'active' ? dueText(it.due) : '', latest && it.state === 'snoozed' ? 'later' : '', done && r.op !== 'done' ? 'done since' : ''].filter(Boolean);
    return `<article class="${cls(p, 'mcard k-' + h(r.kind) + (done ? ' mdone' : ''))}" data-id="${h(p.id)}" data-type="mind" data-mitem="${h(r.itemId)}">
      <div class="phead">${glyph(r.kind === 'goal' ? 'mind' : r.kind === 'todo' ? 'task' : r.kind === 'learn' ? 'spark' : 'doc')}<span class="who"><b>Mind</b> · <span title="${h(full(p.at))}">${tm(p.at)}</span></span><span class="mchip c-${h(r.op === 'done' ? 'done' : r.kind)}">${h(chip)}</span></div>
      ${priv ? `<div class="mline">${privLine}</div>` : `<h3>${h(p.title || '')}</h3>`}
      ${!priv && p.text ? `<div class="pnote tclamp">${h(p.text)}</div>` : ''}
      ${r.op === 'pick' && !priv && it.src ? srcMini(it) : ''}
      ${meta.length ? `<div class="tmeta">${meta.map(x => `<span>${h(x)}</span>`).join('')}</div>` : ''}
      ${acts ? `<div class="pact mact">${acts}</div>` : ''}</article>`;
  }

  /* the band */
  const SEGS = [['needs', 'Needs you'], ['events', 'Coming up'], ['habits', 'Check-ins'], ['todo', 'To do'], ['goals', 'Goals'], ['recall', 'Remember that?']];
  function bandData() {
    const t = M.today || {}, recall = (t.recall || []).filter(i => !answered.has(i.id));
    const habits = (t.habits || []).filter(i => i.today === 'open' || i.today === 'no');
    const events = (t.events || []).filter(e => !e.allDay && e.start - Date.now() < 12 * 36e5);
    return { needs: M.needs || [], events, habits, todo: t.todo || [], goals: t.goals || [], recall, review: (t.review && (t.review.due + t.review.new)) || 0, minutes: (t.review && t.review.minutes) || 0 };
  }
  const th = (chip, c, meta) => `<div class="th"><span class="mchip c-${c}">${chip}</span>${meta ? `<small class="tm">${h(meta)}</small>` : ''}</div>`;
  function bandCard(seg, it) {
    if (seg === 'needs') return `<div class="tcard k-needs" data-drag="${h(JSON.stringify({ kind: 'agent', id: it.id, title: it.title || 'Agent', icon: 'studio' }))}">
      ${th('Needs you', 'needs', [it.project, it.ago].filter(Boolean).join(' · '))}<b class="tt">${h(it.title || 'An agent')}</b>${it.what ? `<small class="tm" title="${h(it.what)}">${h(it.what)}</small>` : ''}
      <div class="tacts">${M.card ? mbtn('answer', it.id, 'Answer', 'prim') : ''}${it.source === 'chat' ? '' : mbtn('agent', it.id, 'Open', M.card ? '' : 'prim')}</div></div>`;
    if (seg === 'events') {
      const at = new Date(it.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return `<div class="tcard k-event">${th('Coming up', 'event', it.now ? 'now' : at)}
      <b class="tt">${h(it.private ? 'An appointment' : it.title)}</b>${it.location && !it.private ? `<small class="tm">${h(it.location)}</small>` : ''}
      <div class="tacts">${it.state === 'told' || it.state === 'snoozed' ? mbtn('eok', it.key, 'OK', 'prim') + mbtn('esnooze', it.key, 'Snooze') : ''}${it.link ? `<a class="mb" href="${h(it.link)}" target="_blank" rel="noopener"><span>Open</span></a>` : ''}</div></div>`;
    }
    if (seg === 'habits') return `<div class="tcard k-habit" data-mid="${h(it.id)}">${th('Check-in', 'habit', it.today === 'no' ? 'not yet today' : 'now')}
      <b class="tt">${isPriv(it) ? 'A habit of yours' : h((it.habit && it.habit.ask) || it.title)}</b>
      <div class="tacts">${mbtn('hyes', it.id, 'Yes', 'prim', CHECK)}${mbtn('hno', it.id, 'Not yet')}${it.today === 'no' ? mbtn('htalk', it.id, 'Talk it through') : ''}</div></div>`;
    if (seg === 'goals') {
      const pr = it.progress || { done: 0, open: 0 }, tot = pr.done + pr.open, pc = tot ? Math.round(pr.done / tot * 100) : 0;
      return `<div class="tcard k-goal" data-mid="${h(it.id)}" data-drag="${dragOf('goal', it)}">${th('Goal', 'goal', tot ? `${pr.done} of ${tot} done` : 'no to-dos yet')}
        ${isPriv(it) ? privLine : `<b class="tt">${h(it.title)}</b>`}
        <div class="mbar" role="img" aria-label="${pr.done} of ${tot} done"><i style="width:${pc}%"></i></div>
        <div class="tacts">${mbtn('goal', it.id, 'Open', 'prim')}${it.stale ? '<small class="tm">quiet for a while</small>' : ''}</div></div>`;
    }
    const kind = seg === 'todo' ? 'task' : 'recall', g2 = it.goal && itemOf(it.goal);
    return `<div class="tcard k-${seg}" data-mid="${h(it.id)}" data-drag="${dragOf(kind, it)}">${seg === 'todo' ? th('To do', 'todo', dueText(it.due) || (g2 && !isPriv(g2) ? g2.title : 'today')) : th('Remember this?', 'recall', '')}
      ${isPriv(it) ? privLine : `<b class="tt">${h(it.title)}</b>`}
      ${seg === 'recall' && !isPriv(it) ? srcMini(it) : ''}
      <div class="tacts">${mindActs(it, true)}</div></div>`;
  }
  function bandHTML() {
    const d = bandData(), n = { needs: d.needs.length, events: d.events.length, habits: d.habits.length, todo: d.todo.length, goals: d.goals.length, recall: d.recall.length };
    if (!M.seg || (!n[M.seg] && SEGS.some(([k]) => n[k]))) M.seg = (SEGS.find(([k]) => n[k]) || SEGS[1])[0];
    const list = d[M.seg] || [], none = !SEGS.some(([k]) => n[k]);
    const tabs = SEGS.map(([k, l]) => `<button class="tseg ${k === M.seg && !none ? 'on' : ''} ${n[k] ? '' : 'zero'} s-${k}" data-mact="seg" data-seg="${k}" aria-pressed="${k === M.seg}"><span>${l}</span><b>${n[k]}</b></button>`).join('');
    const review = d.review ? `<button class="trev" data-mact="review" title="Start a review in Mind">${glyph('spark', 'sm')}<b>${d.review} to review</b><small>${d.minutes ? `about ${d.minutes} min` : ''}</small>${ic('right')}</button>` : '';
    const body = none ? `<div class="tnone">Nothing waiting. A clear day.</div>`
      : !list.length ? `<div class="tnone">Nothing here right now.</div>` : `<div class="trow">${list.map(it => bandCard(M.seg, it)).join('')}</div>`;
    return `<div class="tstrip"><span class="tcap">Today</span><div class="tsegs">${tabs}</div>${review}<button class="tfold" data-mact="fold" title="${M.fold ? 'Show' : 'Fold'}" aria-expanded="${!M.fold}">${ic(M.fold ? 'right' : 'x')}</button></div>${M.fold ? '' : body}`;
  }
  const bandEl = () => {
    let el = document.getElementById('today'); if (el) return el;
    const fw = document.getElementById('feedwrap'), feed = document.getElementById('feed'); if (!fw || !feed) return null;
    el = document.createElement('div'); el.id = 'today'; el.className = 'today'; el.setAttribute('aria-label', 'Today');
    fw.insertBefore(el, feed); fw.classList.add('has-today');
    return el;
  };
  // the scroll holds: whatever card is at the top of the view stays exactly where it is while fn() changes heights above or below it
  // (stuck to the newest post, it stays stuck)
  function hold(fn) {
    const fw = document.getElementById('feedwrap'); if (!fw) return fn();
    const stuck = typeof stick !== 'undefined' && stick, top = fw.getBoundingClientRect().top + (document.getElementById('today') || { offsetHeight: 0 }).offsetHeight;
    let anchor = null, y0 = 0;
    if (!stuck) for (const el of document.querySelectorAll('#feed > .post, #feed > .day')) { const r = el.getBoundingClientRect(); if (r.bottom > top + 4) { anchor = el; y0 = r.top; break; } }
    fn();
    if (stuck) { try { toY(fw.scrollHeight); } catch (e) { fw.scrollTop = fw.scrollHeight; } return; }
    if (anchor && anchor.isConnected) { const d = anchor.getBoundingClientRect().top - y0; if (Math.abs(d) >= 1) { try { prog = Date.now(); } catch (e) { console.warn('feed: prog', e); } fw.scrollTop += d; } }
  }
  function renderBand() {
    if (M.off || !M.today) return;
    const el = bandEl(); if (!el) return;
    const html = bandHTML(); if (el._html === html) return;
    hold(() => {
      const rowX = el.querySelector('.trow') ? el.querySelector('.trow').scrollLeft : 0;
      el._html = html; el.innerHTML = html;
      const row = el.querySelector('.trow'); if (row && rowX) row.scrollLeft = rowX;
    });
  }
  const remember = it => { if (it && it.id) M.items.set(it.id, it); };
  async function fetchToday() {
    if (M.off || Date.now() - M.failAt < 30000) return;
    try {
      const [t, b] = await Promise.all([
        fetch('/api/mind/today', { cache: 'no-store' }).then(r => r.status === 404 ? null : r.json()),
        fetch('/api/needs', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(e => { console.warn('feed: needs', e); return null; }),
      ]);
      if (!t) { M.off = true; return; }                                  // no Mind on this server: no band
      if (!t.ok) throw new Error('mind today');
      M.today = t; M.needs = (b && b.ok && b.needs) || []; M.card = !!(b && b.card);
      for (const i of t.todo || []) remember(i);
      for (const i of t.recall || []) remember(i);
      for (const g2 of t.goals || []) { remember(g2); for (const i of g2.todos || []) remember(i); }
      renderBand();
    } catch (e) { M.failAt = Date.now(); console.warn('feed: today', e); }
  }
  const soon = () => { clearTimeout(M.t); M.t = setTimeout(fetchToday, 120); };

  // swap the timeline cards of one item in place (the scroll holds)
  function swapItem(id) {
    const els = document.querySelectorAll(`#feed .tpost[data-mitem="${CSS.escape(id)}"]`); if (!els.length) return;
    hold(() => els.forEach(el => { const p = posts.get(el.dataset.id); if (p) swap(el, p); }));
  }
  function onMind(m) {
    const it = m.item || {};
    if (m.op === 'forget') { M.items.delete(it.id); answered.delete(it.id); soon(); return; }
    remember(it); M.busy.delete(it.id);
    if (m.op === 'grade' && it.kind === 'recall') { answered.add(it.id); keepAnswered(); }
    if (onFeed()) swapItem(it.id);
    soon();
  }

  // a press: the card fades out of the band at once, the server's answer (and its SSE) settles the rest
  const ACTS = { done: ['act', { do: 'done' }, 'done'], later: ['act', { do: 'snooze', until: 'later' }, 'tap'], tomorrow: ['act', { do: 'snooze', until: 'tomorrow' }, 'tap'],
    still: ['grade', { grade: 'good' }, 'remember'], forgot: ['grade', { grade: 'again' }, 'forgot'], never: ['act', { do: 'drop' }, 'tap'] };
  async function press(act, id, b) {
    const a = ACTS[act]; if (!a || M.busy.has(id)) return;
    const it = itemOf(id), goal = it && it.goal && itemOf(it.goal);
    M.busy.add(id); b.closest('.mact,.tacts')?.querySelectorAll('button').forEach(x => { x.disabled = true; });
    sfx(a[2], b);
    const card = b.closest('.tcard'); if (card) card.classList.add('going');
    try {
      const r = await post('/api/mind/' + a[0], { id, ...a[1] });
      if (!r || !r.ok) throw new Error((r && r.error) || 'mind ' + a[0]);
      if (a[0] === 'grade') { answered.add(id); keepAnswered(); }
      if (r.item) remember(r.item);
      if (act === 'done' && goal && goal.progress && goal.progress.open <= 1) sfx('goal', b);       // that was the goal's last open to-do
      if (act === 'forgot' && r.offer === 'learn') say('Want to learn it for good?', { action: 'Learn this', fn: () => post('/api/mind/act', { id, do: 'learn' }).then(x => { if (!x || !x.ok) throw new Error('learn'); say('Added to your reviews'); }).catch(e => { console.warn(e); say('Could not add that just now'); }) });
      M.busy.delete(id); swapItem(id); fetchToday();
    } catch (e) {
      console.warn('feed: mind press', e); M.busy.delete(id); if (card) card.classList.remove('going');
      b.closest('.mact,.tacts')?.querySelectorAll('button').forEach(x => { x.disabled = false; });
      say('Could not do that just now');
    }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-mact]'); if (!b || !(b.closest('#today') || b.closest('#feed'))) return;
    const act = b.dataset.mact, id = b.dataset.mid || '';
    if (act === 'seg') { if (M.seg !== b.dataset.seg || M.fold) { M.seg = b.dataset.seg; M.fold = false; localStorage.setItem('today.fold', '0'); sfx('chip', b); renderBand(); } return; }
    if (act === 'fold') { M.fold = !M.fold; localStorage.setItem('today.fold', M.fold ? '1' : '0'); sfx('tap', b); return renderBand(); }
    if (act === 'review') { sfx('tap', b); return go('mind', { review: true }); }
    if (act === 'goal') { sfx('tap', b); return go('mind', { goal: id }); }
    if (act === 'answer') {                                              // the question card comes up with that chat's question, to answer right there
      sfx('tap', b); b.disabled = true; setTimeout(() => { b.disabled = false; }, 4000);
      post('/api/needs/bring', { id }).then(r => { if (!r || !r.ok) throw new Error((r && r.error) || 'needs'); say('Opening the question'); }).catch(e => { console.warn('feed: answer', e); say('Could not open it just now'); });
      return;
    }
    if (act === 'agent') { sfx('tap', b); return go('agents', { id }); }
    if (act === 'hyes' || act === 'hno') { if (A.mind && A.mind.answer) A.mind.answer(id, act === 'hyes' ? 'yes' : 'no', b).then(() => fetchToday()); return; }
    if (act === 'eok' || act === 'esnooze') { if (A.mind && A.mind.event) A.mind.event(id, act === 'eok' ? 'ok' : 'snooze', b).then(() => fetchToday()); return; }
    if (act === 'htalk') { if (A.mind && A.mind.talk) A.mind.talk(id); return; }
    press(act, id, b);
  });

  // drops: the band (and its To do tab), the day dividers -> a to-do; the Goals tab -> a goal; the Remember tab -> "Remember that?"
  const SRC = p => {
    if (p.kind === 'commit') return { type: 'commit', ref: `${p.repo || ''}@${p.hash || ''}` };
    if (p.kind === 'note') return { type: 'note', ref: p.path || p.id || '' };
    if (p.kind === 'agent') return { type: 'worker', ref: p.id || '' };
    if (p.kind === 'post') { const q = posts.get(p.id); return q && q.type === 'note' && q.ref.path ? { type: 'note', ref: q.ref.path, at: q.at } : { type: 'post', ref: p.id || '' }; }
    return { type: 'item', ref: p.id || '' };
  };
  const dropOk = p => !!p && !p.mind && ['item', 'post', 'commit', 'note', 'agent'].includes(p.kind);
  async function dropAdd(kind, p, seg) {
    try {
      const r = await post('/api/mind/add', { kind, title: String(p.title || 'Something to come back to').slice(0, 300), src: SRC(p), channel: 'drop' });
      if (!r || !r.ok) throw new Error((r && r.error) || 'add');
      remember(r.item); M.seg = seg; M.fold = false; localStorage.setItem('today.fold', '0');
      say(kind === 'goal' ? 'Added as a goal' : kind === 'recall' ? 'Anima will bring this back' : 'Added to To do');
      fetchToday();
    } catch (e) { console.warn('feed: drop', e); say('Could not add that just now'); }
  }
  if (A.drop && typeof A.drop.target === 'function') {
    A.drop.target('#today', { accepts: dropOk, label: 'Make a to-do', onDrop: p => dropAdd('todo', p, 'todo') });
    A.drop.target('#today .tseg.s-todo', { accepts: dropOk, label: 'Make a to-do', onDrop: p => dropAdd('todo', p, 'todo') });
    A.drop.target('#today .tseg.s-goals', { accepts: dropOk, label: 'Make it a goal', onDrop: p => dropAdd('goal', p, 'goals') });
    A.drop.target('#today .tseg.s-recall', { accepts: dropOk, label: 'Remember this', onDrop: p => dropAdd('recall', p, 'recall') });
    A.drop.target('#feed .day', { accepts: dropOk, label: 'Make a to-do', onDrop: p => dropAdd('todo', p, 'todo') });
  }

  /* ---------- live: SSE upserts without redrawing the outputs around them ---------- */
  const find = id => document.querySelector(`#feed .tpost[data-id="${CSS.escape(id)}"]`);
  const passes = p => g.view === 'feed' ? (g.ftype === 'all' || g.ftype === p.type) && !st.q : g.view === 'saved' ? !!p.pinned && (g.ftype === 'all' || g.ftype === p.type) && !st.q : false;
  const watch = el => { try { if (el && el.classList.contains('unseen') && typeof seenObs !== 'undefined' && seenObs) seenObs.observe(el); } catch {} };
  function swap(el, p) { const t = document.createElement('template'); t.innerHTML = html(p).trim(); const n = t.content.firstElementChild; if (!n) return null; el.replaceWith(n); watch(n); return n; }
  function upsert(p) {
    const old = put(p); if (!posts.has(p.id)) return;
    if (!old && st.loaded) st.counts[p.type] = (+st.counts[p.type] || 0) + 1;
    saveCache();
    if (!onFeed()) { if (!old) chipsOnly(); return; }
    const feed = document.getElementById('feed'), el = find(p.id);
    if (old && el && !el.dataset.fold && passes(p) && old.at === p.at) { swap(el, p); if (old.pinned !== p.pinned) chipsOnly(); return; }
    if (old) return changed();
    // new: the usual case is "newer than everything on screen", which only needs an append (pictures and videos above stay as they are)
    let newest = ''; for (const q of posts.values()) if (q.id !== p.id && q.at > newest) newest = q.at;
    try { if (items[0] && items[0].at > newest) newest = items[0].at; } catch {}
    const last = feed && feed.querySelector('.post:last-of-type');
    const lastWorker = last && last.dataset.type === 'worker' && last.classList.contains('slim') && !/w-(needs-you|failed)/.test(last.className);
    if (!feed || !passes(p) || g.view !== 'feed' || p.at < newest || !last || feed.querySelector('.empty') || (foldable(p) && lastWorker)) return changed();
    let label = ''; try { label = dayLabel(p.at); } catch {}
    const days = feed.querySelectorAll('.day span'), lastDay = days.length ? days[days.length - 1].textContent : '';
    const fw = document.getElementById('feedwrap'), near = fw.scrollHeight - fw.scrollTop - fw.clientHeight < 160;
    feed.insertAdjacentHTML('beforeend', (label && label !== lastDay ? `<div class="day"><span>${h(label)}</span></div>` : '') + html(p));
    const n = find(p.id); watch(n);
    try { arriveFx(n, false); } catch {}
    chipsOnly();
    if (near) fw.scrollTo({ top: fw.scrollHeight, behavior: 'smooth' });
    else if (LOUD(p.ref.kind)) say(`${p.ref.who || 'A worker'}: ${WEV[p.ref.kind].toLowerCase()}`, { action: 'Show', fn: () => fw.scrollTo({ top: fw.scrollHeight, behavior: 'smooth' }) });
  }
  function remove(id) { const p = posts.get(id); if (!p) return; posts.delete(id); if (st.counts[p.type] > 0) st.counts[p.type]--; saveCache(); changed(); }

  /* ---------- actions ---------- */
  async function pin(p, b) {
    const on = !p.pinned; p.pinned = on; tap(b);
    const el = find(p.id);
    if (g.view === 'saved' && !on) changed(true); else if (el) { const n = swap(el, p); const s = n && n.querySelector('[data-tact="pin"]'); if (on && s) { try { pop(s); sparkle(s.querySelector('svg')); } catch {} } }
    chipsOnly(); try { renderPinbar(); } catch {}
    try { const r = await post('/api/timeline/post', { id: p.id, pinned: on }); if (!r || !r.ok) throw 0; }
    catch { p.pinned = !on; const e2 = find(p.id); if (e2) swap(e2, p); else changed(); chipsOnly(); say('Could not save that just now'); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-tact]'); if (!b) return;
    const card = b.closest('.tpost'); if (!card) return;
    const t = b.dataset.tact, row = b.closest('.frow');
    if (t === 'fold') { const k = card.dataset.fold; st.open.has(k) ? st.open.delete(k) : st.open.add(k); tap(b); return changed(true); }
    const p = posts.get(row ? row.dataset.mid : card.dataset.id); if (!p) return;
    const r = p.ref || {};
    if (t === 'pin') return pin(p, b);
    tap(b);
    if (t === 'note') return go('notes', { path: r.path });
    if (t === 'notes') return go('notes', {});
    if (t === 'obsidian') return post('/api/notes/open', { path: r.path, how: 'obsidian' }).then(x => { if (!x || !x.ok) throw 0; }).catch(() => say('Could not open Obsidian'));
    if (t === 'changes') return go('changes', { id: `c:${r.repo}:${r.hash}`, repo: r.repo, hash: r.hash });
    if (t === 'mknote') { const d = { kind: 'commit', repo: r.repo, hash: r.hash, title: r.name || p.title || '' }; if (typeof noteFrom === 'function') return noteFrom(d); return A.emit && A.emit('note-from', d); }
    if (t === 'chat') { try { openUrl(r.who && r.who.link); } catch {} return; }
    if (t === 'usage') return go('usage', { day: r.day });
    if (t === 'studio') return go('studio', { project: r.project });
    if (t === 'anima') return go('anima', { at: r.firstAt });
    if (t === 'mind') return go('mind', {});
  });

  /* ---------- wiring ---------- */
  try { for (const p of JSON.parse(localStorage.getItem(CACHE) || '[]')) put(p); } catch {}       // paint from the last visit, then the server answers
  A.feedExt = { list, html, chips };
  A.feedPosts = () => [...posts.values()];                              // for other parts (Notes "Linked" cards) and tests
  const show = () => { if (onFeed()) { ensure(); if (M.today) renderBand(); fetchToday(); } };
  setInterval(() => { if (onFeed() && !document.hidden) soon(); }, 60000);   // a cloud chat that starts to need you sends no event here
  if (A.on) {
    A.on('stage', show); A.on('view', show);
    A.on('sse', m => {
      if (!m) return;
      if (m.type === 'activity' && m.post) upsert(m.post);
      else if (m.type === 'activity-remove' && m.id) remove(m.id);
      else if (m.type === 'mind') onMind(m);
      else if (m.type === 'calendar') fetchToday();
      else if (m.type === 'agents' && onFeed()) soon();
    });
    // Animus.go('feed', {id}) from another view: bring that activity post into view
    A.on('go', d => {
      const id = d && d.view === 'feed' && d.arg && d.arg.id; if (!id || !posts.has(id)) return;
      st.hl = id; changed(true);
      setTimeout(() => { const el = find(id); if (el) { el.scrollIntoView({ block: 'center' }); setTimeout(() => { el.classList.remove('hl'); }, 2200); } st.hl = null; }, 260);
    });
  }
  const fw = document.getElementById('feedwrap');
  if (fw) fw.addEventListener('scroll', () => { if (fw.scrollTop < 700) older(); }, { passive: true });
  if (posts.size && onFeed()) changed(true);
  show();
})();
