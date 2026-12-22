// Test for the Animus timeline:  node showcase/tools/test-timeline.mjs
// Part 1 drives timeline.mjs directly with stand-in sources (a feed, a usage summary, a hub stub): notes coalesce, chats
// group into conversations, usage day and milestone fire once, pin/remove persist, removed posts never come back, the
// log is compacted to `keep`, SSE messages have the right shape.
// Part 2 runs a copy of showcase.mjs WITHOUT notes.mjs against a temp git repo, a fixture Claude transcript and the hub
// stub: a commit is one post, once, across a restart; the old endpoints and SSE types still behave.
// Everything is synthetic. Exit code 0 = all passed. Leaves nothing behind (temp folder removed, servers stopped).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createTimeline, workerKind, toMs, TYPES } from '../timeline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(HERE, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-timeline-'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra === '' ? '' : '  -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)))); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, { got: a, want: b });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const freePort = async () => { const s = http.createServer(); const p = await listen(s); await new Promise(r => s.close(r)); return p; };
const until = async (fn, ms = 8000, step = 100) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return v; await sleep(step); } };
const pad = n => String(n).padStart(2, '0');
const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const NOW = Date.now(), TODAY = dayOf(NOW);
const daysAgo = n => { const d = new Date(NOW); d.setDate(d.getDate() - n); d.setHours(12, 0, 0, 0); return d.getTime(); };
const YESTERDAY = dayOf(daysAgo(1));

// ---------- hub stub (history only; anything else 404) ----------
let history = [], hubHits = 0;
const hub = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/history') { hubHits++; res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(history)); }
  res.writeHead(404); res.end();
});
let hubPort = 0;

// a tiny http front for one timeline (like showcase.mjs does it)
const readBody = req => new Promise((res, rej) => { let s = ''; req.on('data', d => { s += d; }); req.on('end', () => { try { res(s ? JSON.parse(s) : {}); } catch (e) { rej(e); } }); });
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
async function front(tl) {
  const s = http.createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); if (!(await tl.handle(req, res, u, readBody, json))) { res.writeHead(404); res.end('nf'); } });
  const port = await listen(s);
  const base = 'http://127.0.0.1:' + port;
  return {
    get: async p => { const r = await fetch(base + p); return { status: r.status, j: await r.json().catch(() => null) }; },
    post: async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, j: await r.json().catch(() => null) }; },
    close: () => new Promise(r => { s.closeAllConnections?.(); s.close(r); }),
  };
}
const lines = f => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l)); } catch { return []; } };

