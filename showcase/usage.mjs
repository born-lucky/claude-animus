// Animus Usage: what your Claude Code tokens are being spent on.
//
//   GET  /api/usage/summary?days=30    totals, per day, per model, per project, top sessions (by estimated cost)
//   GET  /api/usage/session?id=<sid>   one session's turns (time, model, tokens, cost), newest 500
//   GET  /api/usage/prices             the price table in use (edit usage-prices.json in the data folder)
//   POST /api/usage/rescan             rescan now and wait for it (normally it runs by itself)
//
// Reads Claude Code's own transcripts: ${CLAUDE_CONFIG_DIR || ~/.claude}/projects/<project>/<session>.jsonl and the
// subagent transcripts under <project>/<session>/subagents/*.jsonl (and <project>/subagents/*.jsonl). Only the usage
// numbers, model, time, working folder and a session title (<= 80 chars) are kept: never any transcript text.
//
// Incremental: each file remembers {size, mtimeMs, offset}; a grown file is read from its offset only (whole lines
// only, a half-written last line waits), a shrunk file is read again from the start, a removed file is dropped.
// Streamed replies repeat the same usage on several lines: records are keyed by message.id + requestId and the last
// line wins. A resumed session copies earlier turns into its new file: the same key is counted once.
// State lives in <data>/usage-cache.json (written atomically, debounced). Cost is an estimate at API list prices.
//
// No npm dependencies.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const CACHE_VERSION = 1;
const STALE_MS = 30000;            // a GET rescans when the data is older than this
const TIMER_MS = 60000;            // background rescan period ...
const ASKED_WINDOW = 5 * 60000;    // ... only while a client asked within this window
const READ_CONCURRENCY = 4;
const STAT_CONCURRENCY = 16;
const COLD_WAIT = 1500;            // the very first GET waits this long for the first scan, then answers with what it has
const SAVE_DEBOUNCE = 2000;
const TITLE_MAX = 80;
const TOP_MAX = 25;
const TURNS_MAX = 500;
const LINE_MAX = 64 * 1024 * 1024; // a single line longer than this is skipped

// ---------- prices (USD per million tokens). Edit <data>/usage-prices.json to change them. ----------
// cacheW5m / cacheW1h default to 1.25x / 2x input when left out. First matching entry wins (substring of the model id).
// Source: Anthropic API list prices (claude-api skill, cached 2026-11-03). Claude Code plans are not billed per token:
// this is what the same tokens would cost on the API.
export const DEFAULT_PRICES = [
  { match: 'fable-5-2', in: 8, out: 40, cacheR: 0.20 },
  { match: 'mythos-5-2', in: 8, out: 40, cacheR: 0.20 },
  { match: 'fable-5-1', in: 10, out: 50, cacheR: 0.25 },
  { match: 'mythos-5-1', in: 10, out: 50, cacheR: 0.25 },
  { match: 'fable-5', in: 10, out: 50, cacheR: 1.00 },
  { match: 'mythos-5', in: 10, out: 50, cacheR: 1.00 },
  { match: 'opus-5-5', in: 4, out: 20, cacheR: 0.20 },
  { match: 'opus-5', in: 5, out: 25, cacheR: 0.50 },
  { match: 'opus-4-8', in: 5, out: 25, cacheR: 0.50 },
  { match: 'opus-4-7', in: 5, out: 25, cacheR: 0.50 },
  { match: 'opus-4-6', in: 5, out: 25, cacheR: 0.50 },
  { match: 'opus-4-5', in: 5, out: 25, cacheR: 0.50 },
  { match: 'opus-4-1', in: 15, out: 75, cacheR: 1.50 },
  { match: 'opus-4', in: 15, out: 75, cacheR: 1.50 },
  { match: '3-opus', in: 15, out: 75, cacheR: 1.50 },
  { match: 'sonnet-5-5', in: 2, out: 10, cacheR: 0.10 },
  { match: 'sonnet-5', in: 2, out: 10, cacheR: 0.20 },
  { match: 'sonnet', in: 3, out: 15, cacheR: 0.30 },
  { match: 'haiku-5-5', in: 0.10, out: 0.50, cacheR: 0.01 },
  { match: 'haiku-4-5', in: 1, out: 5, cacheR: 0.10 },
  { match: '3-5-haiku', in: 0.80, out: 4, cacheR: 0.08 },
  { match: 'haiku', in: 0.25, out: 1.25, cacheR: 0.03 },
  // families, for ids not listed above
  { match: 'fable', in: 8, out: 40, cacheR: 0.20 },
  { match: 'mythos', in: 8, out: 40, cacheR: 0.20 },
  { match: 'opus', in: 4, out: 20, cacheR: 0.20 },
];

