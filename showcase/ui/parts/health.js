// owner: HEALTH. One quiet line at the top of Studio (the agents view) that says whether every piece of Anima on this PC
// is running, from the PC's own doctor (GET /api/health, about a minute old at most). Green: one line, nothing else.
// Something red: those pieces by name and a Fix button (POST /api/health/fix runs the doctor's repair once, only when
// you press it). Click the line to see every piece. No doctor on this PC: the line is not shown.
(() => {
  const A = window.Animus, wrap = document.getElementById('agentswrap');
  if (!A || !wrap) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sfx = (n, el) => { try { if (A.ui && A.ui.play) A.ui.play(n, el); } catch (e) { console.warn('health: sound', n, e); } };
  const toast = t => { try { if (A.ui && A.ui.toast) A.ui.toast(t); } catch (e) { console.warn('health: toast', e); } };
  const WORD = { ok: 'running', down: 'not running', doubled: 'running twice', heavy: 'using a lot of memory', fixed: 'just fixed', starting: 'starting' };
  const S = { r: null, open: false, busy: false, at: 0 };
  const row = document.createElement('div'); row.id = 'healthrow'; row.hidden = true;
  wrap.insertBefore(row, wrap.firstChild);

  function draw() {
    const r = S.r;
    if (!r || !r.available) { row.hidden = true; return; }
    row.hidden = false;
    const rep = r.report || {}, list = Array.isArray(rep.services) ? rep.services : [];
    const red = list.filter(s => s.state !== 'ok');
    const ok = r.ok && rep.ok !== false && !red.length;
    const head = !r.ok ? 'Could not check the PC just now'
      : ok ? `All ${list.length} parts of Anima are running`
      : red.map(s => `${s.service} is ${WORD[s.state] || s.state}`).join(' · ');
    const all = S.open && list.length ? `<div class="hl-all">${list.map(s => `<div class="hl-svc ${s.state === 'ok' ? '' : 'bad'}"><i></i><span>${esc(s.service)}</span><small>${esc(WORD[s.state] || s.state)}${s.note ? ' · ' + esc(s.note) : ''}</small></div>`).join('')}</div>` : '';
    row.className = ok ? 'hl ok' : 'hl bad';
    row.innerHTML = `<div class="hl-line"><button class="hl-main" data-hl="open" aria-expanded="${S.open}"><i></i><span>${esc(head)}</span></button>`
      + `${!ok && r.ok ? `<button class="mbtn prim" data-hl="fix"${S.busy ? ' disabled' : ''}><span>${S.busy ? 'Fixing…' : 'Fix'}</span></button>` : ''}</div>${all}`;
  }
  async function load(fresh) {
    try { S.r = await fetch('/api/health' + (fresh ? '?fresh=1' : '')).then(r => r.json()); S.at = Date.now(); }
    catch (e) { console.warn('health: load', e); S.r = { ok: false, available: true }; }
    if (S.r && S.r.pending) setTimeout(() => load(), 8000);   // the first report is still being made
    draw();
  }
  row.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-hl]'); if (!b) return;
    if (b.dataset.hl === 'open') { S.open = !S.open; sfx('tap', b); draw(); return; }
    if (b.dataset.hl === 'fix' && !S.busy) {
      S.busy = true; sfx('tap', b); draw();
      try { S.r = await fetch('/api/health/fix', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then(r => r.json()); }
      catch (e) { console.warn('health: fix', e); toast('Could not run the fix'); }
      S.busy = false; draw();
      const rep = (S.r && S.r.report) || {};
      if (rep.ok) { sfx('done', b); toast('Everything is running again'); } else toast('Some parts still need a look');
    }
  });
  // checked when Studio shows, then once a minute while it stays open
  const shown = () => document.body.dataset.view === 'agents' || (document.body.dataset.panes || '').split(' ').includes('agents');
  if (A.on) { A.on('view', () => { if (shown() && Date.now() - S.at > 30000) load(); }); }
  setInterval(() => { if (shown() && !document.hidden) load(); }, 60000);
  if (shown()) load();
})();