// =====================================================================================================================
async function unit() {
  hubPort = await listen(hub);
  const D1 = path.join(TMP, 'd1'); fs.mkdirSync(D1);
  const FILE = path.join(D1, 'activity.jsonl');
  let conf = { keep: 3000, backfillDays: 14 };
  let feedEntries = [], feedCalls = [];
  let usageDays = [], usageSessions = 2, usageScanning = false;
  const sent = [];
  const mk = (dir = D1) => createTimeline({
    dataDir: dir, getConf: () => conf, log: () => {}, broadcast: m => sent.push(m), timer: false,
    sources: {
      changes: { feed: async qs => { feedCalls.push(qs); const q = new URLSearchParams(qs); const types = q.get('types').split(','); const before = q.get('before');
        const all = feedEntries.filter(e => types.includes(e.type) && (!before || e.at < before)).sort((a, b) => (a.at < b.at ? 1 : -1)); return { entries: all.slice(0, 60), next: all.length > 60 ? all[59].at : null }; } },
      usage: { summary: days => ({ ok: true, scanning: usageScanning, byDay: usageDays, totals: { sessions: usageSessions }, top: [] }) },
      hubUrl: 'http://127.0.0.1:' + hubPort,
    },
  });

  console.log('helpers');
  eq([workerKind('start'), workerKind('done'), workerKind('stop'), workerKind('needs-you'), workerKind('failed'), workerKind('task'), workerKind('msg')],
    ['start', 'done', 'done', 'needs-you', 'failed', 'task', 'progress'], 'worker event names map to the six kinds');
  eq([toMs(1700000000), toMs(1700000000000), toMs('2026-01-02T03:04:05Z'), toMs(''), toMs(null)], [1700000000000, 1700000000000, Date.parse('2026-01-02T03:04:05Z'), 0, 0], 'times: seconds, ms and ISO');

  console.log('notes through add()');
  let tl = mk(), web = await front(tl);
  const base = Math.floor(NOW / 1800000) * 1800000 - 3 * 3600000;                 // start of a half-hour window, three hours ago
  const iso = ms => new Date(ms).toISOString();
  let p = tl.add({ type: 'note', path: 'Animus/Glass pill.md', title: 'Glass pill', excerpt: 'first words', animus: true, op: 'created', tags: ['animus', 'idea'], at: iso(base + 60000) });
  ok(p && p.id === 'a:note:Animus/Glass pill.md:' + iso(base).slice(0, 16) && p.type === 'note' && p.title === 'Glass pill' && p.text === 'first words' && p.pinned === false, 'note post shape and id (path + half-hour window)', p);
  eq(p.ref, { path: 'Animus/Glass pill.md', animus: true, op: 'created', tags: ['animus', 'idea'] }, 'note ref {path, animus, op, tags}');
  eq(sent.at(-1), { type: 'activity', post: p }, 'SSE {type:"activity", post}');
  let n0 = sent.length;
  let p2 = tl.add({ type: 'note', path: 'Animus/Glass pill.md', title: 'Glass pill', excerpt: 'more words now', animus: true, op: 'edited', tags: ['animus', 'idea'], at: iso(base + 20 * 60000) });
  ok(p2.id === p.id && tl.size() === 1 && p2.text === 'more words now' && p2.ref.op === 'created' && p2.at === iso(base + 20 * 60000), 'an edit 19 minutes later updates the same post (still "created")', p2);
  ok(sent.length === n0 + 1 && sent.at(-1).post.id === p.id, 'the update is broadcast as an upsert');
  n0 = sent.length;
  tl.add({ type: 'note', path: 'Animus/Glass pill.md', title: 'Glass pill', excerpt: 'more words now', animus: true, op: 'edited', tags: ['animus', 'idea'], at: iso(base + 20 * 60000) });
  ok(sent.length === n0 && tl.size() === 1, 'the same thing again changes nothing and broadcasts nothing');
  let p3 = tl.add({ type: 'note', path: 'Animus/Glass pill.md', title: 'Glass pill', excerpt: 'later', animus: true, op: 'edited', at: iso(base + 95 * 60000) });
  ok(p3.id !== p.id && p3.ref.op === 'edited' && tl.size() === 2, 'an edit in a later window is a new post');
  let pv = tl.add({ id: 'a:note:people/Sam.md:x', type: 'note', at: iso(base + 5000), title: 'Sam', text: 'vault note', from: '', ref: { path: 'people/Sam.md', animus: false, op: 'edited', tags: [] } });
  ok(pv && pv.ref.path === 'people/Sam.md' && pv.ref.animus === false && tl.size() === 3, 'a full Post from notes.mjs is accepted too (its key is rebuilt from path + time)', pv);
  let pm = tl.add({ type: 'note', op: 'many', n: 37, at: iso(base + 10000) }), pm2 = tl.add({ type: 'note', ref: { op: 'many', n: 5 }, at: iso(base + 12000) });
  ok(pm.ref.op === 'many' && pm.ref.n === 37 && pm2.id === pm.id && pm2.ref.n === 42 && tl.size() === 4, 'many vault changes are one post {op:"many", n}, and add up inside a window', pm2);
  conf = { ...conf, vaultNotes: false };
  ok(tl.add({ type: 'note', path: 'people/Kim.md', title: 'Kim', animus: false, op: 'edited' }) === null && tl.add({ type: 'note', op: 'many', n: 30 }) === null
    && tl.add({ type: 'note', path: 'Animus/Own.md', title: 'Own', animus: true, op: 'created', at: iso(base + 30000) }) !== null && tl.size() === 5, 'vaultNotes:false keeps vault notes out, Animus notes still post');
  conf = { keep: 3000, backfillDays: 14 };
  ok(tl.add(null) === null && tl.add({ type: 'bogus', id: 'a:bogus:1', at: iso(NOW) }) === null && tl.add({ type: 'commit', id: 'nope', at: iso(NOW) }) === null, 'junk is refused');

  console.log('GET /api/timeline');
  let r = await web.get('/api/timeline');
  ok(r.status === 200 && r.j.ok === true && r.j.posts.length === 5 && r.j.more === false, 'all posts');
  ok(r.j.posts.every((x, i, a) => !i || a[i - 1].at >= x.at), 'newest first');
  eq(r.j.counts, { note: 5, commit: 0, chat: 0, worker: 0, usage: 0, mind: 0 }, 'counts per type');
  ok(r.j.posts.every(x => ['id', 'type', 'at', 'title', 'text', 'from', 'pinned', 'ref'].every(k => k in x)), 'every post has id, type, at, title, text, from, pinned, ref');
  r = await web.get('/api/timeline?n=2'); ok(r.j.posts.length === 2 && r.j.more === true, 'n=2: a page and more:true');
  const r2 = await web.get('/api/timeline?n=10&before=' + encodeURIComponent(r.j.posts[1].at)); ok(r2.j.posts.length === 3 && r2.j.more === false && r2.j.posts.every(x => x.at < r.j.posts[1].at), 'before=<ISO> gives the older rest');
  r = await web.get('/api/timeline?q=sam'); ok(r.j.posts.length === 1 && r.j.posts[0].title === 'Sam' && r.j.counts.note === 1, 'q searches title, text, path');
  r = await web.get('/api/timeline?q=IDEA'); ok(r.j.posts.length === 1 && r.j.posts[0].id === p.id, 'q searches tags');
  r = await web.get('/api/timeline?types=commit,usage'); ok(r.j.posts.length === 0 && r.j.counts.note === 5, 'types filter (counts stay whole for the chips)');

  console.log('pin, remove, persistence');
  r = await web.post('/api/timeline/post', { id: p.id, pinned: true }); eq([r.status, r.j], [200, { ok: true }], 'pin -> {ok:true}');
  ok(sent.at(-1).type === 'activity' && sent.at(-1).post.id === p.id && sent.at(-1).post.pinned === true, 'pin is broadcast as an upsert');
  r = await web.get('/api/timeline?pinned=1'); ok(r.j.posts.length === 1 && r.j.posts[0].id === p.id && r.j.counts.note === 1, 'pinned=1');
  r = await web.post('/api/timeline/post', { id: p3.id, remove: true }); ok(r.status === 200 && r.j.ok, 'remove -> {ok:true}');
  eq(sent.at(-1), { type: 'activity-remove', id: p3.id }, 'SSE {type:"activity-remove", id}');
  r = await web.post('/api/timeline/post', { id: 'a:note:nothing' }); ok(r.status === 404 && r.j.ok === false, 'unknown id -> 404');
  ok(tl.add({ type: 'note', path: 'Animus/Glass pill.md', title: 'Glass pill', excerpt: 'again', animus: true, op: 'edited', at: iso(base + 96 * 60000) }) === null && tl.size() === 4, 'a removed post is not brought back by a later update');
  const again = tl.add({ type: 'note', path: 'Animus/Glass pill.md', title: 'Glass pill', excerpt: 'pinned stays', animus: true, op: 'edited', at: iso(base + 25 * 60000) });
  ok(again.id === p.id && again.pinned === true, 'an update keeps the pin');
  await tl.stop(); await web.close();
  const raw = lines(FILE);
  ok(raw.length > 4 && raw.some(l => l.removed === true && l.id === p3.id) && raw.filter(l => l.id === p.id).length >= 3, 'activity.jsonl is append-only: updates and a tombstone are lines');
  tl = mk(); web = await front(tl);
  r = await web.get('/api/timeline');
  ok(r.j.posts.length === 4 && r.j.posts.find(x => x.id === p.id).pinned === true && r.j.posts.find(x => x.id === p.id).text === 'pinned stays' && !r.j.posts.some(x => x.id === p3.id), 'after a restart: pin kept, last update wins, removed stays removed');
  ok(tl.add({ type: 'note', path: 'Animus/Glass pill.md', title: 'x', animus: true, op: 'edited', at: iso(base + 96 * 60000) }) === null, 'the tombstone survives the restart');
  await tl.flush();
  const compact = lines(FILE);
  ok(compact.length === 5 && compact.filter(l => l.removed).length === 1 && new Set(compact.map(l => l.id)).size === 5, 'on load the log is compacted: one line per post plus the tombstone', compact.length);

  console.log('commits and worker events from changes.feed');
  const cm = (repo, hash, at, name, extra = {}) => ({ type: 'commit', id: `c:${repo}:${hash}`, repo, hash, short: hash.slice(0, 7), at, subject: 'subject of ' + hash, branch: 'main', filesCount: 2, ins: 10, del: 3,
    who: { kind: 'claude', name: 'Claude', model: 'Fable 5.2', link: 'https://claude.ai/code/session_x' }, seq: 14, title: name, name: 'v14 · ' + name, ...extra });
  feedEntries = [
    cm('alpha', 'a'.repeat(40), iso(daysAgo(1)), 'Glass Pill'),
    cm('alpha', 'b'.repeat(40), iso(daysAgo(40)), 'Too Old'),
    { type: 'worker', id: 'k:alpha:1:0', repo: 'alpha', at: iso(daysAgo(1) + 5000), who: { kind: 'worker', name: 'Bea' }, event: 'done', task: 't2', text: 'feed pinned' },
    { type: 'worker', id: 'k:alpha:1:1', repo: 'alpha', at: iso(daysAgo(1) + 6000), who: { kind: 'worker', name: 'Cy' }, event: 'needs-you', task: 't3', text: 'which colour?' },
  ];
  n0 = sent.length;
  await tl.collect();
  r = await web.get('/api/timeline?types=commit');
  ok(r.j.posts.length === 1, 'one commit post (the 40-day-old one is outside backfillDays)', r.j.posts.map(x => x.id));
  const c = r.j.posts[0];
  ok(c.id === 'a:commit:alpha:' + 'a'.repeat(40) && c.type === 'commit' && c.title === 'v14 · Glass Pill' && c.from === 'alpha' && c.at === feedEntries[0].at, 'commit post id, title, from, at', c);
  eq(c.ref, { repo: 'alpha', hash: 'a'.repeat(40), short: 'aaaaaaa', seq: 14, name: 'v14 · Glass Pill', branch: 'main', ins: 10, del: 3, filesCount: 2, who: { kind: 'claude', model: 'Fable 5.2', link: 'https://claude.ai/code/session_x' } }, 'commit ref');
  r = await web.get('/api/timeline?types=worker');
  ok(r.j.posts.length === 2 && r.j.posts[0].ref.kind === 'needs-you' && r.j.posts[1].ref.kind === 'done', 'two worker posts, kinds mapped');
  const w = r.j.posts[1];
  ok(w.id === `a:worker:alpha:${Date.parse(w.at)}:Bea` && w.title === 'Bea' && w.text === 'feed pinned' && w.from === 'alpha', 'worker post id <project>:<ts>:<who>', w);
  eq(w.ref, { project: 'alpha', who: 'Bea', kind: 'done', task: 't2' }, 'worker ref');
  ok(sent.slice(n0).filter(m => m.type === 'activity').length === 3, 'posts that arrive later are broadcast');
  { const D3 = path.join(TMP, 'd3'); fs.mkdirSync(D3); const t3 = mk(D3); const k = sent.length; await t3.collect();
    ok(t3.size() === 3 && sent.slice(k).every(m => m.type !== 'activity'), 'the very first backfill of a new data folder is quiet (no burst of SSE)', [t3.size(), sent.length - k]); await t3.stop(); }
  ok(/types=commit,worker&n=60/.test(feedCalls[0]), 'pulls changes.feed("types=commit,worker&n=60")', feedCalls[0]);
  n0 = sent.length; const size0 = tl.size();
  await tl.collect(); await tl.collect();
  ok(tl.size() === size0 && sent.length === n0, 'pulling again adds nothing');
  feedEntries[0] = cm('alpha', 'a'.repeat(40), feedEntries[0].at, 'Frosted Pill');
  feedEntries.push(cm('alpha', 'c'.repeat(40), iso(NOW - 60000), 'New Thing', { seq: 15, name: 'v15 · New Thing', who: { kind: 'human', name: 'Test Person' } }));
  await tl.collect();
  r = await web.get('/api/timeline?types=commit');
  ok(r.j.posts.length === 2 && r.j.posts[0].title === 'v15 · New Thing' && r.j.posts[0].ref.who.kind === 'human' && !('model' in r.j.posts[0].ref.who), 'a new commit appears');
  ok(r.j.posts[1].title === 'v14 · Frosted Pill' && r.j.posts[1].ref.name === 'v14 · Frosted Pill', 'a renamed version updates its post');
  ok(sent.slice(n0).filter(m => m.type === 'activity').length === 2, 'both are broadcast');
  tl.observe({ type: 'changes', repos: ['alpha'] });
  feedEntries.push(cm('alpha', 'd'.repeat(40), iso(NOW - 30000), 'Observed', { seq: 16, name: 'v16 · Observed' }));
  ok(await until(() => tl.size() === size0 + 2, 3000, 50), 'observe({type:"changes"}) pulls by itself');
  await web.post('/api/timeline/post', { id: 'a:commit:alpha:' + 'c'.repeat(40), remove: true });
  await tl.collect();
  ok(!(await web.get('/api/timeline?types=commit')).j.posts.some(x => x.ref.hash === 'c'.repeat(40)), 'a removed commit post stays removed');
  conf = { ...conf, commits: false };
  feedEntries.push(cm('alpha', 'e'.repeat(40), iso(NOW - 20000), 'Off'));
  feedCalls = []; await tl.collect();
  ok(feedCalls.length && feedCalls.every(q => /types=worker&/.test(q)) && !(await web.get('/api/timeline?types=commit')).j.posts.some(x => x.ref.hash === 'e'.repeat(40)), 'timeline.commits:false asks for worker events only');
  conf = { keep: 3000, backfillDays: 14 };
  feedEntries = feedEntries.filter(e => e.hash !== 'e'.repeat(40));

  console.log('talks with Anima (hub history)');
  const t0 = NOW - 3 * 3600000;
  history = [
    { role: 'user', text: 'ancient', at: 5 }, { role: 'kotone', text: 'older than the window', at: Math.floor(daysAgo(30) / 1000) },
    { role: 'kotone', text: 'Good morning.', at: t0 },
    { role: 'user', text: 'What did the builds do overnight?\nsecond line', via: 'voice', at: t0 + 60000 },
    { role: 'kotone', text: 'All green.', at: t0 + 120000 },
    { role: 'user', text: 'Open the feed please', at: t0 + 30 * 60000 },                 // 28 minutes later: a new conversation
    { role: 'kotone', text: 'Done.', at: t0 + 31 * 60000 },
    { role: 'divider', at: t0 + 32 * 60000 },
    { role: 'user', text: 'Fresh start', at: t0 + 33 * 60000 },                          // after a divider: new conversation even though it is close
  ];
  await tl.collect();
  r = await web.get('/api/timeline?types=chat');
  ok(r.j.posts.length === 3, 'history groups into three conversations (10-minute gap, divider)', r.j.posts.map(x => [x.text, x.ref.n]));
  const [c3, c2, c1] = r.j.posts;
  ok(c1.id === 'a:chat:anima:' + iso(t0) && c1.title === 'Talked with Anima' && c1.text === 'What did the builds do overnight?' && c1.from === 'Anima', 'chat post: id by first message, text = first user line', c1);
  eq(c1.ref, { source: 'anima', n: 3, firstAt: iso(t0), lastAt: iso(t0 + 120000) }, 'chat ref {source, n, firstAt, lastAt}');
  eq([c2.text, c2.ref.n, c3.text, c3.ref.n], ['Open the feed please', 2, 'Fresh start', 1], 'the other two conversations');
  history.push({ role: 'kotone', text: 'Hello again.', at: t0 + 35 * 60000 }, { role: 'user', text: 'much later', at: t0 + 80 * 60000 });
  await tl.collect(); await tl.collect();
  r = await web.get('/api/timeline?types=chat');
  ok(r.j.posts.length === 4 && r.j.posts[1].id === c3.id && r.j.posts[1].ref.n === 2 && r.j.posts[1].ref.lastAt === iso(t0 + 35 * 60000) && r.j.posts[0].text === 'much later', 'a later poll extends the open conversation and starts a new one; nothing is counted twice', r.j.posts.map(x => [x.text, x.ref.n]));

  console.log('usage: day and milestone');
  const day = (d, tokens, cost) => ({ day: d, in: tokens * 0.1, out: tokens * 0.1, cacheW: tokens * 0.3, cacheR: tokens * 0.5, cost });
  usageDays = [day(dayOf(daysAgo(2)), 0, 0), day(YESTERDAY, 2000000, 12.5), day(TODAY, 400000, 1.25)]; usageSessions = 2;
  usageScanning = true; await tl.collect();
  ok((await web.get('/api/timeline?types=usage')).j.posts.length === 0, 'nothing is posted while a usage scan is running');
  usageScanning = false; await tl.collect();
  r = await web.get('/api/timeline?types=usage');
  ok(r.j.posts.length === 1 && r.j.posts[0].id === 'a:usage:day:' + YESTERDAY, 'yesterday is one usage post; an empty day and today are not', r.j.posts.map(x => x.id));
  eq(r.j.posts[0].ref, { kind: 'day', day: YESTERDAY, tokens: 2000000, cost: 12.5, sessions: 0 }, 'usage day ref {kind, day, tokens, cost, sessions}');
  usageDays[1] = day(YESTERDAY, 2500000, 13); await tl.collect();
  r = await web.get('/api/timeline?types=usage'); ok(r.j.posts.length === 1 && r.j.posts[0].ref.tokens === 2000000, 'the day fires once');
  usageDays[2] = day(TODAY, 6000000, 30); usageSessions = 4; n0 = sent.length;
  tl.observe({ type: 'usage', totals: {} });
  ok(await until(async () => (await web.get('/api/timeline?types=usage')).j.posts.length === 2, 3000, 50), 'observe({type:"usage"}) checks milestones');
  r = await web.get('/api/timeline?types=usage');
  const ms = r.j.posts[0];
  ok(ms.id === `a:usage:ms:${TODAY}:5000000`, 'crossing 1M and 5M at once posts only the 5M milestone', ms.id);
  eq(ms.ref, { kind: 'milestone', day: TODAY, tokens: 6000000, cost: 30, sessions: 4, threshold: 5000000 }, 'milestone ref');
  await tl.collect(); usageDays[2] = day(TODAY, 9000000, 44); await tl.collect();
  ok((await web.get('/api/timeline?types=usage')).j.posts.length === 2, 'the milestone fires once');
  usageDays[2] = day(TODAY, 11000000, 50); await tl.collect();
  r = await web.get('/api/timeline?types=usage'); ok(r.j.posts.length === 3 && r.j.posts[0].ref.threshold === 10000000, 'the next threshold is a new post');
  eq((await web.get('/api/timeline')).j.counts, { note: 4, commit: 2, chat: 4, worker: 2, usage: 3, mind: 0 }, 'counts across all six types');

  console.log('restart: nothing twice');
  const before = (await web.get('/api/timeline?n=500')).j.posts;
  await tl.stop(); await web.close();
  const st = JSON.parse(fs.readFileSync(path.join(D1, 'activity-state.json'), 'utf8'));
  ok(st.v === 1 && st.commits.alpha.length === 4 && st.hub.last === t0 + 80 * 60000 && st.usage.days.includes(YESTERDAY) && st.usage.ms[TODAY].length === 3, 'activity-state.json holds the cursors', Object.keys(st));
  tl = mk(); web = await front(tl); n0 = sent.length;
  await tl.collect(); await tl.collect();
  const after = (await web.get('/api/timeline?n=500')).j.posts;
  eq(after, before, 'same posts after a restart and two more pulls');
  ok(sent.length === n0, 'and nothing was broadcast');
  fs.rmSync(path.join(D1, 'activity-state.json'));                                    // cursors lost: the log itself still stops duplicates
  await tl.stop(); await web.close(); tl = mk(); web = await front(tl);
  await tl.collect();
  const noState = (await web.get('/api/timeline?n=500')).j.posts;
  ok(noState.length === before.length && new Set(noState.map(x => x.id)).size === before.length, 'even without the cursor file nothing is posted twice or brought back', [noState.length, before.length]);
  await tl.stop(); await web.close();

  console.log('compaction to keep');
  const D2 = path.join(TMP, 'd2'); fs.mkdirSync(D2);
  const F2 = path.join(D2, 'activity.jsonl');
  const row = i => ({ id: 'a:worker:p:' + i + ':w', type: 'worker', at: iso(NOW - (200 - i) * 60000), title: 'w', text: 'event ' + i, from: 'p', pinned: i === 3, ref: { project: 'p', who: 'w', kind: 'progress', task: '' } });
  fs.writeFileSync(F2, Array.from({ length: 120 }, (_, i) => JSON.stringify(row(i))).join('\n') + '\nnot json at all\n' + JSON.stringify({ ...row(119), text: 'event 119 again' }) + '\n');
  conf = { keep: 40, backfillDays: 14, commits: false, workers: false, chats: false, usage: false };
  tl = mk(D2); web = await front(tl);
  r = await web.get('/api/timeline?n=500');
  ok(r.j.posts.length === 40, 'loading 120 posts with keep:40 leaves 40', r.j.posts.length);
  ok(r.j.posts[0].text === 'event 119 again' && r.j.posts.some(x => x.id === row(3).id) && !r.j.posts.some(x => x.id === row(4).id) && r.j.posts.filter(x => !x.pinned).every(x => x.at >= row(81).at), 'the newest stay, a pinned old one stays, a broken line is skipped');
  await tl.flush();
  ok(lines(F2).length === 40, 'the file is rewritten to 40 lines', lines(F2).length);
  for (let i = 200; i < 320; i++) tl.add({ ...row(0), id: 'a:worker:p:' + i + ':w', at: iso(NOW - 1000 + i), pinned: false });
  await tl.flush();
  ok(tl.size() <= 65 && tl.size() >= 40, 'while running it never grows far past keep', tl.size());
  ok(lines(F2).length <= 40 * 2 + 400 + 5, 'and the file stays bounded');
  ok(!fs.readdirSync(D2).some(f => f.endsWith('.tmp')), 'no temp files left');
  await tl.stop(); await web.close();
  tl = mk(D2); ok(tl.size() === 40, 'and it is exactly keep again after the next start', tl.size()); await tl.stop();
  conf = { keep: 3000, backfillDays: 14 };
}

