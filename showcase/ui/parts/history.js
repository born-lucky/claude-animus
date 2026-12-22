// parts/history.js - the History section: every change to Animus by area, and any older version on screen again.
//
// Left: the areas (UI, Look, Sounds, Window, Feed, Mind ...), each with how many changes it has had. Right: that area's
// changes, newest first, each named "<Area> v<n>" (v1 = the oldest). "See it" opens that version full size inside Animus
// (read-only: it is served from git or a live snapshot and never touches the window). In the preview, Older / Newer step
// through the same area, so the exact one can be found by eye. "Use this version" makes it the live UI after a confirm
// (the current UI is copied first; Undo puts it back).
//
// Animus.go('history', {area, id, preview}) opens an area, flashes one version and can open its preview.
// Animus.history = { open(area, id), preview(id), close() }
(() => {
  const A = window.Animus; if (!A || typeof A.view !== 'function' || !A.ui) return;
  const { esc, toast, getJSON } = A.ui;
  const play = n => { try { A.ui.play(n); } catch (e) { console.debug('[animus] history', e); } };
  const S = { area: localStorage.getItem('history.area') || 'ui', data: null, q: '', shown: false, focus: null, prev: null, busy: false };
  const root = () => document.getElementById('history');
  const LAYERS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17.5 9 5 9-5" opacity=".55"/></svg>';
  const when = s => { const d = new Date(s); if (isNaN(d)) return ''; return d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const ago = s => { const m = (Date.now() - new Date(s)) / 60000; if (m < 60) return Math.max(1, Math.round(m)) + ' min ago'; const h = m / 60; if (h < 24) return Math.round(h) + ' h ago'; return Math.round(h / 24) + ' d ago'; };
  const areaName = id => ((S.data && S.data.areas.find(a => a.id === id)) || { name: id }).name;
  const label = (v, area) => v.kind === 'snapshot' ? 'Live snapshot' : `${area === 'all' ? '' : areaName(area) + ' '}v${(v.v && v.v[area]) || '?'}`;
  const list = () => { const l = (S.data && S.data.list) || [], q = S.q.trim().toLowerCase(); return q ? l.filter(v => (v.title + ' ' + label(v, S.area) + ' ' + v.files.join(' ')).toLowerCase().includes(q)) : l; };

  async function load(fresh) {
    try { S.data = await getJSON(`/api/history?area=${encodeURIComponent(S.area)}${fresh ? '&fresh=1' : ''}`); }
    catch (e) { S.data = { areas: [], list: [], error: true }; }
    if (S.data.areas && !S.data.areas.some(a => a.id === S.area)) { S.area = 'all'; return load(); }
    draw(); A.refresh();
  }

  function draw() {
    const r = root(); if (!r || !S.data) return;
    const d = S.data, l = list();
    r.innerHTML = `
      <div class="hx">
        <nav class="hxareas glass" aria-label="Areas">
          <div class="hxh">Areas</div>
          ${d.areas.map(a => `<button class="hxarea ${a.id === S.area ? 'on' : ''}" data-area="${esc(a.id)}" title="${esc(a.desc)}"><b>${esc(a.name)}</b><span>${esc(a.desc)}</span><i>${a.n}</i></button>`).join('')}
        </nav>
        <section class="hxlist" aria-label="Changes">
          ${d.used ? `<div class="hxused glass">You picked an older version here ${esc(ago(d.used.at))}. <button class="btn" data-undo>Put back the one from before</button></div>` : ''}
          ${!d.repo ? `<div class="hxnote">No git history found for this folder. Set showcase.json "history": {"repo": "...", "sub": "..."}.</div>` : ''}
          ${l.length ? l.map((v, i) => card(v, i)).join('') : `<div class="hxempty">${d.error ? 'Could not read the history.' : 'Nothing here yet.'}</div>`}
        </section>
      </div>`;
    if (S.focus) { const c = r.querySelector(`.hxcard[data-id="${CSS.escape(S.focus)}"]`); S.focus = null; if (c) { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1600); } }
  }
  function card(v, i) {
    const areas = v.areas.filter(a => a !== 'ui' || v.areas.length === 1).slice(0, 6).map(areaName);
    return `<article class="hxcard glass" data-id="${esc(v.id)}" style="--i:${Math.min(i, 12)}">
      <div class="hxtop"><span class="hxtag ${v.kind}">${esc(label(v, S.area))}</span><time title="${esc(v.at)}">${esc(when(v.at))}</time><span class="hxago">${esc(ago(v.at))}</span></div>
      <div class="hxtitle">${esc(v.title)}</div>
      <div class="hxmeta">${areas.length ? 'Changed: ' + esc(areas.join(', ')) + ' · ' : ''}${v.nfiles} file${v.nfiles === 1 ? '' : 's'}${v.kind === 'commit' ? ` · <code>${esc(v.id.slice(0, 7))}</code>` : ''}</div>
      <div class="hxacts">
        ${v.ui ? `<button class="btn primary" data-see="${esc(v.id)}">See it</button><button class="btn" data-use="${esc(v.id)}">Use this version</button>` : '<span class="hxnoui">No screen change in this one</span>'}
        <button class="btn ghost" data-files="${esc(v.id)}">Files</button>
      </div>
      <div class="hxfiles" hidden>${v.files.map(f => `<div>${esc(f)}</div>`).join('')}${v.nfiles > v.files.length ? `<div>and ${v.nfiles - v.files.length} more</div>` : ''}</div>
    </article>`;
  }

  // ---- preview: that version full size, inside Animus ----
  function preview(id) {
    const l = list().filter(v => v.ui), i = l.findIndex(v => v.id === id); if (i < 0) return;
    const v = l[i]; S.prev = id;
    let o = document.getElementById('hxprev');
    if (!o) { o = document.createElement('div'); o.id = 'hxprev'; document.body.appendChild(o); }
    o.innerHTML = `
      <div class="hxbar glass">
        <button class="btn" data-pclose title="Back (Esc)">Back</button>
        <div class="hxbt"><span class="hxtag ${v.kind}">${esc(label(v, S.area))}</span><b>${esc(v.title)}</b><time>${esc(when(v.at))}</time></div>
        <button class="btn" data-step="1" ${i + 1 >= l.length ? 'disabled' : ''}>Older</button>
        <button class="btn" data-step="-1" ${i <= 0 ? 'disabled' : ''}>Newer</button>
        <button class="btn primary" data-use="${esc(v.id)}">Use this version</button>
      </div>
      <div class="hxframe glass"><iframe title="${esc(label(v, S.area))}" src="/preview/${encodeURIComponent(v.id)}/"></iframe><div class="hxwm">Preview · nothing here changes your Animus</div></div>`;
    requestAnimationFrame(() => o.classList.add('on'));
    play('open');
  }
  function closePreview() { const o = document.getElementById('hxprev'); if (!o) return; o.classList.remove('on'); S.prev = null; setTimeout(() => { if (!S.prev) o.remove(); }, 260); play('close'); }

  // ---- use a version (asked first, in the app) ----
  function askUse(id) {
    const v = (S.data.list || []).find(x => x.id === id); if (!v) return;
    let c = document.getElementById('hxask'); if (c) c.remove();
    c = document.createElement('div'); c.id = 'hxask';
    c.innerHTML = `<div class="hxaskcard glass" role="dialog" aria-modal="true"><b>Use ${esc(label(v, S.area))} as your Animus?</b>
      <p>${esc(v.title)} · ${esc(when(v.at))}</p><p class="dim">Your current UI is copied first. "Put back the one from before" on this page undoes it.</p>
      <div class="hxacts"><button class="btn" data-no>Cancel</button><button class="btn primary" data-yes>Use it</button></div></div>`;
    document.body.appendChild(c); requestAnimationFrame(() => c.classList.add('on'));
    c.onclick = async e => {
      if (e.target === c || e.target.closest('[data-no]')) { c.remove(); return; }
      if (!e.target.closest('[data-yes]') || S.busy) return;
      S.busy = true; e.target.closest('[data-yes]').textContent = 'Switching…';
      try {
        const r = await fetch('/api/history/use', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).then(x => x.json());
        if (!r.ok) throw new Error(r.error || 'failed');
        play('done'); location.replace('/?v=' + Date.now() + '#open=history');
      } catch (err) { S.busy = false; c.remove(); toast('Could not switch: ' + err.message); }
    };
  }
  async function undo() {
    try { const r = await fetch('/api/history/undo', { method: 'POST' }).then(x => x.json()); if (!r.ok) throw new Error(r.error); location.replace('/?v=' + Date.now() + '#open=history'); }
    catch (e) { toast('Nothing to put back'); }
  }

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-area],[data-see],[data-use],[data-files],[data-pclose],[data-step],[data-undo]'); if (!t) return;
    if (!t.closest('#history,#hxprev')) return;
    if (t.dataset.area) { S.area = t.dataset.area; localStorage.setItem('history.area', S.area); play('nav'); load(); }
    else if (t.dataset.see) preview(t.dataset.see);
    else if (t.dataset.use) askUse(t.dataset.use);
    else if (t.dataset.files) { const f = t.closest('.hxcard').querySelector('.hxfiles'); f.hidden = !f.hidden; }
    else if ('pclose' in t.dataset) closePreview();
    else if (t.dataset.step) { const l = list().filter(v => v.ui), i = l.findIndex(v => v.id === S.prev), n = l[i + Number(t.dataset.step)]; if (n) { preview(n.id); S.focus = n.id; draw(); } }
    else if ('undo' in t.dataset) undo();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.prev && !document.getElementById('guide')) { e.stopPropagation(); closePreview(); } }, true);

  A.view('history', {
    show() { S.shown = true; if (!S.data) { const r = root(); if (r) r.innerHTML = '<div class="hxempty">Reading the history…</div>'; } load(); },
    hide() { S.shown = false; closePreview(); },
    subtitle: () => S.data ? `${(S.data.list || []).length} changes to ${areaName(S.area) === 'Everything' ? 'Animus' : areaName(S.area)}. Pick one to see it again` : 'Every change, by area',
    search: { placeholder: 'Search changes', value: () => S.q, onInput(v) { S.q = v; draw(); } },
  });
  A.on('go', d => {
    if (!d || d.view !== 'history' || !d.arg) return;
    const a = d.arg; if (a.area) { S.area = String(a.area); localStorage.setItem('history.area', S.area); }
    if (a.id) S.focus = String(a.id);
    load().then(() => { if (a.preview && a.id) { const v = S.data.list.find(x => x.id === a.id || x.id.startsWith(a.id)); if (v) preview(v.id); } });
  });
  A.on('sse', m => { if (m && m.type === 'history-used' && S.shown) load(true); });
  A.history = { open: (area, id) => A.go('history', { area, id }), preview: id => preview(id), close: closePreview, icon: LAYERS, state: () => ({ area: S.area, preview: S.prev }) };
})();
