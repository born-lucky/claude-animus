/* ===== DRAG ===== owner: D1 "Drag system" (board/DECISION.md wave 2).
   One pointer-based drag for the whole app (no HTML5 drag and drop: it works the same in WebView2, with a pen and with touch).

   Sources
     any element with data-drag='{"kind":"item","id":"…","title":"…","thumb":"/f/…"}' (JSON), or with
     data-drag-kind="item" data-drag-id="…" [data-drag-title] [data-drag-thumb] [data-drag-anything-else → payload.anythingElse].
     Built in, with no attribute: feed cards (.post[data-id] → {kind:'item'} for a shell item, {kind:'post', type} for a part's post)
     and Changes cards (.post[data-cid] → {kind:'commit', repo, hash}). Text you might select, inputs and media never start a drag.
     Mouse and pen: the drag starts after 6 px of movement, so a click is still a click. Touch: hold still for 320 ms, then drag.
     data-nodrag on an element (or an ancestor inside the source) keeps the drag from starting there.
   Targets
     Animus.drop.target(el | selector, {accepts, onDrop, label?, readyClass?, overClass?}) -> off()
       accepts: ['item','note',…] | payload => bool.  onDrop(payload, el, {x, y, rect}) runs once the ghost has landed.
       label: shown under the title on the ghost while it is over the target ("Send to Anima").
       readyClass / overClass: replace the default 'dz-ready' / 'dz-over' (a target with its own look; '' for none).
     Every compatible target gets readyClass for the whole drag and overClass while the ghost is over it; the innermost wins.
     Built in: the drop tray and the Anima place in the sidebar take 'item' and 'commit' and send them to Anima.
   Programmatic
     Animus.drag.start(payload, fromEl?, pointerEvent?) -> boolean   start a drag now (from a long-press menu, a keyboard flow…)
     Animus.drag.cancel()   glide the ghost home.   Animus.drag.active() -> payload | null.   Animus.drag.payloadOf(el) -> payload | null
   Events (Animus.emit): 'drag' {phase:'start'|'over'|'drop'|'cancel', payload, label?}
   Sounds: play('pick') when it lifts, play('place') when it lands, play('return') when it glides home (Esc, or dropped nowhere).
   Motion is transform and opacity only, one ghost. prefers-reduced-motion: the ghost follows exactly, lands and returns as fades.
   Desktop files dragged in from outside still use the browser's own drop events (the drop tray in index.html); nothing here
   listens to dragover or drop.
   ============================================================================================ */