// =====================================================================================================================
// =====================================================================================================================
// M3: `mind` posts from mind.mjs and worker posts from the agents roster (ref.agent)
async function mindAndAgents() {
  console.log('mind posts');
  const D = path.join(TMP, 'mind'); fs.mkdirSync(D);
  const sent = [];
  const mk = () => createTimeline({ dataDir: D, getConf: () => ({ keep: 3000, backfillDays: 14 }), log: () => {}, broadcast: m => sent.push(m), timer: false, sources: {} });
  let tl = mk(), web = await front(tl);
  const iso = ms => new Date(ms).toISOString();
  ok(TYPES.includes('mind') && TYPES.length === 6, "TYPES has 'mind'");
  const m1 = { id: 'a:mind:td_1:1', type: 'mind', at: iso(NOW - 60000), title: 'Reply to Sam', text: 'due today', from: 'Mind', ref: { kind: 'todo', itemId: 'td_1', due: TODAY, state: 'open' } };
  let p = tl.add(m1);
  ok(p && p.id === m1.id && p.type === 'mind' && p.pinned === false, 'a mind post is accepted', p);
  eq(p.ref, m1.ref, 'its ref {kind, itemId, ...} is kept as given');
  eq(sent.at(-1), { type: 'activity', post: p }, 'one SSE activity for it');
  let n0 = sent.length;
  tl.add({ ...m1 }); tl.add(JSON.parse(JSON.stringify(m1)));
  ok(sent.length === n0 && tl.size() === 1, 'the same mind post again: no second post, no SSE');
  tl.add({ ...m1, text: 'due today (snoozed once)' });
  ok(sent.length === n0 + 1 && tl.size() === 1 && sent.at(-1).post.text === 'due today (snoozed once)', 'a change under the same id updates the one post, one SSE');
  tl.add({ ...m1, id: 'a:mind:td_1:2', at: iso(NOW - 30000), text: 'again tomorrow' });
  ok(tl.size() === 2, 'the next surfacing (:2) is its own post');
  tl.add({ id: 'a:mind:g_1:1', type: 'mind', at: iso(NOW - 90000), title: 'Ship Animus', ref: { kind: 'goal', itemId: 'g_1' } });
  ok(tl.add({ id: 'a:mind:x:1', type: 'mind', at: iso(NOW), ref: { kind: 'todo' } }) === null
    && tl.add({ id: 'a:mind:x:1', type: 'mind', at: iso(NOW), ref: { itemId: 'x' } }) === null
    && tl.add({ id: 'a:other:x:1', type: 'mind', at: iso(NOW), ref: { kind: 'todo', itemId: 'x' } }) === null
    && tl.add({ id: 'a:mind:x:1', type: 'mind', at: iso(NOW), ref: 'todo' }) === null && tl.size() === 3, 'a mind post without kind, itemId or the a:mind: id is refused');
  let r = await web.get('/api/timeline');
  eq(r.j.counts, { note: 0, commit: 0, chat: 0, worker: 0, usage: 0, mind: 3 }, "'mind' counts in /api/timeline counts");
  r = await web.get('/api/timeline?types=mind&n=2');
  ok(r.j.posts.length === 2 && r.j.more === true && r.j.posts.every(x => x.type === 'mind') && r.j.posts[0].id === 'a:mind:td_1:2', 'types=mind pages, newest first');
  r = await web.get('/api/timeline?q=' + encodeURIComponent('reply to sam'));
  ok(r.j.posts.length === 2 && r.j.counts.mind === 2, 'q finds mind posts by title');
  await web.post('/api/timeline/post', { id: 'a:mind:g_1:1', pinned: true });

  console.log('worker posts from the agents roster');
  const WK = ['id', 'type', 'at', 'title', 'text', 'from', 'pinned', 'ref'];
  const wa = (n, kind, extra = {}) => ({ id: `a:worker:agent:s_abc:${n}`, type: 'worker', at: iso(NOW - 20 * 60000 + n * 1000), title: 'Builder', text: 'step ' + n, from: 'animus',
    ref: { agent: 's_abc', who: 'Builder', kind, project: 'animus', task: 'feed cards', ...extra } });
  p = tl.add(wa(1, 'start'));
  eq(Object.keys(p).sort(), [...WK].sort(), 'an agent worker post has the Post shape');
  eq(p.ref, { agent: 's_abc', who: 'Builder', kind: 'start', project: 'animus', task: 'feed cards' }, 'ref keeps agent next to who, kind, project, task (what feed.js folds on)');
  tl.add(wa(2, 'progress')); tl.add(wa(3, 'done'));
  const odd = tl.add(wa(4, 'Stop', { who: '' }));
  ok(odd.ref.kind === 'done' && odd.ref.who === 'Builder', 'an unknown kind is mapped like an event name ("Stop" -> done); who falls back to the title', odd.ref);
  const obj = tl.add({ id: 'a:worker:agent:s_def:1', type: 'worker', at: iso(NOW - 10 * 60000), title: '', text: 'waiting for approval', from: 'site',
    ref: { agent: { id: 's_def', name: 'Helper Kit', color: 'mint', deep: { no: 1 } }, event: 'needs input', project: 'site' } });
  ok(obj.ref.who === 'Helper Kit' && obj.ref.kind === 'needs-you' && obj.ref.agent.id === 's_def' && !('deep' in obj.ref.agent), 'ref.agent may be a small object; who from its name, kind from the event', obj.ref);
  ok(tl.add({ id: 'a:worker:agent:bad:1', type: 'worker', at: iso(NOW), ref: { agent: ['x'], kind: 'done' } }).ref.agent === '', 'a junk ref.agent is emptied, not stored');
  // the Feed's fold rule (ui/parts/feed.js): worker, not pinned, kind not needs-you/failed
  const LOUD = k => k === 'needs-you' || k === 'failed';
  const foldable = x => x.type === 'worker' && !x.pinned && !LOUD((x.ref || {}).kind);
  r = await web.get('/api/timeline?types=worker&n=50');
  const agentRun = r.j.posts.filter(x => x.ref.agent === 's_abc');
  ok(agentRun.length === 4 && agentRun.every(foldable), 'four quiet agent posts are foldable exactly like changes-feed worker posts');
  ok(!foldable(r.j.posts.find(x => x.id === 'a:worker:agent:s_def:1')), 'a needs-you agent post stays loud (never folded)');
  r = await web.get('/api/timeline?q=helper%20kit'); ok(r.j.posts.length === 1 && r.j.posts[0].id === 'a:worker:agent:s_def:1', 'q finds an agent by name');
  n0 = sent.length;
  tl.add(wa(1, 'start')); tl.add(wa(2, 'progress'));
  ok(sent.length === n0, 'the same agent post again: nothing new, nothing broadcast');
  await web.post('/api/timeline/post', { id: 'a:worker:agent:s_abc:2', remove: true });
  ok(tl.add(wa(2, 'progress')) === null, 'a removed agent post does not come back');

  console.log('forget: a mind post leaves no trace');
  tl.add({ id: 'a:mind:secret_9:0', type: 'mind', at: iso(NOW - 5000), title: 'Very private thing', text: 'zz-private-zz', ref: { kind: 'recall', itemId: 'secret_9' } });
  await tl.flush();
  ok(fs.readFileSync(path.join(D, 'activity.jsonl'), 'utf8').includes('zz-private-zz'), '(it was written)');
  ok(tl.add({ id: 'a:mind:secret_9:0', type: 'mind', removed: true }) === null && sent.at(-1).type === 'activity-remove' && sent.at(-1).id === 'a:mind:secret_9:0', '{id, type:"mind", removed:true} removes it, SSE activity-remove');
  await tl.flush();
  const raw = fs.readFileSync(path.join(D, 'activity.jsonl'), 'utf8');
  ok(!raw.includes('secret_9') && !raw.includes('zz-private-zz') && !raw.includes('Very private'), 'activity.jsonl holds neither the post, its text nor a tombstone with its id');
  ok(tl.add({ id: 'a:worker:agent:s_abc:3', removed: true }) === null && !(await web.get('/api/timeline?types=worker&n=50')).j.posts.some(x => x.id === 'a:worker:agent:s_abc:3'), 'any other {id, removed:true} through add() is a normal remove');
  ok(tl.add(wa(3, 'done')) === null, '... which keeps its tombstone');

  console.log('restart: mind and agent posts round-trip');
  const before = (await web.get('/api/timeline?n=500')).j;
  await tl.stop(); await web.close();
  const lines = fs.readFileSync(path.join(D, 'activity.jsonl'), 'utf8').trim().split('\n');
  ok(lines.length >= 9 && lines.every(l => { try { JSON.parse(l); return true; } catch { return false; } }), 'activity.jsonl is one JSON post per line');
  sent.length = 0;
  tl = mk(); web = await front(tl);
  const after = (await web.get('/api/timeline?n=500')).j;
  eq(after.posts, before.posts, 'every mind and agent post comes back identical (ref, pin and all)');
  eq(after.counts, before.counts, 'and so do the counts');
  ok(after.posts.find(x => x.id === 'a:mind:g_1:1').pinned === true && !after.posts.some(x => x.id === 'a:worker:agent:s_abc:2'), 'the pin held, the removed post stayed away');
  ok(sent.length === 0, 'a restart announces nothing');
  await tl.stop(); await web.close();
}

