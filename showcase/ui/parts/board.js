// owner: "Make Animus more user friendly" (Dec 19). The Board: a gridded workspace to work with several things at once.
//
// Pin anything onto it and each thing opens as a window. The windows tile themselves over the grid and get smaller as
// more are added (1 fills it, 2 side by side, 4 in a square, 6 in three columns ...). "Make big" puts one window large on
// the left with the others stacked beside it; press it again for the even grid. Drag a window by its bar onto another
// to swap their places. Close with x. The board is kept in localStorage ('board.v1') and comes back as you left it.
//
// What can be pinned (drag it onto the Board in the sidebar, or onto the board itself):
//   item (an output: picture, video, page, text, PDF ...)  post (a feed post)  commit (a version)  note (Obsidian)
//   agent (a Claude chat or worker, live)  todo / goal (Mind)  chat
// and from the board's own Add menu: a sticky note, a web page, the Anima chat, the Studio projects board.
// Animus.board = { add(win), remove(id), clear(), list() }  win = {kind, ref?, title?, text?, url?}
(() => {
  const A = window.Animus; if (!A || typeof A.view !== 'function' || !A.ui) return;
  const { esc, toast, play, getJSON } = A.ui, I = A.ui.icons || {};
  const icon = k => { try { return A.ui.icon(k) || ''; } catch (e) { return ''; } };
  const KEY = 'board.v1', GAP = 12;
  const root = () => document.getElementById('board');
  const S = { shown: false, wins: [], big: null, live: new Map(), timer: 0, built: false };

  const SVG = {
    big: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
    small: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>',
    web: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    sticky: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 4h16v10l-6 6H4z"/><path d="M14 20v-6h6"/></svg>',
  };
  const KIND = {
    item: { ic: 'grid', label: 'Output' }, post: { ic: 'feed', label: 'Post' }, commit: { ic: 'branch', label: 'Version' },
    note: { ic: 'note', label: 'Note' }, agent: { ic: 'studio', label: 'Claude' }, todo: { ic: 'task', label: 'To-do' }, task: { ic: 'task', label: 'To-do' },
    goal: { ic: 'mind', label: 'Goal' }, chat: { ic: 'chat', label: 'Chat' }, sticky: { svg: SVG.sticky, label: 'Sticky note' },
    web: { svg: SVG.web, label: 'Web page' }, anima: { ic: 'chat', label: 'Anima' }, projects: { ic: 'studio', label: 'Studio' },
  };
  const ACCEPTS = ['item', 'post', 'commit', 'note', 'agent', 'todo', 'task', 'goal', 'chat'];

  /* ---------- keeping it ---------- */
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && Array.isArray(o.wins)) { S.wins = o.wins.filter(w => w && w.id && KIND[w.kind]).slice(0, 24); S.big = S.wins.some(w => w.id === o.big) ? o.big : null; } }
  catch (e) { console.warn('[board] could not read the saved board', e); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ wins: S.wins, big: S.big })); } catch (e) { console.warn('[board] not kept', e); } };
  const uid = () => 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const keyOf = w => `${w.kind}:${w.ref || w.url || ''}`;

  function add(p, quiet) {
    if (!p || !KIND[p.kind]) return null;
    const w = { id: uid(), kind: p.kind, ref: String(p.ref || p.id || p.path || (p.repo && p.hash ? `${p.repo}@${p.hash}` : '') || ''),
      title: String(p.title || KIND[p.kind].label).slice(0, 160) };
    if (p.kind === 'commit') { w.repo = p.repo; w.hash = p.hash; }
    if (p.kind === 'note') w.ref = String(p.path || p.ref || '');
    if (p.kind === 'web') w.url = String(p.url || '');
    if (p.kind === 'sticky') w.text = String(p.text || '');
    if (p.kind === 'agent' && p.text) w.text = String(p.text).slice(0, 300);
    if (w.ref && w.kind !== 'sticky') { const same = S.wins.find(x => keyOf(x) === keyOf(w)); if (same) { if (!quiet) toast('Already on your Board'); flash(same.id); return same; } }
    if (S.wins.length >= 24) { toast('The Board holds 24 things. Close one first.'); return null; }
    S.wins.push(w); save();
    if (!quiet) { play('place'); if (!S.shown) toast(`Pinned to your Board: ${w.title}`, { action: 'Show', fn: () => A.go('board') }); }
    draw(); setBadge();
    return w;
  }
  function remove(id) {
    const i = S.wins.findIndex(w => w.id === id); if (i < 0) return;
    S.wins.splice(i, 1); if (S.big === id) S.big = null; S.live.delete(id); save(); play('close'); draw(); setBadge();
  }
  function clear() { S.wins = []; S.big = null; S.live.clear(); save(); draw(); setBadge(); }
  const setBadge = () => { try { A.refresh(); } catch (e) { console.warn('[board] refresh', e); } };

  /* ---------- the tiling: where each window goes, in px of the board area ---------- */
  function layout(n, W, H) {
    if (!n) return [];
    const box = (x, y, w, h) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
    const bigI = S.big ? S.wins.findIndex(w => w.id === S.big) : -1;
    if (bigI >= 0 && n > 1) {                                            // one big on the left, the rest stacked beside it
      const bw = (W - GAP) * (n > 4 ? 0.64 : 0.6), sw = W - GAP - bw, rest = n - 1;
      const cols = rest > 4 ? 2 : 1, rows = Math.ceil(rest / cols), ch = (H - GAP * (rows - 1)) / rows;
      const out = []; let k = 0;
      for (let i = 0; i < n; i++) {
        if (i === bigI) { out.push(box(0, 0, bw, H)); continue; }
        const r = Math.floor(k / cols), c = k % cols, inRow = Math.min(cols, rest - r * cols), cw = (sw - GAP * (inRow - 1)) / inRow; k++;
        out.push(box(bw + GAP + c * (cw + GAP), r * (ch + GAP), cw, ch));
      }
      return out;
    }
    // an even grid: as square as the board's shape allows; the last row spreads its windows across the full width
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * (W / Math.max(H, 1)) / 1.25)) || 1));
    const rows = Math.ceil(n / cols), h = (H - GAP * (rows - 1)) / rows, out = [];
    for (let r = 0; r < rows; r++) {
      const inRow = Math.min(cols, n - r * cols), w = (W - GAP * (inRow - 1)) / inRow;
      for (let c = 0; c < inRow; c++) out.push(box(c * (w + GAP), r * (h + GAP), w, h));
    }
    return out;
  }

  /* ---------- drawing ---------- */
  function build() {
    const el = root(); if (!el || S.built) return;
    S.built = true;
    el.innerHTML = `<div class="bstage" id="bstage"><div class="bempty" id="bempty">
        <div class="bmark">${icon('pin')}</div><b>Your Board</b>
        <p>Pin things here to work on them side by side. Drag anything onto it: an output, a note, a version, a Claude chat, a to-do. Each one opens as a window, and the windows share the space, getting smaller as you add more.</p>
        <div class="brow"><button class="btn primary" data-bact="sticky">${SVG.sticky} Sticky note</button><button class="btn" data-bact="anima">${icon('chat')} Anima chat</button><button class="btn" data-bact="web">${SVG.web} Web page</button></div>
      </div><div class="bwins" id="bwins"></div></div>`;
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    el.addEventListener('keydown', e => { if (e.target.matches('.burl input')) { e.stopPropagation(); if (e.key === 'Enter') addWeb(e.target.value); if (e.key === 'Escape') e.target.closest('.burl').remove(); } else if (e.target.matches('textarea')) e.stopPropagation(); });
    el.addEventListener('pointerdown', onGrab);
    new ResizeObserver(() => { if (S.shown) place(); }).observe(el);
    A.drop.target(el, { label: 'Pin to your Board', accepts: p => !!p && ACCEPTS.includes(p.kind), onDrop: p => add(p) });
  }

  function draw() {
    if (!S.shown) return;
    build();
    const wrap = document.getElementById('bwins'), emp = document.getElementById('bempty'); if (!wrap) return;
    emp.classList.toggle('hidden', S.wins.length > 0);
    const have = new Map([...wrap.children].map(c => [c.dataset.wid, c]));
    for (const w of S.wins) {
      let c = have.get(w.id);
      if (!c) { c = document.createElement('section'); c.className = 'bwin entering'; c.dataset.wid = w.id; c.innerHTML = frame(w); wrap.appendChild(c); fill(w, c); requestAnimationFrame(() => requestAnimationFrame(() => c.classList.remove('entering'))); }
      have.delete(w.id);
      c.classList.toggle('big', S.big === w.id);
      const b = c.querySelector('[data-bact="big"]'); if (b) { b.innerHTML = S.big === w.id ? SVG.small : SVG.big; b.title = S.big === w.id ? 'Back to the even grid' : 'Make this one big'; }
    }
    for (const c of have.values()) c.remove();
    place();
  }
  function place() {
    const wrap = document.getElementById('bwins'); if (!wrap) return;
    const r = wrap.getBoundingClientRect(), boxes = layout(S.wins.length, r.width, r.height);
    S.wins.forEach((w, i) => { const c = wrap.querySelector(`[data-wid="${w.id}"]`), b = boxes[i]; if (!c || !b) return;
      c.style.transform = `translate(${b.x}px,${b.y}px)`; c.style.width = b.w + 'px'; c.style.height = b.h + 'px'; c.classList.toggle('tiny', b.w < 300 || b.h < 200); });
  }
  const frame = w => {
    const k = KIND[w.kind] || KIND.sticky;
    return `<header class="bbar" title="Drag onto another window to swap places"><span class="bic">${k.svg || icon(k.ic)}</span>
      <span class="btt"><b>${esc(w.title)}</b><small>${esc(k.label)}</small></span>
      ${goOf(w) ? `<button class="icon-btn" data-bact="open" title="Open it in its place">${icon('open')}</button>` : ''}
      <button class="icon-btn" data-bact="big" title="Make this one big">${SVG.big}</button>
      <button class="icon-btn" data-bact="close" title="Take it off the Board">${icon('x')}</button></header>
      <div class="bbody"></div>`;
  };
  // where "open" goes for a window
  function goOf(w) {
    switch (w.kind) {
      case 'item': return () => A.go('gallery', { id: w.ref });
      case 'post': return () => A.go('feed', { id: w.ref });
      case 'commit': return () => A.go('changes', { repo: w.repo, hash: w.hash });
      case 'note': return () => A.go('notes', { path: w.ref });
      case 'agent': return () => A.go('agents', { id: w.ref });
      case 'todo': case 'task': case 'goal': return () => A.go('mind', { id: w.ref });
      case 'web': return w.url ? () => { try { if (typeof openUrl === 'function') openUrl(w.url); else window.open(w.url, '_blank', 'noopener'); } catch (e) { console.warn('[board] open', e); } } : null;
      case 'anima': return () => A.go('anima');
      case 'projects': return () => A.go('studio');
      default: return null;
    }
  }

  /* ---------- what is inside each window ---------- */
  const msg = (t, sub) => `<div class="bmsg"><b>${esc(t)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
  const shellItems = () => { try { return typeof items !== 'undefined' && Array.isArray(items) ? items : []; } catch (e) { return []; } };
  async function fill(w, c) {
    const body = c.querySelector('.bbody'); if (!body) return;
    try {
      if (w.kind === 'sticky') { body.innerHTML = `<textarea class="bsticky" placeholder="Write anything…" spellcheck="true">${esc(w.text || '')}</textarea>`; return; }
      if (w.kind === 'item') {
        const it = shellItems().find(x => x.id === w.ref);
        if (!it) { body.innerHTML = msg('This output is gone', 'It was removed from the Gallery.'); return; }
        body.innerHTML = `<div class="bmedia k-${esc(it.kind)}">${typeof postMedia === 'function' ? postMedia(it) : ''}</div>${it.note ? `<p class="bnote">${esc(it.note)}</p>` : ''}`;
        return;
      }
      if (w.kind === 'note') {
        body.innerHTML = msg('Opening the note…');
        const j = await getJSON('/api/notes/note?path=' + encodeURIComponent(w.ref));
        const n = (j && (j.note || j)) || {}, md = typeof A.md === 'function' ? A.md : null, text = n.body || n.text || '';
        body.innerHTML = `<article class="bmd">${md ? md(text, { fileUrl: p => '/api/notes/file?path=' + encodeURIComponent(p) }) : `<pre>${esc(text)}</pre>`}</article>`;
        return;
      }
      if (w.kind === 'commit') {
        body.innerHTML = `<div class="bfacts"><div class="bbig">${esc(w.title)}</div><div><span class="tag">${esc(w.repo || '')}</span> <code>${esc(String(w.hash || '').slice(0, 7))}</code></div>
          <button class="btn" data-bact="open">${icon('diff')} See what changed</button></div>`;
        return;
      }
      if (w.kind === 'agent') { liveAgent(w, body); return; }
      if (w.kind === 'web') {
        if (!/^https?:\/\//i.test(w.url || '')) { body.innerHTML = msg('Not a web address'); return; }
        body.innerHTML = `<iframe class="bframe" src="${esc(w.url)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer" loading="lazy"></iframe>`;
        return;
      }
      if (w.kind === 'anima' || w.kind === 'projects') {
        body.innerHTML = msg(w.kind === 'anima' ? 'Waking the Anima chat…' : 'Opening Studio…');
        const st = await getJSON('/api/anima/status'), s = st && st[w.kind === 'anima' ? 'hub' : 'studio'];
        if (s && s.up && s.url && s.frame !== false) body.innerHTML = `<iframe class="bframe" src="${esc(s.url)}${w.kind === 'projects' ? (s.url.includes('?') ? '&' : '?') + 'embed=1' : ''}" title="${esc(w.title)}"></iframe>`;
        else body.innerHTML = msg(w.kind === 'anima' ? 'Anima is resting' : 'Studio is not running', 'It shows up here as soon as it is running.');
        return;
      }
      body.innerHTML = `<div class="bfacts"><div class="bbig">${esc(w.title)}</div>${w.text ? `<p>${esc(w.text)}</p>` : ''}${goOf(w) ? `<button class="btn" data-bact="open">${icon('open')} Open it</button>` : ''}</div>`;
    } catch (e) { console.warn('[board] fill', w.kind, e); body.innerHTML = msg('Could not load this', 'It may have moved. Close it, or try Open.'); }
  }
  async function liveAgent(w, body) {
    S.live.set(w.id, body);
    let a = null; try { const j = await getJSON('/api/agents/agent?id=' + encodeURIComponent(w.ref)); a = j && j.agent; } catch (e) { console.warn('[board] agent', e); }
    if (!a) { body.innerHTML = msg(w.title, w.text || 'Not running right now.'); return; }
    const steps = (a.steps || []).filter(s => s && s.kind !== 'result' && String(s.text || s.tool || '').trim()).slice(-8).reverse();
    const state = { working: 'Working', 'needs-you': 'Needs you', idle: 'Resting', done: 'Done', failed: 'Failed', stopped: 'Stopped' }[a.state] || a.state || '';
    body.innerHTML = `<div class="bagent"><div class="bst s-${esc(a.state || '')}">${esc(state)}</div>
      <p class="bdoing">${esc(a.state === 'needs-you' ? (a.waitingFor || 'Waiting for you') : (a.doing || a.task || ''))}</p>
      <ol class="bsteps">${steps.map(s => `<li>${esc(s.text || s.title || s.tool || '')}</li>`).join('')}</ol></div>`;
  }
  function tick() {
    clearTimeout(S.timer); if (!S.shown) return;
    for (const w of S.wins) if (w.kind === 'agent') { const c = document.querySelector(`#bwins [data-wid="${w.id}"] .bbody`); if (c) liveAgent(w, c); }
    S.timer = setTimeout(tick, 10000);
  }

  /* ---------- clicks, typing, swapping ---------- */
  function onClick(e) {
    const b = e.target.closest('[data-bact]'); if (!b) return;
    const c = b.closest('.bwin'), w = c && S.wins.find(x => x.id === c.dataset.wid), act = b.dataset.bact;
    if (act === 'close' && w) return remove(w.id);
    if (act === 'big' && w) { S.big = S.big === w.id ? null : w.id; save(); play('tap', b); return draw(); }
    if (act === 'open' && w) { const g = goOf(w); if (g) { play('tap', b); g(); } return; }
    menuAct(act, b);
  }
  function menuAct(act, b) {
    closeMenu();
    if (act === 'sticky') { const w = add({ kind: 'sticky', title: 'Sticky note' }, true); play('place', b); if (w) setTimeout(() => { const t = document.querySelector(`#bwins [data-wid="${w.id}"] textarea`); if (t) t.focus(); }, 60); }
    else if (act === 'anima') add({ kind: 'anima', ref: 'hub', title: 'Anima chat' });
    else if (act === 'projects') add({ kind: 'projects', ref: 'studio', title: 'Studio projects' });
    else if (act === 'web') askUrl();
    else if (act === 'clear') { if (S.wins.length) { const kept = S.wins.slice(), big = S.big; clear(); toast('Board cleared', { action: 'Undo', fn: () => { S.wins = kept; S.big = big; save(); draw(); setBadge(); } }); } }
  }
  let saveT = 0;
  function onInput(e) {
    const t = e.target; if (!t.matches('textarea.bsticky')) return;
    const c = t.closest('.bwin'), w = c && S.wins.find(x => x.id === c.dataset.wid); if (!w) return;
    w.text = t.value.slice(0, 20000); const first = w.text.split('\n').find(l => l.trim());
    w.title = first ? first.trim().slice(0, 60) : 'Sticky note'; const tt = c.querySelector('.btt b'); if (tt) tt.textContent = w.title;
    clearTimeout(saveT); saveT = setTimeout(save, 300);
  }
  function askUrl() {
    const st = document.getElementById('bstage'); if (!st || st.querySelector('.burl')) return;
    const d = document.createElement('div'); d.className = 'burl';
    d.innerHTML = `${SVG.web}<input placeholder="Paste a web address, then Enter" spellcheck="false"><button class="icon-btn" title="Cancel">${icon('x')}</button>`;
    d.querySelector('button').onclick = () => d.remove();
    st.appendChild(d); d.querySelector('input').focus();
  }
  function addWeb(v) {
    let u = String(v || '').trim(); if (!u) return; if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    let host = u; try { host = new URL(u).hostname; } catch (e) { toast('That does not look like a web address'); return; }
    const box = document.querySelector('#bstage .burl'); if (box) box.remove();
    add({ kind: 'web', url: u, ref: u, title: host });
  }
  // drag a window by its bar onto another window: they swap places
  function onGrab(e) {
    const bar = e.target.closest('.bbar'); if (!bar || e.button !== 0 || e.target.closest('button')) return;
    const c = bar.closest('.bwin'), id = c.dataset.wid, x0 = e.clientX, y0 = e.clientY; let on = false, over = null;
    const move = ev => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!on && Math.hypot(dx, dy) < 6) return;
      if (!on) { on = true; c.classList.add('lifted'); play('pick'); }
      c.style.translate = `${dx}px ${dy}px`;
      c.style.pointerEvents = 'none'; const t = document.elementFromPoint(ev.clientX, ev.clientY); c.style.pointerEvents = '';
      const o = t && t.closest('.bwin'); const oid = o && o.dataset.wid !== id ? o.dataset.wid : null;
      if (oid !== over) { document.querySelectorAll('#bwins .bwin.swap').forEach(x => x.classList.remove('swap')); over = oid; if (o && oid) o.classList.add('swap'); }
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      c.classList.remove('lifted'); c.style.translate = ''; document.querySelectorAll('#bwins .bwin.swap').forEach(x => x.classList.remove('swap'));
      if (on && over) { const i = S.wins.findIndex(w => w.id === id), j = S.wins.findIndex(w => w.id === over); [S.wins[i], S.wins[j]] = [S.wins[j], S.wins[i]]; save(); play('place'); place(); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  function flash(id) { const c = document.querySelector(`#bwins [data-wid="${id}"]`); if (!c) return; c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash'); }

  /* ---------- the Add menu in the header ---------- */
  let menu = null;
  function openMenu(btn) {
    if (menu) return closeMenu();
    menu = document.createElement('div'); menu.className = 'newmenu bmenu'; menu.setAttribute('role', 'menu');
    menu.innerHTML = `<button role="menuitem" data-bact="sticky">${SVG.sticky}<span>Sticky note</span></button>
      <button role="menuitem" data-bact="web">${SVG.web}<span>Web page</span></button>
      <button role="menuitem" data-bact="anima">${icon('chat')}<span>Anima chat</span></button>
      <button role="menuitem" data-bact="projects">${icon('studio')}<span>Studio projects</span></button>
      ${S.wins.length ? `<button role="menuitem" data-bact="clear">${icon('trash')}<span>Clear the board</span></button>` : ''}`;
    const r = btn.getBoundingClientRect(); menu.style.top = Math.round(r.bottom + 6) + 'px'; menu.style.right = Math.round(innerWidth - r.right) + 'px';
    menu.addEventListener('click', e => { const b = e.target.closest('[data-bact]'); if (b) menuAct(b.dataset.bact, b); });
    document.body.appendChild(menu); play('menu-open', btn);
  }
  function closeMenu() { if (!menu) return; menu.remove(); menu = null; }
  document.addEventListener('pointerdown', e => { if (menu && !e.target.closest('.bmenu,[data-bhead]')) closeMenu(); }, true);
  document.addEventListener('click', e => { const b = e.target.closest('[data-bhead]'); if (b) openMenu(b); });

  /* ---------- the section ---------- */
  A.view('board', {
    show() { S.shown = true; draw(); tick(); },
    hide() { S.shown = false; clearTimeout(S.timer); closeMenu(); },
    subtitle: () => S.wins.length ? `${S.wins.length} pinned · drag a bar onto another to swap` : 'Work on several things at once',
    actions: () => `<button class="btn" data-bhead="add">${icon('plus')} Add</button>`,
  });
  // the Board place in the sidebar takes drops too
  A.drop.target('#tabs [data-view="board"]', { label: 'Pin to your Board', readyClass: 'drop', overClass: 'over', accepts: p => !!p && ACCEPTS.includes(p.kind), onDrop: p => add(p) });
  // the New menu gets a sticky note on the Board
  try { A.creates.add({ id: 'sticky', label: 'Sticky note on the Board', icon: 'pin', order: 25, run: () => { A.go('board'); setTimeout(() => menuAct('sticky'), 260); } }); } catch (e) { console.warn('[board] creates', e); }
  A.on('stage', d => { if (d && !d.open) closeMenu(); });

  A.board = { add: p => add(p), remove, clear, list: () => S.wins.map(w => Object.assign({}, w)) };
})();
