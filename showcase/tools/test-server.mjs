// Test for the server's safety rules:  node showcase/tools/test-server.mjs
// Starts showcase.mjs on fixture data in temp folders (nothing real is read) and checks: wrong Host -> 403; a foreign
// Origin or a cross-site fetch on show/item/conf/ui/quiet -> 403 while a plain local POST (the Claude Code hook,
// show.ps1) and start.ps1's GET /api/ui?do=open still work; malformed Range headers never end the process; items.json
// is written atomically with a .bak, a truncated file loads the .bak and is kept aside, an unreadable file is never
// replaced by an empty list, a pending save survives SIGTERM; oversize bodies get 413; 'agents' and 'mind' sections;
// /api/agents* and /api/mind* answer 503 without their parts and route to them when present; the quiet gate
// (POST/GET /api/quiet, opens by others refused while busy, peeks held and caught up); thrown errors in timers and
// unhandled rejections are logged and the server stays up. Exit code 0 = all passed. Leaves nothing behind.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(APP, 'showcase.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-server-'));
const ALL_PARTS = 'quiet,agents,agents-stream,mind,calendar';

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 5000, step = 50) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(step); } };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// a fake avatar stage: GET /game answers "1" while a game is in front
let stageFlag = '0';
const stage = http.createServer((req, res) => { res.end(stageFlag); });
await new Promise(r => stage.listen(0, '127.0.0.1', r));
const GAME_URL = `http://127.0.0.1:${stage.address().port}/game`;

// ---------- one server under test ----------
const children = new Set();
async function start(name, { env = {}, seed } = {}) {
  const data = path.join(TMP, name); fs.mkdirSync(data, { recursive: true });
  if (seed) seed(data);
  const port = 18900 + Math.floor(Math.random() * 900);
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, SHOWCASE_PORT: String(port), SHOWCASE_DATA: data, SHOWCASE_GAME_URL: GAME_URL, SHOWCASE_NO_LAUNCH: '1',
      CLAUDE_CONFIG_DIR: path.join(TMP, 'no-claude'), ANIMA_HUB_URL: 'http://127.0.0.1:9', ...env },
    stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true,
  });
  children.add(child); child.on('exit', () => children.delete(child));
  const base = `http://127.0.0.1:${port}`;
  const s = { child, data, port, base, events: [], ac: new AbortController() };
  if (!await until(async () => { try { return (await fetch(base + '/api/ping')).ok; } catch { return false; } }, 10000, 80)) throw new Error('server did not start: ' + name);
  // SSE listener
  (async () => { try {
    const r = await fetch(base + '/api/events', { signal: s.ac.signal }); const rd = r.body.getReader(), td = new TextDecoder(); let buf = '';
    for (;;) { const { value, done } = await rd.read(); if (done) break; buf += td.decode(value, { stream: true });
      let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^data: (.*)$/m.exec(blk); if (m) try { s.events.push(JSON.parse(m[1])); } catch {} } }
  } catch {} })();
  await sleep(150);
  s.alive = async () => { try { return (await fetch(base + '/api/ping')).ok && s.child.exitCode === null; } catch { return false; } };
  s.get = async (p, headers = {}) => { const r = await fetch(base + p, { headers }); return { status: r.status, j: await r.json().catch(() => null) }; };
  s.post = async (p, b, headers = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof b === 'string' ? b : JSON.stringify(b) }); return { status: r.status, j: await r.json().catch(() => null) }; };
  // raw request: any Host, any Range, a body sent in chunks without a length
  s.raw = (p, { method = 'GET', headers = {}, chunks = null } = {}) => new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method, headers, setHost: !('host' in headers) }, res => {
      const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    req.on('error', e => resolve({ status: 0, error: e.code || e.message }));
    if (chunks) { (async () => { for (const c of chunks) { if (!req.write(c)) await new Promise(r => req.once('drain', r)); } req.end(); })().catch(() => {}); } else req.end();
  });
  s.log = () => { try { return fs.readFileSync(path.join(data, 'showcase.log'), 'utf8'); } catch { return ''; } };
  s.stop = async () => { s.ac.abort(); if (s.child.exitCode !== null) return; const done = new Promise(r => s.child.once('exit', r)); s.child.kill('SIGTERM'); await Promise.race([done, sleep(3000)]); if (s.child.exitCode === null && s.child.signalCode === null) s.child.kill('SIGKILL'); };
  return s;
}

