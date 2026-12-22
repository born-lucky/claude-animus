// owner: R2 "Mind room" (board/DECISION.md wave 3; design in board/2-mind.md "Screens").
// Animus.view('mind') draws #mind (inside #mindwrap): the one primary Review, a "Remind me to…" box, goals with their open
// to-dos and progress, and one list picked by the chips To do · Remember · Learned · Done. Review is a session: the cue first,
// Space reveals, 1 = had forgotten, 2 = still with me, Esc ends. Plain keys only, dead while typing, never with a modifier.
// Data: GET /api/mind/today and /api/mind/list?n=5000 (one read, then everything is local); GET /api/mind/next for a session;
// POST /api/mind/add | act | grade. SSE {type:'mind'} keeps it live; {type:'nudge'} becomes Animus.nudge (one toast, never
// raises the window). Animus.badge('mind', n): learn cards due now + to-dos past due.
// Drops: the room takes item / post / commit / note / agent cards and makes a to-do (a goal card makes it that goal's to-do),
// POST /api/mind/add with src {type, ref} and channel 'drop'. Goal and to-do rows are drag sources (kind goal / task).
// Habits: things you want to do each day. At their time she asks ("Did you … today?"), a toast while the app is open, the
// small card while it is closed (Animus.peekCard, never takes focus). Yes / Not yet / Later -> POST /api/mind/answer; on
// "Not yet" she offers to talk it through (the Anima chat). The box takes "remind me to X every day at 8" (POST /api/mind/remind).
// Animus.mind.answer(id, 'yes'|'no'|'later', el) is shared with the Feed's Today band.
// Go: Animus.go('mind', {new:'task'}) focuses the box; {review:true} starts a session; {goal:id} / {id} brings that into view.
// First paint: from memory, else from a small localStorage copy, before the server answers (performance measure mind-first-paint).
(() => {
  const A = window.Animus; if (!A || typeof A.view !== 'function') return;
  const ui = A.ui || {};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = n => { try { return ui.icon ? ui.icon(n) : ''; } catch (e) { return ''; } };
  const sfx = (n, el) => { try { if (ui.play) ui.play(n, el); } catch (e) { console.warn('mind: sound', n, e); } };
  const say = (t, o) => { try { if (ui.toast) ui.toast(t, o); } catch (e) { console.warn('mind: toast', e); } };
  const post = (p, body) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const getJ = p => fetch(p, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); });
  const $m = () => document.getElementById('mind');
  const CACHE = 'mind.cache', PAGE = 50;
  const CHIPS = [['todo', 'To do'], ['recall', 'Remember'], ['learn', 'Learned'], ['done', 'Done']];
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';

  const S = { shown: false, today: null, all: null, chip: 'todo', rows: PAGE, sess: null, busy: new Set(), t: 0, painted: false, want: null, failAt: 0 };
  try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (c && c.today) { S.today = c.today; S.cached = c.rows || []; S.chip = c.chip || 'todo'; } } catch (e) { console.warn('mind: cache unreadable', e); }

  /* ---------- data ---------- */
  const byId = new Map();
  const index = () => { byId.clear(); for (const i of S.all || []) byId.set(i.id, i); };
  const priv = it => !!(it && it.private);
  const title = it => priv(it) ? '' : String((it && it.title) || '');
  function inChip(it, k) {
    if (k === 'done') return it.state === 'done';
    if (k === 'todo') return it.kind === 'todo' && (it.state === 'active' || it.state === 'snoozed');
    return it.kind === k && it.state === 'active';
  }
  const counts = () => { const n = { todo: 0, recall: 0, learn: 0, done: 0 }; for (const it of S.all || []) for (const [k] of CHIPS) if (inChip(it, k)) n[k]++; return n; };
  function listFor(k) {
    if (!S.all) return S.cached || [];
    const l = S.all.filter(it => inChip(it, k));
    if (k === 'todo') {                                                   // due by tonight (soonest first), then undated (newest first), then later dates, then snoozed
      const eod = new Date(); eod.setHours(23, 59, 59, 999);
      const band = it => it.state === 'snoozed' ? 3 : it.due == null ? 1 : it.due <= eod.getTime() ? 0 : 2;
      l.sort((a, b) => band(a) - band(b) || (band(a) === 1 ? b.created - a.created : (a.due || 0) - (b.due || 0)));
    }
    else if (k === 'done') l.sort((a, b) => (b.doneAt || b.created) - (a.doneAt || a.created));
    else if (k === 'learn') l.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
    else l.sort((a, b) => b.created - a.created);
    return l;
  }
  function badge() {
    const t = S.today; if (!t || typeof A.badge !== 'function') return;
    const now = Date.now(), late = (t.todo || []).filter(i => i.due && i.due <= now).length;
    A.badge('mind', ((t.review && t.review.due) || 0) + late);
  }
  function keep() {
    try { localStorage.setItem(CACHE, JSON.stringify({ today: S.today, chip: S.chip, rows: listFor(S.chip).slice(0, 20) })); } catch (e) { console.warn('mind: cache not kept', e); }
  }
  async function load() {
    if (Date.now() - S.failAt < 15000) return;
    try {
      const [t, l] = await Promise.all([getJ('/api/mind/today'), S.shown ? getJ('/api/mind/list?n=5000') : null]);
      if (!t || !t.ok) throw new Error('today');
      S.today = t; if (l && l.ok) { S.all = l.items; index(); }
      badge(); keep();
      if (S.shown && !S.sess) draw();
      if (S.shown) refreshHead();
    } catch (e) { S.failAt = Date.now(); console.warn('mind: load', e); if (S.shown && !S.today) draw(); }
  }
  const soon = () => { clearTimeout(S.t); S.t = setTimeout(load, 150); };

  /* ---------- the room ---------- */
  const fmtDue = (ms, st) => {
    if (!ms) return st === 'snoozed' ? 'later' : '';
    const d = new Date(ms), now = new Date(), t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const day = d.toDateString() === now.toDateString() ? 'today' : d.toDateString() === new Date(now.getTime() + 864e5).toDateString() ? 'tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    if (ms < now.getTime() && st !== 'snoozed') return day === 'today' ? `was due ${t}` : 'overdue';
    return `${st === 'snoozed' ? 'later · ' : ''}${day}${day === 'today' || day === 'tomorrow' ? ' ' + t : ''}`;
  };
  const ago = ms => { const d = Math.round((Date.now() - ms) / 864e5); return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`; };
  const drag = (kind, it) => esc(JSON.stringify({ kind, id: it.id, title: title(it) || 'Private item', icon: kind === 'goal' ? 'mind' : 'task', mind: true }));
  const tline = it => priv(it) ? '<span class="mpv">Private item</span>' : `<span class="mt">${esc(it.title)}</span>`;
  const btn = (act, id, label, cls = '', icon = '') => `<button class="mbtn ${cls}" data-ma="${act}" data-id="${esc(id)}"${S.busy.has(id) ? ' disabled' : ''} title="${esc(label)}">${icon}<span>${esc(label)}</span></button>`;
  const check = it => `<button class="mchk ${it.state === 'done' ? 'on' : ''}" data-ma="${it.state === 'done' ? 'reopen' : 'done'}" data-id="${esc(it.id)}" title="${it.state === 'done' ? 'Not done yet' : 'Done'}" aria-label="${it.state === 'done' ? 'Not done yet' : 'Done'}"${S.busy.has(it.id) ? ' disabled' : ''}>${CHECK}</button>`;

  function todoRow(it) {
    return `<div class="mrow k-todo ${it.state}" data-id="${esc(it.id)}" data-drag="${drag('task', it)}">${check(it)}<div class="mtx">${tline(it)}<small>${esc(fmtDue(it.due, it.state))}</small></div>
      <div class="mra">${it.state === 'snoozed' ? btn('reopen', it.id, 'Now') : btn('later', it.id, 'Later') + btn('tomorrow', it.id, 'Tomorrow')}</div></div>`;
  }
  const HSTATE = { yes: 'kept today', no: 'not yet today', open: 'now', later: '', off: 'not today' };
  function habitRow(it) {
    const h = it.habit || {}, st = it.today || 'later', when = st === 'later' ? `at ${h.at}` : HSTATE[st];
    const streak = h.streak > 1 && st === 'yes' ? ` · ${h.streak} days in a row` : '';
    const acts = st === 'yes' ? btn('hdrop', it.id, 'Stop')
      : st === 'off' ? '' : btn('hyes', it.id, 'Yes', 'prim', CHECK) + btn('hno', it.id, 'Not yet') + (st === 'no' ? btn('htalk', it.id, 'Talk it through') : '');
    return `<div class="mrow k-habit h-${st}" data-id="${esc(it.id)}"><button class="mchk ${st === 'yes' ? 'on' : ''}" data-ma="${st === 'yes' ? 'noop' : 'hyes'}" data-id="${esc(it.id)}" aria-label="${st === 'yes' ? 'Kept today' : 'Yes, done'}"${S.busy.has(it.id) ? ' disabled' : ''}>${CHECK}</button>
      <div class="mtx">${priv(it) ? '<span class="mpv">Private habit</span>' : `<span class="mt">${esc(it.title)}</span>`}<small>${esc((h.days === 'weekdays' ? 'weekdays · ' : 'every day · ') + when + streak)}</small></div>
      <div class="mra">${acts}</div></div>`;
  }
  // an appointment from your calendar (Coming up): time, title, where; OK/Snooze while she is telling you
  const tm = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function whenOf(e) {
    const day0 = new Date(); day0.setHours(0, 0, 0, 0);
    const d = e.start - day0.getTime(), day = d < 864e5 ? '' : d < 2 * 864e5 ? 'Tomorrow · ' : new Date(e.start).toLocaleDateString([], { weekday: 'short' }) + ' · ';
    return e.allDay ? (day || 'Today · ') + 'all day' : e.now ? 'now · until ' + tm(e.end) : day + tm(e.start);
  }
  function eventRow(e) {
    const acts = e.state === 'told' || e.state === 'snoozed' ? btn('eok', e.key, 'OK', 'prim') + btn('esnooze', e.key, 'Snooze') : '';
    return `<div class="mrow k-event ${e.now ? 'now' : ''}" data-id="${esc(e.key)}"><span class="mdot ${e.now ? 'due' : ''}"></span>
      <div class="mtx">${e.private ? '<span class="mpv">Appointment</span>' : `<span class="mt">${esc(e.title)}</span>`}<small>${esc([whenOf(e), e.location].filter(Boolean).join(' · '))}</small></div>
      <div class="mra">${acts}${e.link ? `<a class="mbtn" href="${esc(e.link)}" target="_blank" rel="noopener" title="Open in Google Calendar"><span>Open</span></a>` : ''}</div></div>`;
  }
  function row(it, k) {
    if (k === 'todo') return todoRow(it);
    if (k === 'done') return `<div class="mrow k-done" data-id="${esc(it.id)}">${check(it)}<div class="mtx">${tline(it)}<small>${esc(it.kind === 'goal' ? 'goal · ' : '')}done ${esc(ago(it.doneAt || it.created))}</small></div></div>`;
    const src = it.src || {}, from = String(src.ref || '').split(/[\\/#]/).filter(Boolean).pop() || '';
    if (k === 'recall') return `<div class="mrow k-recall" data-id="${esc(it.id)}" data-drag="${drag('recall', it)}"><span class="mdot"></span><div class="mtx">${tline(it)}<small>${esc([from.replace(/\.md$/i, ''), ago((src.at) || it.created)].filter(Boolean).join(' · '))}</small></div>
      <div class="mra">${btn('learn', it.id, 'Learn this')}${btn('drop', it.id, "Don't show again")}</div></div>`;
    const due = it.due && it.due <= Date.now();
    return `<div class="mrow k-learn" data-id="${esc(it.id)}"><span class="mdot ${due ? 'due' : ''}"></span><div class="mtx">${priv(it) ? '<span class="mpv">Private card</span>' : `<span class="mt">${esc(it.cue || it.title)}</span>`}<small>${!it.fsrs || it.fsrs.state === 'new' ? 'new' : due ? 'due now' : 'next ' + esc(fmtDue(it.due, 'active'))}</small></div></div>`;
  }
  function goalCard(g) {
    const pr = g.progress || { done: 0, open: 0 }, tot = pr.done + pr.open, pc = tot ? Math.round(pr.done / tot * 100) : 0;
    return `<section class="mgoal" data-id="${esc(g.id)}" data-drag="${drag('goal', g)}">
      <div class="mgh"><span class="mgi">${ic('mind')}</span><div class="mtx">${priv(g) ? '<span class="mpv">Private goal</span>' : `<b>${esc(g.title)}</b>`}<small>${tot ? `${pr.done} of ${tot} done` : 'No to-dos yet'}${g.stale ? ' · quiet for a while' : ''}</small></div>
      <div class="mra">${btn('done', g.id, 'Reached', '', CHECK)}</div></div>
      <div class="mbar"><i style="width:${pc}%"></i></div>
      ${(g.todos || []).length ? `<div class="mgt">${g.todos.map(todoRow).join('')}</div>` : ''}</section>`;
  }
  function roomHTML() {
    const t = S.today;
    if (!t) return `<div class="mroom"><div class="mhero skel"></div></div>`;
    const rv = t.review || { due: 0, new: 0, minutes: 0 }, n = rv.due + rv.new;
    const hero = `<section class="mhero ${n ? '' : 'calm'}"><span class="mhi">${ic('spark')}</span><div class="mtx"><b>${n ? `${n} card${n > 1 ? 's' : ''} to review` : 'Nothing to review'}</b>
      <small>${n ? `${rv.due ? rv.due + ' due' : ''}${rv.due && rv.new ? ' · ' : ''}${rv.new ? rv.new + ' new' : ''} · about ${Math.max(1, rv.minutes)} min` : 'You are all caught up. New cards come from your notes and from "Learn this".'}</small></div>
      <button class="btn primary mgo" data-ma="review"${n ? '' : ' disabled'}>Review</button></section>`;
    const box = `<form class="madd" data-nodrag autocomplete="off"><span class="mai">${ic('plus')}</span><input id="mindadd" type="text" maxlength="300" placeholder="Remind me to…" aria-label="Remind me to"><span class="mhint">Goal: makes a goal · cue :: answer makes a card</span></form>`;
    const habits = t.habits || [];
    const hl = habits.length ? `<h4 class="msec">Habits<em>she checks in at their time</em><span>${habits.length}</span></h4><div class="mlist mhabits">${habits.map(habitRow).join('')}</div>` : '';
    const evs = t.events || [];
    const el = evs.length ? `<h4 class="msec">Coming up<em>from your calendar</em><span>${evs.length}</span></h4><div class="mlist mevents">${evs.slice(0, 8).map(eventRow).join('')}</div>` : '';
    const goals = (t.goals || []);
    const gl = goals.length ? `<h4 class="msec">Goals<span>${goals.length}</span></h4><div class="mgoals">${goals.map(goalCard).join('')}</div>` : '';
    const label = (CHIPS.find(c => c[0] === S.chip) || CHIPS[0])[1];
    const all = listFor(S.chip), list = S.chip === 'todo' ? all.filter(it => !it.goal || !byId.has(it.goal) || (byId.get(it.goal) || {}).state !== 'active') : all;
    const empty = { todo: 'Nothing to do. Type above, or drop a card here.', recall: 'Nothing saved to remember yet. Drop a card on Remember that? in the Feed.', learn: 'No cards yet. Write cue :: answer above.', done: 'Nothing done yet today.' }[S.chip];
    const rows = list.slice(0, S.rows).map(it => row(it, S.chip)).join('');
    const more = list.length > S.rows ? `<button class="mmore" data-ma="more">Show ${Math.min(PAGE, list.length - S.rows)} more of ${list.length - S.rows}</button>` : '';
    return `<div class="mroom">${hero}${box}${el}${hl}${gl}<h4 class="msec">${esc(label)}${S.chip === 'todo' && goals.length ? '<em>not in a goal</em>' : ''}<span>${list.length}</span></h4>
      <div class="mlist">${rows || `<div class="mnone">${esc(empty)}</div>`}${more}</div></div>`;
  }
  function draw() {
    const el = $m(); if (!el) return;
    const sc = document.getElementById('mindwrap'), top = sc ? sc.scrollTop : 0;
    const inp = document.getElementById('mindadd'), val = inp ? inp.value : '', foc = inp && document.activeElement === inp;
    el.innerHTML = S.sess ? sessHTML() : roomHTML();
    document.body.classList.add('has-mind');
    const i2 = document.getElementById('mindadd'); if (i2) { i2.value = val; if (foc) i2.focus(); }
    if (sc) sc.scrollTop = top;
    if (!S.painted && S.today) { S.painted = true; requestAnimationFrame(() => { try { performance.mark('mind-painted'); performance.measure('mind-first-paint', 'mind-show', 'mind-painted'); } catch (e) { console.warn('mind: measure', e); } }); }
    if (S.want) { const w = S.want; S.want = null; follow(w); }
  }
  const refreshHead = () => { try { if (typeof A.refresh === 'function') A.refresh(); } catch (e) { console.warn('mind: refresh', e); } };

  /* ---------- the review session ---------- */
  function sessHTML() {
    const s = S.sess;
    if (s.end) {
      const total = s.good + s.again;
      return `<div class="msess end"><div class="mcard"><span class="mhi">${ic('spark')}</span><b class="mcue">All done</b>
        <p class="mans">${total} reviewed${total ? ` · ${s.good} still with you${s.again ? ` · ${s.again} to see again soon` : ''}` : ''}</p>
        <button class="btn primary" data-ma="back">Back to Mind</button></div></div>`;
    }
    const it = s.list[s.i], n = s.list.length;
    return `<div class="msess"><div class="mstep"><span>${s.i + 1} of ${n}</span><div class="mdots">${s.list.map((x, k) => `<i class="${k < s.i ? 'done' : k === s.i ? 'on' : ''}"></i>`).join('')}</div><button class="mbtn" data-ma="end" title="End the review (Esc)"><span>End</span><kbd>Esc</kbd></button></div>
      <div class="mcard ${s.shown ? 'shown' : ''}"><small class="mk">${it.fsrs && it.fsrs.state !== 'new' ? 'Review' : 'New card'}</small>
        <b class="mcue">${priv(it) ? 'Private card' : esc(it.cue || it.title)}</b>
        ${s.shown ? `<div class="mrule"></div><p class="mans">${priv(it) ? '' : esc(it.answer || 'No answer written. Did it come back to you?')}</p>` : ''}</div>
      <div class="mgrade">${s.shown
        ? `<button class="btn mg1" data-ma="again"><span>Had forgotten</span><kbd>1</kbd></button><button class="btn primary mg2" data-ma="good"><span>Still with me</span><kbd>2</kbd></button>`
        : `<button class="btn primary mshow" data-ma="reveal"><span>Show answer</span><kbd>Space</kbd></button>`}</div></div>`;
  }
  async function startSession() {
    if (S.sess) return;
    try {
      const r = await getJ('/api/mind/next?n=10');
      if (!r.ok || !r.items.length) { say('Nothing to review right now'); return; }
      S.sess = { list: r.items, i: 0, shown: false, good: 0, again: 0, end: false, busy: false };
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) { console.warn('mind: blur', e); }
      draw(); refreshHead();
    } catch (e) { console.warn('mind: session', e); say('Could not start the review just now'); }
  }
  function reveal() { const s = S.sess; if (!s || s.end || s.shown) return; s.shown = true; sfx('reveal'); draw(); }
  async function grade(g) {
    const s = S.sess; if (!s || s.end || !s.shown || s.busy) return;
    const it = s.list[s.i]; s.busy = true;
    if (g === 'good') sfx('remember'); else sfx('forgot');
    try { const r = await post('/api/mind/grade', { id: it.id, grade: g }); if (!r || !r.ok) throw new Error((r && r.error) || 'grade'); }
    catch (e) { console.warn('mind: grade', e); s.busy = false; say('Could not save that grade'); return; }
    s[g]++; s.busy = false; s.i++; s.shown = false;
    if (s.i >= s.list.length) { s.end = true; sfx('session-end'); soon(); }
    draw();
  }
  function endSession() { if (!S.sess) return; const was = S.sess; S.sess = null; if (!was.end && was.good + was.again) sfx('session-end'); draw(); refreshHead(); soon(); }
  const typing = t => !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  const live = () => S.shown && S.sess && (A.state ? (() => { const st = A.state(); return st.mode === 'stage' && st.view === 'mind'; })() : true);
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;          // plain keys only
    if (e.defaultPrevented || typing(e.target) || !live()) return;         // keys are dead while typing
    const k = e.key;
    if (k === ' ' || k === 'Spacebar') { e.preventDefault(); if (S.sess.end) return endSession(); return reveal(); }
    if (k === '1') { e.preventDefault(); return grade('again'); }
    if (k === '2') { e.preventDefault(); return grade('good'); }
    if (k === 'Enter' && S.sess.end) { e.preventDefault(); return endSession(); }
    if (k === 'Escape') { e.preventDefault(); return endSession(); }
  }, true);
  document.addEventListener('keyup', e => { if ((e.key === ' ' || e.key === 'Spacebar') && live() && !typing(e.target)) e.preventDefault(); }, true);

  /* ---------- actions ---------- */
  const ACT = { done: ['act', { do: 'done' }, 'done'], reopen: ['act', { do: 'reopen' }, 'tap'], later: ['act', { do: 'snooze', until: 'later' }, 'tap'], tomorrow: ['act', { do: 'snooze', until: 'tomorrow' }, 'tap'],
    learn: ['act', { do: 'learn' }, 'remember'], drop: ['act', { do: 'drop' }, 'tap'] };
  async function act(a, id, b) {
    const d = ACT[a]; if (!d || S.busy.has(id)) return;
    const it = byId.get(id), wasGoal = it && it.kind === 'goal';
    S.busy.add(id); if (b) b.disabled = true;
    const rowEl = b && b.closest('.mrow,.mgoal'); if (rowEl && a !== 'reopen') rowEl.classList.add('going');
    sfx(a === 'done' && wasGoal ? 'goal' : d[2], b);
    try {
      const r = await post('/api/mind/' + d[0], { id, ...d[1] });
      if (!r || !r.ok) throw new Error((r && r.error) || a);
      if (r.item) { const k = (S.all || []).findIndex(x => x.id === id); if (k >= 0) S.all[k] = r.item; byId.set(id, r.item); }
      if (a === 'learn') say('Added to your reviews');
    } catch (e) { console.warn('mind: act', e); say('Could not do that just now'); }
    S.busy.delete(id); load();
  }
  // a habit check-in answered (here, in the Feed's Today band, or on the small card)
  async function answer(id, ans, el) {
    if (!id || S.busy.has(id)) return null;
    S.busy.add(id); if (el) el.disabled = true;
    if (ans === 'yes') sfx('done', el); else sfx('tap', el);
    let r = null;
    try { r = await post('/api/mind/answer', { id, answer: ans }); if (!r || !r.ok) throw new Error((r && r.error) || 'answer'); }
    catch (e) { console.warn('mind: answer', e); say('Could not do that just now'); }
    S.busy.delete(id);
    if (r && r.ok) {
      const it = r.item; if (it) { const k = (S.all || []).findIndex(x => x.id === id); if (k >= 0) S.all[k] = it; byId.set(id, it); }
      if (r.talk) say(r.said, { action: 'Talk it through', fn: () => talk(id) }); else say(r.said);
    }
    load(); return r;
  }
  // an appointment reminder answered: OK closes it, Snooze asks again in a few minutes
  async function eventAct(key, what, el) {
    if (!key || S.busy.has(key)) return null;
    S.busy.add(key); if (el) el.disabled = true; if (what === 'snooze') sfx('tap', el); else sfx('done', el);
    try { const r = await post('/api/calendar/act', { id: key, do: what }); if (!r || !r.ok) throw new Error((r && r.error) || 'calendar'); if (what === 'snooze') say("Okay, I'll tell you again in a few minutes."); }
    catch (e) { console.warn('mind: calendar', e); say('Could not do that just now'); }
    S.busy.delete(key); load();
  }
  // "Not yet": she asks why, gently, in her chat
  async function talk(id) {
    const it = byId.get(id) || ((S.today && S.today.habits) || []).find(x => x.id === id) || {};
    const what = priv(it) ? 'one of my habits' : `"${it.title}"`;
    try {
      const r = await post('/api/anima/say', { text: `Check-in: I haven't done ${what} today. Gently ask me why, and help me get to it.` });
      if (r && r.ok) { sfx('send'); try { A.go('anima'); } catch (e) { console.warn('mind: go anima', e); } }
      else say(r && r.error === 'hub-down' ? 'Anima is not running' : 'Could not reach Anima');
    } catch (e) { console.warn('mind: talk', e); say('Could not reach Anima'); }
  }
  const REMIND = /\b(every\s*day|everyday|daily|each (day|morning|night)|every (morning|evening|night|weekday)|weekdays|tomorrow|tonight|this evening|at \d{1,2}(:\d{2})?\s*(am|pm)?|in (\d+|a|an|half an) (minutes?|mins?|hours?|hrs?))\b/i;
  async function addFrom(text) {
    let v = String(text || '').trim(); if (!v) return false;
    let body;
    if (!/^goal\s*:/i.test(v) && !/::/.test(v) && REMIND.test(v)) {        // "remind me to stretch every day at 8": the server reads it
      try {
        const r = await post('/api/mind/remind', { text: /^remind me/i.test(v) ? v : 'remind me to ' + v }); if (!r || !r.ok) throw new Error((r && r.error) || 'remind');
        sfx('done'); say(r.said);
        if (S.all) { S.all.unshift(r.item); byId.set(r.item.id, r.item); }
        if (r.item.kind === 'todo') S.chip = 'todo';
        S.want = { id: r.item.id, quiet: true }; refreshHead(); draw(); load(); return true;
      } catch (e) { console.warn('mind: remind', e); say('Could not add that just now'); return false; }
    }
    const g = /^goal\s*:\s*(.+)$/i.exec(v), c = /^(.+?)\s*::\s*(.+)$/.exec(v);
    if (g) body = { kind: 'goal', title: g[1] };
    else if (c) body = { kind: 'learn', title: c[1], cue: c[1], answer: c[2] };
    else body = { kind: 'todo', title: v.replace(/^remind me to\s+/i, '') };
    try {
      const r = await post('/api/mind/add', body); if (!r || !r.ok) throw new Error((r && r.error) || 'add');
      sfx(body.kind === 'goal' ? 'goal' : 'done');
      if (S.all) { S.all.unshift(r.item); byId.set(r.item.id, r.item); }
      S.chip = body.kind === 'learn' ? 'learn' : body.kind === 'todo' ? 'todo' : S.chip;
      S.want = { id: r.item.id, quiet: true }; refreshHead(); draw(); load(); return true;
    } catch (e) { console.warn('mind: add', e); say('Could not add that just now'); return false; }
  }
  document.addEventListener('submit', e => {
    const f = e.target.closest && e.target.closest('#mind .madd'); if (!f) return;
    e.preventDefault();
    const inp = f.querySelector('input'); addFrom(inp.value).then(ok => { if (ok) inp.value = ''; });
  });
  document.addEventListener('click', e => {
    const chip = e.target.closest && e.target.closest('[data-mchip]');
    if (chip) { const k = chip.dataset.mchip; if (k !== S.chip) { S.chip = k; S.rows = PAGE; sfx('chip', chip); keep(); refreshHead(); draw(); } return; }
    const b = e.target.closest && e.target.closest('#mind [data-ma]'); if (!b) return;
    const a = b.dataset.ma, id = b.dataset.id || '';
    if (a === 'review') { sfx('tap', b); return startSession(); }
    if (a === 'reveal') return reveal();
    if (a === 'again' || a === 'good') return grade(a);
    if (a === 'end' || a === 'back') { sfx('tap', b); return endSession(); }
    if (a === 'more') { S.rows += PAGE; sfx('tap', b); return draw(); }
    if (a === 'noop') return;
    if (a === 'hyes' || a === 'hno') return answer(id, a === 'hyes' ? 'yes' : 'no', b);
    if (a === 'htalk') { sfx('tap', b); return talk(id); }
    if (a === 'eok' || a === 'esnooze') return eventAct(id, a === 'eok' ? 'ok' : 'snooze', b);
    if (a === 'hdrop') return act('drop', id, b);
    act(a, id, b);
  });

  /* ---------- drops: the room makes a to-do, a goal card makes that goal's to-do ---------- */
  const SRC = p => p.kind === 'commit' ? { type: 'commit', ref: `${p.repo || ''}@${p.hash || ''}` } : p.kind === 'note' ? { type: 'note', ref: p.path || p.id || '' }
    : p.kind === 'agent' ? { type: 'worker', ref: p.id || '' } : p.kind === 'post' ? { type: 'post', ref: p.id || '' } : { type: 'item', ref: p.id || '' };
  const dropOk = p => !!p && !p.mind && ['item', 'post', 'commit', 'note', 'agent'].includes(p.kind);
  async function dropAdd(p, goal) {
    try {
      const r = await post('/api/mind/add', { kind: 'todo', title: String(p.title || 'Something to come back to').slice(0, 300), goal: goal || undefined, src: SRC(p), channel: 'drop' });
      if (!r || !r.ok) throw new Error((r && r.error) || 'add');
      if (S.all) { S.all.unshift(r.item); byId.set(r.item.id, r.item); }
      say(goal ? 'Added to the goal' : 'Added to To do'); load();
    } catch (e) { console.warn('mind: drop', e); say('Could not add that just now'); }
  }
  if (A.drop && typeof A.drop.target === 'function') {
    A.drop.target('#mindwrap', { accepts: dropOk, label: 'Make a to-do', onDrop: p => dropAdd(p) });
    A.drop.target('#mind .mgoal', { accepts: dropOk, label: 'Add to this goal', onDrop: (p, el) => dropAdd(p, el.dataset.id) });
  }

  /* ---------- go: {new:'task'} · {review} · {goal} · {id} ---------- */
  function follow(arg) {
    if (!arg) return;
    if (arg.review) { if (!S.sess) startSession(); return; }
    if (arg.new) { const i = document.getElementById('mindadd'); if (i) { i.focus(); i.select(); } return; }
    const id = arg.goal || arg.id; if (!id) return;
    const el = document.querySelector(`#mind [data-id="${CSS.escape(id)}"]`);
    if (!el) {                                                            // not drawn: its chip, and enough rows to reach it
      const it = byId.get(id), k = it && CHIPS.find(([c]) => inChip(it, c)); if (!k || arg.tried) return;
      S.chip = k[0]; S.rows = Math.max(S.rows, Math.ceil((listFor(k[0]).findIndex(x => x.id === id) + 1) / PAGE) * PAGE);
      S.want = { ...arg, tried: true }; refreshHead(); draw(); return;
    }
    if (!arg.quiet) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); else el.scrollIntoView({ block: 'nearest' });
    el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 1800);
  }
  if (A.on) {
    A.on('go', d => { if (!d || d.view !== 'mind') return; if (S.shown && S.today) follow(d.arg); else S.want = d.arg || null; });
    A.on('create', d => { if (d && d.kind === 'task') S.want = S.want || { new: 'task' }; });
    A.on('sse', m => {
      if (!m) return;
      if (m.type === 'mind') {
        const it = m.item || {};
        if (S.all) { const k = S.all.findIndex(x => x.id === it.id); if (m.op === 'forget') { if (k >= 0) S.all.splice(k, 1); byId.delete(it.id); } else if (k >= 0) S.all[k] = it; else S.all.unshift(it); if (m.op !== 'forget') byId.set(it.id, it); }
        soon();
      } else if (m.type === 'calendar') {
        if (m.op === 'error') console.warn('mind: calendar sync', m.error);
        soon();
      } else if (m.type === 'nudge' && m.item && m.item.kind === 'event') {
        const it = m.item, q = it.ask || 'An appointment is coming up';
        const st = A.state ? A.state().mode : '';
        if (st !== 'stage' && typeof A.peekCard === 'function') {         // closed: the small card tells you (never takes focus)
          A.peekCard({ title: q, sub: 'Anima · your calendar', id: it.id, actions: [
            { label: 'OK', primary: true, fn: () => eventAct(it.key, 'ok') }, { label: 'Snooze', fn: () => eventAct(it.key, 'snooze') }] });
        } else say(q, { action: 'Snooze', fn: () => eventAct(it.key, 'snooze') });
        soon();
      } else if (m.type === 'nudge' && m.item && m.item.kind === 'habit') {
        const it = m.item, q = it.ask || 'A check-in from Anima';
        const st = A.state ? A.state().mode : '';
        if (st !== 'stage' && typeof A.peekCard === 'function') {         // closed: the small card asks (never takes focus)
          A.peekCard({ title: q, sub: 'Anima · a check-in', id: it.id, actions: [
            { label: 'Yes', primary: true, fn: () => answer(it.id, 'yes') }, { label: 'Not yet', fn: () => answer(it.id, 'no') }, { label: 'Later', fn: () => answer(it.id, 'later') }] });
        } else try { A.nudge({ text: q, view: 'mind', arg: { id: it.id }, action: 'Answer', id: it.id }); } catch (e) { console.warn('mind: nudge', e); }
        soon();
      } else if (m.type === 'nudge' && m.item) {
        const it = m.item;
        const text = it.kind === 'catchup' ? `${it.count} thing${it.count === 1 ? '' : 's'} came up while you were busy` : priv(it) || !it.title ? 'A reminder is due' : it.title;
        try { A.nudge({ text, view: 'mind', arg: it.kind === 'catchup' ? {} : { id: it.id }, action: 'Show', id: it.id }); } catch (e) { console.warn('mind: nudge', e); }
      }
    });
  }

  /* ---------- the view ---------- */
  const impl = {
    show() {
      S.shown = true;
      try { performance.mark('mind-show'); } catch (e) { console.warn('mind: mark', e); }
      draw();
      load();
    },
    hide() { S.shown = false; if (S.sess && S.sess.end) S.sess = null; },
    subtitle() {
      if (S.sess) return S.sess.end ? 'Review done' : 'Review · Space shows the answer · 1 had forgotten · 2 still with me';
      const t = S.today; if (!t) return 'Goals, to-dos and what to remember';
      return t.brief || 'Goals, to-dos and what to remember';
    },
    actions() { return ''; },
    filters() {
      if (S.sess) return '';
      const n = counts();
      return CHIPS.map(([k, l]) => `<button class="chip ${S.chip === k ? 'on' : ''}" data-mchip="${k}" aria-pressed="${S.chip === k}">${l}${S.all && n[k] ? ` <span class="cn">${n[k]}</span>` : ''}</button>`).join('');
    },
  };
  A.view('mind', impl);
  A.mind = { state: () => S, review: startSession, answer, talk, event: eventAct };
  badge();
  load();                                                                 // the badge is right from the start, not only after the room was opened
})();
