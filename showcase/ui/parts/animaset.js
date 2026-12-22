// owner: ANIMASET. Anima's own settings inside Animus's Settings panel (GET/POST /api/anima-settings, anima-settings.mjs):
// what she tells you, when she listens, when she fades away. Each one is saved the moment you change it. No Anima on this
// PC: nothing is added. The panel redraws itself, so the rows are put back each time (like parts/theme.js).
(() => {
  const A = window.Animus, box = document.getElementById('settings');
  if (!A || !A.ui || !box) return;
  const { esc, toast, play } = A.ui;
  let rows = null, at = 0, loading = false;
  async function load() {
    if (loading) return; loading = true;
    try { const r = await (await fetch('/api/anima-settings', { cache: 'no-store' })).json(); rows = r && r.available ? r.rows : []; at = Date.now(); }
    catch (e) { console.warn('[animaset]', e); rows = rows || []; at = Date.now(); }
    loading = false; const old = box.querySelector('[data-animaset]'); if (old) old.remove(); add();
  }
  function add() {
    if (box.classList.contains('hidden') || !box.childElementCount || box.querySelector('[data-animaset]')) return;
    if (!rows || Date.now() - at > 5000) { load(); return; }
    if (!rows.length) return;
    const d = document.createElement('div'); d.className = 'animaset'; d.dataset.animaset = '1';
    d.innerHTML = '<div class="ashead">Anima</div>' + rows.map(r => `<label><span>${esc(r.label)}<small>${esc(r.hint)}</small></span>` + (r.type === 'bool'
      ? `<input type="checkbox" class="switch" data-as="${esc(r.key)}" ${r.value ? 'checked' : ''}>`
      : `<input type="number" min="${r.min}" max="${r.max}" data-as="${esc(r.key)}" value="${esc(r.value)}">`) + '</label>').join('');
    box.prepend(d);                                                              // what people change most comes first
  }
  box.addEventListener('change', async e => {
    const el = e.target, key = el.dataset && el.dataset.as; if (!key) return;
    e.stopPropagation();
    const r = rows.find(x => x.key === key), value = r.type === 'bool' ? el.checked : Number(el.value);
    if (r.type !== 'bool' && el.value.trim() === '') { el.value = r.value; return; }
    try {
      const x = await (await fetch('/api/anima-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, value }) })).json();
      if (!x.ok) throw new Error(x.error);
      r.value = x.value; if (r.type !== 'bool') { el.value = x.value; play('tap', el); } else play(x.value ? 'toggle-on' : 'toggle-off', el);
    } catch (err) { console.warn('[animaset] save', err); if (r.type === 'bool') el.checked = r.value; else el.value = r.value; toast('Could not save that just now'); }
  });
  new MutationObserver(add).observe(box, { childList: true, attributes: true, attributeFilter: ['class'] });
  add();
})();
