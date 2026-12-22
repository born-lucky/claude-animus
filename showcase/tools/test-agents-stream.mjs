// Test for Animus Agents' transcript tail + stream:  node showcase/tools/test-agents-stream.mjs
// Builds synthetic Claude Code transcripts in a temp folder (no real data) and checks: secret masking, the verb
// table, records -> steps, reading from the end (order, linking, a half-written last line left alone), a 50 MB file
// gives its backlog of 200 in under 300 ms, a 6 MB line is skipped unparsed (backlog, follower, whole read), finding
// session and helper transcripts, the helpers agents.mjs calls (doing, steps, firstPrompt, report), SSE backlog +
// live steps under 1 s with secrets masked, a truncated file, no handles left after the client goes, and the route
// through showcase.mjs. Exit code 0 = all passed. Leaves nothing behind.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAgentsStream, mask, verb, stepsFromRecord, readTail, readAll, parseId, MAX_LINE } from '../agents-stream.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'showcase.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-astream-'));
const CFG = path.join(TMP, 'claude'), ROOT = path.join(CFG, 'projects'), PROJ = path.join(ROOT, '-tmp-demo-project');
fs.mkdirSync(PROJ, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- fixture builders (synthetic) ----------
let clock = Date.parse('2026-12-01T10:00:00Z');
const ts = () => new Date(clock += 1000).toISOString();
let n = 0;
const A = (content, extra = {}) => JSON.stringify({ parentUuid: null, isSidechain: false, type: 'assistant', uuid: 'a' + (++n), timestamp: ts(), message: { role: 'assistant', model: 'claude-opus-5-5', content }, ...extra });
const U = (content, extra = {}) => JSON.stringify({ parentUuid: null, isSidechain: false, type: 'user', uuid: 'u' + (++n), timestamp: ts(), message: { role: 'user', content }, ...extra });
const say = t => A([{ type: 'text', text: t }]);
const use = (id, name, input) => A([{ type: 'tool_use', id, name, input }]);
const res = (id, text, isErr = false) => U([{ type: 'tool_result', tool_use_id: id, content: text, is_error: isErr }]);
const blob = size => JSON.stringify({ type: 'progress', data: 'x'.repeat(size) });
const L = a => a.join('\n') + '\n';

// ---------- unit: mask ----------
console.log('mask');
const fakeSk = 'sk-ant-' + 'A1b2C3d4E5f6G7h8I9j0';
const fakeGh = 'ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789';
const m1 = mask(`key ${fakeSk} and ${fakeGh} and Authorization: Bearer abc.def-ghi_123456 done`);
ok(!m1.includes('A1b2C3') && !m1.includes('abcdefghij') && !m1.includes('abc.def'), 'sk-, ghp_ and Bearer values hidden', m1);
ok(m1.includes('sk-…') && m1.includes('ghp_…') && m1.includes('Bearer …'), 'masked values keep their kind', m1);
eq(mask('plain words about a task'), 'plain words about a task', 'plain text unchanged');
ok(!mask('API_KEY=hunter2secret').includes('hunter2'), 'api_key=... hidden');

// ---------- unit: verbs ----------
console.log('verbs');
eq(verb('Read', { file_path: '/x/ui/parts/feed.js' }), 'Reading feed.js', 'Read');
eq(verb('Edit', { file_path: 'C:\\w\\agents.mjs' }), 'Editing agents.mjs', 'Edit (windows path)');
eq(verb('Write', { file_path: '/a/b.md' }), 'Writing b.md', 'Write');
eq(verb('Bash', { command: 'npm test', description: 'Run the unit tests' }), 'Run the unit tests', 'Bash uses its description');
eq(verb('Bash', { command: 'ls -la' }), 'Running ls -la', 'Bash without description');
eq(verb('Agent', { description: 'Find the bug', subagent_type: 'general' }), 'Started helper Find the bug', 'Agent');
eq(verb('mcp__github__create_issue', {}), 'Using create issue', 'MCP tool');
eq(verb('Frobnicate', {}), 'Using Frobnicate', 'unknown tool');
eq(verb('Bash', { command: `curl -H "Authorization: Bearer ${'z'.repeat(30)}" x` }), 'Running curl -H "Authorization: Bearer …" x', 'command secrets masked');

// ---------- unit: records -> steps ----------
console.log('steps from records');
{
  const st = stepsFromRecord(JSON.parse(A([{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: 'Looking now.' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/p/feed.js' } }])));
  eq(st.map(s => s.kind), ['say', 'tool'], 'thinking hidden; text then tool');
  eq([st[1].text, st[1].tool, st[1].id, st[1].file, st[1].ok], ['Reading feed.js', 'Read', 't1', '/p/feed.js', null], 'tool step fields');
  const r = stepsFromRecord(JSON.parse(res('t1', 'boom', true)));
  eq([r[0].kind, r[0].ok, r[0].id, !!r[0].denied], ['result', false, 't1', false], 'error result');
  const d = stepsFromRecord(JSON.parse(res('t2', "The user doesn't want to proceed with this tool use. The tool use was rejected", true)));
  eq([d[0].ok, d[0].denied], [false, true], 'denied result flagged');
  eq(stepsFromRecord(JSON.parse(U('hello there'))).map(s => [s.kind, s.text]), [['user', 'hello there']], 'user string content');
  eq(stepsFromRecord(JSON.parse(U('meta', { isMeta: true }))), [], 'meta line skipped');
  eq(stepsFromRecord(JSON.parse(U('<command-name>/clear</command-name>'))), [], 'slash-command wrapper skipped');
  eq(stepsFromRecord(JSON.parse(say('side', ))).length, 1, 'say');
  eq(stepsFromRecord({ ...JSON.parse(say('x')), isSidechain: true }), [], 'sidechain skipped in a session file');
  eq(stepsFromRecord({ ...JSON.parse(say('x')), isSidechain: true }, { sidechain: true }).length, 1, 'sidechain kept in a helper file');
  eq(stepsFromRecord({ type: 'summary', summary: 'x' }), [], 'other types give nothing');
  const h = stepsFromRecord(JSON.parse(use('t9', 'Task', { description: 'Scan logs', prompt: 'p' })));
  eq([h[0].kind, h[0].text], ['helper', 'Started helper Scan logs'], 'helper step');
  const b = stepsFromRecord(JSON.parse(use('t8', 'Bash', { command: 'node tools/test-x.mjs --token=' + fakeSk })));
  ok(b[0].cmd.startsWith('node tools/test-x.mjs') && !b[0].cmd.includes('A1b2'), 'bash cmd kept, masked', b[0].cmd);
  eq([parseId('s:abc-1'), parseId('u:abc:def'), parseId('../x'), parseId('s:a/b')], [{ session: 'abc-1' }, { session: 'abc', agent: 'def' }, null, null], 'ids parsed, paths refused');
}

// ---------- small session file ----------
console.log('read from the end');
const SID = '11111111-2222-3333-4444-555555555555';
const small = path.join(PROJ, SID + '.jsonl');
const smallLines = [
  JSON.stringify({ type: 'summary', summary: 'old' }),
  U('Please fix the feed scroll bug'),
  say('On it.'),
  use('toolu_1', 'Read', { file_path: '/w/ui/parts/feed.js' }),
  res('toolu_1', 'file text'),
  use('toolu_2', 'Edit', { file_path: '/w/ui/parts/feed.js', old_string: 'a', new_string: 'b' }),
  res('toolu_2', 'ok'),
  use('toolu_3', 'Bash', { command: 'node tools/test-feed.mjs', description: 'Run the feed tests' }),
  res('toolu_3', 'Error: 1 failed', true),
  say(`Fixed. Your key ${fakeSk} was in the log.`),
];
fs.writeFileSync(small, L(smallLines) + '{"type":"assistant","message":{"content":[{"type":"text","text":"half');   // half-written
{
  const t = await readTail(small, { maxSteps: 200 });
  eq(t.steps.map(s => s.kind), ['user', 'say', 'tool', 'result', 'tool', 'result', 'tool', 'result', 'say'], 'steps oldest first, partial line left out');
  eq(t.end, Buffer.byteLength(L(smallLines)), 'end = just after the last whole line');
  eq(t.steps[3].tool, 'Read', 'result learns its tool name');
  eq([t.steps[2].ok, t.steps[6].ok], [true, false], 'tool rows get ok from their result');
  ok(!t.steps[8].text.includes('A1b2'), 'secret in say masked');
  const t3 = await readTail(small, { maxSteps: 3 });
  eq(t3.steps.map(s => s.kind), ['tool', 'result', 'say'], 'last n only');
  const big = path.join(TMP, 'nonl.jsonl'); fs.writeFileSync(big, say('only line no newline'));
  const tn = await readTail(big); eq([tn.steps.length, tn.end], [0, 0], 'file with no newline: nothing yet, end 0');
}

// ---------- the module helpers ----------
console.log('helpers for agents.mjs');
const AID = 'a1b2c3';
fs.mkdirSync(path.join(PROJ, SID, 'subagents'), { recursive: true });
const helperFile = path.join(PROJ, SID, 'subagents', 'agent-' + AID + '.jsonl');
fs.writeFileSync(helperFile, L([U('Scan the logs', { isSidechain: true }), use('h1', 'Grep', { pattern: 'ERROR' }).replace('"isSidechain":false', '"isSidechain":true')]));
const S = createAgentsStream({ projectsDir: ROOT, pollMs: 200 });
eq(await S.find('s:' + SID), small, 'find s:<session>');
eq(await S.find(SID), small, 'find bare session id');
eq(await S.find(`u:${SID}:${AID}`), helperFile, 'find u:<session>:<agent> (helper)');
eq(await S.find('s:nope'), null, 'unknown id -> null');
eq(await S.doing('s:' + SID), 'Fixed. Your key sk-… was in the log.', 'doing: newest is a sentence');
eq(await S.doing(helperFile), 'Searching for ERROR', 'doing on a helper file path');
eq((await S.steps(small, 2)).map(s => s.kind), ['result', 'say'], 'steps(file, 2)');
eq(await S.firstPrompt('s:' + SID), 'Please fix the feed scroll bug', 'firstPrompt');
const card = await S.report('s:' + SID);
eq([card.checked, card.checkedOk, card.errors, card.filesEdited, card.ended], [true, false, 1, 1, 'replied'], 'report through agents-quality');
const env1 = createAgentsStream({ env: { CLAUDE_CONFIG_DIR: CFG } });
eq(await env1.find('s:' + SID), small, 'root from CLAUDE_CONFIG_DIR');

// ---------- 50 MB file ----------
console.log('50 MB transcript');
const BIGSID = '99999999-0000-0000-0000-000000000000';
const bigFile = path.join(PROJ, BIGSID + '.jsonl');
{
  const fd = fs.openSync(bigFile, 'w');
  const unitBlob = blob(120 * 1024);
  let size = 0, k = 0;
  const w = s => { fs.writeSync(fd, s + '\n'); size += Buffer.byteLength(s) + 1; };
  w(U('Start the big job'));
  while (size < 50 * 1024 * 1024 - 7 * 1024 * 1024) {
    k++; w(use('b' + k, 'Read', { file_path: `/w/f${k}.js` })); w(res('b' + k, 'contents ' + k)); w(unitBlob);
  }
  // a 6 MB user/assistant line (would give a step if parsed) in the last 200 steps
  w(say('BIGLINE ' + 'y'.repeat(6 * 1024 * 1024)));
  for (let j = 0; j < 20; j++) { k++; w(use('b' + k, 'Read', { file_path: `/w/f${k}.js` })); w(res('b' + k, 'contents ' + k)); w(unitBlob); }
  fs.closeSync(fd);
  ok(fs.statSync(bigFile).size >= 50 * 1024 * 1024 - 1024 * 1024, 'fixture is ~50 MB', String(fs.statSync(bigFile).size));
}
{
  const times = [];
  let t;
  for (let r = 0; r < 3; r++) { const c = { skippedBig: 0, bad: 0 }; const t0 = performance.now(); t = await readTail(bigFile, { maxSteps: 200, counters: c }); times.push(performance.now() - t0); if (r === 0) eq(c.skippedBig, 1, 'the 6 MB line was skipped (counted once)'); }
  console.log('       backlog times ms:', times.map(x => x.toFixed(1)).join(', '));
  ok(times[0] < 300, 'backlog of 200 under 300 ms (cold-ish first run)', times[0].toFixed(1) + ' ms');
  ok(Math.min(...times) < 300, 'backlog under 300 ms (best of 3)');
  eq(t.steps.length, 200, '200 steps');
  ok(!t.steps.some(s => String(s.text).includes('BIGLINE')), 'nothing from the 6 MB line');
  eq(t.end, fs.statSync(bigFile).size, 'end at the file end');
  const c2 = { skippedBig: 0, bad: 0 }; const t0 = performance.now(); const all = await readAll(bigFile, { counters: c2 });
  console.log('       whole-file read ms:', (performance.now() - t0).toFixed(1), 'steps', all.length);
  ok(!all.some(s => String(s.text).includes('BIGLINE')) && c2.skippedBig === 1, 'whole read skips the 6 MB line too');
}
// trailing partial over 5 MB: still finds the end before it
{
  const f = path.join(TMP, 'bigtail.jsonl');
  fs.writeFileSync(f, L([say('before')]) + 'z'.repeat(MAX_LINE + 100));
  const t = await readTail(f);
  eq([t.steps.map(s => s.text), t.end], [['before'], Buffer.byteLength(L([say('before')]))], 'huge unfinished tail: end before it');
}

// ---------- SSE (direct server) ----------
console.log('SSE');
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
const srv = http.createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); if (!(await S.handle(req, res, u, null, json))) json(res, 404, {}); });
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const PORT = srv.address().port;
const get = p => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: PORT, path: p }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => resolve({ status: r.statusCode, body: b })); }).on('error', reject));
function sse(port, p) {
  const msgs = []; let buf = ''; let waiters = [];
  const req = http.get({ host: '127.0.0.1', port, path: p });
  const ready = new Promise((resolve, reject) => {
    req.on('response', r => {
      resolve(r);
      r.on('data', d => {
        buf += d;
        let i; while ((i = buf.indexOf('\n\n')) !== -1) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const line = blk.split('\n').find(l => l.startsWith('data: ')); if (line) { msgs.push(JSON.parse(line.slice(6))); waiters = waiters.filter(w => !w()); } }
      });
    });
    req.on('error', reject);
  });
  const until = (pred, ms = 3000) => new Promise(resolve => {
    const t0 = Date.now(); let done = false;
    const check = () => { if (done) return true; const m = msgs.find(pred); if (m) { done = true; resolve({ m, ms: Date.now() - t0 }); return true; } return false; };
    if (check()) return; const tm = setTimeout(() => { if (!done) { done = true; resolve(null); } }, ms); waiters.push(() => { const r = check(); if (r) clearTimeout(tm); return r; });
  });
  return { msgs, ready, until, close: () => req.destroy() };
}
const handlesBefore = process.getActiveResourcesInfo().filter(x => x !== 'TTYWrap').length;
console.log('       handles before SSE:', JSON.stringify(process.getActiveResourcesInfo()));
{
  eq((await get('/api/agents/stream?id=s:nope')).status, 404, 'unknown id -> 404');
  eq((await get('/api/agents/stream?id=../../etc')).status, 400, 'bad id -> 400');
  const c = sse(PORT, '/api/agents/stream?id=s:' + SID);
  const r = await c.ready;
  eq([r.statusCode, r.headers['content-type']], [200, 'text/event-stream'], 'SSE opens');
  const bl = await c.until(m => m.backlog);
  eq(bl && bl.m.backlog.length, 9, 'backlog message with the steps');
  ok(bl && bl.m.id === 's:' + SID, 'backlog carries the id');
  // the half-written line gets finished: arrives once
  const c2 = sse(PORT, '/api/agents/stream?id=' + SID);   // second client on the same file shares the follower
  await c2.until(m => m.backlog);
  { const st = S.stats(); eq([st.followers, st.clients, st.watchers, st.timers], [1, 2, 1, 3], 'two clients, one follower (1 watcher, 1 poll + 2 pings)'); }
  fs.appendFileSync(small, '"}]}}\n');                        // completes the half-written line
  const finished = await c.until(m => m.step && m.step.text === 'half', 2000);
  ok(!!finished, 'finished half-written line arrives');
  // new line within 1 s, masked
  const t0 = Date.now();
  fs.appendFileSync(small, say(`Done. token ${fakeGh} Bearer qwertyuiop123`) + '\n');
  const got = await c.until(m => m.step && m.step.text.startsWith('Done.'), 2000);
  ok(got && Date.now() - t0 < 1000, 'appended line on SSE under 1 s', got ? (Date.now() - t0) + ' ms' : 'never');
  ok(got && !got.m.step.text.includes('abcdefghij') && !got.m.step.text.includes('qwerty'), 'secrets masked on the wire', got && got.m.step.text);
  const got2 = await c2.until(m => m.step && m.step.text.startsWith('Done.'), 2000);
  ok(!!got2, 'second client gets it too');
  eq(c.msgs.filter(m => m.step && m.step.text.startsWith('Done.')).length, 1, 'no duplicates');
  // tool + result pair: result carries the tool name
  fs.appendFileSync(small, L([use('toolu_9', 'Write', { file_path: '/w/new.md' }), res('toolu_9', 'written')]));
  const rr = await c.until(m => m.step && m.step.kind === 'result' && m.step.id === 'toolu_9', 2000);
  eq(rr && rr.m.step.tool, 'Write', 'live result knows its tool');
  // a 6 MB line appended live is skipped, the next one arrives
  const before = S.stats().skippedBig;
  fs.appendFileSync(small, say('LIVEBIG ' + 'q'.repeat(6 * 1024 * 1024)) + '\n' + say('after the big one') + '\n');
  const ab = await c.until(m => m.step && m.step.text === 'after the big one', 3000);
  ok(!!ab, 'line after a live 6 MB line arrives');
  ok(!c.msgs.some(m => m.step && m.step.text.startsWith('LIVEBIG')) && S.stats().skippedBig > before, 'live 6 MB line skipped');
  // truncate: no crash, later appends still flow
  fs.writeFileSync(small, '');
  await sleep(500);
  fs.appendFileSync(small, say('fresh start') + '\n');
  ok(!!(await c.until(m => m.step && m.step.text === 'fresh start', 2000)), 'after truncation new lines still arrive');
  // helper stream
  const ch = sse(PORT, `/api/agents/stream?id=u:${SID}:${AID}`);
  const hb = await ch.until(m => m.backlog);
  eq(hb && hb.m.backlog.map(s => s.kind), ['user', 'tool'], 'helper transcript streams (sidechain kept)');
  ch.close(); c.close(); c2.close();
  await sleep(300);
  const st = S.stats(); eq([st.followers, st.clients, st.watchers, st.timers], [0, 0, 0, 0], 'no followers, clients, watchers or timers after disconnect');
}
await new Promise(r => srv.close(r));
S.stop(); env1.stop();
await sleep(100);
const left = process.getActiveResourcesInfo().filter(x => x !== 'TTYWrap');
ok(left.length <= handlesBefore && !left.some(x => /FSEvent|FileHandle|TCP|StatWatcher/.test(x)), 'no handles left open (watchers, files, sockets)', JSON.stringify(left) + ' before ' + handlesBefore);

