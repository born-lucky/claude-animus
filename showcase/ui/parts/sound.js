// owner: S2 "Sound table" (board/DECISION.md wave 2). Before: Wave-2 SOUND task (T10). Must honour conf.sound.
/* ============================================================================================
   The Animus sound family. One key (D major), one glass timbre, a different voice for each kind
   of thing you touch. Files: /ui/sounds/fx-*.wav (original, synthesized; see sounds/CREDITS.md).

   ONE TABLE (SOUND below): every action name a part may pass to play(name, el) maps to a file
   (fx-<file>.wav) or to an explicit 'none'. tools/test-sound.mjs checks that every play() name used in
   ui/index.html and ui/parts/*.js is in it and that every file it names exists.

   play(name, el) in the main script routes here. We pick the sound from
     1. the name, when the table has it ('tap' alone is vague: see 2)
     2. otherwise the element's role (el, or the element the pointer/key last touched):
        nav item, chip, toggle (on/off by its state after the click), star, save, send, menu, primary/secondary button
   Buttons inside #stage that never call play() get their role sound from a delegated click listener
   (only when nothing else played for that click, so nothing doubles). Hover: a whisper, rate-limited.

   Rules:
   - conf.sound === false mutes everything.
   - Outside the open app only the peek sounds play (arrive, tap, close), exactly as before.
   - Quiet gate: a sound the owner did not cause (no pointer or key of theirs in the last second) is silent
     unless the gate says clear: GET /api/quiet {clear}, polled every 2.5 s (10 s while the window is hidden),
     or an SSE message {type:'quiet'|'gate', clear}. No answer yet, or no answer at all = busy (fails closed).
     Sounds from the owner's own click, key, drag or hover are never gated.
   - Winter bells: arrive, save, done and nudge swap to their sleigh-bell twins (fx-*-bells.wav) while on.
     Animus.soundBells() -> bool, Animus.soundBells(true|false) sets it (localStorage 'animus.bells'; also
     conf.ui.bells once the server keeps that key). Default: on from Dec 1 to Jan 6, off otherwise.
     Event 'bells' {on} on each change (the Settings panel can draw its switch from soundBells()).
   Debug: localStorage['animus.sounddebug']='1' or ?sounddebug logs every decision to the console and to Animus.soundLog.
   ============================================================================================ */
