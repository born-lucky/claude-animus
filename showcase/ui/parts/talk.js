/* ===== TALK ===== owner: R4 "Hey Anima" talk panel (board/DECISION.md wave 3).
   One glass panel beside her dock (#animadock), inside Animus. It mirrors what she is doing (listening, thinking, speaking),
   shows what she heard and her line, has Talk (the existing summon path: animaSummon(true) -> GET /api/anima/summon?talk=1),
   a typed box (POST /api/anima/say {text}, the hub path the Anima room uses) and takes dropped cards (Animus.anima.send).
   Opens on the bus event 'talk' {open:true, by} (New > Talk to Anima, the dock's Talk button) and when she starts listening
   while Animus is already open and visible. It never raises, shows or focuses the window: closed / hidden Animus = no panel.
   Closes on its x, Esc, 'talk' {open:false}, or when the window closes. Opened by her listening (not by you): it folds itself
   away 9 s after she is done, unless you touched it.
   Her state comes from the shell's own hub stream (an.es on /api/anima/events: no second connection). Read from it:
     the shell's state (an.state via the 'anima' bus events) and her last line (an.lastLine), plus the stable hub events the
     board asked the avatar team for: {type:'state', state}, {type:'heard', text}, {type:'say', text}; until those exist,
     {type:'user', via:'voice', text} counts as heard.
   Sounds: talk-open, talk-close (parts/sound.js), send on a typed message.
   Animus.talk = { open(by?), close(), toggle(), isOpen() }
   ============================================================================================ */
