// Animus timeline: the one activity feed. Everything that happens (a note, a commit, a talk with Anima, a worker
// event, a usage day) becomes one small "post", kept in the data folder and served newest first.
// Outputs (pictures, videos, pages) are NOT copied here: items.json stays their one store and the UI merges the two by time.
//
//   GET  /api/timeline?types=note,commit,chat,worker,usage,mind&before=<ISO>&n=80&q=&pinned=1
//          -> { ok, posts:[Post] (newest first), more, counts:{note,commit,chat,worker,usage,mind} }
//   POST /api/timeline/post  { id, pinned?:bool, remove?:true }  -> { ok }
//
//   Post = { id:"a:<type>:<key>", type, at:ISO, title, text, from, pinned, ref:{} }
//   mind posts (mind.mjs):  add({ id:"a:mind:<itemId>:<n>", type:"mind", at, title, text, ref:{ kind, itemId, ... } })
//   worker posts from the agents roster: add({ id:"a:worker:...", type:"worker", at, title, text, ref:{ agent, who, kind, project, task } });
//     ref.kind is normalised to start|done|needs-you|failed|task|progress so the Feed folds them like the changes-feed ones.
//   { id, type:'mind', removed:true } (mind.mjs forget) purges that post from memory and the file; other { id, removed:true } = remove(id).
//   One post per change: the same id with the same content is a no-op (no write, no SSE); a changed one replaces it.
//
// Files (data folder, personal, never logged, never in git):
//   activity.jsonl        one Post per line, append-only; the same id again = update (last wins); {id,removed:true} = removed
//   activity-state.json   cursors: commit hashes seen per repo, worker time per repo, last hub message, usage days/milestones done
//
// No npm dependencies. Node 18+.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const TYPES = ['note', 'commit', 'chat', 'worker', 'usage', 'mind'];
export const WORKER_KINDS = ['start', 'done', 'needs-you', 'failed', 'task', 'progress'];
const DEFAULTS = { keep: 3000, backfillDays: 14, commits: true, chats: true, workers: true, usage: true, vaultNotes: true,
  usageMilestones: [1000000, 5000000, 10000000, 25000000, 50000000, 100000000] };
const CHAT_GAP = 10 * 60000;        // messages closer than this are one conversation
const NOTE_BUCKET = 30 * 60000;     // edits of one note inside this window are one post
const TOMBS_MAX = 500, SEEN_MAX = 2000, PAGES_MAX = 25;
const TICK_MS = 60000, USAGE_REFRESH_MS = 10 * 60000;

const clampInt = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, max) => (v == null ? '' : String(v)).slice(0, max);
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');
const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayEnd = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 0).getTime(); };
// a time from anywhere (ISO text, ms, or seconds) -> ms, or 0
export function toMs(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? (v < 1e11 ? v * 1000 : v) : 0;
  if (typeof v === 'string' && v) { const n = /^\d+(\.\d+)?$/.test(v) ? toMs(Number(v)) : Date.parse(v); return Number.isFinite(n) ? n : 0; }
  return 0;
}
const isoOf = v => { const ms = toMs(v); return ms ? new Date(ms).toISOString() : ''; };
export function workerKind(event) {
  const e = String(event || '').toLowerCase();
  if (/need|\bask|question|block|wait|input|approv/.test(e)) return 'needs-you';
  if (/fail|error|crash|abort/.test(e)) return 'failed';
  if (/done|finish|complete|success|stop|end/.test(e)) return 'done';
  if (/start|spawn|begin|join/.test(e)) return 'start';
  if (/task|assign|claim/.test(e)) return 'task';
  return 'progress';
}