// ---------- small helpers ----------
const pad = n => String(n).padStart(2, '0');
export const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const startOfDay = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const round6 = x => Math.round(x * 1e6) / 1e6;
const num = v => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.round(v) : 0);
const ASSISTANT_RE = /"type"\s*:\s*"assistant"/;
const USER_RE = /"type"\s*:\s*"user"/;
const TITLE_RE = /"type"\s*:\s*"(summary|custom-title|ai-title)"/;
const CWD_RE = /"cwd"\s*:\s*"((?:[^"\\]|\\.){1,1000})"/;
const SID_RE = /"sessionId"\s*:\s*"([^"\\]{1,200})"/;

function cleanTitle(s) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > TITLE_MAX ? s.slice(0, TITLE_MAX - 1).trimEnd() + '…' : s;
}
// first real thing the person typed: skip tool results, slash-command wrappers, system caveats, meta lines
function userText(o) {
  if (!o || o.isMeta || o.isSidechain || o.isCompactSummary) return '';
  const c = o.message && o.message.content;
  let t = '';
  if (typeof c === 'string') t = c;
  else if (Array.isArray(c)) { const b = c.find(x => x && x.type === 'text' && typeof x.text === 'string'); if (b) t = b.text; }
  t = t.trim();
  if (!t || t.startsWith('<') || t.startsWith('Caveat:') || t.startsWith('[Request interrupted')) return '';
  return cleanTitle(t);
}
// "-home-user-work" -> "/home/user/work", "C--Users-me-app" -> "C:\Users\me\app" (lossy: "-" in names is ambiguous)
export function decodeProjectDir(name) {
  const m = /^([A-Za-z])--(.*)$/.exec(name);
  if (m) return `${m[1].toUpperCase()}:\\` + m[2].split('-').filter(Boolean).join('\\');
  return '/' + name.split('-').filter(Boolean).join('/');
}
const baseName = p => { const parts = String(p).split(/[\\/]+/).filter(Boolean); return parts.length ? parts[parts.length - 1] : String(p); };

async function pool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } }));
}