(() => {
  'use strict';
  const A = window.Animus; if (!A || !A.on) return;
  const ui = A.ui || {};
  const S = { open: false, by: '', auto: false, touched: false, heard: '', heardVia: '', line: '', shellLine: null, stable: '', stableAt: 0, foldT: 0, tickT: 0, sending: false };
  const LABEL = { rest: 'Resting', idle: 'Here with you', thinking: 'Thinking', speaking: 'Speaking', listening: 'Listening' };
  const HINT = 'Say “Hey Anima”, press Talk, or write to her. Drop a card here to hand it over.';
  const STABLE_MS = 90000;                                                  // a stable {type:'state'} event wins over the shell's guess for this long

  // the shell's top-level names are global lexical bindings: read them only when they are there
  const an_ = () => (typeof an === 'undefined' ? null : an);
  const mode_ = () => (typeof mode === 'undefined' ? '' : mode);
  const icon = k => { try { return (typeof I === 'object' && I[k]) || ''; } catch (e) { return ''; } };
  const play = (n, el) => { try { if (ui.play) ui.play(n, el || null); } catch (e) { console.warn('[talk] sound', n, e); } };
  const toast = (t, o) => { try { if (ui.toast) ui.toast(t, o); } catch (e) { console.warn('[talk] toast', e); } };
  const reduced = () => { try { return ui.reduced ? !!ui.reduced() : matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const visible = () => mode_() === 'stage' && !document.hidden;
  const clip = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };

  /* ---------- the panel ---------- */
  const el = document.createElement('section');
  el.id = 'talkpanel'; el.className = 'tk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Talk to Anima'); el.dataset.state = 'rest';
  el.innerHTML = `<div class="tk-head">
      <span class="tk-orb" aria-hidden="true"><i></i><i></i></span>
      <span class="tk-who"><b class="tk-name">Anima</b><span class="tk-st" aria-live="polite">Resting</span></span>
      <button type="button" class="icon-btn tk-x" data-tk="close" title="Close">${icon('x')}</button>
    </div>
    <div class="tk-body">
      <div class="tk-heard" hidden><small>You said</small><span></span></div>
      <p class="tk-line"></p>
      <button type="button" class="tk-copy" data-tk="copy" title="Copy" aria-label="Copy what she said" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 5.5h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zM3.5 10.5h-.2a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .8-.8h6.4a.8.8 0 0 1 .8.8v.2"/></svg></button>
      <span class="tk-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
    </div>
    <form class="tk-foot" autocomplete="off">
      <button type="button" class="tk-mic" data-tk="talk" title="She comes to your desktop and listens">${icon('mic')}<span>Talk</span></button>
      <input class="tk-in" maxlength="2000" spellcheck="true" placeholder="Write to Anima" aria-label="Write to Anima">
      <button type="submit" class="icon-btn tk-send" title="Send">${icon('send')}</button>
    </form>`;
  el.inert = true;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  const st = $('.tk-st'), heardEl = $('.tk-heard'), lineEl = $('.tk-line'), inp = $('.tk-in'), mic = $('.tk-mic'), nameEl = $('.tk-name');

  // beside the dock: the sidebar's right edge + a gap, bottoms aligned with the dock. No dock on screen (sidebar hidden): the window's bottom-left corner.
  function place() {
    const d = document.getElementById('animadock'), r = d && d.getBoundingClientRect(), sd = document.getElementById('side'), sr = sd && sd.getBoundingClientRect(), gap = 12;
    const on = r && r.width > 4 && r.height > 4;
    const left = on ? Math.max(r.right, sr && sr.width > 4 ? sr.right : 0) + gap : 16, bottom = on ? Math.max(12, innerHeight - r.bottom) : 16;
    el.style.left = Math.round(left) + 'px'; el.style.bottom = Math.round(bottom) + 'px';
    el.style.width = Math.round(Math.max(260, Math.min(360, innerWidth - left - 16))) + 'px';
  }

  /* ---------- what she is doing ---------- */
  function stateNow() {
    if (S.stable && Date.now() - S.stableAt < STABLE_MS) return S.stable;
    const a = an_(); return a ? a.state || 'rest' : 'rest';
  }
  const put = (e, t) => { if (e.textContent !== t) e.textContent = t; };       // unchanged words are left alone, so marked text stays marked
  function render() {
    const a = an_(), s = stateNow(), sum = a && a.sum;
    if (a && a.lastLine !== S.shellLine) { S.shellLine = a.lastLine; if (a.lastLine) S.line = a.lastLine; }
    el.dataset.state = s;
    const phase = sum && sum.phase && sum.phase !== 'idle' ? sum.phase : '';
    el.dataset.phase = phase;
    st.textContent = phase ? sum.text || '' : LABEL[s] || 'Resting';
    mic.classList.toggle('busy', phase === 'calling');
    mic.querySelector('span').textContent = phase === 'calling' ? 'Calling…' : phase === 'fail' ? 'Try again' : s === 'listening' ? 'Listening' : 'Talk';
    if (a && a.profile && a.profile.name) nameEl.textContent = a.profile.name;
    heardEl.hidden = !S.heard;
    if (S.heard) { heardEl.querySelector('small').textContent = S.heardVia === 'voice' ? 'You said' : S.heardVia === 'card' ? 'You handed her' : 'You wrote'; put(heardEl.querySelector('span'), '“' + clip(S.heard, 220) + '”'); }
    put(lineEl, S.line ? '“' + clip(S.line, 320) + '”' : s === 'listening' ? 'Listening…' : s === 'thinking' ? 'Thinking…' : S.heard ? '' : HINT); $('.tk-copy').hidden = !S.line;
    lineEl.classList.toggle('hint', !S.line); lineEl.hidden = !lineEl.textContent;
    if (S.open && S.auto && !S.touched) foldLater(s);
  }
  // opened by her listening: folds away once she is done, unless you touched it
  function foldLater(s) {
    clearTimeout(S.foldT);
    if (s === 'idle' || s === 'rest') S.foldT = setTimeout(() => { if (S.open && S.auto && !S.touched && ['idle', 'rest'].includes(stateNow())) close('fold'); }, 9000);
  }

  // the shell's hub stream: one extra listener on the same EventSource (it is replaced on reconnect / visibility: look again)
  const hooked = new WeakSet();
  function hookStream() {
    const a = an_(), es = a && a.es; if (!es || hooked.has(es)) return;
    hooked.add(es); es.addEventListener('message', onHub);
  }
  function onHub(e) {
    let m = null; try { m = JSON.parse(e.data); } catch (err) { return; }
    if (!m || typeof m !== 'object') return;
    const ty = String(m.type || '').toLowerCase(), text = typeof m.text === 'string' ? m.text : '';
    if (ty === 'state' && typeof m.state === 'string') { const k = m.state.toLowerCase(); if (LABEL[k]) { S.stable = k; S.stableAt = Date.now(); } }
    else if (ty === 'heard' && text.trim()) { S.heard = text; S.heardVia = 'voice'; S.line = ''; }
    else if (ty === 'user' && text.trim()) { S.heard = text; S.heardVia = m.via === 'voice' ? 'voice' : 'typed'; if (m.via === 'voice') S.line = ''; }
    else if (ty === 'say' && text.trim()) S.line = text;
    else if (ty === 'divider') { S.heard = ''; S.line = ''; }
    else return;
    if (S.open) render();
    if (ty === 'state' && S.stable === 'listening') autoOpen();
  }
  function autoOpen() { if (!S.open && visible()) open('listen'); }

  /* ---------- open / close ---------- */
  function open(by) {
    if (!visible()) return false;                                       // never raises the window: closed Animus, no panel
    const was = S.open; by = by || 'api';
    S.by = by; if (!was) { S.auto = by === 'listen'; S.touched = false; } else if (by !== 'listen') S.auto = false;
    const a = an_();
    if (a && !a.active && typeof animaStart === 'function') { try { animaStart(); } catch (e) { console.warn('[talk] start', e); } }
    hookStream(); place(); render();
    if (!was) {
      S.open = true; el.inert = false; el.classList.remove('off');
      el.classList.toggle('rm', reduced()); el.classList.add('on');
      play('talk-open', el);
      clearInterval(S.tickT); S.tickT = setInterval(() => { hookStream(); if (S.open) place(); }, 2000);
      A.emit('talk-panel', { open: true, by });
    }
    if (by !== 'listen') { try { inp.focus({ preventScroll: true }); } catch (e) { console.warn('[talk] focus', e); } }
    return true;
  }
  function close(why, quiet) {
    if (!S.open) return false;
    S.open = false; S.auto = false; clearTimeout(S.foldT); clearInterval(S.tickT);
    if (el.contains(document.activeElement)) { try { document.activeElement.blur(); } catch (e) { console.warn('[talk] blur', e); } }
    el.classList.remove('on'); el.classList.add('off'); el.inert = true;
    if (!quiet) play('talk-close', el);
    A.emit('talk-panel', { open: false, by: why || 'api' });
    return true;
  }

  /* ---------- talk, write, drop ---------- */
  function talk() {
    S.touched = true;
    if (typeof animaSummon !== 'function') return toast('Talk is not available right now');
    animaSummon(true, mic).then(render, e => console.error('[talk] summon', e));
    render();
  }
  async function write() {
    const text = inp.value.trim(); if (!text || S.sending) return;
    S.touched = true; S.sending = true; el.classList.add('sending');
    let r = null; try { r = await (ui.api ? ui.api('/api/anima/say', { text }) : null); } catch (e) { console.warn('[talk] say', e); }
    S.sending = false; el.classList.remove('sending');
    if (r && r.ok) { inp.value = ''; S.heard = text; S.heardVia = 'typed'; S.line = r.say || '';   /* INSTANT-1 instant command line */ play('send', el); render(); }
    else toast(r && r.error === 'hub-down' ? 'Anima is not running' : 'Could not send');
  }
  function sendCard(p) {
    S.touched = true;
    const s = A.anima && A.anima.send;
    if (typeof s !== 'function') { toast('Could not send'); return false; }
    return Promise.resolve(s(p, 'tab')).then(ok => { if (ok) { S.heard = String(p.title || 'a card'); S.heardVia = 'card'; S.line = ''; render(); } return ok; });
  }
  const takes = p => !!p && !!p.kind && (p.kind !== 'commit' || !!(p.repo && p.hash)) && (p.kind !== 'item' || !!p.id);
  const target = () => A.drop.target(el, { accepts: takes, label: 'Send to Anima', onDrop: p => sendCard(p) });
  if (A.drop && A.drag) target();
  else if (A.drop) { const off = A.on('drop-target', () => { if (!A.drag) return; off(); target(); }); }

  el.addEventListener('click', e => {
    const b = e.target.closest('[data-tk]'); if (!b) return;
    if (b.dataset.tk === 'close') close('x');
    else if (b.dataset.tk === 'talk') talk();
    else if (b.dataset.tk === 'copy' && S.line) navigator.clipboard.writeText(S.line).then(() => toast('Copied'), () => toast('Could not copy'));
  });
  el.addEventListener('submit', e => { e.preventDefault(); write(); });
  el.addEventListener('pointerdown', () => { S.touched = true; clearTimeout(S.foldT); });
  el.addEventListener('keydown', e => { S.touched = true; if (e.key !== 'Escape') e.stopPropagation(); });   // typing here is never an app shortcut
  // Esc closes the panel first (before the shell's Esc closes the window); a drag in flight keeps its own Esc
  addEventListener('keydown', e => {
    if (!S.open || e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (A.drag && A.drag.active && A.drag.active()) return;
    const t = e.target, field = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !el.contains(t);
    if (field) return;
    e.preventDefault(); e.stopPropagation(); close('esc');
  }, true);
  addEventListener('resize', () => { if (S.open) place(); }, { passive: true });

  /* ---------- the bus ---------- */
  A.on('talk', d => { if (d && d.open === false) close(d.by || 'event'); else open((d && d.by) || 'event'); });
  A.on('anima', d => {
    if (!d) return;
    if (d.type === 'state') { if (S.open) render(); if (d.state === 'listening' && !(S.stable && Date.now() - S.stableAt < STABLE_MS)) autoOpen(); }
    else if (d.type === 'summon' || d.type === 'name') { if (S.open) render(); }
    hookStream();
  });
  A.on('stage', d => { if (!d || !d.open) close('stage', true); });
  A.on('hidden', () => close('hidden', true));
  A.on('side', () => { if (S.open) requestAnimationFrame(place); });
  A.on('view', () => { if (S.open) requestAnimationFrame(place); });

  A.talk = { open: by => open(by || 'api'), close: () => close('api'), toggle: () => (S.open ? close('api') : open('api')), isOpen: () => S.open };
})();
