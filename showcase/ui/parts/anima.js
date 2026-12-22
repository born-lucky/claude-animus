// owner: Wave-2 ANIMA task (T3): #animadock, the little glass tile at the foot of the sidebar. Wave 3 R6 "Dock as target".
// She is always there: her live portrait (the one renderer of her room, moved here at 20 fps while another section is on screen,
// or a still snapshot when she is not drawn), her name, what she is doing, Talk and Summon.
// Click: her room. Talk: the talk panel (parts/talk.js, the bus event 'talk' {open:true, by:'dock'}). Summon: she comes to the desktop.
// Drop a card on it (parts/drag.js, Animus.drop.target): it is sent to her. Folded sidebar: the portrait only.
// Needs-you badge: GET /api/agents once when the app opens, then SSE {type:'agents', totals}: Animus.badge('agents', n) and a
// small count on her portrait (click: Studio > Now).
// Animus.anima.send(payload) -> Promise<boolean>: hand any card payload to her (item / commit through sendToAnima, the rest as text
// through POST /api/anima/say {text}). Used here and by the talk panel.
// The engine lives in index.html ("ANIMA: her room" ... "anima portrait"); it talks to this tile with Animus.emit('anima', {...}).
(() => {
  const A = window.Animus, root = document.getElementById('animadock');
  if (!A || !root || typeof an === 'undefined') return;
  const ICON = '/ui/anima-icon-256.png', SNAP = typeof AN_SNAP === 'string' ? AN_SNAP : 'animaSnap';
  const SHORT = { idle: 'With you' };                                     // the dock's line is narrow
  const LABEL = typeof AN_LABEL === 'object' ? AN_LABEL : { rest: 'Resting', idle: 'Here with you', thinking: 'Thinking', speaking: 'Speaking', listening: 'Listening' };

  root.innerHTML = `<div class="adock" id="adock" data-state="rest" data-phase="idle" tabindex="0" role="button" aria-label="Open Anima" title="Open her room. Drop a card here to send it to her.">
      <div class="dport" id="dport"><img class="dsnap" id="dsnap" alt="" draggable="false"><i class="dflash"></i></div>
      <div class="dmeta"><b class="dname" id="dname">Anima</b><span class="dstate"><i class="dbar"></i><span class="dtx" id="dtx">Resting</span></span></div>
      <div class="dacts"><button class="dsum dtalk" id="dtalk" title="Talk to her here">${I.mic}<span>Talk</span></button><button class="dsum" id="dsum" title="Bring her to your desktop">${I.spark}<span>Summon</span></button></div>
      <button class="dbadge" id="dbadge" hidden title="Agents that need you"></button>
    </div>`;
  let noface = false;
  const tile = root.firstElementChild, img = tile.querySelector('#dsnap'), tx = tile.querySelector('#dtx'), nm = tile.querySelector('#dname'), btn = tile.querySelector('#dsum'), badge = tile.querySelector('#dbadge');

  // the still picture: the last snapshot of her (kept in localStorage), else her icon. Never fetched while the app is closed.
  function still(url) {
    let u = url; if (!u) { try { u = localStorage.getItem(SNAP) || ''; } catch { u = ''; } }
    if (!u.startsWith('data:image/') || noface) u = '';               // no model / no 3D: her icon, never an old picture
    tile.classList.toggle('icon', !u);
    if (!u && mode !== 'stage') return;
    const want = u || ICON; if (img.getAttribute('src') !== want) img.src = want;
  }
  function label() {
    const s = an.sum || { phase: 'idle' };
    tile.dataset.phase = s.phase;
    tx.textContent = s.phase === 'idle' ? (SHORT[an.state] || LABEL[an.state] || 'Resting') : (s.short || s.text || '');
    tile.querySelector('.dstate').title = s.phase === 'idle' ? '' : s.text || '';
    btn.querySelector('span').textContent = s.phase === 'fail' ? 'Retry' : s.phase === 'calling' ? 'Calling…' : 'Summon';
    btn.classList.toggle('busy', s.phase === 'calling');
  }
  function glow() {
    if (typeof motionOn === 'function' && !motionOn()) return;
    const f = tile.querySelector('.dflash');
    try { f.animate([{ opacity: 0 }, { opacity: 1, offset: .16 }, { opacity: 0 }], { duration: (T && T.breathe) || 900, easing: 'ease-out' }); } catch {}
    if (!(typeof reduced === 'function' && reduced())) try { tile.animate([{ transform: 'none' }, { transform: 'scale(1.025)', offset: .16 }, { transform: 'none' }], { duration: (T && T.breathe) || 900, easing: 'ease-out' }); } catch {}
  }

  A.on('anima', d => {
    if (!d) return;
    if (d.type === 'state') { tile.dataset.state = d.state; label(); }
    else if (d.type === 'name') { nm.textContent = d.name; tile.setAttribute('aria-label', 'Open ' + d.name); }
    else if (d.type === 'live') { tile.classList.toggle('live', !!d.live); if (!d.live) still(); }
    else if (d.type === 'snap') { noface = false; still(d.url); }
    else if (d.type === 'why') { noface = !!d.code && d.code !== 'lost'; still(); tile.title = d.text || 'Open her room. Drop a card here to send it to her.'; }
    else if (d.type === 'summon') { label(); if (d.phase === 'ok') glow(); }
    else if (d.type === 'react') glow();
  });
  const wake = () => { if (mode === 'stage') { still(); animaStart(); } };
  A.on('stage', d => { if (d && d.open) wake(); else { tile.classList.remove('live', 'over'); } });
  A.on('view', () => { if (mode === 'stage') animaStart(); });
  new ResizeObserver(() => { if (mode === 'stage' && an.r) animaPlace(); }).observe(root);   // folded / unfolded sidebar: the portrait is re-framed

  // click: her room. Summon: she comes to the desktop (feedback here and in her room).
  tile.addEventListener('click', e => {
    if (e.target.closest('#dsum')) { e.stopPropagation(); return animaSummon(an.sum && an.sum.phase === 'fail' ? an.sum.talk : false, btn); }
    if (e.target.closest('#dtalk')) { e.stopPropagation(); return A.emit('talk', { open: true, by: 'dock' }); }      // the panel plays talk-open
    if (e.target.closest('#dbadge')) { e.stopPropagation(); play('tap', badge); return A.go ? A.go('agents') : setView('agents'); }
    play('tap', tile); setView('anima');
  });
  tile.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === tile) { e.preventDefault(); play('tap', tile); setView('anima'); } });

  // drop a card on her (parts/drag.js): it is sent to her. Registered once drag.js is in, so the target gets its rings.
  const KIND = { note: 'Note', task: 'To-do', todo: 'To-do', goal: 'Goal', board: 'Board', file: 'File', image: 'Image', post: 'Post', agent: 'Agent' };
  async function send(p, from) {
    if (!p || !p.kind) return false;
    if ((p.kind === 'item' && p.id) || (p.kind === 'commit' && p.repo && p.hash)) return sendToAnima(p.kind === 'item' ? { kind: 'item', id: p.id } : { kind: 'commit', repo: p.repo, hash: p.hash }, { from });
    const bits = [`${KIND[p.kind] || 'Card'} "${String(p.title || p.name || p.id || 'untitled').replace(/\s+/g, ' ').slice(0, 200)}"`];
    if (p.path) bits.push(`(${p.path})`); if (p.text) bits.push(String(p.text).slice(0, 1500));
    let r = null; try { r = await A.ui.api('/api/anima/say', { text: bits.join(' ') }); } catch (e) { console.warn('[anima] send', e); }
    if (r && r.ok) { toast('Sent to Anima'); play('send', tile); return true; }
    toast(r && r.error === 'hub-down' ? 'Anima is not running' : 'Could not send'); return false;
  }
  A.anima = Object.assign(A.anima || {}, { send });
  const takes = p => !!p && !!p.kind && (p.kind !== 'commit' || !!(p.repo && p.hash)) && (p.kind !== 'item' || !!p.id);
  const target = () => A.drop.target(tile, { accepts: takes, label: 'Send to Anima', onDrop: p => send(p, 'tab').then(okd => { if (okd) { glow(); animaReact(); } }) });
  if (A.drop && A.drag) target();
  else if (A.drop) { const off = A.on('drop-target', () => { if (!A.drag) return; off(); target(); }); }

  // needs-you: one look when the app opens, then the agents' own SSE line keeps it fresh
  let needN = 0;
  function needs(n) {
    n = Math.max(0, Math.floor(+n || 0)); if (n === needN) return; needN = n;
    if (A.badge) A.badge('agents', n);
    badge.hidden = !n; badge.textContent = n > 9 ? '9+' : String(n);
    badge.title = n === 1 ? 'An agent needs you' : `${n} agents need you`; tile.classList.toggle('needs', !!n);
  }
  let lookT = 0;
  async function look() {
    if (mode !== 'stage' || Date.now() - lookT < 20000) return; lookT = Date.now();
    let r = null; try { r = await A.ui.getJSON('/api/agents'); } catch (e) { console.warn('[anima] agents', e && e.message); return; }
    if (r && r.ok && r.totals) needs(r.totals.needsYou);
  }
  A.on('sse', m => { if (m && m.type === 'agents' && m.totals) needs(m.totals.needsYou); });
  A.on('stage', d => { if (d && d.open) look(); });
  A.on('link', d => { if (d && d.up) { lookT = 0; look(); } });

  // first paint
  if (an.profile && an.profile.name) nm.textContent = an.profile.name;
  tile.dataset.state = an.state; label();
  if (mode === 'stage') { wake(); look(); }
})();