export function createTimeline({ dataDir, getConf, log = () => {}, broadcast = () => {}, sources = {}, timer = true, clients = () => 1, tickMs = TICK_MS } = {}) {
  const FILE = path.join(dataDir, 'activity.jsonl');
  const STATE = path.join(dataDir, 'activity-state.json');
  const conf = () => {
    const c = (getConf && getConf()) || {};
    const ms = (Array.isArray(c.usageMilestones) ? c.usageMilestones : DEFAULTS.usageMilestones).map(Number).filter(n => n > 0).sort((a, b) => a - b);
    return { keep: clampInt(c.keep, 10, 100000, DEFAULTS.keep), backfillDays: clampInt(c.backfillDays, 0, 3650, DEFAULTS.backfillDays),
      commits: c.commits !== false, chats: c.chats !== false, workers: c.workers !== false, usage: c.usage !== false, vaultNotes: c.vaultNotes !== false, usageMilestones: ms };
  };

  // ---------- store ----------
  const posts = new Map();          // id -> Post
  const tombs = new Map();          // id -> ms removed (so a collector never brings a removed post back)
  let sorted = null;                // newest first, rebuilt lazily
  let lines = 0;                    // lines in the file right now
  let chain = Promise.resolve();    // file writes, in order
  const queue = fn => (chain = chain.then(fn).catch(e => log('timeline: write failed', e.code || e.message)));

  const clean = p => {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id.startsWith('a:') || !TYPES.includes(p.type)) return null;
    const at = isoOf(p.at); if (!at) return null;
    let ref = p.ref && typeof p.ref === 'object' && !Array.isArray(p.ref) ? p.ref : {};
    if (p.type === 'mind') {                                            // mind.mjs: a pointer to one MindItem
      if (!p.id.startsWith('a:mind:') || typeof ref.kind !== 'string' || !ref.kind || typeof ref.itemId !== 'string' || !ref.itemId) return null;
      ref = { ...ref, kind: str(ref.kind, 20), itemId: str(ref.itemId, 120) };
    } else if (p.type === 'worker' && ref.agent != null) {             // the agents roster: same shape as a changes-feed worker post
      const agent = typeof ref.agent === 'string' ? str(ref.agent, 200)
        : ref.agent && typeof ref.agent === 'object' && !Array.isArray(ref.agent) ? Object.fromEntries(Object.entries(ref.agent).slice(0, 12).filter(([, v]) => v == null || ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? str(v, 200) : v])) : '';
      const who = str(ref.who, 60) || (typeof agent === 'object' && typeof agent.name === 'string' ? agent.name.slice(0, 60) : '') || str(p.title, 60) || 'worker';
      ref = { ...ref, agent, who, kind: WORKER_KINDS.includes(ref.kind) ? ref.kind : workerKind(ref.kind || ref.event), task: str(ref.task, 80) };
      if (ref.project != null) ref.project = str(ref.project, 120);
    }
    return { id: p.id.slice(0, 400), type: p.type, at, title: str(p.title, 200), text: str(p.text, 600), from: str(p.from, 80), pinned: !!p.pinned, ref };
  };
  const newestFirst = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const order = () => sorted || (sorted = [...posts.values()].sort(newestFirst));
  // over `keep`: the oldest unpinned posts go
  function trim() {
    const keep = conf().keep;
    if (posts.size <= keep) return 0;
    let over = posts.size - keep, n = 0;
    const list = order();
    for (let i = list.length - 1; i >= 0 && over > 0; i--) if (!list[i].pinned) { posts.delete(list[i].id); over--; n++; }
    if (n) sorted = null;
    return n;
  }
  function trimTombs() {
    if (tombs.size <= TOMBS_MAX) return;
    const old = [...tombs].sort((a, b) => a[1] - b[1]).slice(0, tombs.size - TOMBS_MAX);
    for (const [id] of old) tombs.delete(id);
  }
  const fileText = () => {
    const out = [];
    for (const p of [...order()].reverse()) out.push(JSON.stringify(p));
    for (const [id, at] of tombs) out.push(JSON.stringify({ id, removed: true, at: new Date(at).toISOString() }));
    return { text: out.length ? out.join('\n') + '\n' : '', n: out.length };
  };
  let rewriteSeq = 0;
  const rewrite = () => queue(async () => {
    trimTombs();
    const { text, n } = fileText();
    const tmp = FILE + '.' + process.pid + '.' + (++rewriteSeq) + '.tmp';
    try { await fsp.writeFile(tmp, text); await fsp.rename(tmp, FILE); lines = n; }
    catch (e) { try { await fsp.unlink(tmp); } catch {} throw e; }
  });
  const append = obj => {
    const s = JSON.stringify(obj) + '\n';
    queue(async () => { await fsp.appendFile(FILE, s); lines++; });
    if (lines > conf().keep * 2 + 400) { lines = 0; rewrite(); }       // the log has grown well past what it holds: compact
  };

  (function load() {
    let raw = '';
    try { raw = fs.readFileSync(FILE, 'utf8'); } catch {}
    let n = 0, bad = 0;
    for (const l of raw.split('\n')) {
      if (!l.trim()) continue;
      n++;
      let o; try { o = JSON.parse(l); } catch { bad++; continue; }
      if (o && o.removed && typeof o.id === 'string') { posts.delete(o.id); tombs.set(o.id, toMs(o.at) || Date.now()); continue; }
      const p = clean(o); if (!p) { bad++; continue; }
      posts.set(p.id, p); tombs.delete(p.id);
    }
    lines = n;
    const dropped = trim();
    const before = tombs.size; trimTombs();
    if (dropped || bad || before !== tombs.size || n !== posts.size + tombs.size) rewrite();
  })();

  // ---------- cursors ----------
  let state = { v: 1, since: '', commits: {}, workers: {}, hub: { last: 0, open: null }, usage: { days: [], ms: {}, today: null } };
  try {
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    if (s && s.v === 1) state = { ...state, ...s, hub: { ...state.hub, ...(s.hub || {}) }, usage: { ...state.usage, ...(s.usage || {}) } };
  } catch {}
  if (!state.commits || typeof state.commits !== 'object') state.commits = {};
  if (!state.workers || typeof state.workers !== 'object') state.workers = {};
  if (!Array.isArray(state.usage.days)) state.usage.days = [];
  if (!state.usage.ms || typeof state.usage.ms !== 'object') state.usage.ms = {};
  const firstRun = !state.since;
  if (firstRun) state.since = new Date().toISOString();
  let stateTimer = null, stateSeq = 0, stateWrite = Promise.resolve();
  const writeState = () => (stateWrite = stateWrite.then(async () => {
    const tmp = STATE + '.' + process.pid + '.' + (++stateSeq) + '.tmp';
    try { await fsp.writeFile(tmp, JSON.stringify(state)); await fsp.rename(tmp, STATE); }
    catch (e) { try { await fsp.unlink(tmp); } catch {} log('timeline: state write failed', e.code || e.message); }
  }));
  const saveState = () => { if (!stateTimer) stateTimer = setTimeout(() => { stateTimer = null; writeState(); }, 300); };
  const cutoff = () => Date.now() - conf().backfillDays * 864e5;

  // ---------- put / remove ----------
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // upsert by id. Returns the stored post, or null when it was refused (bad shape, or removed by the owner earlier).
  function put(raw, { quiet = false, revive = false } = {}) {
    const p = clean(raw); if (!p) return null;
    if (tombs.has(p.id)) { if (!revive) return null; tombs.delete(p.id); }
    const old = posts.get(p.id);
    if (old) { p.pinned = old.pinned; if (same(old, p)) return old; }
    posts.set(p.id, p); sorted = null;
    append(p);
    if (!old && posts.size > conf().keep * 1.1 + 20) { trim(); rewrite(); }
    if (posts.has(p.id) && !quiet) broadcast({ type: 'activity', post: p });
    return p;
  }
  function remove(id) {
    if (!posts.has(id)) return false;
    posts.delete(id); sorted = null; tombs.set(id, Date.now()); trimTombs();
    append({ id, removed: true, at: new Date().toISOString() });
    broadcast({ type: 'activity-remove', id });
    return true;
  }

  function purge(id) {
    const had = posts.delete(id) | tombs.delete(id);
    if (!had) return false;
    sorted = null; rewrite();                                          // the file is rewritten without it: no trace stays
    broadcast({ type: 'activity-remove', id });
    return true;
  }

  // ---------- notes (pushed in by notes.mjs through add) ----------
  const noteKey = (p, ms) => { const b = new Date(Math.floor(ms / NOTE_BUCKET) * NOTE_BUCKET).toISOString(); return `${p}:${b.slice(0, 16)}`; };
  // add(post): a full Post, or for a note the short form { type:'note', path, title, text|excerpt, animus, op, tags, at }
  // (many vault files changed at once: { type:'note', op:'many', n }). Edits of one note within 30 minutes are one post.
  // { id, removed:true } removes a post (mind.mjs "forget": a mind post is purged outright, no tombstone left behind)
  function add(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.removed === true) {
      const id = typeof raw.id === 'string' ? raw.id : '';
      if (raw.type === 'mind' || id.startsWith('a:mind:')) { purge(id); return null; }
      remove(id); return null;
    }
    const type = raw.type || (raw.path || (raw.ref && raw.ref.path) ? 'note' : '');
    if (type !== 'note') return put(raw);
    const c = conf();
    const r = raw.ref && typeof raw.ref === 'object' ? raw.ref : {};
    const ms = toMs(raw.at) || Date.now(), at = new Date(ms).toISOString();
    const op = String(r.op || raw.op || 'edited');
    if (op === 'many') {
      if (!c.vaultNotes) return null;
      const n = Number(r.n ?? raw.n) || 0;
      const id = 'a:note:' + noteKey('*many', ms), old = posts.get(id);
      const total = (old && old.ref && Number(old.ref.n) || 0) + n;
      return put({ id, type: 'note', at, title: `${total} notes changed`, text: str(raw.text, 600), from: str(raw.from, 80), ref: { op: 'many', n: total } });
    }
    const p = String(r.path || raw.path || '');
    if (!p) return null;
    const animus = !!(r.animus ?? raw.animus);
    if (!animus && !c.vaultNotes) return null;
    const id = 'a:note:' + noteKey(p, ms), old = posts.get(id);
    const tags = r.tags || raw.tags;
    return put({ id, type: 'note', at, title: str(raw.title, 200) || path.posix.basename(p.replace(/\\/g, '/')).replace(/\.md$/i, ''),
      text: str(raw.text ?? raw.excerpt, 600), from: str(raw.from, 80),
      ref: { path: p, animus, op: old && old.ref && old.ref.op === 'created' ? 'created' : op === 'created' ? 'created' : 'edited', tags: Array.isArray(tags) ? tags.map(t => str(t, 60)).slice(0, 20) : [] } });
  }

  // ---------- commits + worker events (from changes.feed) ----------
  const seenOf = repo => { let s = seenSets.get(repo); if (!s) seenSets.set(repo, s = new Set(state.commits[repo] || [])); return s; };
  const seenSets = new Map();
  function markSeen(repo, hash) {
    const s = seenOf(repo); if (s.has(hash)) return;
    s.add(hash);
    if (s.size > SEEN_MAX) s.delete(s.values().next().value);
    state.commits[repo] = [...s]; saveState();
  }
  function commitPost(e) {
    const who = { kind: str(e.who && e.who.kind, 20) || 'human' };
    if (e.who && e.who.model) who.model = str(e.who.model, 80);
    if (e.who && e.who.link) who.link = str(e.who.link, 400);
    return { id: `a:commit:${e.repo}:${e.hash}`, type: 'commit', at: e.at, title: e.name || e.title || e.subject || e.short, text: e.subject || '', from: e.repo,
      ref: { repo: e.repo, hash: e.hash, short: e.short, seq: e.seq ?? null, name: e.name || '', branch: e.branch || '', ins: e.ins || 0, del: e.del || 0, filesCount: e.filesCount || 0, who } };
  }
  function workerPost(e) {
    const who = str(e.who && e.who.name, 60) || 'worker', ms = toMs(e.at);
    return { id: `a:worker:${e.repo}:${ms}:${who}`, type: 'worker', at: e.at, title: who, text: e.text || '', from: e.repo,
      ref: { project: e.repo, who, kind: workerKind(e.event), task: str(e.task, 80) } };
  }
  let pulling = null, pullAgain = false;
  async function pullChanges() {
    const c = conf(), feed = sources.changes && sources.changes.feed;
    if (!feed || (!c.commits && !c.workers)) return;
    const types = [c.commits && 'commit', c.workers && 'worker'].filter(Boolean).join(',');
    const from = cutoff(), quiet = firstRun && !state.pulled;
    const workersAt = { ...state.workers };                          // the cursor as it was: one pull sees its events newest first
    let before = '';
    for (let page = 0; page < PAGES_MAX; page++) {
      const r = await feed(`types=${types}&n=60` + (before ? '&before=' + encodeURIComponent(before) : ''));
      const entries = (r && r.entries) || [];
      let fresh = 0, oldest = Infinity;
      for (const e of entries) {
        const ms = toMs(e.at); if (!ms) continue;
        oldest = Math.min(oldest, ms);
        if (e.type === 'commit' && e.repo && e.hash) {
          const id = `a:commit:${e.repo}:${e.hash}`;
          if (posts.has(id)) { put(commitPost(e)); markSeen(e.repo, e.hash); continue; }       // a new name or number shows up on the card
          if (seenOf(e.repo).has(e.hash)) continue;
          fresh++;
          if (ms >= from) put(commitPost(e), { quiet });
          markSeen(e.repo, e.hash);
        } else if (e.type === 'worker' && e.repo) {
          const last = toMs(workersAt[e.repo]);
          if (ms < last || ms < from) continue;
          const p = workerPost(e);
          if (posts.has(p.id) || tombs.has(p.id)) continue;
          fresh++;
          put(p, { quiet });
          if (ms > toMs(state.workers[e.repo])) { state.workers[e.repo] = e.at; saveState(); }
        }
      }
      if (!r || !r.next || !fresh || oldest < from) break;
      before = r.next;
    }
    if (!state.pulled) { state.pulled = true; saveState(); }
  }
  // one pull at a time; a request that arrives meanwhile runs once more afterwards
  function collectChanges() {
    if (pulling) { pullAgain = true; return pulling; }
    pulling = pullChanges().catch(e => log('timeline: changes pull failed', e.message)).finally(() => {
      pulling = null;
      if (pullAgain) { pullAgain = false; collectChanges(); }
    });
    return pulling;
  }

  // ---------- chats with Anima (hub history) ----------
  let hubBusy = null;
  async function pullHub() {
    const c = conf(); if (!c.chats || !sources.hubUrl) return;
    let h;
    try {
      const r = await fetch(String(sources.hubUrl).replace(/\/+$/, '') + '/api/history?n=200', { signal: AbortSignal.timeout(2500) });
      if (!r.ok) return;
      h = await r.json();
    } catch { return; }
    const list = (Array.isArray(h) ? h : Array.isArray(h && h.history) ? h.history : [])
      .map(m => m && typeof m === 'object' ? { ms: toMs(m.at ?? m.ts ?? m.time), role: String(m.role || ''), text: typeof m.text === 'string' ? m.text : '' } : null)
      .filter(m => m && m.ms).sort((a, b) => a.ms - b.ms);
    const from = Math.max(cutoff(), 0), last = state.hub.last || 0;
    let cur = state.hub.open, max = last;
    const touched = new Set();
    for (const m of list) {
      if (m.ms <= last || m.ms < from) continue;
      max = Math.max(max, m.ms);
      if (m.role === 'divider') { cur = null; continue; }             // "new conversation" in the hub
      const line = oneLine(m.text.split('\n').find(l => l.trim()) || '').slice(0, 240);
      if (!line) continue;
      if (!cur || m.ms - cur.lastAt >= CHAT_GAP) cur = { firstAt: m.ms, lastAt: m.ms, n: 0, text: '', user: false };
      cur.n++; cur.lastAt = m.ms;
      if (m.role === 'user' && !cur.user) { cur.text = line; cur.user = true; }
      else if (!cur.text) cur.text = line;
      touched.add(cur);
    }
    for (const cv of touched) {
      put({ id: 'a:chat:anima:' + new Date(cv.firstAt).toISOString(), type: 'chat', at: new Date(cv.lastAt).toISOString(), title: 'Talked with Anima', text: cv.text, from: 'Anima',
        ref: { source: 'anima', n: cv.n, firstAt: new Date(cv.firstAt).toISOString(), lastAt: new Date(cv.lastAt).toISOString() } });
    }
    if (max !== last || cur !== state.hub.open) { state.hub.last = max; state.hub.open = cur; saveState(); }
  }
  const collectHub = () => hubBusy || (hubBusy = pullHub().catch(e => log('timeline: hub pull failed', e.message)).finally(() => { hubBusy = null; }));

  // ---------- usage: one post per finished day, one per milestone crossed today ----------
  const tok = r => (+r.in || 0) + (+r.out || 0) + (+r.cacheW || 0) + (+r.cacheR || 0);
  function checkUsage() {
    const c = conf(), summary = sources.usage && sources.usage.summary;
    if (!c.usage || !summary) return;
    let s; try { s = summary(Math.max(2, Math.min(c.backfillDays + 1, 90))); } catch (e) { log('timeline: usage failed', e.message); return; }
    if (!s || s.scanning || !Array.isArray(s.byDay)) return;           // a scan in flight would give half a day
    const now = Date.now(), today = dayOf(now), from = dayOf(cutoff());
    let changed = false;
    const live = state.usage.today;
    for (const d of s.byDay) {
      if (!d || !d.day || d.day >= today || d.day < from || state.usage.days.includes(d.day)) continue;
      const tokens = tok(d); if (!tokens) continue;                    // nothing ran (or not scanned yet): look again next time
      let sessions = live && live.day === d.day ? live.sessions : 0;
      if (!sessions && Array.isArray(s.top)) sessions = s.top.filter(t => dayOf(toMs(t.first)) <= d.day && dayOf(toMs(t.last)) >= d.day).length;
      put({ id: 'a:usage:day:' + d.day, type: 'usage', at: new Date(Math.min(dayEnd(d.day), now)).toISOString(), title: 'Usage on ' + d.day, text: '', from: 'Usage',
        ref: { kind: 'day', day: d.day, tokens, cost: +d.cost || 0, sessions } });
      state.usage.days.push(d.day); changed = true;
    }
    const t = s.byDay.find(d => d && d.day === today);
    if (t) {
      const tokens = tok(t);
      let one; try { one = summary(1); } catch {}
      const sessions = one && one.totals ? +one.totals.sessions || 0 : 0;
      if (!live || live.day !== today || live.sessions !== sessions) { state.usage.today = { day: today, sessions }; changed = true; }
      const done = state.usage.ms[today] || [];
      const crossed = c.usageMilestones.filter(m => tokens >= m && !done.includes(m));
      if (crossed.length) {
        const top = crossed[crossed.length - 1];                        // several crossed at once: only the biggest is news
        put({ id: `a:usage:ms:${today}:${top}`, type: 'usage', at: new Date(now).toISOString(), title: `Passed ${top >= 1e6 ? top / 1e6 + 'M' : top} tokens today`, text: '', from: 'Usage',
          ref: { kind: 'milestone', day: today, tokens, cost: +t.cost || 0, sessions, threshold: top } });
        state.usage.ms[today] = [...done, ...crossed]; changed = true;
      }
    }
    if (changed) {
      state.usage.days = state.usage.days.sort().slice(-120);
      for (const k of Object.keys(state.usage.ms).sort().slice(0, -7)) delete state.usage.ms[k];
      saveState();
    }
  }
  let lastRefresh = 0;
  function refreshUsage() {
    const u = sources.usage; if (!conf().usage || !u || !u.refresh || Date.now() - lastRefresh < USAGE_REFRESH_MS) return Promise.resolve();
    lastRefresh = Date.now();
    return Promise.resolve().then(() => u.refresh()).then(() => checkUsage()).catch(e => log('timeline: usage refresh failed', e.message));
  }

  // ---------- every broadcast passes through here ----------
  let changesTimer = null, usageTimer = null;
  function observe(msg) {
    if (!msg || stopped) return;
    if (msg.type === 'changes') { clearTimeout(changesTimer); changesTimer = setTimeout(collectChanges, 600); changesTimer.unref?.(); }
    else if (msg.type === 'usage') { clearTimeout(usageTimer); usageTimer = setTimeout(checkUsage, 300); usageTimer.unref?.(); }
  }
  function collect() {
    const jobs = [collectChanges(), refreshUsage().then(() => checkUsage())];
    if (clients() > 0) jobs.push(collectHub());
    return Promise.all(jobs);
  }
  let stopped = false, tick = null, first = null;
  if (timer) {
    first = setTimeout(() => collect(), Math.min(1500, Math.max(200, Number(tickMs) || TICK_MS))); first.unref?.();
    tick = setInterval(() => collect(), Math.max(200, Number(tickMs) || TICK_MS)); tick.unref?.();
  }

  // ---------- http ----------
  function query(q) {
    const want = new Set((q.get('types') || '').split(',').map(s => s.trim()).filter(t => TYPES.includes(t)));
    const n = clampInt(q.get('n'), 1, 500, 80);
    const before = q.get('before') ? isoOf(q.get('before')) : '';
    const pinned = q.get('pinned') === '1' || q.get('pinned') === 'true';
    const text = oneLine(q.get('q') || '').toLowerCase();
    const hit = p => !text || [p.title, p.text, p.from, p.ref.path, p.ref.repo, p.ref.name, p.ref.who && (p.ref.who.model || p.ref.who), p.ref.task, p.ref.agent && (p.ref.agent.name || p.ref.agent), ...(Array.isArray(p.ref.tags) ? p.ref.tags : [])]
      .some(v => typeof v === 'string' && v.toLowerCase().includes(text));
    const counts = Object.fromEntries(TYPES.map(t => [t, 0]));
    const out = []; let more = false;
    for (const p of order()) {
      if (pinned && !p.pinned) continue;
      if (!hit(p)) continue;
      counts[p.type]++;                                                 // counts answer "how many of each" for the chips: search and pinned apply, types and before do not
      if (want.size && !want.has(p.type)) continue;
      if (before && !(p.at < before)) continue;
      if (out.length >= n && out[out.length - 1].at !== p.at) { more = true; continue; }   // never split a tie: `before` is strict
      out.push(p);
    }
    return { ok: true, posts: out, more, counts };
  }
  async function handle(req, res, u, readBody, json) {
    const p = u.pathname;
    try {
      if (p === '/api/timeline' && req.method === 'GET') {
        if (!state.pulled && !stopped) await Promise.race([collectChanges(), new Promise(r => setTimeout(r, 1500))]);   // very first open: wait a little for the backfill
        json(res, 200, query(u.searchParams)); return true;
      }
      if (p === '/api/timeline/post' && req.method === 'POST') {
        const b = await readBody(req), id = String((b && b.id) || '');
        if (!posts.has(id)) { json(res, 404, { ok: false, error: 'no such post' }); return true; }
        if (b.remove) remove(id);
        else if ('pinned' in b) {
          const old = posts.get(id), pin = !!b.pinned;
          if (old.pinned !== pin) { const np = { ...old, pinned: pin }; posts.set(id, np); sorted = null; append(np); broadcast({ type: 'activity', post: np }); }
        }
        json(res, 200, { ok: true }); return true;
      }
    } catch (e) {
      log('timeline err', p, e.message);
      json(res, 500, { ok: false, error: e.message }); return true;
    }
    return false;
  }

  const flush = async () => { if (stateTimer) { clearTimeout(stateTimer); stateTimer = null; writeState(); } await chain; await stateWrite; await chain; };
  const stop = () => { stopped = true; clearTimeout(first); clearInterval(tick); clearTimeout(changesTimer); clearTimeout(usageTimer); tick = null; return flush(); };

  return { handle, add, observe, flush, stop, collect, size: () => posts.size };
}
