// owner: "Make Animus more user friendly" (Dec 19). One box to get anywhere and do anything.
//
// A "Find or do anything" button sits at the top of the sidebar. It (or the / key in a section without its own search,
// or the ? key anywhere) opens a small glass box that lists, in plain words:
//   - who needs you right now (Studio's agents in state needs-you), Enter opens them in Studio
//   - every place in the app, with one line on what it is for
//   - things to do: talk to Anima, bring her to the desktop, a new note / to-do, settings, hide the sidebar
//   - what you typed, as an action: "Remind me ..." (Mind parses the time), "Ask Anima ...", "Search notes for ..."
// Arrow keys move, Enter runs, Esc closes. It never takes focus by itself and binds no Ctrl/Shift keys.
// It also gives every sidebar place a tooltip that says what the place is for (Animus.shell.DESC).
(() => {
  const A = window.Animus; if (!A || !A.ui) return;
  const { $, esc, api, getJSON, toast, play } = A.ui, I = A.ui.icons || {};
  const icon = k => k === 'gear' ? (($('#gear') || {}).innerHTML || '') : (A.ui.icon ? A.ui.icon(k) : '') || '';

  const DESC = {
    feed: 'Everything new from your chats, notes and work, newest first',
    saved: 'Only the things you saved for later',
    mind: 'Reminders, to-dos, habits and what to remember',
    notes: 'Your Obsidian notes, and notes Animus made',
    gallery: 'Pictures, files and links your chats made',
    board: 'Pin things side by side and work on several at once',
    agents: 'Every Claude working right now, and who needs you',
    studio: 'Every project and what your workers are doing',
    changes: 'Versions of your projects, who made them and what changed',
    usage: 'How much Claude you used and what it cost',
    anima: 'Her room, and your chat with her',
  };
  const PLACES = [
    ['feed', 'Feed', 'feed', 'home start timeline new'],
    ['saved', 'Saved', 'save', 'kept later bookmarks'],
    ['history', 'History', 'refresh', 'what changed update version older back undo ui'],
    ['mind', 'Mind', 'mind', 'reminders todo to-do habits goals remember review'],
    ['notes', 'Notes', 'note', 'obsidian vault write'],
    ['gallery', 'Gallery', 'grid', 'images pictures files outputs links'],
    ['board', 'Board', 'pin', 'pin workspace windows grid side by side several'],
    ['agents', 'Studio · Now', 'studio', 'workers agents claude chats sessions needs you running'],
    ['changes', 'Studio · Changes', 'studio', 'versions commits git history projects'],
    ['usage', 'Studio · Usage', 'studio', 'cost tokens money spend'],
    ['studio', 'Studio · Projects', 'studio', 'projects overview workers'],
    ['anima', 'Anima', 'chat', 'her room chat avatar'],
  ];

  // ---- the sidebar: tooltips that say what each place is for, and the Find button ----
  if (A.shell) A.shell.DESC = DESC;
  const PLACE_TIP = { feed: DESC.feed, mind: DESC.mind, notes: DESC.notes, gallery: DESC.gallery, board: DESC.board, studio: 'Your Claude workers, versions and usage', anima: DESC.anima };
  const tips = () => document.querySelectorAll('#tabs [data-view]').forEach(b => {
    const t = PLACE_TIP[b.dataset.view]; if (t && b.title !== t) { b.title = t; b.setAttribute('aria-label', (b.textContent || '').trim() || b.dataset.view); }
  });
  const tabs = $('#tabs');
  if (tabs) { new MutationObserver(tips).observe(tabs, { childList: true }); tips(); }

  const side = $('#side');
  const btn = document.createElement('button');
  btn.className = 'findbtn'; btn.id = 'findbtn'; btn.type = 'button';
  btn.title = 'Find a place or a chat, or type what you want done (press ?)';
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Find or do…</span><kbd>?</kbd>`;
  if (side && tabs) side.insertBefore(btn, tabs);

  // ---- the box ----
  const box = document.createElement('div');
  box.className = 'findbox hidden'; box.id = 'findbox';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Find or do anything');
  box.innerHTML = `<div class="findpanel">
      <label class="findin"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="findq" autocomplete="off" spellcheck="false" placeholder="Go somewhere, or type: remind me to stretch at 7pm"></label>
      <div class="findlist" id="findlist" role="listbox"></div>
      <div class="findfoot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
    </div>`;
  document.body.appendChild(box);
  const q = $('#findq'), list = $('#findlist');
  const S = { open: false, rows: [], i: 0, needs: [], needsAt: 0 };

  const go = (v, arg) => { try { A.go(v, arg); } catch (e) { console.error('[find] go', e); } };
  const anima = what => { try { if (typeof animaAct === 'function') return animaAct(what); } catch (e) { console.error('[find] anima', e); } go('anima'); };

  async function loadNeeds() {
    if (Date.now() - S.needsAt < 8000) return;
    S.needsAt = Date.now();
    try {
      const j = await getJSON('/api/agents');
      S.needs = ((j && j.agents) || []).filter(a => a.state === 'needs-you' && a.kind !== 'helper').slice(0, 6);
    } catch (e) { console.warn('[find] agents', e); S.needs = []; }
    if (S.open) draw();
  }

  function actions(text) {
    const out = [
      { k: 'talk', label: 'Talk to Anima', sub: 'She comes to your desktop and listens', ic: 'mic', words: 'talk speak voice listen', run: () => anima('talk') },
      { k: 'summon', label: 'Bring Anima to your desktop', sub: 'She appears on your screen', ic: 'spark', words: 'summon show avatar desktop', run: () => anima('summon') },
      { k: 'newchat', label: 'New conversation with Anima', sub: 'Start fresh', ic: 'chat', words: 'new conversation reset', run: () => anima('new') },
    ];
    let creates = [];
    try { creates = A.creates.list().filter(c => c.id !== 'talk'); } catch (e) { console.warn('[find] creates', e); }
    for (const c of creates) out.push({ k: 'create:' + c.id, label: c.label, sub: 'Opens it right away', ic: c.id === 'note' ? 'note' : c.id === 'task' ? 'task' : 'plus', words: 'new make create add ' + c.label,
      run: () => { const e = A.shell && A.shell.creates && A.shell.creates.get(c.id); if (e) e.run(); } });
    out.push({ k: 'settings', label: 'Settings', sub: 'Sounds, colour, what may pop up', ic: 'gear', words: 'settings options preferences sound colour accent',
      run: () => { const g = $('#gear'); if (g) g.click(); } });
    const off = document.body.classList.contains('side-off');
    out.push({ k: 'side', label: off ? 'Show the sidebar' : 'Hide the sidebar', sub: 'More room for what you are looking at', ic: 'sidebar', words: 'sidebar hide show room',
      run: () => A.side(off) });
    if (text) {
      const t = text.trim(), rem = /^(remind me|remember|don'?t let me forget)/i.test(t);
      out.unshift(
        { k: 'remind', label: rem ? t : `Remind me to ${t}`, sub: 'Mind keeps it and Anima reminds you. Add a time like "at 7pm" or "every morning".', ic: 'task', typed: true,
          run: async () => { const body = rem ? t : `remind me to ${t}`; let r = null; try { r = await api('/api/mind/remind', { text: body }); } catch (e) { console.warn('[find] remind', e); }
            toast(r && r.ok ? (r.said || 'Got it, I will remind you') : 'Mind is not available right now'); } },
        { k: 'ask', label: `Ask Anima: ${t}`, sub: 'She answers in her chat', ic: 'chat', typed: true,
          run: async () => { let r = null; try { r = await api('/api/anima/say', { text: t }); } catch (e) { console.warn('[find] ask', e); }
            if (r && r.ok) { toast('Sent to Anima'); go('anima'); } else toast(r && r.error === 'hub-down' ? 'Anima is not running' : 'Could not send'); } },
        { k: 'pin', label: `Pin to Board: ${t}`, sub: 'A sticky note on your Board', ic: 'pin', typed: true,
          run: () => { if (A.board) { A.board.add({ kind: 'sticky', title: t.slice(0, 60), text: t }); go('board'); } } },
        { k: 'notes', label: `Search notes for “${t}”`, sub: 'In your Obsidian vault', ic: 'note', typed: true,
          run: () => { go('notes'); setTimeout(() => { const s = $('#q'); if (s && !document.body.classList.contains('nosearch')) { s.value = t; s.dispatchEvent(new Event('input', { bubbles: true })); } }, 420); } },
      );
    }
    return out;
  }

  // a word match: every word typed appears somewhere in the label, the line under it or its extra words
  const hit = (r, words) => { if (!words.length) return true; const hay = `${r.label} ${r.sub || ''} ${r.words || ''}`.toLowerCase(); return words.every(w => hay.includes(w)); };

  function rowsFor(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const groups = [];
    const needs = S.needs.map(a => ({ k: 'need:' + a.id, label: a.name || a.title || 'A chat', sub: a.waitingFor || a.doing || 'Waiting for your answer', ic: 'chat', need: true,
      words: `needs you ${a.project || ''} ${a.task || ''}`, run: () => go('agents', { id: a.id }) })).filter(r => hit(r, words));
    if (needs.length) groups.push(['Needs you', needs]);
    const places = PLACES.map(([v, label, ic, w]) => ({ k: 'go:' + v, label, sub: DESC[v], ic, words: w, run: () => go(v) })).filter(r => hit(r, words));
    const acts = actions(text);
    const typed = acts.filter(r => r.typed), rest = acts.filter(r => !r.typed && hit(r, words));
    if (places.length) groups.push(['Go to', places]);
    if (rest.length) groups.push(['Do', rest]);
    if (typed.length) groups.push([places.length || rest.length || needs.length ? 'Or with what you typed' : 'With what you typed', typed]);
    return groups;
  }

  function draw() {
    const groups = rowsFor(q.value);
    S.rows = groups.flatMap(([, rs]) => rs);
    if (S.i >= S.rows.length) S.i = Math.max(0, S.rows.length - 1);
    let n = 0;
    list.innerHTML = groups.map(([h, rs]) => `<div class="findgrp">${esc(h)}</div>` + rs.map(r => {
      const i = n++;
      return `<button type="button" role="option" class="findrow ${i === S.i ? 'on' : ''} ${r.need ? 'need' : ''}" data-i="${i}" aria-selected="${i === S.i}">
        <span class="fi">${icon(r.ic)}</span><span class="ft"><b>${esc(r.label)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>${r.need ? '<span class="ftag">Needs you</span>' : ''}</button>`;
    }).join('')).join('') || `<div class="findnone">Nothing here by that name.</div>`;
    const on = list.querySelector('.findrow.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }

  function open(prefill) {
    if (S.open) { q.focus(); return; }
    S.open = true; S.i = 0; q.value = prefill || '';
    box.classList.remove('hidden'); btn.classList.add('on');
    draw(); loadNeeds();
    requestAnimationFrame(() => q.focus());
    play('menu-open', btn);
  }
  function close(quiet) {
    if (!S.open) return false;
    S.open = false; box.classList.add('hidden'); btn.classList.remove('on');
    if (!quiet) play('menu-close');
    return true;
  }
  function run(i) {
    const r = S.rows[i]; if (!r) return;
    close(true); play('tap', btn);
    try { const p = r.run(); if (p && p.catch) p.catch(e => console.error('[find] run', e)); } catch (e) { console.error('[find] run ' + r.k, e); }
  }

  btn.addEventListener('click', () => (S.open ? close() : open()));
  q.addEventListener('input', () => { S.i = 0; draw(); });
  q.addEventListener('keydown', e => {
    e.stopPropagation();                                                    // typing here is never an app shortcut
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); S.i = Math.min(S.rows.length - 1, S.i + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); S.i = Math.max(0, S.i - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(S.i); }
  });
  list.addEventListener('pointermove', e => { const b = e.target.closest('.findrow'); if (b && +b.dataset.i !== S.i) { S.i = +b.dataset.i; list.querySelectorAll('.findrow').forEach(x => { const on = +x.dataset.i === S.i; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); }); } });
  list.addEventListener('click', e => { const b = e.target.closest('.findrow'); if (b) run(+b.dataset.i); });
  box.addEventListener('pointerdown', e => { if (e.target === box) close(); });

  // keys: / opens it where the section has no search box of its own; ? opens it anywhere. Never inside a field.
  addEventListener('keydown', e => {
    const t = e.target;
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    let st = null; try { st = A.state(); } catch (err) { console.warn('[find] state', err); }
    if (!st || st.mode !== 'stage') return;
    if (S.open && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    const own = document.body.classList.contains('nosearch') === false;
    if ((e.key === '/' && !own) || e.key === '?') { e.preventDefault(); e.stopImmediatePropagation(); open(); }
  }, true);
  A.on('stage', d => { if (!d || !d.open) close(true); });
  A.on('view', () => close(true));

  A.find = { open, close, isOpen: () => S.open };
})();