(() => {
  const A = window.Animus; if (!A || !A.drop) return;
  const ui = A.ui || {};
  const T = ui.T || { glide: 320, fade: 160 }, E = ui.E || { glide: 'cubic-bezier(.45,0,.2,1)', out: 'cubic-bezier(.16,1,.3,1)', spring: 'cubic-bezier(.2,.9,.25,1.08)' };
  const reduced = () => { try { return ui.reduced ? !!ui.reduced() : matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const play = n => { try { if (ui.play) ui.play(n, null); } catch (e) { console.warn('[drag] sound', n, e); } };
  const emit = (phase, d) => A.emit('drag', Object.assign({ phase }, d));
  const root = document.documentElement;
  const SLOP = 6, TOUCH_SLOP = 10, HOLD = 320, EDGE = 48;
  const NOSTART = 'input,textarea,select,option,[contenteditable=""],[contenteditable="true"],video,audio,iframe,[data-nodrag]';
  const NOSTART_CARD = NOSTART + ',h3,.pnote,.vsubj,.vmeta .mono,pre,code,.vdiff,.vfiles,button,a[href]';   // the shell's own rule for cards

  /* ---------- the target registry (keeps every entry the shell recorded before this loaded) ---------- */
  const D = A.drop;
  D.target = (el, o) => {
    o = o || {};
    const t = { el, accepts: o.accepts || [], onDrop: o.onDrop || o.drop || null, label: o.label || '',
      readyClass: o.readyClass != null ? o.readyClass : 'dz-ready', overClass: o.overClass != null ? o.overClass : 'dz-over' };
    D.targets.push(t); A.emit('drop-target', t);
    if (cur && cur.live) markReady(t);
    return () => { const i = D.targets.indexOf(t); if (i >= 0) D.targets.splice(i, 1); if (cur) unmark(t); };
  };
  const elsOf = t => { try { return typeof t.el === 'string' ? [...document.querySelectorAll(t.el)] : t.el && t.el.isConnected ? [t.el] : []; } catch (e) { console.warn('[drag] bad target', t.el, e); return []; } };
  const hitOf = (t, node) => { try { return typeof t.el === 'string' ? node.closest(t.el) : t.el && t.el.contains(node) ? t.el : null; } catch (e) { return null; } };
  const ok = (t, p) => { try { return D.accepts(t, p); } catch (e) { console.warn('[drag] accepts', e); return false; } };
  const cls = (el, c, on) => { if (el && c) c.split(/\s+/).filter(Boolean).forEach(k => el.classList.toggle(k, on)); };

  /* ---------- payloads ---------- */
  // the shell's top-level names are global lexical bindings (index.html says so); read them only if they are there
  const G = {
    items: () => (typeof items === 'undefined' ? undefined : items),
    chFind: () => (typeof chFind === 'undefined' ? undefined : chFind),
    sendToAnima: () => (typeof sendToAnima === 'undefined' ? undefined : sendToAnima),
    closeSendMenu: () => (typeof closeSendMenu === 'undefined' ? undefined : closeSendMenu),
  };
  const glob = name => { try { return G[name](); } catch (e) { return undefined; } };
  const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const textOf = el => { const h = el && el.querySelector('h3,.ttl,.title,b'); return h ? h.textContent.trim() : ''; };
  const thumbOf = el => { const i = el && el.querySelector('.pmedia img,img:not(.amark)'); return i && i.getAttribute('src') || ''; };
  function payloadOf(el, fromTarget) {
    if (!el || el.nodeType !== 1) return null;
    if (el.hasAttribute('data-drag')) {
      try { const p = JSON.parse(el.getAttribute('data-drag')); return p && p.kind ? p : null; } catch (e) { console.warn('[drag] data-drag is not JSON', el); return null; }
    }
    if (el.hasAttribute('data-drag-kind')) {
      const p = {};
      for (const a of el.attributes) if (a.name.startsWith('data-drag-')) p[camel(a.name.slice(10))] = a.value;
      return p.kind ? p : null;
    }
    if (!el.matches('.post') || el.classList.contains('work')) return null;
    if (fromTarget && fromTarget.closest(NOSTART_CARD)) return null;
    if (el.dataset.cid) {
      const chFind = glob('chFind'), en = typeof chFind === 'function' ? chFind(el.dataset.cid) : null;
      return en && en.type === 'commit' ? { kind: 'commit', id: el.dataset.cid, repo: en.repo, hash: en.hash, title: en.name || en.subject || 'Version' } : null;
    }
    if (el.dataset.id) {
      const items = glob('items'), it = Array.isArray(items) ? items.find(i => i.id === el.dataset.id) : null;
      if (it) return { kind: 'item', id: it.id, title: it.title || textOf(el) || 'Note', thumb: thumbOf(el), type: it.type || it.kind || '' };
      return { kind: 'post', id: el.dataset.id, type: el.dataset.type || '', title: textOf(el) || 'Post', thumb: thumbOf(el) };
    }
    return null;
  }
  const sourceOf = node => {
    if (!node || !node.closest) return null;
    const s = node.closest('[data-drag],[data-drag-kind],.post[data-id],.post[data-cid]'); if (!s) return null;
    const stop = node.closest(NOSTART); if (stop && s.contains(stop)) return null;
    return s;
  };

  /* ---------- the ghost ---------- */
  const KIND = { item: 'Feed item', post: 'Post', commit: 'Version', note: 'Note', image: 'Image', task: 'To-do', goal: 'Goal', board: 'Board', file: 'File' };
  function makeGhost(p, src) {
    const g = document.createElement('div'); g.className = 'dz-ghost'; g.setAttribute('aria-hidden', 'true');
    const th = document.createElement('span'); th.className = 'dz-thumb';
    const thumb = p.thumb || (src && thumbOf(src));
    if (thumb) { const i = document.createElement('img'); i.alt = ''; i.draggable = false; i.src = thumb; th.appendChild(i); }
    else { try { th.innerHTML = ui.icon ? ui.icon(p.icon || p.kind) : ''; } catch (e) { th.textContent = ''; } }
    const tx = document.createElement('span'); tx.className = 'dz-txt';
    const b = document.createElement('b'); b.textContent = String(p.title || textOf(src) || KIND[p.kind] || p.kind).slice(0, 120);
    const sm = document.createElement('small'); sm.textContent = KIND[p.kind] || p.kind;
    tx.append(b, sm); g.append(th, tx); document.body.appendChild(g);
    g._sub = sm; g._kind = sm.textContent;
    return g;
  }

  /* ---------- state ---------- */
  let pend = null;        // pointer is down on a source, not yet a drag
  let cur = null;         // the drag: {p, src, g, id, x, y, px, py, gx, gy, w, h, tilt, vx, over, live, raf, ready:Set}
  let swallowClick = 0;

  function markReady(t) {
    if (!ok(t, cur.p)) return;
    for (const el of elsOf(t)) { cls(el, t.readyClass, true); cur.ready.add([el, t.readyClass]); }
  }
  function refreshReady() {
    const live = new Set([...cur.ready].map(([el]) => el));
    for (const t of D.targets) if (typeof t.el === 'string' && t.readyClass && ok(t, cur.p)) for (const el of elsOf(t)) if (!live.has(el)) { cls(el, t.readyClass, true); cur.ready.add([el, t.readyClass]); }
    for (const pair of cur.ready) if (!pair[0].isConnected) cur.ready.delete(pair);
    if (cur.over && !cur.over.el.isConnected) setOver(findTarget(cur.px, cur.py));
  }
  function unmark(t) { if (cur.over && cur.over.t === t) setOver(null); }
  function clearMarks() {
    if (!cur) return;
    cur.ready.forEach(([el, c]) => cls(el, c, false)); cur.ready.clear();
    setOver(null);
  }
  function setOver(hit) {
    const was = cur.over;
    if (was && hit && was.el === hit.el && was.t === hit.t) return;
    if (was) cls(was.el, was.t.overClass, false);
    cur.over = hit;
    if (hit) cls(hit.el, hit.t.overClass, true);
    if (cur.g) { const s = cur.g._sub; s.textContent = hit && hit.t.label ? hit.t.label : cur.g._kind; cur.g.classList.toggle('dz-on', !!hit); }
    if (hit || was) emit('over', { payload: cur.p, label: hit ? hit.t.label : '' });
  }
  function findTarget(x, y) {
    const node = document.elementFromPoint(x, y); if (!node) return null;
    let best = null;
    for (const t of D.targets) {
      const el = hitOf(t, node); if (!el || !ok(t, cur.p)) continue;
      if (cur.src && (el === cur.src || cur.src.contains(el))) continue;                 // never onto itself
      if (!best || best.el.contains(el) && best.el !== el || best.el === el) best = { t, el };   // innermost; on a tie the latest registered
    }
    return best;
  }

  /* ---------- start ---------- */
  function begin(p, src, x, y, pointerId) {
    if (cur) finish(false, true);
    const g = makeGhost(p, src), r = g.getBoundingClientRect();
    cur = { p, src, g, id: pointerId, px: x, py: y, w: r.width, h: r.height, gx: 22, gy: r.height / 2, tilt: 0, vx: 0, n: 0, s: reduced() ? 1 : .86, over: null, live: true, ready: new Set(), raf: 0, t0: performance.now() };
    cur.x = x - cur.gx; cur.y = y - cur.gy;
    if (src && src.isConnected) { const sr = src.getBoundingClientRect(); cur.ox = x - sr.left; cur.oy = y - sr.top; }   // where it was picked up, to glide home to
    if (pointerId != null) { try { root.setPointerCapture(pointerId); } catch (e) { cur.id = pointerId; } }
    try { const s = getSelection(); if (s && !s.isCollapsed) s.removeAllRanges(); } catch (e) { console.warn('[drag] selection', e); }
    root.classList.add('dz-dragging');
    if (src) src.classList.add('dz-src');
    if (reduced()) g.classList.add('dz-fadein');
    for (const t of D.targets) markReady(t);
    if (D.targets.some(t => t.builtin === 'tray' && ok(t, p))) document.body.classList.add('dragging');   // shows the shell's drop tray
    place(); cur.raf = requestAnimationFrame(tick);
    play('pick'); emit('start', { payload: p });
    try { const m = document.getElementById('sendmenu'); if (m && !m.classList.contains('hidden') && typeof glob('closeSendMenu') === 'function') glob('closeSendMenu')(); } catch (e) { console.warn('[drag] menu', e); }
    return true;
  }
  const place = () => { const c = cur; c.g.style.transform = `translate3d(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px,0) rotate(${c.tilt.toFixed(2)}deg) scale(${c.s.toFixed(3)})`; };
  function tick() {
    const c = cur; if (!c || !c.live) return;
    const tx = c.px - c.gx, ty = c.py - c.gy;
    if (reduced()) { c.x = tx; c.y = ty; c.tilt = 0; c.s = 1; }
    else {
      const nx = c.x + (tx - c.x) * .38, ny = c.y + (ty - c.y) * .38;
      c.vx = c.vx * .7 + (nx - c.x) * .3;
      c.tilt += (Math.max(-7, Math.min(7, c.vx * .55)) - c.tilt) * .25;
      c.s += ((c.over ? 1.0 : 1.04) - c.s) * .22;
      c.x = nx; c.y = ny;
    }
    if (++c.n % 15 === 0) refreshReady();        // a place drawn again mid-drag (the sidebar redraws on a badge) gets its ring back
    place(); autoScroll(); c.raf = requestAnimationFrame(tick);
  }
  function autoScroll() {
    const c = cur, n = document.elementFromPoint(c.px, c.py), sc = n && n.closest && n.closest('.scroll'); if (!sc) return;
    const r = sc.getBoundingClientRect();
    const d = c.py < r.top + EDGE ? -(r.top + EDGE - c.py) : c.py > r.bottom - EDGE ? c.py - (r.bottom - EDGE) : 0;
    if (d) sc.scrollTop += Math.round(d / 3);
  }
  function move(x, y) { if (!cur || !cur.live) return; cur.px = x; cur.py = y; setOver(findTarget(x, y)); }

  /* ---------- end: land, or glide home ---------- */
  function anim(el, frames, ms, easing) {
    return new Promise(res => {
      let a; try { a = el.animate(frames, { duration: ms, easing, fill: 'forwards' }); } catch (e) { return res(); }
      a.onfinish = res; a.oncancel = res; setTimeout(res, ms + 120);
    });
  }
  function finish(drop, instant) {
    const c = cur; if (!c) return;
    c.live = false; cancelAnimationFrame(c.raf);
    const hit = drop ? c.over : null;
    clearMarks(); cur = null;
    root.classList.remove('dz-dragging'); document.body.classList.remove('dragging');
    if (c.id != null) { try { if (root.hasPointerCapture(c.id)) root.releasePointerCapture(c.id); } catch (e) { console.warn('[drag] capture', e); } }
    const g = c.g, rm = () => { g.remove(); if (c.src) c.src.classList.remove('dz-src'); };
    const from = g.style.transform, rd = reduced();
    if (instant) return rm();
    if (hit) {
      const r = hit.el.getBoundingClientRect(), cx = r.left + r.width / 2 - c.w / 2, cy = r.top + r.height / 2 - c.h / 2;
      const info = { x: c.px, y: c.py, rect: r, label: g.querySelector('b').textContent };
      emit('drop', { payload: c.p, label: hit.t.label });
      const land = rd ? anim(g, [{ opacity: 1 }, { opacity: 0 }], T.fade || 160, 'linear')
        : anim(g, [{ transform: from, opacity: 1 }, { transform: `translate3d(${cx}px,${cy}px,0) rotate(0deg) scale(.42)`, opacity: .9, offset: .82 }, { transform: `translate3d(${cx}px,${cy}px,0) rotate(0deg) scale(.3)`, opacity: 0 }], T.glide || 320, E.glide);
      land.then(() => {
        rm(); play('place');
        if (!rd) { hit.el.classList.remove('dz-landed'); void hit.el.offsetWidth; hit.el.classList.add('dz-landed'); setTimeout(() => hit.el.classList.remove('dz-landed'), 700); }
        if (typeof hit.t.onDrop === 'function') { try { const r2 = hit.t.onDrop(c.p, hit.el, info); if (r2 && r2.catch) r2.catch(e => console.error('[drag] onDrop', e)); } catch (e) { console.error('[drag] onDrop', e); } }
      });
      return;
    }
    emit('cancel', { payload: c.p });
    play('return');
    const sr = c.src && c.src.isConnected ? c.src.getBoundingClientRect() : null;
    const home = sr && sr.bottom > 0 && sr.top < innerHeight && sr.width > 0;
    if (rd || !home) { anim(g, [{ opacity: 1 }, { opacity: 0 }], T.fade || 160, 'linear').then(rm); return; }
    const hx = c.ox != null ? sr.left + Math.min(c.ox, sr.width) - c.gx : sr.left, hy = c.oy != null ? sr.top + Math.min(c.oy, sr.height) - c.gy : sr.top;
    anim(g, [{ transform: from, opacity: 1 }, { transform: `translate3d(${hx}px,${hy}px,0) rotate(0deg) scale(.96)`, opacity: .85, offset: .8 }, { transform: `translate3d(${hx}px,${hy}px,0) rotate(0deg) scale(.92)`, opacity: 0 }], (T.glide || 320) + 60, E.out).then(rm);
  }

  /* ---------- pointer plumbing ---------- */
  const isTouch = e => e.pointerType === 'touch';
  function clearPend() { if (pend) { clearTimeout(pend.timer); pend = null; } }
  addEventListener('pointerdown', e => {
    if (cur) return;
    if (e.button !== 0 || !e.isPrimary) return;
    const src = sourceOf(e.target); if (!src) return;
    const p = payloadOf(src, e.target); if (!p) return;
    clearPend();
    pend = { src, p, id: e.pointerId, x: e.clientX, y: e.clientY, touch: isTouch(e), timer: 0 };
    if (pend.touch) pend.timer = setTimeout(() => { const q = pend; if (!q) return; pend = null; if (q.src.isConnected) begin(q.p, q.src, q.x, q.y, q.id); }, HOLD);
  }, true);
  addEventListener('pointermove', e => {
    if (cur && cur.live) { if (cur.id == null || e.pointerId === cur.id) move(e.clientX, e.clientY); return; }
    if (!pend || e.pointerId !== pend.id) return;
    const d = Math.hypot(e.clientX - pend.x, e.clientY - pend.y);
    if (pend.touch) { if (d > TOUCH_SLOP) clearPend(); return; }       // a scroll, not a drag
    if (d < SLOP || !(e.buttons & 1)) return;
    const q = pend; pend = null;
    if (!q.src.isConnected) return;
    begin(q.p, q.src, q.x, q.y, q.id); move(e.clientX, e.clientY);
  }, true);
  const up = e => {
    if (pend && e.pointerId === pend.id) clearPend();
    if (!cur || !cur.live || (cur.id != null && e.pointerId !== cur.id)) return;
    if (e.type === 'pointerup') { move(e.clientX, e.clientY); swallowClick = performance.now(); }
    finish(e.type === 'pointerup');
  };
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', up, true);
  // the click that ends a drag is not a click
  addEventListener('click', e => { if (swallowClick && performance.now() - swallowClick < 400) { swallowClick = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // Esc glides it home, and nothing else hears that Esc
  addEventListener('keydown', e => { if (cur && cur.live && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(false); } }, true);
  // the browser's own drag never starts from a source (files from the desktop are not affected: they start outside the page)
  addEventListener('dragstart', e => { const n = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement; if (cur || pend || sourceOf(n)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);   // also keeps the shell's own dragstart from running
  // touch: once the hold made it a drag, the page must not scroll; no long-press menu while holding
  addEventListener('touchmove', e => { if (cur && cur.live && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
  addEventListener('contextmenu', e => { if (cur || (pend && pend.touch)) e.preventDefault(); }, true);
  addEventListener('blur', () => { clearPend(); if (cur && cur.live) finish(false); });
  A.on('stage', s => { if (s && !s.open) { clearPend(); if (cur) finish(false, true); } });
  A.on('hidden', () => { clearPend(); if (cur) finish(false, true); });

  /* ---------- public ---------- */
  A.drag = {
    start(payload, fromEl, pe) {
      if (!payload || !payload.kind) return false;
      clearPend();
      let x, y;
      if (pe && pe.clientX != null) { x = pe.clientX; y = pe.clientY; }
      else if (fromEl && fromEl.getBoundingClientRect) { const r = fromEl.getBoundingClientRect(); x = r.left + Math.min(40, r.width / 2); y = r.top + Math.min(30, r.height / 2); }
      else { x = innerWidth / 2; y = innerHeight / 2; }
      const ok2 = begin(payload, fromEl || null, x, y, pe && pe.pointerId != null ? pe.pointerId : null);
      if (pe && pe.pointerId != null && !(pe.buttons & 1) && pe.pointerType !== 'touch') cur.id = null;   // no button held: follow any pointer, end on the next up
      move(x, y);
      return ok2;
    },
    cancel() { if (cur && cur.live) finish(false); },
    active: () => (cur && cur.live ? cur.p : null),
    payloadOf: el => payloadOf(el, null),
  };

  /* ---------- built-in targets: cards onto Anima (they used the browser's drag before) ---------- */
  const send = (p, from) => { const s = glob('sendToAnima'); if (typeof s !== 'function') return false; const t = p.kind === 'commit' ? { kind: 'commit', repo: p.repo, hash: p.hash } : { kind: 'item', id: p.id }; return s(t, { from }); };
  const toAnima = p => p && (p.kind === 'item' || (p.kind === 'commit' && p.repo && p.hash));
  D.target('#droptray', { accepts: toAnima, label: 'Send to Anima', readyClass: '', overClass: 'over', onDrop: (p, el, i) => send(p, { rect: el.getBoundingClientRect(), label: i.label }) });
  D.targets[D.targets.length - 1].builtin = 'tray';
  D.target('#tabs [data-view="anima"]', { accepts: toAnima, label: 'Send to Anima', readyClass: 'drop', onDrop: p => send(p, 'tab') });
})();
