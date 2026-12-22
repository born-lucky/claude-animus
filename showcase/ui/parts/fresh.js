// owner: FRESH. Animus keeps itself up to date while its window is open.
// Every 30 s the page asks which version is installed (GET /api/ping, `ui`: one number over index.html and ui/parts). A new
// number that stays the same for two checks is a finished update. If you are not in the middle of something the page
// refreshes in place: same section, same scroll, no sound, the window is not touched. If you are, a small bar says a new
// version is ready and waits for you. Afterwards one line says it updated itself, with a way to see what changed (History).
// While the window is closed the shell does this by itself (index.html, uiFresh).
//   Animus.fresh = { check(), apply(), state() }
(() => {
  const A = window.Animus; if (!A || !A.ui || window.ANIMUS_PREVIEW) return;
  const { toast } = A.ui, EVERY = 30000, QUIET = 45000, KEY = 'animus.fresh';
  const S = { base: null, seen: null, ready: false, input: Date.now(), bar: null };
  const st = () => A.state();
  const store = (k, v) => { try { if (v === null) sessionStorage.removeItem(k); else if (v !== undefined) sessionStorage.setItem(k, v); return sessionStorage.getItem(k); } catch (e) { console.warn('[fresh] storage', e); return null; } };
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(ev, () => { S.input = Date.now(); }, { capture: true, passive: true });

  // what a refresh would interrupt or lose
  function busy() {
    const s = st(), el = document.activeElement;
    if (Date.now() - S.input < QUIET) return 'using it';
    if (['anima', 'studio'].includes(s.view)) return 'a live room';                  // embedded pages would start over
    if (el && el !== document.body && (/^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(el.tagName) || el.isContentEditable)) return 'typing';
    for (const f of document.querySelectorAll('textarea, input[type=text], input:not([type])')) if (f.value && f.value !== f.defaultValue && f.offsetParent) return 'unsent words';
    for (const m of document.querySelectorAll('video, audio')) if (!m.paused && !m.muted && !m.ended) return 'something playing';
    if (document.querySelector('#hxprev, #hxask, #settings:not(.hidden), #newmenu:not(.hidden), #sendmenu:not(.hidden), [role=dialog][aria-modal=true]')) return 'something open';
    return '';
  }
  function bar(on) {
    if (!on) { if (S.bar) S.bar.remove(); S.bar = null; return; }
    if (S.bar) return;
    const b = S.bar = document.createElement('div'); b.id = 'freshbar'; b.className = 'glass'; b.setAttribute('role', 'status');
    b.innerHTML = '<span>A new version of Animus is ready</span><button class="btn primary" type="button">Refresh</button>';
    b.querySelector('button').onclick = () => apply();
    document.body.appendChild(b);
  }
  function apply() {
    const s = st(), fw = document.getElementById('feedwrap');
    store(KEY, JSON.stringify({ view: s.view, up: fw ? Math.round(fw.scrollHeight - fw.scrollTop - fw.clientHeight) : 0, at: Date.now() }));
    location.replace('/?v=' + Date.now() + '#open=' + s.view + '&still');
  }
  async function check() {
    let ui; try { ui = (await (await fetch('/api/ping', { cache: 'no-store' })).json()).ui; } catch { return; }       // the server is restarting: next time
    if (!ui) return;
    if (S.base == null) { S.base = S.seen = ui; return; }
    const settled = ui === S.seen; S.seen = ui;
    S.ready = settled && ui !== S.base;
    if (st().mode !== 'stage') { bar(false); return; }                                // closed: the shell reloads it
    if (!S.ready) { bar(false); return; }
    if (busy()) bar(true); else apply();
  }

  // back after a refresh of our own: the same place, and one line about it
  const was = (() => { const t = store(KEY); if (!t) return null; store(KEY, null); try { const o = JSON.parse(t); return Date.now() - o.at < 60000 ? o : null; } catch { return null; } })();
  if (was) setTimeout(() => {
    const fw = document.getElementById('feedwrap');
    if (fw && was.view === st().view && was.up > 160) fw.scrollTop = fw.scrollHeight - fw.clientHeight - was.up;
    toast('Animus updated itself', { action: 'See what changed', fn: () => { if (A.history) A.history.open('all'); else A.go('history'); } });
  }, 1600);

  check(); setInterval(check, EVERY);
  A.fresh = { check, apply, state: () => ({ base: S.base, seen: S.seen, ready: S.ready, busy: busy(), bar: !!S.bar }) };
})();
