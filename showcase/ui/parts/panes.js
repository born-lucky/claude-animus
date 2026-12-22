// owner: PANES. Tiling panes: Animus keeps the main view on the left and a dock of panes beside it, arranged like a tiling
// window manager. Drag Mind, Notes, Agents (Studio), the Anima chat or the Studio board out of the sidebar (or by a pane's
// title bar) and drop it:
//   on a pane's edge   -> that pane splits, the new one goes on that side
//   on a pane's middle -> they swap places (from the sidebar: it takes that pane's place)
//   on the main view's right half -> a new column next to the main view
//   on the main view's middle     -> it opens in the main view instead (leaves the dock)
// Gutters between panes resize them; the edge between the main view and the dock resizes the dock. Each pane's bar has
// open-in-main and close; the first pane's bar has Reset (back to one window). The layout is kept in localStorage.
// A docked part keeps its own element (#mindwrap, #noteswrap, #agentswrap) and its own show()/hide(); chat and board are
// their own frames. Animus.panes = { has(v), focus(v), dock(v), close(v), reset(), layout() }.
(() => {
  const A = window.Animus, stage = document.getElementById('stage');
  if (!A || !stage) return;
  const KEY = 'panes.layout', MINF = 0.12;
  const sfx = (n, el) => { try { if (A.ui && A.ui.play) A.ui.play(n, el); } catch (e) { console.warn('panes: sound', n, e); } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = n => { try { return A.ui && A.ui.icon ? A.ui.icon(n) : ''; } catch (e) { return ''; } };
  // what can live in a pane: a part's own section, or a frame of a running service
  const KINDS = {
    mind: { title: 'Mind', icon: 'mind', el: 'mindwrap' },
    notes: { title: 'Notes', icon: 'doc', el: 'noteswrap' },
    agents: { title: 'Agents', icon: 'studio', el: 'agentswrap' },
    chat: { title: 'Anima', icon: 'chat', frame: 'hub' },
    board: { title: 'Studio projects', icon: 'studio', frame: 'studio' },
  };
  // a sidebar tab (a place) -> what it docks as
  const FROM_TAB = { mind: 'mind', notes: 'notes', studio: 'agents', agents: 'agents', anima: 'chat' };
  const SVG = {
    main: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-8 8M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5"/></svg>',
  };

  /* ---------- the layout: null | {v} | {d:'row'|'col', k:[node], f:[fraction]} ---------- */
  let L = { w: 0.42, root: null };
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && typeof o === 'object') L = { w: Number(o.w) > 0.15 && Number(o.w) < 0.75 ? Number(o.w) : 0.42, root: clean(o.root) }; }
  catch (e) { console.warn('panes: layout unreadable, starting fresh', e); }
  function clean(n, seen = new Set()) {
    if (!n || typeof n !== 'object') return null;
    if (n.v) return KINDS[n.v] && !seen.has(n.v) ? (seen.add(n.v), { v: n.v }) : null;
    if (!Array.isArray(n.k)) return null;
    const k = [], f = [];
    n.k.forEach((c, i) => { const x = clean(c, seen); if (x) { k.push(x); f.push(Number(n.f && n.f[i]) > 0 ? Number(n.f[i]) : 1); } });
    if (!k.length) return null; if (k.length === 1) return k[0];
    const s = f.reduce((a, b) => a + b, 0);
    return { d: n.d === 'col' ? 'col' : 'row', k, f: f.map(x => x / s) };
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) { console.warn('panes: layout not kept', e); } };
  const leaves = (n = L.root, out = []) => { if (!n) return out; if (n.v) out.push(n.v); else n.k.forEach(c => leaves(c, out)); return out; };
  const has = v => leaves().includes(v);
  // the parent of the leaf for v, and its index there
  function where(v, n = L.root, parent = null, i = 0) {
    if (!n) return null;
    if (n.v) return n.v === v ? { parent, i, node: n } : null;
    for (let j = 0; j < n.k.length; j++) { const r = where(v, n.k[j], n, j); if (r) return r; }
    return null;
  }
  function collapse(n) {
    if (!n || n.v) return n;
    n.k = n.k.map(collapse).filter(Boolean);
    if (!n.k.length) return null; if (n.k.length === 1) return n.k[0];
    const out = { d: n.d, k: [], f: [] };                     // a split inside a split of the same direction joins it
    n.k.forEach((c, i) => { if (!c.v && c.d === n.d) c.k.forEach((g, j) => { out.k.push(g); out.f.push(n.f[i] * c.f[j]); }); else { out.k.push(c); out.f.push(n.f[i]); } });
    const s = out.f.reduce((a, b) => a + b, 0); out.f = out.f.map(x => x / s);
    return out;
  }
  function remove(v) {
    const w = where(v); if (!w) return;
    if (!w.parent) { L.root = null; return; }
    const p = w.parent;
    p.k.splice(w.i, 1); p.f.splice(w.i, 1);
    const s = p.f.reduce((a, b) => a + b, 0) || 1; p.f = p.f.map(x => x / s);
    L.root = collapse(L.root);
  }
  // put v next to target's leaf on side zone (left|right|top|bottom), or in its place (center)
  function place(v, target, zone) {
    if (target === v) return;
    const fromDock = has(v);
    if (zone === 'center') {
      const t = where(target), s = fromDock ? where(v) : null; if (!t) return;
      if (s) { s.node.v = target; t.node.v = v; return; }    // two panes swap
      t.node.v = v; undock(target); return;                 // from the sidebar: it takes the pane's place
    }
    if (fromDock) remove(v);
    const t = where(target); if (!t) { if (!L.root) L.root = { v }; return; }
    const dir = zone === 'left' || zone === 'right' ? 'row' : 'col', after = zone === 'right' || zone === 'bottom';
    const leaf = { v };
    if (t.parent && t.parent.d === dir) {
      const p = t.parent, half = p.f[t.i] / 2;
      p.f[t.i] = half; p.k.splice(t.i + (after ? 1 : 0), 0, leaf); p.f.splice(t.i + (after ? 1 : 0), 0, half);
    } else {
      const split = { d: dir, k: after ? [t.node, leaf] : [leaf, t.node], f: [0.5, 0.5] };
      if (!t.parent) L.root = split; else t.parent.k[t.i] = split;
    }
    L.root = collapse(L.root);
  }
  // a new column right next to the main view
  function beside(v) {
    if (has(v)) remove(v);
    const leaf = { v };
    if (!L.root) L.root = leaf;
    else if (!L.root.v && L.root.d === 'row') { const f = 1 / (L.root.k.length + 1); L.root.f = L.root.f.map(x => x * (1 - f)); L.root.k.unshift(leaf); L.root.f.unshift(f); }
    else L.root = { d: 'row', k: [leaf, L.root], f: [0.5, 0.5] };
  }

  /* ---------- the dock in the page ---------- */
  const dock = document.createElement('div'); dock.id = 'dock'; dock.setAttribute('aria-label', 'Panes');
  const edge = document.createElement('div'); edge.className = 'pn-edge'; edge.title = 'Drag to resize · double-click to reset'; edge.setAttribute('role', 'separator');
  stage.appendChild(edge); stage.appendChild(dock);
  const frames = {};                                                     // chat / board frames live across re-renders
  const parked = new Set();
  function frameFor(v) {
    if (frames[v]) return frames[v];
    const box = document.createElement('div'); box.className = 'pn-frame';
    const f = document.createElement('iframe'); f.title = KINDS[v].title; f.src = 'about:blank';
    const st = document.createElement('div'); st.className = 'pn-wait'; st.textContent = 'Starting…';
    box.appendChild(f); box.appendChild(st); frames[v] = box;
    loadFrame(v);
    return box;
  }
  async function loadFrame(v) {
    const box = frames[v]; if (!box) return;
    const f = box.querySelector('iframe'), st = box.querySelector('.pn-wait');
    try {
      const r = await fetch('/api/anima/status', { cache: 'no-store' }); const s = (await r.json())[KINDS[v].frame] || {};
      if (s.up && s.url && s.frame !== false) { f.src = s.url; st.hidden = true; return; }
      st.textContent = KINDS[v].frame === 'hub' ? 'Anima is resting. The chat shows up here as soon as she runs.' : 'Studio is not running.';
    } catch (e) { console.warn('panes: status', e); st.textContent = 'Not reachable right now.'; }
    st.hidden = false; setTimeout(() => { if (has(v)) loadFrame(v); }, 10000);
  }
  // a part's section goes back to the stage when it leaves the dock
  function park(v) {
    const k = KINDS[v]; if (!k || !k.el) return;
    const el = document.getElementById(k.el); if (el && el.parentNode !== stage) { stage.insertBefore(el, dock); }
  }
  function partShow(v, on) {
    const impl = A.views && A.views[v]; if (!impl) return;
    try { if (on && impl.show) impl.show(); else if (!on && impl.hide && A.state && A.state().view !== v) impl.hide(); } catch (e) { console.warn('panes: ' + (on ? 'show' : 'hide'), v, e); }
  }
  function undock(v) { park(v); partShow(v, false); }

  function tileHTML(v, first) {
    const k = KINDS[v];
    return `<div class="pn-tile" data-pane="${v}"><div class="pn-bar" data-pgrab="${v}"><span class="pn-ic">${ic(k.icon)}</span><b>${esc(k.title)}</b>
      <div class="pn-fil" data-pfil="${v}"></div>
      ${first ? `<button class="pn-btn" data-pact="reset" title="Reset: back to one window" aria-label="Reset panes">${SVG.reset}</button>` : ''}
      ${k.el ? `<button class="pn-btn" data-pact="main" data-pv="${v}" title="Open in the main view" aria-label="Open in the main view">${SVG.main}</button>` : ''}
      <button class="pn-btn" data-pact="close" data-pv="${v}" title="Close this pane" aria-label="Close this pane">${SVG.x}</button></div>
      <div class="pn-body" data-pbody="${v}"></div></div>`;
  }
  function nodeHTML(n, path, firstLeaf) {
    if (n.v) return tileHTML(n.v, n.v === firstLeaf);
    return `<div class="pn-split ${n.d}">${n.k.map((c, i) => `${i ? `<i class="pn-gut ${n.d}" data-gpath="${path}" data-gi="${i}"></i>` : ''}<div class="pn-cell" style="flex:${(n.f[i] * 100).toFixed(3)} 1 0">${nodeHTML(c, path + '.' + i, firstLeaf)}</div>`).join('')}</div>`;
  }
  let fresh = new Set();
  function render(animateIn) {
    const now = leaves();
    for (const v of Object.keys(KINDS)) if (!now.includes(v)) { park(v); if (frames[v]) { frames[v].remove(); delete frames[v]; } }
    for (const v of now) park(v);                                       // keep the elements alive while the tree is rebuilt
    for (const v of now) if (frames[v] && frames[v].parentNode) frames[v].parentNode.removeChild(frames[v]);
    stage.classList.toggle('docked', !!L.root);
    document.body.dataset.panes = Object.keys(FROM_TAB).filter(t => now.includes(FROM_TAB[t])).join(' ');   // the sidebar marks what is docked
    stage.style.setProperty('--dockw', (L.w * 100).toFixed(2) + '%');
    dock.innerHTML = L.root ? nodeHTML(L.root, 'r', now[0]) : '';
    for (const v of now) {
      const body = dock.querySelector(`[data-pbody="${v}"]`); if (!body) continue;
      const k = KINDS[v];
      if (k.el) { const el = document.getElementById(k.el); if (el) body.appendChild(el); }
      else body.appendChild(frameFor(v));
      if (animateIn && fresh.has(v)) { const t = body.closest('.pn-tile'); if (t) t.classList.add('pn-in'); }
    }
    for (const v of now) if (KINDS[v].el) partShow(v, true);
    fresh = new Set();
    fillBars(); save();
    if (A.emit) A.emit('panes', { panes: now });
  }
  // the pane bar carries the part's own filter chips (Mind's To do · Remember …), kept in step with the part
  function fillBars() {
    for (const v of leaves()) {
      const slot = dock.querySelector(`[data-pfil="${v}"]`), impl = A.views && A.views[v];
      if (!slot) continue;
      let h = ''; try { h = impl && impl.filters ? impl.filters() || '' : ''; } catch (e) { console.warn('panes: filters', v, e); }
      if (slot.innerHTML !== h) slot.innerHTML = h;
    }
  }
  let barT = 0; const barsSoon = () => { clearTimeout(barT); barT = setTimeout(fillBars, 120); };
  new MutationObserver(barsSoon).observe(dock, { childList: true, subtree: true });

  // the main view never shows something that is docked
  function keepMainFree() {
    const st = A.state ? A.state() : {}; const mv = st.view;
    if (mv && has(mv) && A.go) { try { A.go('feed'); } catch (e) { console.warn('panes: go feed', e); } }
  }

  /* ---------- actions ---------- */
  function dockIt(v, target, zone) {
    if (!KINDS[v]) return;
    const st = A.state ? A.state() : {};
    if (!has(v)) fresh.add(v);
    if (target && target !== '#main') place(v, target, zone); else beside(v);
    if (st.view === v) keepMainFree();
    render(true); sfx('place', dock);
  }
  function close(v) {
    const t = dock.querySelector(`[data-pane="${v}"]`);
    const done = () => { remove(v); undock(v); render(); };
    sfx('close', t);
    if (t) { t.classList.add('pn-out'); setTimeout(done, 160); } else done();
  }
  function toMain(v) {
    remove(v); park(v); render(); sfx('open', stage);
    try { A.go(v); } catch (e) { console.warn('panes: go', v, e); }
  }
  function reset() {
    for (const v of leaves()) undock(v);
    L = { w: 0.42, root: null }; render(); sfx('close', stage);
    try { A.ui.toast && A.ui.toast('Panes reset: one window'); } catch (e) { console.warn('panes: toast', e); }
  }
  function focus(v) {
    const t = dock.querySelector(`[data-pane="${v}"]`); if (!t) return false;
    t.classList.remove('pn-ping'); void t.offsetWidth; t.classList.add('pn-ping'); sfx('tap', t);
    return true;
  }
  dock.addEventListener('click', e => {
    const b = e.target.closest('[data-pact]'); if (!b) return;
    const a = b.dataset.pact, v = b.dataset.pv;
    if (a === 'close') close(v); else if (a === 'main') toMain(v); else if (a === 'reset') reset();
  });
  dock.addEventListener('animationend', e => { if (e.target.classList) e.target.classList.remove('pn-in', 'pn-ping'); });

  /* ---------- resizing: the dock edge and the gutters ---------- */
  function nodeAt(path) { let n = L.root; for (const i of path.split('.').slice(1)) n = n && n.k ? n.k[+i] : null; return n; }
  function drag(e, onMove, onEnd) {
    e.preventDefault();
    const mv = ev => onMove(ev), up = ev => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.classList.remove('pn-resizing'); onEnd && onEnd(ev); };
    document.body.classList.add('pn-resizing');
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }
  edge.addEventListener('pointerdown', e => {
    if (!L.root) return;
    const r = stage.getBoundingClientRect(), side = document.getElementById('side'), sw = side ? side.getBoundingClientRect().right - r.left : 0;
    drag(e, ev => {
      const w = (r.right - ev.clientX) / (r.width - sw);
      L.w = Math.min(0.72, Math.max(0.2, w)); stage.style.setProperty('--dockw', (L.w * 100).toFixed(2) + '%');
    }, save);
  });
  edge.addEventListener('dblclick', () => { L.w = 0.42; render(); });
  dock.addEventListener('pointerdown', e => {
    const g = e.target.closest('.pn-gut'); if (!g) return;
    const n = nodeAt(g.dataset.gpath), i = +g.dataset.gi; if (!n || !n.k) return;
    const box = g.parentNode.getBoundingClientRect(), row = n.d === 'row', tot = n.f[i - 1] + n.f[i];
    const before = n.f.slice(0, i - 1).reduce((a, b) => a + b, 0);
    const cells = [...g.parentNode.children].filter(x => x.classList.contains('pn-cell'));
    drag(e, ev => {
      const pos = row ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height;
      const a = Math.min(tot - MINF, Math.max(MINF, pos - before));
      n.f[i - 1] = a; n.f[i] = tot - a;
      cells[i - 1].style.flex = `${(n.f[i - 1] * 100).toFixed(3)} 1 0`; cells[i].style.flex = `${(n.f[i] * 100).toFixed(3)} 1 0`;
    }, save);
  });

  /* ---------- drag and drop: sidebar tabs and pane bars ---------- */
  let D = null, ghost = null, zoneEl = null, eatClick = false;
  const tabKind = el => { const t = el && el.closest && el.closest('#tabs [data-view]'); return t ? FROM_TAB[t.dataset.view] || null : null; };
  function zoneOf(x, y) {
    const tile = document.elementFromPoint(x, y);
    const t = tile && tile.closest && tile.closest('#dock .pn-tile');
    if (t) {
      const r = t.getBoundingClientRect(), px = (x - r.left) / r.width, py = (y - r.top) / r.height;
      const dm = Math.min(px, 1 - px, py, 1 - py);
      const zone = dm > 0.28 ? 'center' : dm === px ? 'left' : dm === 1 - px ? 'right' : dm === py ? 'top' : 'bottom';
      return { el: t, target: t.dataset.pane, zone, r };
    }
    const sr = stage.getBoundingClientRect(), side = document.getElementById('side'), left = side ? side.getBoundingClientRect().right : sr.left;
    const right = L.root ? dock.getBoundingClientRect().left : sr.right;
    if (x > left && x < right && y > sr.top && y < sr.bottom) {
      const mid = left + (right - left) * 0.55;
      return x > mid ? { target: '#main', zone: 'beside', r: { left: mid, top: sr.top + 8, width: right - mid - 8, height: sr.height - 16 } }
        : { target: '#main', zone: 'main', r: { left: left + 8, top: sr.top + 8, width: mid - left - 16, height: sr.height - 16 } };
    }
    return null;
  }
  function showZone(z) {
    if (!zoneEl) { zoneEl = document.createElement('div'); zoneEl.className = 'pn-zone'; document.body.appendChild(zoneEl); }
    if (!z) { zoneEl.classList.remove('on'); return; }
    let { left, top, width, height } = z.r;
    if (z.zone === 'left') width /= 2; else if (z.zone === 'right') { left += width / 2; width /= 2; }
    else if (z.zone === 'top') height /= 2; else if (z.zone === 'bottom') { top += height / 2; height /= 2; }
    Object.assign(zoneEl.style, { left: left + 4 + 'px', top: top + 4 + 'px', width: Math.max(0, width - 8) + 'px', height: Math.max(0, height - 8) + 'px' });
    zoneEl.dataset.label = z.zone === 'main' ? 'Open here' : z.zone === 'beside' ? 'Dock beside' : z.zone === 'center' ? (has(D.v) ? 'Swap' : 'Replace') : 'Split';
    zoneEl.classList.add('on');
  }
  function start(e, v, fromEl) {
    D = { v, x: e.clientX, y: e.clientY, on: false, from: fromEl, id: e.pointerId };
  }
  document.addEventListener('pointerdown', e => {
    if (e.button !== 0 || (A.state && A.state().mode !== 'stage')) return;
    if (e.target.closest('.pn-btn, .pn-fil')) return;
    const bar = e.target.closest('#dock [data-pgrab]');
    if (bar) return start(e, bar.dataset.pgrab, bar);
    const k = tabKind(e.target); if (k) start(e, k, e.target.closest('[data-view]'));
  }, true);
  addEventListener('pointermove', e => {
    if (!D || e.pointerId !== D.id) return;
    if (!D.on) {
      if (Math.hypot(e.clientX - D.x, e.clientY - D.y) < 8) return;
      D.on = true; document.body.classList.add('pn-dragging');
      ghost = document.createElement('div'); ghost.className = 'pn-ghost'; ghost.innerHTML = `${ic(KINDS[D.v].icon)}<span>${esc(KINDS[D.v].title)}</span>`;
      document.body.appendChild(ghost); sfx('pick', D.from);
      if (D.from) D.from.classList.add('pn-src');
    }
    ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 10}px)`;
    const z = zoneOf(e.clientX, e.clientY);
    D.z = z && !(z.target === D.v) && !(z.zone === 'main' && !KINDS[D.v].el) ? z : null;
    showZone(D.z);
  });
  function end(drop) {
    if (!D) return;
    const d = D; D = null;
    if (!d.on) return;
    eatClick = true; setTimeout(() => { eatClick = false; }, 0);
    document.body.classList.remove('pn-dragging'); if (d.from) d.from.classList.remove('pn-src');
    if (ghost) { ghost.remove(); ghost = null; } showZone(null);
    if (!drop || !d.z) { sfx('close'); return; }
    if (d.z.zone === 'main') { if (has(d.v)) toMain(d.v); else try { A.go(d.v); } catch (e) { console.warn('panes: go', e); } return; }
    if (d.z.zone === 'beside') return dockIt(d.v, '#main');
    dockIt(d.v, d.z.target, d.z.zone);
  }
  addEventListener('pointerup', e => { if (D && e.pointerId === D.id) end(true); });
  addEventListener('pointercancel', () => end(false));
  addEventListener('keydown', e => { if (e.key === 'Escape' && D && D.on) { e.stopPropagation(); end(false); } }, true);
  document.addEventListener('click', e => { if (eatClick) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  // a click on a docked view's sidebar tab points at its pane instead of opening it twice
  document.addEventListener('click', e => {
    const k = tabKind(e.target); if (!k || !has(k)) return;
    e.stopImmediatePropagation(); e.preventDefault(); focus(k);
  }, true);

  A.panes = { has, focus, close, reset, dock: (v, target, zone) => dockIt(v, target || '#main', zone || 'beside'), layout: () => JSON.parse(JSON.stringify(L)) };
  if (A.on) A.on('view', keepMainFree);
  render(false);
  keepMainFree();
})();