// ---------- the store ----------
export function createUsage({ dataDir, projectsDir, log = () => {}, broadcast = () => {}, timer = true } = {}) {
  const ROOT = projectsDir || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  const CACHE = path.join(dataDir || os.tmpdir(), 'usage-cache.json');
  const PRICES = path.join(dataDir || os.tmpdir(), 'usage-prices.json');

  // files[abs] = {size, mtimeMs, offset, sid, sub, project(dir name), cwd, title, titleKind, firstText, recs: Map(key -> rec)}
  // rec = [key, sid, tsMs, model, in, out, cw5m, cw1h, cr]
  let files = new Map();
  let version = 0;            // bumps whenever any record or title changed
  let scannedAt = 0;          // when the last scan finished
  let scanning = null;        // the running scan's promise
  let lastAsked = 0;
  let memo = new Map();       // summary memo: `${version}|${days}|${today}` -> result
  let aggVersion = -1, agg = null;
  let prices = DEFAULT_PRICES, pricesMtime = -1, priceMemo = new Map();
  let saveTimer = null, tick = null;
  let lastSig = '';
  let stats = { files: 0, read: 0, bytes: 0, skipped: 0, ms: 0 };

  // ---- prices ----
  function loadPrices() {
    let st = null; try { st = fs.statSync(PRICES); } catch {}
    if (!st) {
      if (pricesMtime !== 0) { pricesMtime = 0; prices = DEFAULT_PRICES; priceMemo.clear(); version++;
        try { fs.mkdirSync(path.dirname(PRICES), { recursive: true }); fs.writeFileSync(PRICES, JSON.stringify({ note: 'USD per million tokens. First entry whose "match" is part of the model id wins. cacheW5m/cacheW1h default to 1.25x/2x of "in". Estimates at API list prices.', prices: DEFAULT_PRICES }, null, 1)); } catch {} }
      return;
    }
    if (st.mtimeMs === pricesMtime) return;
    pricesMtime = st.mtimeMs;
    try {
      const o = JSON.parse(fs.readFileSync(PRICES, 'utf8'));
      const list = Array.isArray(o) ? o : o && Array.isArray(o.prices) ? o.prices : null;
      prices = list && list.length ? list.filter(p => p && typeof p.match === 'string') : DEFAULT_PRICES;
    } catch (e) { log('usage: bad usage-prices.json, using defaults', e.message); prices = DEFAULT_PRICES; }
    priceMemo.clear(); version++;
  }
  function priceOf(model) {
    let p = priceMemo.get(model);
    if (p === undefined) {
      const id = String(model || '').toLowerCase();
      const e = prices.find(x => id.includes(String(x.match).toLowerCase())) || null;
      p = e ? { in: +e.in || 0, out: +e.out || 0, cr: e.cacheR != null ? +e.cacheR : (+e.in || 0) * 0.1,
        w5: e.cacheW5m != null ? +e.cacheW5m : (+e.in || 0) * 1.25, w1: e.cacheW1h != null ? +e.cacheW1h : (+e.in || 0) * 2 } : null;
      priceMemo.set(model, p);
    }
    return p;
  }
  const costOf = r => { const p = priceOf(r[3]); return p ? (r[4] * p.in + r[5] * p.out + r[6] * p.w5 + r[7] * p.w1 + r[8] * p.cr) / 1e6 : 0; };

  // ---- cache file ----
  async function load() {
    try {
      const o = JSON.parse(await fsp.readFile(CACHE, 'utf8'));
      if (o && o.v === CACHE_VERSION && o.root === ROOT && o.files) {
        for (const [f, s] of Object.entries(o.files)) {
          const recs = new Map(); for (const r of s.recs || []) if (Array.isArray(r) && r.length === 9) recs.set(r[0], r);
          files.set(f, { ...s, recs });
        }
        scannedAt = 0; version++; lastSig = JSON.stringify(totalsAll());
      }
    } catch {}
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DEBOUNCE); if (saveTimer.unref) saveTimer.unref();
  }
  async function save() {
    clearTimeout(saveTimer); saveTimer = null;
    const out = { v: CACHE_VERSION, root: ROOT, savedAt: Date.now(), files: {} };
    for (const [f, s] of files) out.files[f] = { ...s, recs: [...s.recs.values()] };
    const tmp = CACHE + '.' + process.pid + '.tmp';
    try {
      await fsp.mkdir(path.dirname(CACHE), { recursive: true });
      await fsp.writeFile(tmp, JSON.stringify(out));
      try { await fsp.rename(tmp, CACHE); }
      catch { await new Promise(r => setTimeout(r, 150)); await fsp.rename(tmp, CACHE); }   // Windows: target briefly locked by a reader
    } catch (e) { log('usage: cache write failed', e.message); fsp.unlink(tmp).catch(() => {}); }
  }

  // ---- discovery ----
  async function listFiles() {
    const found = [];
    let projects = [];
    try { projects = await fsp.readdir(ROOT, { withFileTypes: true }); } catch { return found; }
    await pool(projects.filter(d => d.isDirectory()), 8, async d => {
      const pdir = path.join(ROOT, d.name);
      let ents = []; try { ents = await fsp.readdir(pdir, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.isFile() && e.name.endsWith('.jsonl')) found.push({ file: path.join(pdir, e.name), project: d.name, sid: e.name.slice(0, -6), sub: false });
        else if (e.isDirectory()) {
          const sdir = e.name === 'subagents' ? path.join(pdir, e.name) : path.join(pdir, e.name, 'subagents');
          let subs = []; try { subs = await fsp.readdir(sdir, { withFileTypes: true }); } catch { continue; }
          for (const s of subs) if (s.isFile() && s.name.endsWith('.jsonl'))
            found.push({ file: path.join(sdir, s.name), project: d.name, sid: e.name === 'subagents' ? '' : e.name, sub: true });
        }
      }
    });
    return found;
  }

  // ---- one file: read complete lines from its offset ----
  function eatLine(s, st, line) {
    if (line.length === 0) return;
    let str;
    try { str = line.toString('utf8'); } catch { st.skipped++; return; }
    if (!st.cwd) { const m = CWD_RE.exec(str.slice(0, 4000)); if (m) { try { st.cwd = JSON.parse('"' + m[1] + '"'); st.changed = true; } catch {} } }
    if (!s.sid) { const m = SID_RE.exec(str.slice(0, 4000)); if (m) s.sid = m[1]; }
    const isA = ASSISTANT_RE.test(str.slice(0, 600)) || (str.includes('"usage"') && ASSISTANT_RE.test(str));
    const isT = !isA && TITLE_RE.test(str.slice(0, 200));
    const isU = !isA && !isT && !s.sub && !s.firstText && line.length < 512 * 1024 && USER_RE.test(str);
    if (!isA && !isT && !isU) return;
    let o; try { o = JSON.parse(str); } catch { st.skipped++; return; }
    if (!o || typeof o !== 'object') { st.skipped++; return; }
    if (isT) {
      const t = cleanTitle(o.customTitle || o.summary || o.aiTitle || o.title);
      const kind = o.type === 'custom-title' ? 3 : o.type === 'summary' ? 2 : 1;
      if (t && kind >= (s.titleKind || 0)) { s.title = t; s.titleKind = kind; st.changed = true; }
      return;
    }
    if (isU) { const t = userText(o); if (t) { s.firstText = t; st.changed = true; } return; }
    const m = o.message, u = m && m.usage;
    if (o.type !== 'assistant' || !u || typeof u !== 'object') return;
    const cw = num(u.cache_creation_input_tokens), cc = u.cache_creation || {};
    let cw1h = Math.min(cw, num(cc.ephemeral_1h_input_tokens)); const cw5 = cw - cw1h;
    const rec = [String(m.id || o.uuid || '') + '|' + String(o.requestId || ''), String(o.sessionId || s.sid || ''),
      Date.parse(o.timestamp) || 0, String(m.model || 'unknown'), num(u.input_tokens), num(u.output_tokens), cw5, cw1h, num(u.cache_read_input_tokens)];
    if (rec[4] + rec[5] + rec[6] + rec[7] + rec[8] === 0) return;      // "<synthetic>" error stubs and empty streams
    if (rec[0] === '|') rec[0] = s.file + '#' + st.offsetAt;
    s.recs.delete(rec[0]); s.recs.set(rec[0], rec);                       // last line wins (and moves to the end)
    st.changed = true;
  }
  function readFrom(s, start) {
    return new Promise(resolve => {
      const st = { changed: false, skipped: 0, offsetAt: start, cwd: s.cwd };
      let offset = start, rest = null;
      const rs = fs.createReadStream(s.file, { start, highWaterMark: 256 * 1024 });
      rs.on('data', chunk => {
        let buf = rest ? Buffer.concat([rest, chunk]) : chunk; rest = null;
        let from = 0, nl;
        while ((nl = buf.indexOf(10, from)) !== -1) {
          st.offsetAt = offset;
          let end = nl; if (end > from && buf[end - 1] === 13) end--;
          eatLine(s, st, buf.subarray(from, end));
          offset += nl + 1 - from; from = nl + 1;
        }
        if (from < buf.length) {
          rest = buf.subarray(from);
          if (rest.length > LINE_MAX) { st.skipped++; offset += rest.length; rest = null; }  // runaway line: skip it whole
        }
      });
      const done = () => { s.offset = offset; if (st.cwd !== s.cwd) s.cwd = st.cwd; stats.skipped += st.skipped; stats.bytes += offset - start; resolve(st.changed); };
      rs.on('end', done);
      rs.on('error', e => { log('usage: read failed', s.file, e.message); done(); });
    });
  }

  // ---- a scan: stat everything, read what grew ----
  async function scanOnce() {
    const t0 = Date.now();
    loadPrices();
    const found = await listFiles();
    const seen = new Set(found.map(f => f.file));
    let changed = false;
    for (const f of [...files.keys()]) if (!seen.has(f)) { files.delete(f); changed = true; }
    const todo = [];
    await pool(found, STAT_CONCURRENCY, async f => {
      let st; try { st = await fsp.stat(f.file); } catch { return; }
      let s = files.get(f.file);
      if (!s) { s = { file: f.file, project: f.project, sid: f.sid, sub: f.sub, size: 0, mtimeMs: 0, offset: 0, cwd: '', title: '', titleKind: 0, firstText: '', recs: new Map() }; files.set(f.file, s); }
      if (st.size === s.size && st.mtimeMs === s.mtimeMs && s.offset <= st.size) return;
      if (st.size < s.offset) {
        // shrank (rewritten / truncated): forget this file and read it again from the start
        s.recs = new Map(); s.offset = 0; s.title = ''; s.titleKind = 0; s.firstText = ''; s.cwd = ''; changed = true;
      }
      s.size = st.size; s.mtimeMs = st.mtimeMs;
      if (s.offset < st.size) todo.push(s);
    });
    await pool(todo, READ_CONCURRENCY, async s => { if (await readFrom(s, s.offset)) changed = true; });
    stats = { ...stats, files: files.size, read: todo.length, ms: Date.now() - t0 };
    scannedAt = Date.now();
    if (changed) { version++; scheduleSave(); }
    const sig = JSON.stringify(totalsAll());
    if (sig !== lastSig) { lastSig = sig; broadcast({ type: 'usage', generatedAt: new Date(scannedAt).toISOString(), totals: JSON.parse(sig) }); }
    return changed;
  }
  function rescan() {
    if (!scanning) scanning = scanOnce().catch(e => { log('usage: scan failed', e.message); return false; }).finally(() => { scanning = null; });
    return scanning;
  }

  // ---- aggregation (deduped across files) ----
  function build() {
    if (aggVersion === version && agg) return agg;
    const order = [...files.values()].sort((a, b) => (a.sub - b.sub) || ((a.recs.size ? a.recs.values().next().value[2] : 0) - (b.recs.size ? b.recs.values().next().value[2] : 0)) || (a.file < b.file ? -1 : 1));
    const recs = new Map();                 // key -> {r, f}
    const sessions = new Map();             // sid -> meta
    const meta = sid => { let m = sessions.get(sid); if (!m) { m = { session: sid, title: '', titleKind: -1, cwd: '', project: '' }; sessions.set(sid, m); } return m; };
    for (const f of order) {
      const own = f.sid || '';
      if (own) {
        const m = meta(own);
        if (!m.cwd && f.cwd) m.cwd = f.cwd;
        if (!m.project) m.project = f.project;
        if (!f.sub) {
          const k = f.title ? f.titleKind : f.firstText ? 0 : -1;
          if (k > m.titleKind) { m.title = f.title || f.firstText; m.titleKind = k; }
        }
      }
      for (const r of f.recs.values()) {
        if (recs.has(r[0])) continue;       // same reply already counted from another file (resumed session)
        recs.set(r[0], { r, f });
        const m = meta(r[1] || own);
        if (!m.cwd && f.cwd) m.cwd = f.cwd;
        if (!m.project) m.project = f.project;
      }
    }
    const list = [];
    for (const { r } of recs.values()) list.push({ r, cost: costOf(r) });
    list.sort((a, b) => a.r[2] - b.r[2]);
    agg = { list, sessions }; aggVersion = version; memo.clear();
    return agg;
  }
  function totalsAll() {
    const t = { in: 0, out: 0, cacheW: 0, cacheR: 0, msgs: 0 };
    const seen = new Set();
    for (const f of files.values()) for (const r of f.recs.values()) { if (seen.has(r[0])) continue; seen.add(r[0]); t.in += r[4]; t.out += r[5]; t.cacheW += r[6] + r[7]; t.cacheR += r[8]; t.msgs++; }
    return t;
  }
  const projectOf = m => { const p = m.cwd || (m.project ? decodeProjectDir(m.project) : ''); return { path: p, project: p ? baseName(p) : 'unknown' }; };
  const zero = () => ({ in: 0, out: 0, cacheW: 0, cacheR: 0, cost: 0 });
  const add = (a, r, cost) => { a.in += r[4]; a.out += r[5]; a.cacheW += r[6] + r[7]; a.cacheR += r[8]; a.cost += cost; };
  const fix = a => { a.cost = round6(a.cost); return a; };

  function summary(days) {
    loadPrices();
    const now = Date.now(), today = dayOf(now);
    const key = `${version}|${days}|${today}`;
    if (memo.has(key)) return { ...memo.get(key), scanning: !!scanning };
    const { list, sessions } = build();
    const fromMs = (() => { const d = new Date(startOfDay(now)); d.setDate(d.getDate() - (days - 1)); return d.getTime(); })();
    const byDay = new Map();
    for (const d = new Date(fromMs); d.getTime() <= now; d.setDate(d.getDate() + 1)) { const k = dayOf(d.getTime()); byDay.set(k, { day: k, ...zero() }); }
    const byModel = new Map(), byProject = new Map(), bySession = new Map();
    const totals = { ...zero(), msgs: 0, sessions: 0 };
    for (const { r, cost } of list) {
      if (r[2] < fromMs) continue;
      add(totals, r, cost); totals.msgs++;
      const d = byDay.get(dayOf(r[2])); if (d) add(d, r, cost);
      let m = byModel.get(r[3]); if (!m) byModel.set(r[3], m = { model: r[3], ...zero(), msgs: 0 }); add(m, r, cost); m.msgs++;
      let s = bySession.get(r[1]); if (!s) bySession.set(r[1], s = { session: r[1], ...zero(), first: r[2], last: r[2], models: new Map() });
      add(s, r, cost); s.last = r[2]; s.models.set(r[3], (s.models.get(r[3]) || 0) + cost + 1e-12);
    }
    totals.sessions = bySession.size;
    const top = [];
    for (const s of bySession.values()) {
      const m = sessions.get(s.session) || { cwd: '', project: '', title: '' };
      const pj = projectOf(m);
      let p = byProject.get(pj.path); if (!p) byProject.set(pj.path, p = { project: pj.project, path: pj.path, ...zero(), sessions: 0 });
      p.in += s.in; p.out += s.out; p.cacheW += s.cacheW; p.cacheR += s.cacheR; p.cost += s.cost; p.sessions++;
      let model = '', best = -1; for (const [k, v] of s.models) if (v > best) { best = v; model = k; }
      top.push({ session: s.session, project: pj.project, title: m.title || '', first: new Date(s.first).toISOString(), last: new Date(s.last).toISOString(), model,
        in: s.in, out: s.out, cacheW: s.cacheW, cacheR: s.cacheR, cost: s.cost });
    }
    top.sort((a, b) => b.cost - a.cost || (a.last < b.last ? 1 : -1));
    const res = {
      ok: true, generatedAt: new Date(scannedAt || now).toISOString(),
      range: { from: dayOf(fromMs), to: today },
      totals: fix(totals),
      byDay: [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).map(fix),
      byModel: [...byModel.values()].sort((a, b) => b.cost - a.cost).map(fix),
      byProject: [...byProject.values()].sort((a, b) => b.cost - a.cost).map(fix),
      top: top.slice(0, TOP_MAX).map(fix),
      estimate: true,
      costNote: 'estimate at Anthropic API list prices (USD); Claude plans are not billed per token',
    };
    memo.set(key, res);
    return { ...res, scanning: !!scanning };
  }

  function session(id) {
    loadPrices();
    const { list, sessions } = build();
    const m = sessions.get(id);
    const all = list.filter(x => x.r[1] === id);
    if (!m && !all.length) return { ok: false, error: 'no such session' };
    const turns = all.slice(-TURNS_MAX).map(({ r, cost }) => ({ at: new Date(r[2]).toISOString(), model: r[3], in: r[4], out: r[5], cacheW: r[6] + r[7], cacheR: r[8], cost: round6(cost) }));
    const pj = projectOf(m || {});
    return { ok: true, session: id, title: (m && m.title) || '', project: pj.project, path: pj.path, turns, total: all.length, truncated: Math.max(0, all.length - TURNS_MAX) };
  }

  // ---- freshness ----
  const loaded = load();
  function asked() {
    lastAsked = Date.now();
    if (timer && !tick) {
      tick = setInterval(() => {
        if (Date.now() - lastAsked > ASKED_WINDOW) { clearInterval(tick); tick = null; return; }
        rescan();
      }, TIMER_MS);
      if (tick.unref) tick.unref();
    }
  }
  async function fresh() {
    await loaded;
    asked();
    if (Date.now() - scannedAt > STALE_MS) {
      const p = rescan();
      if (!scannedAt && !aggHasData()) await Promise.race([p, new Promise(r => setTimeout(r, COLD_WAIT))]);   // cold: wait a little
    }
  }
  const aggHasData = () => { for (const f of files.values()) if (f.recs.size) return true; return false; };

  // ---- HTTP ----
  async function handle(req, res, u, json) {
    const p = u.pathname;
    if (p === '/api/usage/summary' || p === '/api/usage') {
      await fresh();
      let days = parseInt(u.searchParams.get('days') || '30', 10); if (!(days >= 1)) days = 30; days = Math.min(days, 3650);
      json(res, 200, summary(days)); return true;
    }
    if (p === '/api/usage/session') {
      await fresh();
      const id = String(u.searchParams.get('id') || '');
      if (!id) { json(res, 400, { ok: false, error: 'id required' }); return true; }
      const r = session(id); json(res, r.ok ? 200 : 404, r); return true;
    }
    if (p === '/api/usage/prices') { loadPrices(); json(res, 200, { ok: true, file: PRICES, prices, estimate: true }); return true; }
    if (p === '/api/usage/rescan') {
      await loaded; asked();
      const t0 = Date.now(); const changed = await rescan();
      json(res, 200, { ok: true, changed, ms: Date.now() - t0, files: stats.files, read: stats.read }); return true;
    }
    if (p === '/api/usage/status') { json(res, 200, { ok: true, root: ROOT, scannedAt, scanning: !!scanning, ...stats }); return true; }
    return false;
  }

  function stop() { clearInterval(tick); tick = null; if (saveTimer) return save(); return Promise.resolve(); }

  return { handle, rescan, summary, session, save, stop, ready: loaded, stats: () => ({ ...stats, root: ROOT, cache: CACHE }) };
}
