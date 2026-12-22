// owner: Wave-2 USAGE task (T5): the Usage view (#usagewrap > #usage), registered with Animus.view('usage', {show, hide, subtitle, actions})
// Reads GET /api/usage/summary?days=N and GET /api/usage/session?id=; refreshes on SSE {type:'usage'} while shown.
(() => {
  'use strict';
  const A = window.Animus; if (!A || !A.view) return;
  const RANGES = [7, 30, 90];
  const S = {
    days: RANGES.includes(+localStorage.getItem('usageDays')) ? +localStorage.getItem('usageDays') : 30,
    metric: localStorage.getItem('usageMetric') === 'cost' ? 'cost' : 'tokens',
    data: null, status: 'idle', err: '', shown: false, open: new Set(), turns: {}, table: false, all: new Set(), seq: 0, reloadT: 0, ro: null, lastW: 0,
  };
  const root = () => document.getElementById('usage');
  const H = s => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const icon = () => (typeof EICON === 'string' ? EICON : '<img class="amark eicon" src="/ui/anima-icon-256.png" alt="" draggable="false">');
  const tapSound = el => { try { typeof play === 'function' && play('tap', el); } catch {} };

  /* ---------- numbers ---------- */
  const tok = r => (+r.in || 0) + (+r.out || 0) + (+r.cacheW || 0) + (+r.cacheR || 0);
  const fmtN = n => {
    n = +n || 0; const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B';
    if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  };
  const fmtC = c => { c = +c || 0; if (c === 0) return '$0'; if (c < .01) return '<$0.01'; if (c < 100) return '$' + c.toFixed(2); if (c < 10000) return '$' + Math.round(c).toLocaleString('en-US'); return '$' + fmtN(c); };
  const val = r => S.metric === 'cost' ? (+r.cost || 0) : tok(r);
  const fmtV = v => S.metric === 'cost' ? fmtC(v) : fmtN(v);
  const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
  const model = m => {                                             // claude-opus-5-5 -> Opus 5.5
    const s = String(m || 'unknown'), x = s.match(/(opus|sonnet|haiku|fable)[-_ ]?(\d+)(?:[-_.](\d{1,2}))?(?![\d])/i);
    if (x) return x[1][0].toUpperCase() + x[1].slice(1).toLowerCase() + ' ' + x[2] + (x[3] ? '.' + x[3] : '');
    return s.replace(/^claude-/, '');
  };
  const family = m => { const x = String(m || '').match(/opus|sonnet|haiku|fable/i); return x ? x[0][0].toUpperCase() + x[0].slice(1).toLowerCase() : model(m); };
  const pdate = d => { if (!d) return null; if (typeof d === 'number') return new Date(d < 1e12 ? d * 1000 : d); const s = String(d); return new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00' : s); };
  const dayKey = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const fmtDay = (d, o) => { const dt = pdate(d); return dt && !isNaN(dt) ? dt.toLocaleDateString('en-US', o || { month: 'short', day: 'numeric' }) : ''; };
  const ago = d => {
    const dt = pdate(d); if (!dt || isNaN(dt)) return ''; const s = (Date.now() - dt) / 1000;
    if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago';
    if (s < 86400 * 7) return Math.round(s / 86400) + ' d ago'; return fmtDay(dt);
  };
  const clock = d => { const dt = pdate(d); return dt && !isNaN(dt) ? dt.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };

  /* ---------- data ---------- */
  async function load(quiet) {
    const my = ++S.seq;
    const el0 = root(), head = () => { try { typeof renderHead === 'function' && view === 'usage' && renderHead(); } catch {} };
    if (!S.data) { S.status = 'loading'; draw(); head(); }
    else if (!quiet && el0) el0.classList.add('ubusy');             // keep the old numbers on screen, dimmed, while the new range loads
    try {
      const r = await fetch(`/api/usage/summary?days=${S.days}`);
      if (!r.ok) throw new Error(r.status === 404 ? 'missing' : 'HTTP ' + r.status);
      const j = await r.json(); if (my !== S.seq) return;
      if (!j || j.ok === false) throw new Error((j && j.error) || 'bad');
      S.data = j; S.status = 'ok'; S.turns = {};
      for (const id of S.open) loadTurns(id);
    } catch (e) { if (my !== S.seq) return; S.status = 'error'; S.err = String(e && e.message || e); if (!quiet) { S.data = null; S.open.clear(); } }
    if (el0) el0.classList.remove('ubusy');
    draw(); head();
  }
  async function loadTurns(id) {
    if (S.turns[id] && S.turns[id] !== 'error') return;
    S.turns[id] = 'loading'; drawSession(id);
    try { const j = await (await fetch(`/api/usage/session?id=${encodeURIComponent(id)}`)).json(); if (!j || j.ok === false) throw 0; S.turns[id] = j; }
    catch { S.turns[id] = 'error'; }
    drawSession(id);
  }
  // every day of the range, zeros where nothing ran
  function days(d) {
    const by = new Map((d.byDay || []).map(x => [String(x.day).slice(0, 10), x]));
    const to = pdate(d.range && d.range.to) || new Date(), out = [];
    for (let i = S.days - 1; i >= 0; i--) { const dt = new Date(to.getFullYear(), to.getMonth(), to.getDate() - i, 12); const k = dayKey(dt); out.push(by.get(k) || { day: k, in: 0, out: 0, cacheW: 0, cacheR: 0, cost: 0 }); }
    return out;
  }

  /* ---------- drawing ---------- */
  const card = (cls, head, body) => `<section class="ucard ${cls}">${head ? `<div class="uhead">${head}</div>` : ''}${body}</section>`;
  function empty(kind) {
    const T = {
      loading: ['Reading your usage', 'Adding up every Claude Code session on this PC.'],
      none: ['No usage in this range', `Nothing ran in the last ${S.days} days. When Claude Code works, its tokens show up here.`],
      missing: ['Usage is not ready yet', 'The usage reader is not running in this version of Animus yet.'],
      error: ['Usage could not be read', 'The transcripts could not be added up just now.'],
    }[kind];
    return `<div class="uempty ${kind}">${icon()}<b>${T[0]}</b><span>${T[1]}</span>${kind === 'loading' ? '<i class="uload"><i></i></i>' : kind === 'none' ? (S.days < 90 ? '<div class="erow"><button class="btn" data-u="wider">Look at 90 days</button></div>' : '') : '<div class="erow"><button class="btn" data-u="retry">Try again</button></div>'}</div>`;
  }
  function headline(d) {
    const t = d.totals || {}, total = tok(t);
    const bm = [...(d.byModel || [])].sort((a, b) => tok(b) - tok(a))[0], bp = [...(d.byProject || [])].sort((a, b) => tok(b) - tok(a))[0];
    const span = S.days === 1 ? 'Today' : `Last ${S.days} days`;
    let s = `<b>${span}:</b> <em>${fmtN(total)} tokens</em>`;
    if (bm) s += `, mostly <em>${H(family(bm.model))}</em>`;
    if (bp) s += ` in <em>${H(bp.project)}</em>`;
    const side = [];
    if (bm && total) side.push(`${H(model(bm.model))} is ${pct(tok(bm), total)}% of tokens`);
    if (bp && total) side.push(`${H(bp.project)} is ${pct(tok(bp), total)}%`);
    return `<h2 class="uline">${s}.</h2><p class="usub">${side.join(' · ')}${side.length ? ' · ' : ''}${H(fmtDay(d.range && d.range.from))} – ${H(fmtDay(d.range && d.range.to))}</p>`;
  }
  function tiles(d) {
    const t = d.totals || {}, total = tok(t), cache = (+t.cacheR || 0) + (+t.cacheW || 0), dd = days(d), act = dd.filter(x => tok(x) > 0).length || 1;
    const T = [
      ['Tokens', fmtN(total), `${fmtN(t.in)} in · ${fmtN(t.out)} out`],
      ['Cost', fmtC(t.cost), `about ${fmtC((+t.cost || 0) / act)} a working day`],
      ['Cache', `${pct(cache, total)}%`, `${fmtN(t.cacheR)} read · ${fmtN(t.cacheW)} written`],
      ['Sessions', fmtN(t.sessions), `${fmtN(t.msgs)} replies from Claude`],
    ];
    return `<div class="utiles">${T.map(([l, v, s]) => `<div class="utile"><span class="ul">${l}${l === 'Cost' ? ' <i class="uest">estimate</i>' : ''}</span><b>${v}</b><span class="us">${s}</span></div>`).join('')}</div>`;
  }
  function chart(d, W) {
    const dd = days(d), vals = dd.map(val), max = Math.max(...vals, 0);
    const H0 = 190, pl = 44, pr = 8, pt = 14, pb = 24, w = Math.max(240, W), iw = w - pl - pr, ih = H0 - pt - pb;
    const nice = m => { if (m <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(m))), f = m / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
    const top = nice(max), ticks = [0, top / 2, top];
    const slot = iw / dd.length, bw = Math.max(2, Math.min(24, slot - 2)), y = v => pt + ih - (v / top) * ih;
    const every = dd.length <= 7 ? 1 : dd.length <= 31 ? (W < 560 ? 7 : 5) : 15;
    let g = '';
    for (const t of ticks) g += `<line class="ugrid" x1="${pl}" x2="${w - pr}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="utick" x="${pl - 8}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${t === 0 ? '0' : fmtV(t)}</text>`;
    dd.forEach((x, i) => {
      const v = vals[i], cx = pl + slot * i + slot / 2, h = v > 0 ? Math.max(2, (v / top) * ih) : 0, x0 = cx - bw / 2, y0 = pt + ih - h, r = Math.min(4, bw / 2, h);
      const path = h ? `M${x0},${pt + ih}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${pt + ih}Z` : '';
      g += `<g class="ubar${i === dd.length - 1 ? ' today' : ''}" data-i="${i}"><rect class="uhit" x="${(pl + slot * i).toFixed(1)}" y="${pt}" width="${slot.toFixed(1)}" height="${ih + pb}"/>${path ? `<path d="${path}"/>` : ''}</g>`;
      if ((dd.length - 1 - i) % every === 0) g += `<text class="utick" x="${cx.toFixed(1)}" y="${H0 - 6}" text-anchor="middle">${H(fmtDay(x.day))}</text>`;
    });
    g += `<line class="ubase" x1="${pl}" x2="${w - pr}" y1="${pt + ih}" y2="${pt + ih}"/>`;
    return `<svg class="uchart" width="${w}" height="${H0}" viewBox="0 0 ${w} ${H0}" role="img" aria-label="${S.metric === 'cost' ? 'Estimated cost' : 'Tokens'} per day, last ${S.days} days, peak ${fmtV(max)}">${g}</svg>`;
  }
  function dayTable(d) {
    const dd = days(d).filter(x => tok(x) > 0).reverse();
    return `<div class="utable"><table><thead><tr><th>Day</th><th>Input</th><th>Output</th><th>Cache write</th><th>Cache read</th><th>Cost <i class="uest">estimate</i></th></tr></thead><tbody>${dd.map(x => `<tr><td>${H(fmtDay(x.day, { weekday: 'short', month: 'short', day: 'numeric' }))}</td><td>${fmtN(x.in)}</td><td>${fmtN(x.out)}</td><td>${fmtN(x.cacheW)}</td><td>${fmtN(x.cacheR)}</td><td>${fmtC(x.cost)}</td></tr>`).join('') || '<tr><td colspan="6">Nothing ran in this range.</td></tr>'}</tbody></table></div>`;
  }
  function list(rows, name, sub, max) {
    const total = rows.reduce((s, r) => s + val(r), 0), top = Math.max(...rows.map(val), 0) || 1, shown = rows.slice(0, max || 6), rest = rows.slice(max || 6);
    const row = (r, i) => { const v = val(r); return `<div class="urow" title="${H(name(r))}: ${fmtN(tok(r))} tokens · ${fmtC(r.cost)} estimate">
      <div class="un"><b>${H(name(r))}</b>${sub(r) ? `<span>${H(sub(r))}</span>` : ''}</div>
      <div class="ut"><i style="width:${Math.max(v > 0 ? 1.5 : 0, v / top * 100).toFixed(2)}%"></i></div>
      <div class="uv"><b>${fmtV(v)}</b><span>${pct(v, total)}%</span></div></div>`; };
    let h = shown.map(row).join('');
    if (rest.length) { const o = rest.reduce((a, r) => ({ in: a.in + (+r.in || 0), out: a.out + (+r.out || 0), cacheW: a.cacheW + (+r.cacheW || 0), cacheR: a.cacheR + (+r.cacheR || 0), cost: a.cost + (+r.cost || 0) }), { in: 0, out: 0, cacheW: 0, cacheR: 0, cost: 0 }); h += row(Object.assign(o, { _other: rest.length })); }
    return h || '<div class="unone">Nothing yet.</div>';
  }
  function sessions(d) {
    const top = (d.top || []).slice(0, 12); if (!top.length) return '<div class="unone">No sessions in this range.</div>';
    const mx = Math.max(...top.map(val), 0) || 1;
    return top.map(s => `<div class="usess${S.open.has(s.session) ? ' open' : ''}" data-sid="${H(s.session)}">
      <button class="usrow" data-u="sess" aria-expanded="${S.open.has(s.session)}">
        <span class="uchev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></span>
        <span class="un"><b>${H(s.title || 'Untitled session')}</b><span>${H(s.project || '')}${s.model ? ' · ' + H(model(s.model)) : ''} · ${H(ago(s.last))}</span></span>
        <span class="ut"><i style="width:${(val(s) / mx * 100).toFixed(2)}%"></i></span>
        <span class="uv"><b>${fmtV(val(s))}</b><span>${S.metric === 'cost' ? fmtN(tok(s)) + ' tokens' : fmtC(s.cost)}</span></span>
      </button><div class="uturns">${turnsHTML(s.session)}</div></div>`).join('');
  }
  function turnsHTML(id) {
    if (!S.open.has(id)) return '';
    const t = S.turns[id];
    if (!t || t === 'loading') return '<div class="unone">Reading this session…</div>';
    if (t === 'error') return '<div class="unone">This session could not be read. <button class="ulink" data-u="turnsretry">Try again</button></div>';
    const turns = [...(t.turns || [])], n = turns.length; if (!n) return '<div class="unone">No replies with usage in this session.</div>';
    const mx = Math.max(...turns.map(tok), 1), W = 100 / Math.max(n, 1);
    const spark = `<svg class="uspark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-label="Tokens per reply, ${n} replies">${turns.map((x, i) => { const h = Math.max(.6, tok(x) / mx * 26); return `<rect x="${(i * W + W * .12).toFixed(3)}" y="${(28 - h).toFixed(2)}" width="${Math.max(.3, W * .76).toFixed(3)}" height="${h.toFixed(2)}"/>`; }).join('')}</svg>`;
    const sum = turns.reduce((a, x) => a + (+x.cost || 0), 0), lim = S.all.has(id) ? 400 : 12, recent = turns.slice(-lim).reverse();
    return `<div class="uturnhead"><span>${n} replies · ${fmtN(turns.reduce((a, x) => a + tok(x), 0))} tokens · ${fmtC(sum)} <i class="uest">estimate</i></span>${spark}</div>
      <div class="utable"><table><thead><tr><th>When</th><th>Model</th><th>Input</th><th>Output</th><th>Cache write</th><th>Cache read</th><th>Cost</th></tr></thead><tbody>
      ${recent.map(x => `<tr><td>${H(clock(x.at))}</td><td>${H(model(x.model))}</td><td>${fmtN(x.in)}</td><td>${fmtN(x.out)}</td><td>${fmtN(x.cacheW)}</td><td>${fmtN(x.cacheR)}</td><td>${fmtC(x.cost)}</td></tr>`).join('')}
      </tbody></table>${n > lim ? `<div class="unone">Latest ${lim} of ${n} replies${lim < 400 ? ` · <button class="ulink" data-u="allturns">Show ${Math.min(n, 400) - lim} more</button>` : ''}</div>` : ''}</div>`;
  }
  function chartWidth() { const el = root(), c = el && el.querySelector('.uplot'); return c ? c.clientWidth : Math.max(300, (el ? el.clientWidth : 800) - 44); }
  function draw() {
    const el = root(); if (!el) return;
    const d = S.data;
    if (!d) { el.innerHTML = empty(S.status === 'loading' || S.status === 'idle' ? 'loading' : S.err === 'missing' ? 'missing' : 'error'); return; }
    if (!tok(d.totals || {}) && !(d.top || []).length) { el.innerHTML = empty('none'); return; }
    const st = el.querySelector('.uchartcard') ? null : 0;
    const proj = [...(d.byProject || [])].sort((a, b) => val(b) - val(a)), mods = [...(d.byModel || [])].sort((a, b) => val(b) - val(a));
    const top = [...(d.top || [])].sort((a, b) => val(b) - val(a)); d.top = top;
    const unit = S.metric === 'cost' ? 'Cost per day <i class="uest">estimate</i>' : 'Tokens per day';
    el.innerHTML = `
      ${card('uhero', '', headline(d) + tiles(d))}
      ${card('uchartcard', `<h3>${unit}</h3><span class="uhint">${S.metric === 'cost' ? 'Cost is worked out from public token prices.' : 'Input, output and cache together'}</span><button class="chip${S.table ? ' on' : ''}" data-u="table">Table</button>`, `<div class="uplot">${S.table ? dayTable(d) : ''}</div>`)}
      <h3 class="ucap">Where it went</h3>
      <div class="ugrid2">
        ${card('ulist', `<h3>By project</h3><span class="uhint">${proj.length} project${proj.length === 1 ? '' : 's'}</span>`, list(proj, r => r._other ? `${r._other} more` : (r.project || 'Other'), r => r._other ? '' : `${fmtN(r.sessions)} session${+r.sessions === 1 ? '' : 's'}${r.path ? ' · ' + r.path : ''}`))}
        ${card('ulist', `<h3>By model</h3><span class="uhint">${mods.length} model${mods.length === 1 ? '' : 's'}</span>`, list(mods, r => r._other ? `${r._other} more` : model(r.model), r => r._other ? '' : `${fmtN(r.msgs)} replies · ${fmtC(r.cost)}`))}
      </div>
      ${card('usessions', `<h3>Top sessions</h3><span class="uhint">Open one to see every reply</span>`, sessions(d))}
      <p class="ufoot">Counted from Claude Code transcripts on this PC${d.generatedAt ? ` · updated ${H(ago(d.generatedAt))}` : ''}. Costs are estimates from public prices, not your bill.</p>`;
    if (!S.table) drawChart();
    S.lastW = chartWidth();
    if (st === 0) rise(el);
  }
  function drawChart() {
    const el = root(), p = el && el.querySelector('.uplot'); if (!p || !S.data || S.table) return;
    p.innerHTML = chart(S.data, p.clientWidth || chartWidth()) + '<div class="utip" role="tooltip"></div>';
    if (S.focus) focusDay();
  }
  // Animus.go('usage', {day}): widen the range if needed, then show that day's bar with its numbers
  function focusDay() {
    const el = root(), k = S.focus, i = S.data ? days(S.data).findIndex(x => x.day === k) : -1; S.focus = '';
    const g = i >= 0 && el && el.querySelector(`.ubar[data-i="${i}"]`); if (!g) return;
    try { el.querySelector('.uchartcard').scrollIntoView({ block: 'nearest' }); tip({ target: g }); } catch {}
  }
  function drawSession(id) {
    const el = root(); if (!el) return;
    const box = [...el.querySelectorAll('.usess')].find(b => b.dataset.sid === id); if (!box) return;
    box.querySelector('.uturns').innerHTML = turnsHTML(id);
  }
  // cards rise one after another, like the rest of the app (only while the window is open and motion is allowed)
  function rise(el) {
    try { if (typeof wa !== 'function' || (typeof reduced === 'function' && reduced())) return; } catch { return; }
    [...el.querySelectorAll('.ucard,.ucap')].forEach((c, i) => wa(c, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: (typeof T !== 'undefined' && T.rise) || 460, delay: Math.min(i, 5) * 45, easing: (typeof E !== 'undefined' && E.out) || 'ease-out', fill: 'backwards' }));
  }

  /* ---------- tooltip ---------- */
  function tip(e) {
    const el = root(), g = e.target.closest && e.target.closest('.ubar'), t = el && el.querySelector('.utip');
    if (!t) return;
    el.querySelectorAll('.ubar.hov').forEach(b => b !== g && b.classList.remove('hov'));
    if (!g || !S.data) { t.classList.remove('on'); return; }
    g.classList.add('hov');
    const x = days(S.data)[+g.dataset.i], p = t.parentElement.getBoundingClientRect();
    t.innerHTML = `<b>${H(fmtDay(x.day, { weekday: 'short', month: 'short', day: 'numeric' }))}</b>
      <div><span>Tokens</span><b>${fmtN(tok(x))}</b></div><div><span>Input</span><b>${fmtN(x.in)}</b></div><div><span>Output</span><b>${fmtN(x.out)}</b></div>
      <div><span>Cache read</span><b>${fmtN(x.cacheR)}</b></div><div><span>Cache write</span><b>${fmtN(x.cacheW)}</b></div><div class="uc"><span>Cost <i class="uest">estimate</i></span><b>${fmtC(x.cost)}</b></div>`;
    t.classList.add('on');
    const r = g.getBoundingClientRect(), tw = t.offsetWidth, th = t.offsetHeight;
    let lx = r.left - p.left + r.width / 2 + 12; if (lx + tw > p.width) lx = r.left - p.left + r.width / 2 - tw - 12;
    t.style.transform = `translate(${Math.max(0, lx)}px,${Math.max(0, 10)}px)`; void th;
  }

  /* ---------- events ---------- */
  function setDays(n) { if (!RANGES.includes(n) || n === S.days) return; S.days = n; localStorage.setItem('usageDays', n); syncChips(); load(); }
  function setMetric(m) { if (m === S.metric) return; S.metric = m; localStorage.setItem('usageMetric', m); syncChips(); draw(); }
  // the app may open on Usage before this file registered, so the header drew no actions: put them in now
  function ensureActions() { const va = document.getElementById('vactions'); if (va && S.shown && va.dataset.for === 'usage' && !va.querySelector('.useg')) va.innerHTML = impl.actions(); }
  function syncChips() { ensureActions(); document.querySelectorAll('#vactions [data-udays]').forEach(b => b.classList.toggle('on', +b.dataset.udays === S.days)); document.querySelectorAll('#vactions [data-umetric]').forEach(b => b.classList.toggle('on', b.dataset.umetric === S.metric)); }
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('[data-udays],[data-umetric]');
    if (a && a.closest('#vactions')) { tapSound(a); return a.dataset.udays ? setDays(+a.dataset.udays) : setMetric(a.dataset.umetric); }
    const b = e.target.closest && e.target.closest('#usage [data-u]'); if (!b) return;
    const k = b.dataset.u; tapSound(b);
    if (k === 'retry') return load();
    if (k === 'wider') return setDays(90);
    if (k === 'allturns') { const id = b.closest('.usess').dataset.sid; S.all.add(id); return drawSession(id); }
    if (k === 'table') { S.table = !S.table; return draw(); }
    if (k === 'sess' || k === 'turnsretry') {
      const box = b.closest('.usess'), id = box.dataset.sid;
      if (k === 'turnsretry') { delete S.turns[id]; return loadTurns(id); }
      const on = !S.open.has(id); on ? S.open.add(id) : S.open.delete(id);
      box.classList.toggle('open', on); b.setAttribute('aria-expanded', on);
      if (on) loadTurns(id); else drawSession(id);
    }
  });
  document.addEventListener('pointermove', e => { if (S.shown && e.target.closest && (e.target.closest('.uplot') || root().querySelector('.ubar.hov'))) tip(e); }, { passive: true });
  A.on('go', d => {
    const day = d && d.view === 'usage' && d.arg && /^\d{4}-\d{2}-\d{2}/.test(String(d.arg.day || '')) ? String(d.arg.day).slice(0, 10) : ''; if (!day) return;
    S.focus = day; if (S.table) S.table = false;
    const age = Math.ceil((Date.now() - pdate(day)) / 864e5), n = RANGES.find(r => r > age);
    if (age >= S.days && n) setDays(n); else if (S.data && S.shown) draw();
  });
  A.on('sse', m => { if (!m || m.type !== 'usage' || !S.shown) return; clearTimeout(S.reloadT); S.reloadT = setTimeout(() => load(true), 400); });

  const impl = {
    show() {
      if (S.shown) return; S.shown = true;
      const el = root(); syncChips();
      if (el && !S.ro && window.ResizeObserver) { S.ro = new ResizeObserver(() => { const w = chartWidth(); if (Math.abs(w - S.lastW) > 2) { S.lastW = w; drawChart(); } }); S.ro.observe(el); }
      if (S.data) draw();
      load(!!S.data);
    },
    hide() { S.shown = false; clearTimeout(S.reloadT); const t = root() && root().querySelector('.utip'); if (t) t.classList.remove('on'); },
    subtitle() {
      const d = S.data; if (!d) return S.status === 'error' ? 'Where your Claude usage goes' : 'Reading your usage…';
      const t = d.totals || {}; return `Last ${S.days} days · ${fmtN(tok(t))} tokens · ${fmtC(t.cost)} estimate`;
    },
    actions() {
      return `<div class="useg" role="group" aria-label="Range">${RANGES.map(n => `<button class="chip${n === S.days ? ' on' : ''}" data-udays="${n}">${n} days</button>`).join('')}</div>
        <div class="useg" role="group" aria-label="Measure"><button class="chip${S.metric === 'tokens' ? ' on' : ''}" data-umetric="tokens">Tokens</button><button class="chip${S.metric === 'cost' ? ' on' : ''}" data-umetric="cost">Cost</button></div>`;
    },
  };
  A.view('usage', impl);
})();
