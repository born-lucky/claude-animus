// Test for Animus Usage:  node showcase/tools/test-usage.mjs  [--real]
// Builds fixture Claude Code transcripts in a temp folder and checks: dedupe of streamed lines, cross-file dedupe of a
// resumed session, malformed line skipped, incremental append (totals move by exactly that line, only new bytes read),
// half-written last line, truncated file, prices, titles, projects, range, the session view, the cache file, SSE, the
// HTTP routes through showcase.mjs, and that a cached call answers in < 50 ms.
// --bench times a ~200 MB synthetic corpus. --real also scans ${CLAUDE_CONFIG_DIR || ~/.claude}/projects once (read only, cache in a temp folder) and prints timings.
// Exit code 0 = all passed. Leaves nothing behind.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createUsage, decodeProjectDir, dayOf } from '../usage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'showcase.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-usage-'));
const CFG = path.join(TMP, 'claude'), ROOT = path.join(CFG, 'projects'), DATA = path.join(TMP, 'data');
fs.mkdirSync(ROOT, { recursive: true }); fs.mkdirSync(DATA, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const near = (a, b, name) => ok(Math.abs(a - b) < 1e-9, name, `got ${a} want ${b}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- fixture ----------
const NOW = Date.now();
const at = minsAgo => new Date(NOW - minsAgo * 60000).toISOString();
const asst = ({ id, req, model, inp = 0, out = 0, cw = 0, cw1h = 0, cr = 0, sid, ts, cwd }) => JSON.stringify({
  parentUuid: null, isSidechain: false, userType: 'external', ...(cwd ? { cwd } : {}), sessionId: sid, version: '2.1.0', gitBranch: 'main',
  message: { id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text: 'SECRET-REPLY-TEXT' }],
    usage: { input_tokens: inp, cache_creation_input_tokens: cw, cache_read_input_tokens: cr, output_tokens: out,
      cache_creation: { ephemeral_5m_input_tokens: cw - cw1h, ephemeral_1h_input_tokens: cw1h }, service_tier: 'standard' } },
  requestId: req, type: 'assistant', uuid: id + '-u', timestamp: ts });
const user = ({ sid, text, ts, cwd, meta }) => JSON.stringify({ parentUuid: null, isSidechain: false, userType: 'external', ...(cwd ? { cwd } : {}), sessionId: sid,
  type: 'user', message: { role: 'user', content: text }, ...(meta ? { isMeta: true } : {}), uuid: 'u-' + Math.random(), timestamp: ts });
const L = lines => lines.join('\n') + '\n';

const PA = path.join(ROOT, '-home-me-alpha'), PB = path.join(ROOT, 'C--Users-me-beta');
fs.mkdirSync(path.join(PA, 's1', 'subagents'), { recursive: true }); fs.mkdirSync(PB, { recursive: true });
const CWD_A = '/home/me/alpha';
const m1 = (out, extra = {}) => asst({ id: 'msg_1', req: 'req_1', model: 'claude-opus-5-5', inp: 100, out, cw: 1000, cw1h: 600, cr: 5000, sid: 's1', ts: at(50), cwd: CWD_A, ...extra });
const m2 = asst({ id: 'msg_2', req: 'req_2', model: 'claude-sonnet-5-5', inp: 10, out: 30, sid: 's1', ts: at(40), cwd: CWD_A });
fs.writeFileSync(path.join(PA, 's1.jsonl'), L([
  user({ sid: 's1', text: '<command-name>/clear</command-name>', ts: at(61), cwd: CWD_A }),
  user({ sid: 's1', text: 'caveat meta line', ts: at(61), cwd: CWD_A, meta: true }),
  user({ sid: 's1', text: 'Build   the glass pill\nfor the dock', ts: at(60), cwd: CWD_A }),
  m1(5), m1(10), m1(20),                                                   // streamed: same id + requestId, last wins
  '{"type":"assistant", this is not json',                                  // malformed
  m2,
  asst({ id: 'msg_x', req: 'req_x', model: '<synthetic>', sid: 's1', ts: at(39), cwd: CWD_A }),   // zero usage stub: ignored
  JSON.stringify({ type: 'summary', summary: 'Glass pill work', leafUuid: 'x' }),
]));
fs.writeFileSync(path.join(PA, 's1', 'subagents', 'agent-a1.jsonl'), L([
  user({ sid: 's1', text: 'subagent prompt must not become the title', ts: at(45), cwd: CWD_A }),
  asst({ id: 'msg_4', req: 'req_4', model: 'claude-haiku-5-5', inp: 1000, out: 2000, sid: 's1', ts: at(45), cwd: CWD_A }),
]));
// resumed session: copies msg_2 (same key) and adds msg_5
fs.writeFileSync(path.join(PA, 's3.jsonl'), L([
  user({ sid: 's3', text: 'continue please', ts: at(30), cwd: CWD_A }), m2,
  asst({ id: 'msg_5', req: 'req_5', model: 'claude-opus-5-5', inp: 7, out: 9, sid: 's3', ts: at(20), cwd: CWD_A }),
]));
// project without cwd lines (folder name decodes it); one old turn 60 days ago
const S2 = path.join(PB, 's2.jsonl');
const m3 = asst({ id: 'msg_3', req: 'req_3', model: 'claude-haiku-5-5', inp: 50, out: 60, sid: 's2', ts: at(10) });
const mOld = asst({ id: 'msg_old', req: 'req_old', model: 'claude-fable-5-2', inp: 1, out: 1, sid: 's2', ts: new Date(NOW - 60 * 86400000).toISOString() });
fs.writeFileSync(S2, L([user({ sid: 's2', text: 'Why is my usage so high?', ts: at(11) }), m3, mOld]));

// expected (days=30)
const P = { opus: { in: 4, out: 20, cr: 0.2, w5: 5, w1: 8 }, sonnet: { in: 2, out: 10, cr: 0.1 }, haiku: { in: 0.1, out: 0.5 } };
const c1 = (100 * 4 + 20 * 20 + 400 * 5 + 600 * 8 + 5000 * 0.2) / 1e6;
const c2 = (10 * 2 + 30 * 10) / 1e6, c4 = (1000 * 0.1 + 2000 * 0.5) / 1e6, c5 = (7 * 4 + 9 * 20) / 1e6, c3 = (50 * 0.1 + 60 * 0.5) / 1e6;
const T30 = { in: 100 + 10 + 1000 + 7 + 50, out: 20 + 30 + 2000 + 9 + 60, cacheW: 1000, cacheR: 5000, cost: c1 + c2 + c4 + c5 + c3, msgs: 5, sessions: 3 };

const sent = [];
const usage = createUsage({ dataDir: DATA, projectsDir: ROOT, broadcast: m => sent.push(m), timer: false });

console.log('scan + dedupe');
await usage.ready;
let t0 = Date.now(); await usage.rescan(); const coldMs = Date.now() - t0;
let s = usage.summary(30);
eq({ ...s.totals, cost: undefined }, { ...T30, cost: undefined }, 'totals (streamed lines deduped, resumed copy counted once, synthetic ignored)');
near(s.totals.cost, Math.round(T30.cost * 1e6) / 1e6, 'cost estimate from the price table (5m + 1h cache writes priced apart)');
ok(usage.stats().skipped >= 1, 'malformed line skipped', JSON.stringify(usage.stats()));
const opus = s.byModel.find(m => m.model === 'claude-opus-5-5');
eq([opus.in, opus.out, opus.cacheW, opus.cacheR, opus.msgs], [107, 29, 1000, 5000, 2], 'byModel opus');
ok(s.byModel[0].cost >= s.byModel[s.byModel.length - 1].cost, 'byModel sorted by cost');
eq(s.byDay.length, 30, '30 days in byDay'); eq(s.range.to, dayOf(NOW), 'range ends today');
eq(s.byDay.reduce((a, d) => a + d.in, 0), T30.in, 'byDay sums to totals');
const top1 = s.top.find(t => t.session === 's1');
eq(top1.title, 'Glass pill work', 'summary line is the title');
eq(top1.project, 'alpha', 'project label from cwd');
eq(top1.model, 'claude-opus-5-5', 'session model = most expensive');
eq([top1.in, top1.out], [1110, 2050], 'session s1 includes its subagent');
const top2 = s.top.find(t => t.session === 's2');
eq(top2.title, 'Why is my usage so high?', 'first user text is the title');
eq(top2.project, 'beta', 'project from the decoded folder name');
eq(s.top.find(t => t.session === 's3').title, 'continue please', 'resumed session title');
eq(decodeProjectDir('C--Users-me-beta'), 'C:\\Users\\me\\beta', 'windows folder decode');
eq(decodeProjectDir('-home-me-alpha'), '/home/me/alpha', 'posix folder decode');
const pB = s.byProject.find(p => p.project === 'beta'); eq([pB.path, pB.sessions], ['C:\\Users\\me\\beta', 1], 'byProject beta');
eq(s.byProject.find(p => p.project === 'alpha').sessions, 2, 'byProject alpha sessions');
eq(usage.summary(90).totals.msgs, 6, 'days=90 includes the old turn');
ok(!JSON.stringify(s).includes('SECRET') && !JSON.stringify(s).includes('subagent prompt'), 'no transcript text in the summary');
ok(sent.some(m => m.type === 'usage'), 'SSE usage after the first scan');

console.log('session view');
const sv = usage.session('s1');
eq([sv.ok, sv.title, sv.project, sv.turns.length], [true, 'Glass pill work', 'alpha', 3], 'session s1 turns');
ok(sv.turns.every((t, i, a) => !i || a[i - 1].at <= t.at), 'turns in time order');
eq(Object.keys(sv.turns[0]).sort(), ['at', 'cacheR', 'cacheW', 'cost', 'in', 'model', 'out'], 'turn fields');
ok(!JSON.stringify(sv).includes('SECRET'), 'no reply text in the session view');
eq(usage.session('nope').ok, false, 'unknown session');

console.log('no-op rescan');
sent.length = 0; const bytes0 = usage.stats().bytes;
await usage.rescan();
eq(usage.stats().read, 0, 'nothing re-read'); eq(usage.stats().bytes, bytes0, 'no bytes read'); eq(sent.length, 0, 'no SSE when nothing changed');

console.log('incremental append');
const before = usage.summary(30).totals;
const m6 = asst({ id: 'msg_6', req: 'req_6', model: 'claude-sonnet-5-5', inp: 11, out: 13, cw: 17, cr: 19, sid: 's2', ts: at(1) });
fs.appendFileSync(S2, m6 + '\n');
await usage.rescan();
const after = usage.summary(30).totals;
eq([after.in - before.in, after.out - before.out, after.cacheW - before.cacheW, after.cacheR - before.cacheR, after.msgs - before.msgs],
  [11, 13, 17, 19, 1], 'totals move by exactly the appended line');
ok(Math.abs((after.cost - before.cost) - (11 * 2 + 13 * 10 + 17 * 2.5 + 19 * 0.1) / 1e6) <= 1.01e-6, 'cost moves by exactly that line (to the rounded micro-dollar)');
eq(usage.stats().bytes - bytes0, Buffer.byteLength(m6) + 1, 'only the appended bytes were read');
ok(sent.some(m => m.type === 'usage'), 'SSE usage after a change');

console.log('half-written last line');
const m7 = asst({ id: 'msg_7', req: 'req_7', model: 'claude-opus-5-5', inp: 3, out: 4, sid: 's2', ts: at(0.5) });
fs.appendFileSync(S2, m7.slice(0, 40));
await usage.rescan();
eq(usage.summary(30).totals.msgs, after.msgs, 'partial line not counted yet');
fs.appendFileSync(S2, m7.slice(40) + '\n');
await usage.rescan();
eq(usage.summary(30).totals.msgs, after.msgs + 1, 'completed line counted once');
eq(usage.summary(30).totals.in, after.in + 3, 'completed line tokens');

console.log('streamed line arriving in a later append (last wins)');
fs.appendFileSync(S2, asst({ id: 'msg_7', req: 'req_7', model: 'claude-opus-5-5', inp: 3, out: 40, sid: 's2', ts: at(0.5) }) + '\n');
await usage.rescan();
eq(usage.summary(30).totals.out, after.out + 40, 'later repeat replaces the earlier usage');

console.log('truncated file');
fs.writeFileSync(S2, L([m3]));
await sleep(20); await usage.rescan();
const tr = usage.summary(90).totals;
eq([tr.msgs, tr.in], [5, T30.in], 'shrunk file read again from the start');

console.log('cache file');
await usage.save();
ok(fs.existsSync(path.join(DATA, 'usage-cache.json')), 'usage-cache.json written');
ok(!fs.readFileSync(path.join(DATA, 'usage-cache.json'), 'utf8').includes('SECRET'), 'cache holds no transcript text');
const u2 = createUsage({ dataDir: DATA, projectsDir: ROOT, timer: false });
await u2.ready; await u2.rescan();
eq(u2.stats().read, 0, 'restart: nothing re-read'); eq(u2.summary(90).totals, usage.summary(90).totals, 'restart: same totals');

console.log('prices file');
const pf = path.join(DATA, 'usage-prices.json');
ok(fs.existsSync(pf), 'usage-prices.json written for editing');
const pj = JSON.parse(fs.readFileSync(pf, 'utf8')); pj.prices.unshift({ match: 'haiku-5-5', in: 1, out: 1, cacheR: 0 });
fs.writeFileSync(pf, JSON.stringify(pj)); const fut = new Date(Date.now() + 5000); fs.utimesSync(pf, fut, fut);
const hk = u2.summary(30).byModel.find(m => m.model === 'claude-haiku-5-5');
near(hk.cost, (1050 + 2060) / 1e6, 'edited price applies');

console.log('timing');
for (let i = 0; i < 3; i++) usage.summary(30);
t0 = process.hrtime.bigint(); usage.summary(30); const memoMs = Number(process.hrtime.bigint() - t0) / 1e6;
ok(memoMs < 50, `cached summary < 50 ms (${memoMs.toFixed(3)} ms)`);
console.log(`  fixture cold scan ${coldMs} ms`);

// ---------- through the server ----------
console.log('http via showcase.mjs');
const port = await new Promise(r => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const SD = path.join(TMP, 'sdata'); fs.mkdirSync(SD);
const srv = spawn(process.execPath, [SERVER], { env: { ...process.env, SHOWCASE_PORT: String(port), SHOWCASE_DATA: SD, CLAUDE_CONFIG_DIR: CFG, SHOWCASE_GAME_URL: 'http://127.0.0.1:9/none' }, stdio: 'ignore', windowsHide: true });
const base = `http://127.0.0.1:${port}`;
const get = async (p, opt) => { const r = await fetch(base + p, opt); return { status: r.status, body: await r.json().catch(() => null) }; };
try {
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/ping'); break; } catch { await sleep(100); } }
  // SSE: listen for ui-open and usage messages
  const sse = []; const ac = new AbortController();
  fetch(base + '/api/events', { signal: ac.signal }).then(async r => { const rd = r.body.getReader(); const td = new TextDecoder(); let b = '';
    for (;;) { const { value, done } = await rd.read(); if (done) break; b += td.decode(value); let i; while ((i = b.indexOf('\n\n')) >= 0) { const ch = b.slice(0, i); b = b.slice(i + 2); const d = /^data: (.*)$/m.exec(ch); if (d) sse.push(JSON.parse(d[1])); } } }).catch(() => {});
  await sleep(200);
  let t = Date.now(); const r1 = await get('/api/usage/summary?days=30'); const firstMs = Date.now() - t;
  eq([r1.status, r1.body && r1.body.ok], [200, true], 'GET /api/usage/summary');
  eq(r1.body.totals.msgs, 5, 'server sees the fixture');
  for (const k of ['generatedAt', 'range', 'totals', 'byDay', 'byModel', 'byProject', 'top']) ok(k in r1.body, 'summary has ' + k);
  t = Date.now(); const r2 = await get('/api/usage/summary?days=30'); const cachedMs = Date.now() - t;
  ok(cachedMs < 50, `cached GET < 50 ms (${cachedMs} ms; first ${firstMs} ms)`);
  const r3 = await get('/api/usage/session?id=s1'); eq([r3.status, r3.body.turns.length], [200, 3], 'GET /api/usage/session');
  eq((await get('/api/usage/session')).status, 400, 'session without id -> 400');
  eq((await get('/api/usage/session?id=zzz')).status, 404, 'unknown session -> 404');
  eq((await get('/api/usage/prices')).body.ok, true, 'GET /api/usage/prices');
  eq((await get('/api/usage/summary', { headers: { origin: 'https://evil.example' } })).status, 403, 'foreign origin refused');
  fs.appendFileSync(S2, asst({ id: 'msg_9', req: 'req_9', model: 'claude-opus-5-5', inp: 1, out: 1, sid: 's2', ts: at(0.1) }) + '\n');
  const rs = await get('/api/usage/rescan', { method: 'POST' }); eq([rs.body.ok, rs.body.changed], [true, true], 'POST /api/usage/rescan');
  eq((await get('/api/usage/summary?days=30')).body.totals.msgs, 6, 'append seen by the server');
  await get('/api/ui?do=open&section=usage');
  await sleep(300); ac.abort();
  ok(sse.some(m => m.type === 'usage'), 'SSE {type:"usage"} through the server');
  ok(sse.some(m => m.type === 'ui-open' && m.section === 'usage'), '/api/ui?do=open&section=usage opens the usage section');
  eq((await get('/api/nope')).status, 404, 'other paths still 404');
} finally { srv.kill(); await sleep(150); }

// ---------- the real transcripts (read only) ----------
if (process.argv.includes('--real')) {
  console.log('real ~/.claude/projects');
  const RD = path.join(TMP, 'real'); fs.mkdirSync(RD);
  const real = createUsage({ dataDir: RD, timer: false });
  await real.ready;
  let t = Date.now(); await real.rescan(); const cold = Date.now() - t;
  t = Date.now(); await real.rescan(); const warm = Date.now() - t;
  let t1 = process.hrtime.bigint(); const sm = real.summary(30); const first = Number(process.hrtime.bigint() - t1) / 1e6;
  t1 = process.hrtime.bigint(); real.summary(30); const memo = Number(process.hrtime.bigint() - t1) / 1e6;
  const st = real.stats();
  console.log(`  root ${st.root}\n  files ${st.files}, bytes ${st.bytes}, skipped ${st.skipped}`);
  console.log(`  cold scan ${cold} ms, warm rescan ${warm} ms, summary ${first.toFixed(1)} ms, cached summary ${memo.toFixed(3)} ms`);
  console.log(`  30d totals ${JSON.stringify(sm.totals)}`);
  await real.stop();
}

// ---------- --bench: a large synthetic corpus (300 sessions, ~200 MB, big tool-result lines) ----------
if (process.argv.includes('--bench')) {
  console.log('bench');
  const BR = path.join(TMP, 'bench'), BD = path.join(TMP, 'benchdata'); fs.mkdirSync(BD);
  const big = 'x'.repeat(20000); let n = 0;
  for (let p = 0; p < 10; p++) {
    const dir = path.join(BR, '-home-me-proj' + p); fs.mkdirSync(dir, { recursive: true });
    for (let k = 0; k < 30; k++) {
      const sid = `b${p}-${k}`, out = [user({ sid, text: 'bench session ' + sid, ts: at(k * 60), cwd: '/home/me/proj' + p })];
      for (let j = 0; j < 150; j++) {
        out.push(JSON.stringify({ type: 'user', sessionId: sid, message: { role: 'user', content: [{ type: 'tool_result', content: big }] }, timestamp: at(k * 60) }));
        const a = asst({ id: `m${sid}-${j}`, req: `r${sid}-${j}`, model: 'claude-opus-5-5', inp: 3, out: 200, cw: 2000, cr: 40000, sid, ts: at(k * 60 - j * 0.1), cwd: '/home/me/proj' + p });
        out.push(a, a); n++;
      }
      fs.writeFileSync(path.join(dir, sid + '.jsonl'), L(out));
    }
  }
  const b = createUsage({ dataDir: BD, projectsDir: BR, timer: false }); await b.ready;
  let t = Date.now(); await b.rescan(); const cold = Date.now() - t;
  t = Date.now(); await b.rescan(); const warm = Date.now() - t;
  let t1 = process.hrtime.bigint(); const sm = b.summary(30); const first = Number(process.hrtime.bigint() - t1) / 1e6;
  t1 = process.hrtime.bigint(); b.summary(30); const memo = Number(process.hrtime.bigint() - t1) / 1e6;
  await b.save();
  eq(sm.totals.msgs, n, 'bench: every reply counted once');
  const b2 = createUsage({ dataDir: BD, projectsDir: BR, timer: false }); await b2.ready;
  t = Date.now(); await b2.rescan(); const restart = Date.now() - t;
  console.log(`  ${b.stats().files} files, ${(b.stats().bytes / 1e6).toFixed(0)} MB: cold scan ${cold} ms, warm rescan ${warm} ms, restart from cache ${restart} ms, summary ${first.toFixed(1)} ms, cached ${memo.toFixed(3)} ms, cache file ${(fs.statSync(path.join(BD, 'usage-cache.json')).size / 1e6).toFixed(1)} MB`);
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
