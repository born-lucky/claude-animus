/* ===== TALK BUTTON ===== owner: thread "Make Anima a Jarvis-style assistant".
   A "Talk to Anima" button in the header of every Animus section (beside Settings). It opens her section (sidebar, right under Feed), and from there the talk panel (parts/talk.js):
   Talk (voice) or type "open Spotify", "play <song>", "close Notepad", "volume 30"... Commands run in the hub's instant
   lane (commands.mjs) in well under a second; her short line shows in the panel. No keyboard binding (games). */
(() => {
  'use strict';
  const A = window.Animus; if (!A || !A.emit) return;
  const gear = document.getElementById('gear'); if (!gear || document.getElementById('talkBtn')) return;
  const b = document.createElement('button');
  b.id = 'talkBtn'; b.className = 'talkbtn glass'; b.type = 'button';
  b.title = 'Talk to Anima: say or type what to do'; b.setAttribute('aria-label', 'Talk to Anima');
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg><span>Talk to Anima</span>';
  const name = () => { try { return (typeof an === 'object' && an && an.name) || 'Anima'; } catch (e) { return 'Anima'; } };
  const label = () => { b.querySelector('span').textContent = 'Talk to ' + name(); };
  // Goes to her section (she is there, live, with every message). Already there: opens the talk panel (Talk / type).
  b.addEventListener('click', () => {
    const tab = document.querySelector('#tabs [data-view="anima"]');
    if (document.body.dataset.view !== 'anima' && tab) return tab.click();
    if (A.talk && A.talk.toggle) A.talk.toggle(); else A.emit('talk', { open: true, by: 'header' });
  });
  gear.parentNode.insertBefore(b, gear);
  const css = document.createElement('style');
  css.textContent = '.talkbtn{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 13px 0 10px;border-radius:var(--r-ctl);border:1px solid var(--line);color:var(--ink);font-family:inherit;font-weight:600;font-size:var(--fs-meta);line-height:1;cursor:pointer;white-space:nowrap}' +
    '.talkbtn svg{width:17px;height:17px;color:var(--accent)}.talkbtn:hover{border-color:var(--accent)}.talkbtn:active{transform:scale(.97)}';
  document.head.appendChild(css);
  label(); A.on && A.on('anima', d => { if (d && d.type === 'name') label(); });
})();