// ---------- through showcase.mjs ----------
console.log('through showcase.mjs');
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
{
  const port = await freePort(), DATA = path.join(TMP, 'data'); fs.mkdirSync(DATA);
  fs.writeFileSync(small, L([U('route test'), say('hi from fixture')]));
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, SHOWCASE_PORT: String(port), SHOWCASE_DATA: DATA, CLAUDE_CONFIG_DIR: CFG,
    SHOWCASE_SKIP_PARTS: 'agents,mind,quiet', SHOWCASE_NO_LAUNCH: '1', ANIMA_HUB_URL: 'http://127.0.0.1:1' }, stdio: 'ignore' });
  try {
    let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(100); up = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/ping' }, x => { x.resume(); r(x.statusCode === 200); }).on('error', () => r(false))); }
    ok(up, 'server up');
    const c = sse(port, '/api/agents/stream?id=s:' + SID);
    const bl = await c.until(m => m.backlog, 3000);
    eq(bl && bl.m.backlog.map(s => s.text), ['route test', 'hi from fixture'], 'route serves the backlog');
    const t0 = Date.now(); fs.appendFileSync(small, say('live via showcase') + '\n');
    const got = await c.until(m => m.step && m.step.text === 'live via showcase', 2000);
    ok(got && Date.now() - t0 < 1000, 'live step through showcase.mjs under 1 s', got ? (Date.now() - t0) + ' ms' : 'never');
    c.close();
    const cross = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/agents/stream?id=s:' + SID, headers: { origin: 'http://evil.example' } }, x => { x.resume(); r(x.statusCode); }));
    eq(cross, 403, 'foreign origin refused');
  } finally { child.kill(); await new Promise(r => child.once('exit', r)); }
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
