// owner: Wave-2 WINDOW task: transparency (body.host / body.host.solid), full screen, window chrome; host messages unchanged
// Full screen: the button before the X, F11, or a double-click on the empty header. Esc leaves full screen first, then closes.
// In the host window the host does it ('full' / 'unfull' -> 'full:1' / 'full:0'); in a browser the Fullscreen API does.
// Glass: the host says 'glass:on' / 'glass:off' after each load; 'off' (Windows transparency effects off) adds body.solid.
(() => {
  const A = window.Animus, doc = document, body = doc.body;
  const inHost = !!(window.chrome && window.chrome.webview && window.showcaseHost);
  const send = m => { if (inHost) { try { window.chrome.webview.postMessage(m); } catch {} } };
  const stageOpen = () => (A && A.state ? A.state().mode : '') === 'stage';
  const chime = (n, el) => { try { if (typeof play === 'function') play(n, el); } catch {} };

  /* ---- the button ---- */
  const ICON_IN = '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>';
  const ICON_OUT = '<path d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4"/>';
  const btn = doc.createElement('button');
  btn.className = 'icon-btn'; btn.id = 'fullStage'; btn.type = 'button';
  const close = doc.getElementById('closeStage');
  if (close && close.parentNode) close.parentNode.insertBefore(btn, close);

  let full = false, pending = 0;
  function paint() {
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${full ? ICON_OUT : ICON_IN}</svg>`;
    btn.title = full ? 'Leave full screen (F11 or Esc)' : 'Full screen (F11)';
    btn.setAttribute('aria-label', btn.title); btn.setAttribute('aria-pressed', String(full));
  }
  function setFull(on) {
    on = !!on; clearTimeout(pending); pending = 0;
    if (on === full) return;
    full = on; body.classList.toggle('full', on); paint();
    if (A && A.emit) A.emit('full', { full: on });
  }
  function toggle(want) {
    const on = typeof want === 'boolean' ? want : !full;
    if (on === full) return;
    chime(on ? 'open' : 'close', btn);
    if (inHost) {
      send(on ? 'full' : 'unfull');
      // an older host has no full screen: say nothing back, so nothing changes
      return;
    }
    try {
      if (on) { const r = doc.documentElement.requestFullscreen && doc.documentElement.requestFullscreen(); if (r && r.catch) r.catch(() => setFull(false)); }
      else if (doc.fullscreenElement) doc.exitFullscreen().catch(() => {});
      else setFull(false);
    } catch { /* fullscreen not allowed here */ }
  }
  paint();
  btn.addEventListener('click', e => { e.stopPropagation(); toggle(); });
  doc.addEventListener('fullscreenchange', () => { if (!inHost) setFull(!!doc.fullscreenElement); });

  /* ---- host messages ---- */
  if (inHost) {
    window.chrome.webview.addEventListener('message', e => {
      const d = typeof e.data === 'string' ? e.data : '';
      if (d === 'glass:on') body.classList.remove('solid');
      else if (d === 'glass:off') body.classList.add('solid');
      else if (d === 'full:1') setFull(true);
      else if (d === 'full:0') setFull(false);
    });
    send('glass');                                     // ask once, in case the page loaded after the host's 'glass:*'
  }

  /* ---- keys: F11 toggles, Esc leaves full screen before it closes the app (capture phase, ahead of the main handler) ---- */
  const typing = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  doc.addEventListener('keydown', e => {
    if (!stageOpen() || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
    if (e.key === 'F11') { e.preventDefault(); e.stopImmediatePropagation(); toggle(); return; }
    if (e.key === 'Escape' && full && !typing(e.target)) {
      const menuOpen = typeof menuFor !== 'undefined' && menuFor;            // the send menu closes first (main handler)
      if (menuOpen) return;
      e.preventDefault(); e.stopImmediatePropagation(); toggle(false);
    }
  }, true);

  /* ---- double-click the empty header (title area) toggles; no window drag while full ---- */
  let last = 0, lx = 0, ly = 0;
  doc.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !stageOpen()) return;
    const t = e.target, head = doc.querySelector('#stage > header');
    const emptyHead = head && (t === head || (t.closest && t.closest('.htitle') && head.contains(t)));
    if (!emptyHead) { last = 0; return; }
    const now = e.timeStamp, dbl = now - last < 420 && Math.abs(e.clientX - lx) < 8 && Math.abs(e.clientY - ly) < 8;
    last = dbl ? 0 : now; lx = e.clientX; ly = e.clientY;
    if (dbl || full) e.stopImmediatePropagation();      // the main header handler would start a window drag
    if (dbl) toggle();
  }, true);

  /* ---- leaving the app leaves full screen ---- */
  if (A && A.on) A.on('stage', d => {
    if (d && d.open) return;
    if (!inHost && doc.fullscreenElement) { try { doc.exitFullscreen().catch(() => {}); } catch {} }
    setFull(false);                                    // the host also leaves full screen on peek / hide
  });
})();