(() => {
  const A = window.Animus; if (!A) return;
  const ROOT = '/ui/sounds/';
  // action name -> file (fx-<file>.wav) | 'none'. Keys are what parts pass to play(); the role finder below returns keys too.
  const SOUND = {
    // the app and the peek card (the motion is timed to open / close / arrive / tap)
    open: 'open', close: 'close', arrive: 'arrive', new: 'arrive', peek: 'arrive', catchup: 'arrive', tap: 'tap', press: 'tap',
    // touching things
    hover: 'hover', type: 'type', key: 'type', rename: 'type', renamed: 'save',
    nav: 'nav', view: 'nav', section: 'nav', go: 'nav',
    chip: 'chip', filter: 'chip', select: 'chip', step: 'chip',
    'toggle-on': 'toggle-on', on: 'toggle-on', 'toggle-off': 'toggle-off', off: 'toggle-off',
    primary: 'primary', secondary: 'secondary', button: 'secondary',
    'menu-open': 'menu-open', menu: 'menu-open', expand: 'menu-open', 'menu-close': 'menu-close', collapse: 'menu-close',
    copy: 'copy', copied: 'copy', remove: 'remove', delete: 'remove',
    save: 'save', saved: 'save', pin: 'save', unsave: 'toggle-off', unpin: 'toggle-off',
    star: 'star', best: 'star', sparkle: 'star', unstar: 'toggle-off',
    error: 'error', fail: 'error', warn: 'error',
    // the shell's header and sidebar
    back: 'back', forward: 'forward', side: 'side', 'side-open': 'side', 'side-close': 'side',
    // sending and landing
    send: 'send', sent: 'send', drop: 'drop', landed: 'drop', land: 'drop',
    // drag and drop (parts/drag.js)
    pick: 'pick', lift: 'pick', 'drag-start': 'pick', place: 'place', 'drag-drop': 'place', put: 'place',
    return: 'return', 'drag-cancel': 'return', cancel: 'return',
    'drag-over': 'none', 'drag-enter': 'none', 'drag-leave': 'none', 'drag-move': 'none',
    // Anima: summon, listen, talk, reply
    summon: 'summon', 'summon-ok': 'summon', 'summon-fail': 'summon-fail', 'summon-call': 'summon-call', calling: 'summon-call',
    listen: 'listen-start', 'listen-start': 'listen-start', 'speech-start': 'listen-start', 'mic-on': 'listen-start', talk: 'listen-start',
    'listen-end': 'listen-stop', 'listen-stop': 'listen-stop', 'speech-end': 'listen-stop', 'mic-off': 'listen-stop',
    'talk-open': 'talk-open', 'talk-close': 'talk-close', thinking: 'none', speaking: 'none', heard: 'none',
    reply: 'reply', 'anima-reply': 'reply', message: 'reply',
    // Mind: to-dos, goals, memories, nudges, review sessions
    done: 'done', 'task-done': 'done', check: 'done', undone: 'toggle-off', goal: 'goal', milestone: 'goal',
    remember: 'remember', remembered: 'remember', 'grade-good': 'remember', resurface: 'remember',
    forgot: 'forgot', forget: 'forgot', forgotten: 'forgot', 'grade-again': 'forgot',
    nudge: 'nudge', reminder: 'nudge', due: 'nudge', reveal: 'reveal', show: 'reveal', 'session-end': 'session-end',
    // agents (Studio > Now)
    'agent-needs': 'agent-needs', 'needs-you': 'agent-needs', 'agent-done': 'agent-done', 'agent-finished': 'agent-done',
    'agent-start': 'none', 'agent-line': 'none', 'agent-working': 'none', stop: 'secondary',
    // explicitly silent
    none: 'none', silent: 'none', mute: 'none', scroll: 'none', tick: 'none', progress: 'none', sse: 'none',
  };
  const BELLS = { arrive: 'arrive-bells', save: 'save-bells', done: 'done-bells', nudge: 'nudge-bells' };   // winter twins
  const FILES = [...new Set(Object.values(SOUND).filter(f => f !== 'none'))];
  const fileOf = name => Object.prototype.hasOwnProperty.call(SOUND, name) ? SOUND[name] : undefined;
  // loudness is baked into the files (whisper / small / medium / big); this is the one master level
  const MASTER = 0.62;
  const LOCKED = new Set(['open', 'close', 'arrive', 'arrive-bells', 'tap']);   // the motion is timed to these: keep their pitch (and length) steady
  const PEEK_OK = new Set(['arrive', 'tap', 'close']);          // the only sounds the peek card ever made

  const dbg = (() => { try { return localStorage.getItem('animus.sounddebug') === '1' || /[?&]sounddebug\b/.test(location.search); } catch { return false; } })();
  const log = A.soundLog = [];
  const note = (req, out, why, played) => {
    const e = { t: Math.round(performance.now()), req, sound: out, why, played };
    log.push(e); if (log.length > 200) log.shift();
    if (dbg) console.debug('[sound]', req, '->', out, `(${why})`, played ? '' : '[silent]');
  };

  /* ---------- Web Audio: decode once, small voice pool ---------- */
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, out = null;
  const bufs = {};
  const voices = [];                                 // {src, name, t}
  const MAX_VOICES = 8, MAX_SAME = 3;
  function ensureCtx() {
    if (ctx || !AC) return ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); out = ctx.createGain(); out.gain.value = MASTER; out.connect(ctx.destination); } catch { ctx = null; }
    return ctx;
  }
  // Loading: fetch + decodeAudioData only (no <audio> elements: a media element holds an HTTP connection open and,
  // with the two EventSources, starved Chrome's 6 connections per host so images and /api/anima/* waited).
  // One file at a time, after the page has loaded; the four sounds the motion is timed to go first; a sound asked
  // for before its turn jumps the queue.
  const queue = [], waiters = {};
  let busy = 0, started = false;
  function load(n) {
    if (bufs[n] || !ensureCtx()) return bufs[n];
    bufs[n] = fetch(ROOT + 'fx-' + n + '.wav').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej)))
      .then(b => { bufs[n] = b; (waiters[n] || []).forEach(f => f(b)); delete waiters[n]; return b; })
      .catch(() => { delete bufs[n]; delete waiters[n]; });
    return bufs[n];
  }
  function pump() {
    while (started && busy < 1 && queue.length) {
      const n = queue.shift(); if (bufs[n]) continue;
      busy++; Promise.resolve(load(n)).finally(() => { busy--; pump(); });
    }
  }
  const FIRST = ['arrive', 'tap', 'close', 'open'];
  queue.push(...FIRST, ...FILES.filter(n => !FIRST.includes(n)));
  const queueBells = () => { for (const f of Object.values(BELLS)) if (!bufs[f] && !queue.includes(f)) queue.push(f); pump(); };
  const begin = () => { if (started) return; started = true; ensureCtx(); if (bellsOn()) queueBells(); pump(); };
  if (document.readyState === 'complete') setTimeout(begin, 400); else addEventListener('load', () => setTimeout(begin, 400), { once: true });
  const unlock = () => { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); };
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, unlock, { capture: true, passive: true }));

  // not decoded yet, or the context still waits for a first gesture: play it as soon as it can, if that is soon
  function later(n, vol) {
    let done = false; const t0 = performance.now(), go = () => { if (!done && performance.now() - t0 < 450 && ctx && ctx.state === 'running' && bufs[n] instanceof AudioBuffer) { done = true; raw(n, vol); } };
    if (ctx && ctx.state === 'suspended') ctx.resume().then(go, () => {});
    if (!(bufs[n] instanceof AudioBuffer)) { (waiters[n] = waiters[n] || []).push(go); if (!bufs[n]) { const i = queue.indexOf(n); if (i >= 0) queue.splice(i, 1); load(n); } }
    return false;
  }
  function raw(n, vol = 1) {
    ensureCtx(); const b = bufs[n];
    if (!ctx || ctx.state !== 'running' || !(b instanceof AudioBuffer)) return ctx ? later(n, vol) : false;
    // pool: at most MAX_SAME of one sound, MAX_VOICES in all; the oldest gives way
    const now = ctx.currentTime;
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i].end <= now) voices.splice(i, 1);
    const same = voices.filter(v => v.name === n);
    if (same.length >= MAX_SAME) stopVoice(same[0]);
    if (voices.length >= MAX_VOICES) stopVoice(voices[0]);
    const src = ctx.createBufferSource(); src.buffer = b;
    const spread = LOCKED.has(n) ? 0.006 : 0.02;  // a little life: never twice exactly the same
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * spread;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(g); g.connect(out); src.start(now);
    const v = { src, g, name: n, end: now + b.duration / src.playbackRate.value };
    voices.push(v); src.onended = () => { const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); };
    return true;
  }
  function stopVoice(v) {
    try { const t = ctx.currentTime; v.g.gain.setTargetAtTime(0, t, 0.008); v.src.stop(t + 0.04); } catch {}
    const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1);
  }

  /* ---------- winter bells ---------- */
  let bellsMem = null;
  const inSeason = () => { const d = new Date(), m = d.getMonth(); return m === 11 || (m === 0 && d.getDate() <= 6); };
  function bellsOn() {
    let v = null; try { v = localStorage.getItem('animus.bells'); } catch (e) { v = bellsMem === null ? null : bellsMem ? '1' : '0'; }
    if (v === '1' || v === '0') return v === '1';
    const conf = st().conf || {}; if (conf.ui && typeof conf.ui.bells === 'boolean') return conf.ui.bells;
    return inSeason();
  }

  /* ---------- the quiet gate (unprompted sounds only) ---------- */
  const gate = { clear: false, at: 0 };            // fails closed: no answer = busy
  let gateBusy = false;
  function gateClear() { return gate.clear && performance.now() - gate.at < 8000; }
  function pollGate() {
    if (gateBusy || typeof fetch !== 'function') return;
    gateBusy = true;
    fetch('/api/quiet', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then(j => { gate.clear = !!(j && j.clear === true); gate.at = performance.now(); },
            () => { gate.clear = false; gate.at = performance.now(); })
      .finally(() => { gateBusy = false; });
  }
  const gateEvery = () => (document.hidden && st().mode !== 'peek') ? 10000 : 2500;
  const gateLoop = () => { pollGate(); setTimeout(gateLoop, gateEvery()); };
  setTimeout(gateLoop, 0);
  if (typeof A.on === 'function') A.on('sse', m => { if (m && (m.type === 'quiet' || m.type === 'gate') && typeof m.clear === 'boolean') { gate.clear = m.clear; gate.at = performance.now(); } });

  /* ---------- what was touched last (play() is often called without an element) ---------- */
  let lastEl = null, lastAt = 0, lastKey = '', clickAt = 0, playedSince = 0, sentAt = 0, droppedAt = 0, inputAt = -1e9;
  const RECENT = 450, OWNER_MS = 1000;            // a sound within a second of the owner's own pointer or key is theirs (not gated)
  const touched = e => { if (e.isTrusted !== false) inputAt = performance.now(); };
  ['pointerdown', 'pointerup', 'keydown', 'wheel'].forEach(ev => addEventListener(ev, touched, { capture: true, passive: true }));
  const byOwner = at => at - inputAt < OWNER_MS;
  addEventListener('pointerdown', e => { lastEl = e.target; lastAt = performance.now(); lastKey = ''; }, { capture: true, passive: true });
  addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ' || e.key.startsWith('Arrow')) { lastEl = e.target; lastAt = performance.now(); lastKey = e.key; } }, { capture: true, passive: true });
  addEventListener('drop', () => { droppedAt = performance.now(); }, { capture: true, passive: true });

  const st = () => { try { return A.state() || {}; } catch { return {}; } };
  const isOn = el => el.classList.contains('on') || el.classList.contains('saved') || el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true' || el.checked === true;
  // the element may have been re-rendered by the click: find its twin by its data-* attributes
  function twin(el) {
    if (!el || el.isConnected) return el;
    const ds = Object.entries(el.dataset || {}); if (!ds.length) return null;
    const sel = el.tagName.toLowerCase() + ds.map(([k, v]) => `[data-${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}="${CSS.escape(v)}"]`).join('');
    try { return document.querySelector(sel); } catch { return null; }
  }

  // role of a touched element -> sound (state is read after the click's own handler has run)
  function role(t) {
    if (!t || !t.closest) return null;
    const sw = t.closest('label') && t.closest('label').querySelector('input.switch,input[type=checkbox]');
    const inp = t.matches('input[type=checkbox]') ? t : sw;
    if (inp) return [inp.checked ? 'toggle-on' : 'toggle-off', 'switch'];
    const b = t.closest('button,[role=button],a,.thumb,.chip,[data-view],[data-act],[data-cact],[data-cf],[data-f],[data-aact],[data-chat],#animadock');
    if (!b) return null;
    const d = b.dataset || {}, live = twin(b) || b;
    if (b.closest('#sendmenu')) return d.chat ? ['send', 'send menu: chat'] : ['secondary', 'send menu'];
    if (b.id === 'closeStage') return ['close', 'close button'];
    if (b.id === 'gear') { const s = document.getElementById('settings'); return [s && !s.classList.contains('hidden') ? 'menu-open' : 'menu-close', 'settings']; }
    if (d.aact === 'summon' || d.aact === 'talk' || d.aact === 'retry' || t.closest('#dsum')) return ['summon-call', 'summon button'];
    if (d.view != null || b.closest('#tabs') || b.closest('#animadock')) return ['nav', 'nav item'];
    if (d.cact === 'star' || d.cf === 'star' || b.classList.contains('vstar')) return [isOn(live) ? 'star' : 'toggle-off', 'star'];
    if (d.act === 'pin' || b.id === 'psave' || b.classList.contains('save')) {
      const on = b.closest('.post') || b.id === 'psave' ? isOn(live) : !/Saved/.test(b.textContent);   // the big pane button re-renders later: its text is the old state
      return [on ? 'save' : 'toggle-off', 'save'];
    }
    if (d.act === 'anima' || d.cact === 'send' || d.cf === 'cmpask') return ['send', 'send to Anima'];
    if (d.act === 'sendto' || d.cact === 'sendto') return ['menu-open', 'send menu'];
    if (d.act === 'copy') return ['copy', 'copy'];
    if (d.act === 'remove') return ['remove', 'remove'];
    if (d.cact === 'diff') return [isOn(live) ? 'menu-open' : 'menu-close', 'expand changes'];
    if (d.cact === 'files' || b.classList.contains('vfilesbtn')) {
      const card = live.closest('[data-cid]'), o = card && typeof ch !== 'undefined' && ch.open && ch.open[card.dataset.cid];
      return [o && o.files ? 'menu-open' : 'menu-close', 'expand files'];
    }
    if (d.cact === 'cmp' || b.classList.contains('tog')) return [isOn(live) ? 'toggle-on' : 'toggle-off', 'toggle'];
    if (d.cact === 'rename' || b.classList.contains('vedit')) return ['type', 'rename'];
    if (d.f != null || d.cf != null || b.classList.contains('chip')) return ['chip', 'chip'];
    if (b.classList.contains('thumb') || d.z != null) return ['chip', 'select'];
    if (b.classList.contains('primary')) return ['primary', 'primary button'];
    if (b.matches('.btn,.icon-btn,.pact button,.vlink,button')) return ['secondary', 'button'];
    return null;
  }

  const recently = {};
  // snapshot what was touched now; decide a moment later (see A.sound)
  function capture(name, el) {
    const now = performance.now();
    return { name, el, now, owner: byOwner(now), t: el || (now - lastAt < RECENT ? lastEl : null), key: now - lastAt < RECENT ? lastKey : '', idle: now - lastAt > 250 };
  }
  function resolve(c) {
    const { name, el, now, t } = c;
    const named = fileOf(name);
    if (named && name !== 'tap') return [named, named === 'none' ? 'table: none' : 'by name'];
    // a bare tap: who was touched?
    if (!el && c.idle && (now - sentAt < 2600 || now - droppedAt < 2600)) { sentAt = droppedAt = 0; return ['drop', 'landed on Anima']; }
    if (!el && c.key.startsWith('Arrow') && !(t && t.matches && t.matches('input,textarea'))) return ['chip', 'arrow step'];
    if (!el && c.key === 'Enter' && t && t.matches && t.matches('input,textarea,[contenteditable]')) return ['save', 'confirmed with Enter'];
    const r = role(t);
    if (r) return r;
    if (named) return [named, el ? 'element has no role' : 'nothing touched'];
    return ['tap', 'unknown name (not in the table)'];
  }

  // owner: true = caused by the owner's own pointer or key (never gated); otherwise decided by the time of the request
  function emit(req, el, why0, c, owner) {
    const s = st(), conf = s.conf || {};
    c = c || capture(req, el);
    let [n, why] = why0 ? [fileOf(req) || req, why0] : resolve(c);
    if (n === 'none') return note(req, n, why, false);
    if (bellsOn() && BELLS[n]) n = BELLS[n];
    if (conf.sound === false) return note(req, n, 'muted', false);
    if (s.mode !== 'stage' && !(s.mode === 'peek' && PEEK_OK.has(req)))
      return note(req, n, 'app not open (mode ' + s.mode + ')', false);
    if (!(owner || c.owner) && !gateClear()) { pollGate(); return note(req, n, 'quiet gate busy (not the owner\'s own)', false); }
    const now = performance.now();
    if (recently[n] && now - recently[n] < (n === 'hover' ? 70 : 60)) return note(req, n, 'dedup', false);
    recently[n] = now; playedSince = now;
    if (n === 'send') sentAt = now;
    const ok = raw(n);
    note(req, n, why, ok);
  }

  // play() is usually called before the click's handler has flipped the state (on/off, open/closed) or re-rendered:
  // capture now, decide in a microtask, which runs as soon as that handler returns (well under a millisecond).
  A.sound = (name, el) => { const req = String(name || 'tap'), c = capture(req, el || null); playedSince = c.now; queueMicrotask(() => emit(req, c.el, null, c)); };
  A.soundNames = FILES.slice();
  A.soundTable = () => Object.assign({}, SOUND);                    // action name -> file | 'none' (a copy)
  A.soundBellsTable = () => Object.assign({}, BELLS);
  // what play(name) would use by name alone, bells applied: a file name, 'none', or null when the name is not in the table
  A.soundFor = name => { const f = fileOf(String(name)); if (!f) return null; return f !== 'none' && bellsOn() && BELLS[f] ? BELLS[f] : f; };
  A.soundState = () => ({ ctx: ctx ? ctx.state : 'none', decoded: FILES.filter(n => bufs[n] instanceof AudioBuffer).length, of: FILES.length,
    voices: voices.length, bells: bellsOn(), gate: { clear: gate.clear, age: gate.at ? Math.round(performance.now() - gate.at) : null } });
  A.soundPreview = n => { const f = fileOf(n) || n; return f === 'none' ? false : raw(f); };   // studio / testing: plays regardless of mode
  A.soundBells = on => {
    if (on === undefined) return bellsOn();
    on = !!on; const was = bellsOn();
    try { localStorage.setItem('animus.bells', on ? '1' : '0'); } catch (e) { bellsMem = on; }
    if (on) queueBells();
    const conf = st().conf || {};                                     // the server keeps it only once it knows the key (W1)
    if (conf.ui && 'bells' in conf.ui && conf.ui.bells !== on && A.ui && typeof A.ui.api === 'function')
      Promise.resolve(A.ui.api('/api/conf', { ui: { bells: on } })).catch(e => note('bells', '-', 'conf not saved: ' + (e && e.message), false));
    if (was !== on) A.emit('bells', { on });
    return on;
  };

  /* ---------- buttons in #stage that make no sound of their own ---------- */
  const stage = document.getElementById('stage');
  const CLICKABLE = 'button,[role=button],.chip,.thumb,[data-view],label,input[type=checkbox]';
  addEventListener('click', e => {
    if (!stage || !stage.contains(e.target)) return;
    const t = e.target.closest && e.target.closest(CLICKABLE); if (!t || !stage.contains(t)) return;
    if (t.matches('label') && e.target === t && t.querySelector('input')) return;   // label clicks also click their input: count once
    clickAt = performance.now();
    const at = clickAt;
    setTimeout(() => {                                     // after the app's own handlers: only if nobody played
      if (playedSince >= at) return;
      if (st().mode !== 'stage') return;
      const r = role(t); if (!r) return;
      emit(r[0], t, r[1] + ' (fallback)', null, true);
    }, 0);
  }, true);

  /* ---------- menus closing on their own (Esc, click outside) ---------- */
  const watchHidden = (id, sound) => {
    const el = document.getElementById(id); if (!el) return;
    let was = el.classList.contains('hidden');
    new MutationObserver(() => {
      const now = el.classList.contains('hidden');
      if (now && !was && st().mode === 'stage') emit(sound, el, id + ' closed');
      was = now;
    }).observe(el, { attributes: true, attributeFilter: ['class'] });
  };
  watchHidden('sendmenu', 'menu-close'); watchHidden('settings', 'menu-close');

  /* ---------- hover: a whisper, once per element, rate-limited ---------- */
  const HOVER = '.btn,.chip,.icon-btn,.pact button,#tabs button,.tabs button,.vstar,.vedit,.vlink,.vfilesbtn,.thumb';
  let hovEl = null, hovAt = 0;
  if (stage) stage.addEventListener('pointerover', e => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const b = e.target.closest && e.target.closest(HOVER);
    if (!b || b === hovEl) return;
    hovEl = b;
    const now = performance.now(); if (now - hovAt < 110 || now - playedSince < 160) return;   // never over a click sound
    hovAt = now;
    if (st().mode === 'stage') emit('hover', b, 'hover', null, true);
  });
  if (stage) stage.addEventListener('pointerout', e => { if (hovEl && !hovEl.contains(e.relatedTarget)) hovEl = null; });

  /* ---------- typing: a glass keyclick, whisper-quiet (text fields inside the app only) ---------- */
  let typeAt = 0;
  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target; if (!t || !t.matches || !t.matches('input[type=text],input:not([type]),input[type=search],textarea,[contenteditable=""],[contenteditable=true]')) return;
    if (!(stage && stage.contains(t)) && !t.closest('#sendmenu')) return;
    if (e.key.length !== 1 && e.key !== 'Backspace') return;
    const now = performance.now(); if (now - typeAt < 45) return; typeAt = now;
    if (st().mode === 'stage' && (st().conf || {}).sound !== false) { const ok = raw('type', 0.9); note('keydown', 'type', 'typing', ok); }
  }, true);
})();