async function integration() {
  console.log('through showcase.mjs (no notes.mjs)');
  const APP = path.join(TMP, 'app', 'showcase'), DATA = path.join(TMP, 'data'), HOME = path.join(TMP, 'home'), ROOT = path.join(TMP, 'repos'), CFG = path.join(TMP, 'claude');
  for (const d of [APP, DATA, HOME, ROOT, path.join(CFG, 'projects', '-home-me-alpha')]) fs.mkdirSync(d, { recursive: true });
  for (const f of ['showcase.mjs', 'changes.mjs', 'usage.mjs', 'timeline.mjs', 'history.mjs', 'needs.mjs', 'anima-settings.mjs', 'avatar-upload.mjs', 'showcase.defaults.json']) fs.copyFileSync(path.join(SRC, f), path.join(APP, f));
  fs.mkdirSync(path.join(APP, 'ui')); fs.writeFileSync(path.join(APP, 'ui', 'index.html'), '<!doctype html><title>t</title>');

  const GITENV = { ...process.env, GIT_AUTHOR_NAME: 'Test Person', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 'Test Person', GIT_COMMITTER_EMAIL: 't@example.invalid',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(TMP, 'gitconfig'), GIT_TERMINAL_PROMPT: '0' };
  fs.writeFileSync(GITENV.GIT_CONFIG_GLOBAL, '[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: GITENV, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).toString();
  const commit = (repo, file, text, msg, whenMs) => {
    fs.writeFileSync(path.join(repo, file), text); git(repo, 'add', '-A');
    const when = new Date(whenMs).toISOString();
    execFileSync('git', ['commit', '-q', '-m', msg], { cwd: repo, env: { ...GITENV, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }, windowsHide: true });
    return git(repo, 'rev-parse', 'HEAD').trim();
  };
  const R = path.join(ROOT, 'alpha'); fs.mkdirSync(R); git(R, 'init', '-q');
  const hOld = commit(R, 'a.txt', 'one\n', 'Start the thing', daysAgo(30));
  const h1 = commit(R, 'a.txt', 'one\ntwo\n', 'Add the glass pill\n\nCo-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_abc', NOW - 3600000);
  fs.mkdirSync(path.join(R, '.anima'));
  fs.writeFileSync(path.join(R, '.anima', 'log.jsonl'), JSON.stringify({ ts: new Date(NOW - 1800000).toISOString(), who: 'Bea', type: 'start', task: 't1', text: 'starting on the pill' }) + '\n');
  fs.writeFileSync(path.join(R, '.git', 'info', 'exclude'), '.anima/\n');

  // a Claude transcript: yesterday 1.2M tokens, today 1.5M (so: one day post, one 1M milestone)
  const asst = (id, ts, cr) => JSON.stringify({ sessionId: 's1', cwd: '/home/me/alpha', type: 'assistant', uuid: id + '-u', requestId: 'req_' + id, timestamp: new Date(ts).toISOString(),
    message: { id, type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'x' }], usage: { input_tokens: 1000, output_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: cr } } });
  fs.writeFileSync(path.join(CFG, 'projects', '-home-me-alpha', 's1.jsonl'), [asst('msg_y', daysAgo(1), 1198000), asst('msg_t', NOW - 120000, 1498000)].join('\n') + '\n');

  history = [{ role: 'user', text: 'Show me the feed', at: NOW - 600000 }, { role: 'kotone', text: 'Here it is.', at: NOW - 590000 }];

  let child = null, BASE = '', port = 0, sse = null, events = [];
  const stop = () => new Promise(r => { if (sse) { try { sse.destroy(); } catch {} sse = null; } if (!child) return r(); const c = child; child = null; if (c.exitCode !== null || c.signalCode !== null) return r(); c.once('exit', () => r()); c.kill(); });
  async function start(conf = {}) {
    await stop();
    fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify({ popUp: false, sound: false, changes: { roots: [ROOT], cacheSeconds: 0 }, ...conf }));
    port = await freePort(); BASE = 'http://127.0.0.1:' + port;
    const e = { ...process.env, HOME, USERPROFILE: HOME, CLAUDE_CONFIG_DIR: CFG, SHOWCASE_PORT: String(port), SHOWCASE_DATA: DATA, SHOWCASE_GAME_URL: 'http://127.0.0.1:9/game', SHOWCASE_TIMELINE_TICK_MS: '500', SHOWCASE_NO_LAUNCH: '1',
      ANIMA_HUB_URL: 'http://127.0.0.1:' + hubPort, ANIMA_STUDIO_URL: 'http://127.0.0.1:9', ANIMA_SUMMON_URL: 'http://127.0.0.1:9/summon', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: GITENV.GIT_CONFIG_GLOBAL, SHOWCASE_SKIP_PARTS: 'agents' };   // never the real claude CLI
    delete e.ANIMA_MODEL;
    child = spawn(process.execPath, [path.join(APP, 'showcase.mjs')], { env: e, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/api/ping')).ok) break; } catch {} await sleep(80); if (i === 99) throw new Error('server did not start'); }
    events = [];
    await new Promise((res, rej) => {
      sse = http.get(BASE + '/api/events', r => {
        let buf = ''; r.setEncoding('utf8');
        r.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const b = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^data: (.*)$/m.exec(b); if (m) { try { events.push(JSON.parse(m[1])); } catch {} } } });
        r.on('error', () => {}); res();
      }); sse.on('error', e => (child ? rej(e) : null));
    });
  }
  const get = async (p, headers) => { const r = await fetch(BASE + p, { headers }); return { status: r.status, j: await r.json().catch(() => null) }; };
  const post = async (p, b, headers = {}) => { const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(b) }); return { status: r.status, j: await r.json().catch(() => null) }; };
  const tline = async (q = '') => (await get('/api/timeline?n=200' + q)).j;
  const full = async () => until(async () => { const j = await tline(); return j && j.counts.commit >= 1 && j.counts.chat >= 1 && j.counts.usage >= 2 && j.counts.worker >= 1 ? j : null; }, 15000, 150);

  try {
    await start();
    ok(!fs.existsSync(path.join(APP, 'notes.mjs')), 'the server started with notes.mjs absent');
    let j = await full();
    ok(!!j, 'commit, worker, chat and usage posts all arrive by themselves', j ? '' : await tline());
    j = j || await tline();
    const commits = j.posts.filter(x => x.type === 'commit');
    ok(commits.length === 1 && commits[0].ref.hash === h1 && commits[0].id === 'a:commit:alpha:' + h1, 'the recent commit is one post; the 30-day-old one is not posted', commits.map(x => x.ref.short));
    const c = commits[0];
    ok(c.ref.repo === 'alpha' && c.ref.short === h1.slice(0, 7) && c.ref.seq === 2 && /^v2 · /.test(c.ref.name) && c.title === c.ref.name && c.ref.branch === 'main' && c.ref.ins === 1 && c.ref.del === 0 && c.ref.filesCount === 1, 'commit ref from the real git log', c.ref);
    eq(c.ref.who, { kind: 'claude', model: 'Fable 5.2', link: 'https://claude.ai/code/session_abc' }, 'who {kind, model, link}');
    const w = j.posts.find(x => x.type === 'worker');
    ok(w && w.ref.project === 'alpha' && w.ref.who === 'Bea' && w.ref.kind === 'start' && w.ref.task === 't1' && w.text === 'starting on the pill', 'worker event from .anima/log.jsonl', w);
    const chat = j.posts.find(x => x.type === 'chat');
    ok(chat && chat.text === 'Show me the feed' && chat.ref.n === 2 && chat.ref.source === 'anima', 'the talk with Anima from the hub', chat);
    const ud = j.posts.find(x => x.id === 'a:usage:day:' + YESTERDAY), um = j.posts.find(x => x.id === `a:usage:ms:${TODAY}:1000000`);
    ok(ud && ud.ref.tokens === 1200000 && ud.ref.kind === 'day' && ud.ref.cost > 0, 'usage: yesterday as a day post', ud);
    ok(um && um.ref.tokens === 1500000 && um.ref.threshold === 1000000 && um.ref.sessions === 1, 'usage: the 1M milestone for today', um);
    ok(j.posts.filter(x => x.type === 'usage').length === 2, 'exactly two usage posts');

    console.log('live');
    events.length = 0;
    const h2 = commit(R, 'b.txt', 'new\n', 'Second step', Date.now());
    ok(await until(() => events.some(m => m.type === 'activity' && m.post && m.post.ref.hash === h2), 12000, 100), 'a new commit arrives as SSE {type:"activity", post} without anyone asking');
    j = await tline('&types=commit'); ok(j.posts.length === 2 && j.posts[0].ref.hash === h2 && j.posts[0].ref.seq === 3, 'and is in /api/timeline, newest first');
    let r = await post('/api/timeline/post', { id: 'a:commit:alpha:' + h2, pinned: true });
    ok(r.status === 200 && r.j.ok && await until(() => events.some(m => m.type === 'activity' && m.post.id === 'a:commit:alpha:' + h2 && m.post.pinned === true), 3000, 50), 'pin through the server, broadcast');
    r = await post('/api/timeline/post', { id: w.id, remove: true });
    ok(r.j.ok && await until(() => events.some(m => m.type === 'activity-remove' && m.id === w.id), 3000, 50), 'remove through the server, broadcast as activity-remove');
    r = await post('/api/timeline/post', { id: w.id, remove: true }, { origin: 'http://evil.example' }); ok(r.status === 403, 'another site cannot post to /api/timeline (403)');
    r = await get('/api/timeline', { origin: 'http://evil.example' }); ok(r.status === 403, 'nor read it');
    r = await get('/api/timeline', { origin: BASE }); ok(r.status === 200, 'our own origin can');

    console.log('old endpoints and SSE');
    r = await get('/api/items'); ok(r.status === 200 && Array.isArray(r.j.items) && r.j.items.length === 0 && r.j.conf && r.j.conf.popUp === false, '/api/items: activity posts are not items', r.j && r.j.items);
    ok(r.j.conf.timeline.keep === 3000 && r.j.conf.notes.folder === 'Animus' && r.j.conf.ui.accent === 'icy' && r.j.conf.changes.perRepo === 120 && r.j.conf.changes.cacheSeconds === 0, 'conf carries the notes, timeline and ui defaults, merged key by key');
    events.length = 0;
    r = await post('/api/show', { text: 'a note post', title: 'Hello', quiet: true });
    ok(r.j.ok && await until(() => events.some(m => m.type === 'new' && m.item.id === r.j.id && m.peek === false), 3000, 50), '/api/show still gives SSE {type:"new"}');
    ok(!events.some(m => m.type === 'activity'), 'an output does not become an activity post');
    ok(events.every(m => !('peek' in m) || m.type === 'new'), 'activity never asks for the peek card');
    r = await get('/api/ui?do=open&section=notes'); ok(r.j.ok && await until(() => events.some(m => m.type === 'ui-open' && m.section === 'notes'), 3000, 50), '/api/ui?section=notes opens the notes section');
    r = await get('/api/ui?do=open&section=changes'); ok(await until(() => events.some(m => m.type === 'ui-open' && m.section === 'changes'), 3000, 50), '/api/ui?section=changes still works');
    r = await get('/api/ui?do=open&section=bogus'); await sleep(150); ok(events.filter(m => m.type === 'ui-open').at(-1).section === undefined, 'an unknown section is dropped');
    r = await get('/api/ui?do=hide'); ok(await until(() => events.some(m => m.type === 'ui-hide'), 3000, 50), 'ui-hide');
    r = await get('/api/notes/status'); eq([r.status, r.j], [503, { ok: false, error: 'notes-unavailable' }], '/api/notes/* without notes.mjs: 503 notes-unavailable');
    r = await get('/api/notes/status', { origin: 'http://evil.example' }); ok(r.status === 403, '/api/notes/* is behind the origin check');
    r = await get('/api/changes?types=commit'); ok(r.status === 200 && r.j.entries.length === 3, '/api/changes unchanged (three commits)');
    r = await get('/api/usage/summary?days=7'); ok(r.status === 200 && r.j.ok && r.j.totals.msgs === 2, '/api/usage/summary unchanged');
    r = await post('/api/conf', { ui: { accent: 'mint' }, peekSeconds: 9 }); ok(r.j.ui.accent === 'mint' && r.j.peekSeconds === 9 && r.j.timeline.keep === 3000, 'POST /api/conf {ui:{accent:"mint"}}');
    r = await post('/api/conf', { ui: { accent: 'orange' } }); ok(r.j.ui.accent === 'mint', 'an unknown accent is ignored');
    const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'showcase.json'), 'utf8'));
    ok(saved.ui.accent === 'mint' && !('timeline' in saved) && !('notes' in saved), 'only your own choices are written to showcase.json');

    console.log('restart');
    const before = (await tline()).posts;
    await sleep(400);
    await start({ ui: { accent: 'mint' } });
    j = await until(async () => { const x = await tline(); return x.posts.length >= before.length ? x : null; }, 8000, 150);
    await sleep(1800);                                                                 // three more collection rounds
    j = await tline();
    ok(j.posts.filter(x => x.type === 'commit').length === 2 && j.posts.filter(x => x.ref.hash === h1).length === 1, 'each commit is still exactly one post after a restart');
    eq(j.posts.map(x => x.id).sort(), before.map(x => x.id).sort(), 'the same posts as before the restart (nothing twice, the removed one stays away)');
    ok(j.posts.find(x => x.ref.hash === h2).pinned === true, 'the pin survived');
    ok(!events.some(m => m.type === 'activity'), 'nothing is announced again');
    ok(!j.posts.some(x => x.ref.hash === hOld), 'the old commit was never posted');

    await stop();
    const logText = fs.readFileSync(path.join(DATA, 'showcase.log'), 'utf8');
    ok(!/Show me the feed|starting on the pill|glass pill/i.test(logText), 'showcase.log holds no post text');
    const ig = fs.readFileSync(path.join(SRC, '.gitignore'), 'utf8').split(/\r?\n/);
    ok(['activity.jsonl', 'activity-state.json', 'notes-index.json'].every(f => ig.includes(f)) && fs.existsSync(path.join(DATA, 'activity.jsonl')) && fs.existsSync(path.join(DATA, 'activity-state.json')), 'activity files live in the data folder and are in .gitignore');
  } finally { await stop(); }
}

unit().then(mindAndAgents).then(integration).catch(e => { fail++; console.log('FAIL (crashed)', e.stack || e); }).finally(async () => {
  try { hub.closeAllConnections?.(); hub.close(); } catch {}
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
});