const item = (id, title) => ({ id, at: new Date(Date.now() - 3600e3).toISOString(), from: 'fixture', note: '', link: '', kind: 'post', text: title, title });
const GOOD = [item('fx1', 'Fixture one'), item('fx2', 'Fixture two')];
const FOREIGN = { origin: 'https://evil.example' };

try {
  // ================= A: optional parts absent, items.json truncated with a good .bak =================
  console.log('A. parts absent, truncated items.json');
  const truncated = JSON.stringify(GOOD, null, 1).slice(0, 40);
  const A = await start('a', { env: { SHOWCASE_SKIP_PARTS: ALL_PARTS }, seed: d => {
    fs.writeFileSync(path.join(d, 'items.json'), truncated);
    fs.writeFileSync(path.join(d, 'items.json.bak'), JSON.stringify(GOOD));
    fs.writeFileSync(path.join(d, 'showcase.json'), JSON.stringify({ popUp: true, changes: { roots: [path.join(TMP, 'none')] } }));
  } });
  let r = await A.get('/api/items');
  ok(r.status === 200 && r.j.items.map(i => i.id).join() === 'fx1,fx2', 'a truncated items.json loads items.json.bak', JSON.stringify(r.j && r.j.items.map(i => i.id)));
  const bad = fs.readdirSync(A.data).filter(n => n.startsWith('items.json.bad-'));
  ok(bad.length === 1 && fs.readFileSync(path.join(A.data, bad[0]), 'utf8') === truncated, 'the unreadable file is kept aside unchanged', bad.join());
  ok(r.j.conf.agents && typeof r.j.conf.agents === 'object' && r.j.conf.mind && typeof r.j.conf.mind === 'object', 'conf has agents and mind sections');

  console.log('host and origin');
  r = await A.raw('/api/ping', { headers: { host: `evil.example:${A.port}` } }); ok(r.status === 403, 'wrong Host -> 403 (DNS rebinding)', r.status);
  r = await A.raw('/', { headers: { host: `attacker.test` } }); ok(r.status === 403, 'wrong Host on the page itself -> 403', r.status);
  r = await A.raw(`/media/fx1`, { headers: { host: `127.0.0.2:${A.port}` } }); ok(r.status === 403, 'wrong Host on /media -> 403', r.status);
  r = await A.raw('/api/ping', { headers: { host: `localhost:${A.port}` } }); ok(r.status === 200, 'localhost:<port> Host is fine');
  r = await A.raw('/api/ping', { headers: { host: `127.0.0.1:${A.port}` } }); ok(r.status === 200, '127.0.0.1:<port> Host is fine');
  const before = A.events.length;
  r = await A.post('/api/show', { text: 'from a web page' }, FOREIGN); ok(r.status === 403, 'foreign Origin POST /api/show -> 403');
  r = await A.post('/api/item', { id: 'fx1', remove: true }, FOREIGN); ok(r.status === 403, 'foreign Origin POST /api/item -> 403');
  r = await A.post('/api/conf', { popUp: false }, FOREIGN); ok(r.status === 403, 'foreign Origin POST /api/conf -> 403');
  r = await A.get('/api/ui?do=open', FOREIGN); ok(r.status === 403, 'foreign Origin GET /api/ui -> 403');
  r = await A.get('/api/ui?do=open', { 'sec-fetch-site': 'cross-site' }); ok(r.status === 403, 'cross-site GET /api/ui without Origin (an <img> on a web page) -> 403');
  r = await A.get('/api/items', FOREIGN); ok(r.status === 403, 'foreign Origin cannot read /api/items');
  r = await A.post('/api/quiet', { state: 5 }, FOREIGN); ok(r.status === 403, 'foreign Origin POST /api/quiet -> 403');
  r = await A.get('/api/agents', FOREIGN); ok(r.status === 403, 'foreign Origin /api/agents -> 403');
  r = await A.get('/api/mind/today', FOREIGN); ok(r.status === 403, 'foreign Origin /api/mind -> 403');
  r = await A.post('/api/conf', { popUp: false }, { origin: 'http://127.0.0.1:8770' }); ok(r.status === 403, 'another local port is a foreign Origin too');
  await sleep(200);
  ok(A.events.length === before, 'nothing was broadcast by refused calls');
  r = await A.get('/api/items'); ok(r.j.items.length === 2 && r.j.conf.popUp === true, 'and nothing changed');
  r = await A.post('/api/conf', { peekSeconds: 11 }, { origin: A.base }); ok(r.status === 200 && r.j.peekSeconds === 11, 'our own page (same Origin) may change settings');
  r = await A.get('/api/ui?do=open', { 'sec-fetch-site': 'same-origin', origin: A.base }); ok(r.status === 200, 'our own page may open');
  r = await A.get('/api/ui?do=open', { 'sec-fetch-site': 'none' }); ok(r.status === 200, 'a typed address (Sec-Fetch-Site: none) may open');

  console.log('local tools without Origin');
  // the Claude Code hook: a plain POST, no Origin
  const work = fs.mkdtempSync(path.join(os.homedir(), '.animus-server-hook-'));
  try {
    const img = path.join(work, 'glass-bird.png'); fs.writeFileSync(img, PNG);
    const hook = spawn(process.execPath, [path.join(APP, 'tools', 'claude-hook.mjs')], { env: { ...process.env, SHOWCASE_PORT: String(A.port) }, stdio: ['pipe', 'ignore', 'inherit'] });
    hook.stdin.end(JSON.stringify({ tool_name: 'Write', cwd: work, tool_input: { file_path: img } }));
    await new Promise(res => hook.once('exit', res));
    ok(await until(() => A.events.some(m => m.type === 'new' && m.item.name === 'glass-bird.png'), 3000), 'the Claude Code hook (tools/claude-hook.mjs) still adds an output');
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
  r = await A.post('/api/show', { text: 'show.ps1 style', title: 'plain' }); ok(r.status === 200 && r.j.ok, 'a plain POST /api/show (show.ps1) passes');
  const noteId = r.j.id;
  r = await A.get('/api/ui?do=open&section=notes'); ok(r.status === 200 && r.j.ok, "start.ps1's GET /api/ui?do=open&section= passes");
  ok(await until(() => A.events.some(m => m.type === 'ui-open' && m.section === 'notes' && !m.auto)), '... and opens as the owner (no auto flag)');
  for (const sec of ['agents', 'mind']) { await A.get('/api/ui?do=open&section=' + sec); ok(await until(() => A.events.some(m => m.type === 'ui-open' && m.section === sec)), `section "${sec}" is accepted`); }

  console.log('items.json');
  await sleep(500);
  let onDisk = JSON.parse(fs.readFileSync(path.join(A.data, 'items.json'), 'utf8'));
  ok(onDisk.some(i => i.id === noteId) && onDisk.some(i => i.id === 'fx1'), 'items.json rewritten whole after the .bak load');
  ok(JSON.parse(fs.readFileSync(path.join(A.data, 'items.json.bak'), 'utf8')).length >= 2, 'items.json.bak holds the previous good list, not the truncated file');
  r = await A.post('/api/item', { id: noteId, pinned: true }); await sleep(500);
  const bak = JSON.parse(fs.readFileSync(path.join(A.data, 'items.json.bak'), 'utf8'));
  ok(bak.some(i => i.id === noteId) && !bak.find(i => i.id === noteId).pinned, 'each save keeps the previous items.json as .bak');
  ok(JSON.parse(fs.readFileSync(path.join(A.data, 'items.json'), 'utf8')).find(i => i.id === noteId).pinned === true, 'and items.json has the change');
  ok(!fs.readdirSync(A.data).some(n => n.endsWith('.tmp')), 'no temp files left');

  console.log('Range');
  const img = A.events.find(m => m.type === 'new' && m.item.name === 'glass-bird.png').item;
  const mp = img.src;
  const cases = [['foo', 200, PNG.length], ['bytes=abc', 200, PNG.length], ['bytes=', 200, PNG.length], ['bytes=-', 200, PNG.length], ['bytes=2-4', 206, 3],
    ['bytes=-3', 206, 3], ['bytes=10-', 206, PNG.length - 10], ['bytes=5-2', 416, 0], ['bytes=999999-', 416, 0], ['bytes=-0', 416, 0],
    ['bytes=0-99999999999999999999', 206, PNG.length], ['bytes=1-2,4-5', 200, PNG.length], ['bytes=--1', 200, PNG.length], ['items=0-1', 200, PNG.length]];
  for (const [h, code, len] of cases) {
    r = await A.raw(mp, { headers: { range: h } });
    ok(r.status === code && r.body.length === len, `Range ${JSON.stringify(h)} -> ${code}`, `${r.status} ${r.body && r.body.length} ${r.error || ''}`);
  }
  r = await A.raw(mp, { headers: { range: 'bytes=2-4' } }); ok(r.body.equals(PNG.subarray(2, 5)) && r.headers['content-range'] === `bytes 2-4/${PNG.length}`, 'a good range has the right bytes and Content-Range');
  r = await A.raw('/ui/index.html', { headers: { range: 'foo' } }); ok(r.status === 200, 'Range "foo" on a page -> 200');
  ok(await A.alive(), 'the process is alive after every malformed Range');

  console.log('bodies');
  const big = JSON.stringify({ text: 'x'.repeat(3 * 1024 * 1024) });
  r = await A.raw('/api/show', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(big) }, chunks: [big] });
  ok(r.status === 413, 'oversize body with Content-Length -> 413', r.status + ' ' + (r.error || ''));
  r = await A.raw('/api/show', { method: 'POST', headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' }, chunks: Array.from({ length: 48 }, () => 'x'.repeat(64 * 1024)) });
  ok(r.status === 413, 'oversize chunked body -> 413', r.status + ' ' + (r.error || ''));
  r = await A.raw('/api/notes/save', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(big) }, chunks: [big] });
  ok(r.status === 413, 'the limit holds on module routes too', r.status);
  r = await A.post('/api/show', '{"text": "half'); ok(r.status === 400, 'broken JSON -> 400');
  const uni = 'Ü'.repeat(70000) + '🎄';
  r = await A.post('/api/show', { text: uni.slice(0, 3990) + '🎄' }); ok(r.status === 200, 'a body of many-byte characters split across chunks is read whole');
  ok(await A.alive(), 'alive after oversize and broken bodies');

  console.log('parts absent');
  r = await A.get('/api/agents'); ok(r.status === 503 && r.j.error === 'agents-unavailable', '/api/agents -> 503 without agents.mjs');
  r = await A.get('/api/agents/stream?id=x'); ok(r.status === 503, '/api/agents/stream -> 503');
  r = await A.get('/api/mind/today'); ok(r.status === 503 && r.j.error === 'mind-unavailable', '/api/mind/today -> 503 without mind.mjs');
  r = await A.get('/api/calendar'); ok(r.status === 503 && r.j.error === 'calendar-unavailable', '/api/calendar -> 503 without calendar.mjs');
  r = await A.get('/api/health'); ok(r.status === 200 && (process.platform === 'win32' || r.j.available === false), 'GET /api/health: no doctor here -> available:false', JSON.stringify(r.j));
  r = await A.post('/api/quiet', { state: 5 }); ok(r.status === 503 && r.j.error === 'quiet-unavailable', 'POST /api/quiet -> 503 without quiet.mjs');
  r = await A.get('/api/quiet'); ok(r.status === 200 && r.j.gate === 'stage' && r.j.clear === true, 'GET /api/quiet: stage gate, clear (the old behaviour)', JSON.stringify(r.j));

  console.log('stage gate (fallback without quiet.mjs)');
  stageFlag = '1';
  ok(await until(async () => (await A.get('/api/quiet')).j.clear === false, 4000), 'stage says game -> busy');
  let n0 = A.events.length;
  r = await A.get('/api/ui?do=open&by=agents'); ok(r.status === 409 && r.j.error === 'busy', 'an open by agents is refused while busy');
  r = await A.get('/api/ui?do=latest&by=mind'); ok(r.status === 409, 'a peek-latest by mind is refused while busy');
  await sleep(200); ok(!A.events.slice(n0).some(m => m.type === 'ui-open' || m.type === 'peek-latest'), '... and nothing reached the window');
  r = await A.get('/api/ui?do=open'); ok(r.status === 200, "the owner's own open (start.ps1) still passes while busy");
  r = await A.get('/api/ui?do=hide&by=agents'); ok(r.status === 200, 'hide is never refused');
  n0 = A.events.length;
  r = await A.post('/api/show', { text: 'held one' });
  ok(await until(() => A.events.slice(n0).some(m => m.type === 'new' && m.peek === false)), 'an output while busy arrives without a peek');
  stageFlag = '0';
  ok(await until(() => A.events.slice(n0).some(m => m.type === 'catchup' && m.count >= 1), 12000), 'one catch-up card once the gate clears');
  r = await A.get('/api/ui?do=open&by=agents'); ok(r.status === 200, 'an open by agents passes when clear');
  ok(await until(() => A.events.some(m => m.type === 'ui-open' && m.auto === true)), '... marked auto, so the host does not take focus');
  n0 = A.events.length;
  r = await A.post('/api/show', { text: 'peeks now' });
  ok(await until(() => A.events.slice(n0).some(m => m.type === 'new' && m.peek === true)), 'an output while clear peeks');
  ok(!/gameOn/.test(fs.readFileSync(SERVER, 'utf8')), 'no gameOn left in showcase.mjs');
  await A.stop();

  // ================= B: fixture parts present (quiet, agents, agents-stream, mind) =================
  console.log('B. fixture parts');
  const PARTS = path.join(TMP, 'parts'); fs.mkdirSync(PARTS);
  fs.writeFileSync(path.join(PARTS, 'quiet.mjs'), `
export function createQuiet({ clock = () => Date.now() } = {}) {
  let last = null;
  return { report(b) { if (!b || typeof b !== 'object') throw new Error('bad'); last = { ...b, at: clock() }; },
    ok() { return !!last && clock() - last.at < 6000 && last.state === 5 && !last.fullscreen; },
    state() { return { last }; } };
}`);
  const handler = name => `
export function ${name}(opts) {
  const seen = Object.keys(opts).sort();
  return { stop() {}, async handle(req, res, u, readBody, json) {
    if (u.pathname.endsWith('/boom')) { setTimeout(() => { throw new Error('boom in a timer'); }, 1); Promise.reject(new Error('lost promise')); return json(res, 200, { ok: true }), true; }
    if (u.pathname.endsWith('/gate')) return json(res, 200, { ok: opts.quiet.ok(), game: opts.game() }), true;
    if (u.pathname.endsWith('/thrown')) throw new Error('handler threw');
    if (req.method === 'POST') { const b = await readBody(req); return json(res, 200, { from: '${name}', body: b }), true; }
    if (u.pathname.endsWith('/nope')) return false;
    return json(res, 200, { from: '${name}', seen, hasStream: !!opts.stream }), true;
  } };
}`;
  fs.writeFileSync(path.join(PARTS, 'agents.mjs'), handler('createAgents'));
  fs.writeFileSync(path.join(PARTS, 'agents-stream.mjs'), handler('createAgentsStream'));
  fs.writeFileSync(path.join(PARTS, 'mind.mjs'), handler('createMind'));
  const B = await start('b', { env: { SHOWCASE_PARTS_DIR: PARTS } });
  r = await B.get('/api/quiet'); ok(r.j.gate === 'quiet' && r.j.clear === false, 'with quiet.mjs and no report: busy', JSON.stringify(r.j));
  r = await B.get('/api/ui?do=open&by=agents'); ok(r.status === 409, 'open by agents refused (no report means busy)');
  r = await B.get('/api/ui?do=open&section=agents'); ok(r.status === 200, "the owner's open passes");
  r = await B.post('/api/quiet', { state: 5, fullscreen: false }, FOREIGN); ok(r.status === 403, 'a web page cannot report "clear"');
  r = await B.post('/api/quiet', { state: 5, fullscreen: false }, { 'sec-fetch-site': 'cross-site' }); ok(r.status === 403, 'nor a cross-site fetch without Origin');
  r = await B.post('/api/quiet', { state: 5, fullscreen: false }); ok(r.status === 200 && r.j.clear === true && r.j.host.last.state === 5, "the host's report (no Origin) clears the gate", JSON.stringify(r.j));
  r = await B.get('/api/quiet'); ok(r.j.clear === true, 'GET /api/quiet shows it');
  r = await B.get('/api/ui?do=open&by=agents'); ok(r.status === 200, 'open by agents passes when clear');
  r = await B.post('/api/quiet', { state: 3, fullscreen: true }); ok(r.j.clear === false, 'a full-screen report makes it busy again');
  r = await B.post('/api/quiet', { state: 5 }); stageFlag = '1';
  ok(await until(async () => (await B.get('/api/quiet')).j.clear === false, 4000), "the stage's game flag is one more busy signal");
  stageFlag = '0';
  r = await B.post('/api/quiet', '"x"'); ok(r.status === 400, 'a report quiet.mjs refuses -> 400');
  r = await B.get('/api/agents'); ok(r.status === 200 && r.j.from === 'createAgents' && r.j.hasStream, '/api/agents routes to agents.mjs (given the stream part)');
  ok(['dataDir', 'log', 'broadcast', 'activity', 'quiet', 'game', 'getConf', 'setConf', 'sources'].every(k => r.j.seen.includes(k)), 'agents.mjs gets dataDir, log, broadcast, activity, quiet, game, getConf, setConf, sources', r.j.seen.join());
  r = await B.get('/api/agents/stream?id=1'); ok(r.j.from === 'createAgentsStream', '/api/agents/stream routes to agents-stream.mjs');
  r = await B.get('/api/mind/today'); ok(r.j.from === 'createMind', '/api/mind/today routes to mind.mjs');
  r = await B.post('/api/mind/add', { kind: 'todo', title: 'fixture' }); ok(r.j.from === 'createMind' && r.j.body.title === 'fixture', 'POST /api/mind/add reaches mind.mjs with its body');
  r = await B.post('/api/mind/add', { kind: 'todo' }, FOREIGN); ok(r.status === 403, 'foreign Origin on /api/mind -> 403');
  r = await B.get('/api/mind/nope'); ok(r.status === 404, 'a route the part does not take -> 404');
  r = await B.post('/api/quiet', { state: 5 }); await until(async () => (await B.get('/api/quiet')).j.clear === true, 4000); r = await B.get('/api/agents/gate'); ok(r.j.ok === true && r.j.game === false, 'parts see the gate through quiet.ok() and game()');
  r = await B.get('/api/agents/thrown'); ok(r.status === 400 && await B.alive(), 'a handler that throws gives 400 and the server stays up');
  r = await B.get('/api/agents/boom'); await sleep(300);
  ok(await B.alive(), 'a throw in a timer and a lost promise do not end the server');
  ok(/uncaught .*boom in a timer/.test(B.log()) && /unhandled rejection .*lost promise/.test(B.log()), 'both are written to showcase.log');
  await B.stop();

  // ================= C: an unreadable items.json with no .bak is never replaced by an empty list =================
  console.log('C. unreadable items.json, no .bak');
  const garbage = '[{"id":"x1","title":"cut off';
  const C = await start('c', { env: { SHOWCASE_SKIP_PARTS: ALL_PARTS }, seed: d => fs.writeFileSync(path.join(d, 'items.json'), garbage) });
  r = await C.get('/api/items'); ok(r.j.items.length === 0, 'starts with an empty list');
  await C.post('/api/item', { id: 'nothing', pinned: true });
  await sleep(500); await C.stop();
  ok(fs.readFileSync(path.join(C.data, 'items.json'), 'utf8') === garbage, 'items.json is left as it was (never overwritten with [])');
  ok(fs.readdirSync(C.data).some(n => n.startsWith('items.json.bad-')), 'and a copy is kept aside');

  // ================= D: a save still pending at SIGTERM is written =================
  console.log('D. SIGTERM with a save pending');
  const D = await start('d', { env: { SHOWCASE_SKIP_PARTS: ALL_PARTS } });
  r = await D.post('/api/show', { text: 'last words' }); const lastId = r.j.id;
  await D.stop();
  let saved = []; try { saved = JSON.parse(fs.readFileSync(path.join(D.data, 'items.json'), 'utf8')); } catch {}
  ok(saved.some(i => i.id === lastId), 'the item added just before SIGTERM is in items.json');

  // ================= E: the real quiet.mjs, when it is there =================
  if (fs.existsSync(path.join(APP, 'quiet.mjs'))) {
    console.log('E. the real quiet.mjs');
    const E = await start('e', { env: { SHOWCASE_SKIP_PARTS: 'agents,agents-stream,mind' } });
    r = await E.get('/api/quiet'); ok(r.j.gate === 'quiet' && r.j.clear === false, 'no report from the host: busy', JSON.stringify(r.j));
    r = await E.get('/api/ui?do=open&by=agents'); ok(r.status === 409, 'open by agents refused');
    r = await E.get('/api/ui?do=open'); ok(r.status === 200, "the owner's open passes");
    r = await E.post('/api/quiet', { quns: 5, fullscreen: false, fg: 'explorer.exe' }); ok(r.status === 200 && r.j.clear === true, "the host's report {quns:5, fullscreen:false} clears it", JSON.stringify(r.j));
    r = await E.get('/api/ui?do=open&by=agents'); ok(r.status === 200, 'open by agents passes when clear');
    r = await E.post('/api/quiet', { quns: 3, fullscreen: true }); ok(r.status === 200 && r.j.clear === false, 'quns 3 / full screen: busy again');
    r = await E.post('/api/quiet', { nothing: 1 }); ok(r.status === 400, 'a report with nothing in it -> 400');
    await E.stop();
  } else console.log('E. skipped: quiet.mjs is not there yet');
} catch (e) {
  fail++; console.log('  FAIL harness: ' + (e && e.stack || e));
} finally {
  for (const c of children) try { c.kill('SIGKILL'); } catch {}
  stage.close();
  await sleep(100);
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
