// owner: AVATAR-UP. Change Anima's avatar from Animus (avatar-upload.mjs: GET /api/avatar, POST /api/avatar/upload, /api/avatar/use).
// Three ways in: "Change avatar" in her room, the Avatar rows in Settings, or dropping a .vrm anywhere on the window
// (index.html hands .vrm drops here instead of the feed). Every change offers Undo, and Settings always has "Go back".
// After a change the portrait reloads through Animus.emit('avatar-changed').
(() => {
  const A = window.Animus, box = document.getElementById('settings');
  if (!A || !A.ui) return;
  const { esc, toast, play } = A.ui;
  const APP = { reloaded: '', restart: ' On the desktop she changes the next time she starts.', off: ' On the desktop she wears it the next time she starts.' };
  let info = null, at = 0, loading = false, busy = false;

  const pick = document.createElement('input');
  pick.type = 'file'; pick.accept = '.vrm'; pick.hidden = true; document.body.appendChild(pick);
  pick.addEventListener('change', () => { const f = pick.files && pick.files[0]; pick.value = ''; if (f) upload(f); });

  async function load() {
    if (loading) return; loading = true;
    try { info = await (await fetch('/api/avatar', { cache: 'no-store' })).json(); } catch (e) { console.warn('[avatar]', e); info = info || null; }
    at = Date.now(); loading = false; redraw();
  }
  function done(r, undo) {
    info = null; A.emit('avatar-changed', r); play('place');
    toast(`Anima is now ${r.name ? 'wearing ' + r.name : 'back'}.${APP[r.app] || ''}`, undo ? { action: 'Undo', fn: () => use({ previous: true }, false) } : undefined);
    load();
  }
  async function upload(f) {
    if (busy) return toast('One avatar at a time, please');
    if (!/\.vrm$/i.test(f.name)) return toast('Only .vrm avatar files can be used. VRoid Studio exports them.');
    if (f.size > 400 * 1024 * 1024) return toast('That file is larger than 400 MB');
    busy = true; redraw(); toast(`Putting ${f.name} on Anima…`);
    try {
      const r = await (await fetch('/api/avatar/upload?name=' + encodeURIComponent(f.name), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: f })).json();
      if (!r.ok) throw new Error(r.error || 'failed');
      busy = false; done(r, true);
    } catch (e) { busy = false; redraw(); console.warn('[avatar] upload', e); toast(e && e.message && e.message !== 'Failed to fetch' ? e.message : 'Could not upload that avatar just now'); }
  }
  async function use(body, undo = true) {
    if (busy) return; busy = true; redraw();
    try {
      const r = await (await fetch('/api/avatar/use', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
      if (!r.ok) throw new Error(r.error || 'failed');
      busy = false; done(r, undo);
    } catch (e) { busy = false; redraw(); console.warn('[avatar] use', e); toast(e && e.message && e.message !== 'Failed to fetch' ? e.message : 'Could not change her avatar just now'); }
  }
  A.avatar = { upload, choose: () => pick.click(), use };

  // Settings: who she wears now, Upload, Go back, and the ones uploaded before
  function redraw() { if (!box) return; const old = box.querySelector('[data-avatarset]'); if (old) old.remove(); add(); }
  function add() {
    if (!box || box.classList.contains('hidden') || !box.childElementCount || box.querySelector('[data-avatarset]')) return;
    if (!info || Date.now() - at > 5000) { if (!loading) load(); if (!info) return; }
    if (!info.ok) return;
    const others = (info.avatars || []).filter(a => !a.current);
    const d = document.createElement('div'); d.className = 'avatarset'; d.dataset.avatarset = '1';
    d.innerHTML = `<div class="avhead">Avatar</div>
      <div class="setrow"><span>${esc(info.current && info.current.name ? info.current.name : 'Default avatar')}<small>Upload a .vrm, or drop one anywhere on this window.</small></span>
        <button class="btn primary" data-av="upload" ${busy ? 'disabled' : ''}>${busy ? 'Uploading…' : 'Upload .vrm'}</button></div>
      ${info.previous ? `<div class="setrow"><span>Go back<small>To ${esc(info.previous.name)}, the one she wore before.</small></span><button class="btn" data-av="previous" ${busy ? 'disabled' : ''}>Go back</button></div>` : ''}
      ${others.length ? `<div class="setrow"><span>Your avatars<small>Ones you used before.</small></span><select data-av="pick" ${busy ? 'disabled' : ''}><option value="">Choose…</option>${others.map(a => `<option value="${esc(a.file)}">${esc(a.name)}</option>`).join('')}</select></div>` : ''}`;
    const anima = box.querySelector('[data-animaset]');
    if (anima) anima.after(d); else box.prepend(d);
  }
  if (box) {
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-av]'); if (!b || b.tagName === 'SELECT') return;
      e.stopPropagation(); play('tap', b);
      if (b.dataset.av === 'upload') pick.click(); else if (b.dataset.av === 'previous') use({ previous: true });
    });
    box.addEventListener('change', e => { const s = e.target; if (!s.dataset || s.dataset.av !== 'pick' || !s.value) return; e.stopPropagation(); use({ file: s.value }); });
    new MutationObserver(add).observe(box, { childList: true, attributes: true, attributeFilter: ['class'] });
    add();
  }

  // her room: one more button next to Talk / Summon / New conversation
  const acts = document.getElementById('aacts');
  if (acts && !acts.querySelector('[data-avup]')) {
    const b = document.createElement('button'); b.className = 'btn'; b.dataset.avup = '1'; b.title = 'Upload a .vrm file, or drop one on this window';
    b.innerHTML = (A.ui.icons && A.ui.icons.cube || '') + ' Change avatar';
    b.addEventListener('click', e => { e.stopPropagation(); play('tap', b); pick.click(); });
    acts.appendChild(b);
  }
})();
