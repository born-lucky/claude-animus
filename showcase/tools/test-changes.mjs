// Test for the Changes API and the Anima bridge:  node showcase/tools/test-changes.mjs
// Builds throwaway git repos, a stub hub (with a live event stream), a stub avatar and a stand-in avatar file, runs showcase.mjs against them, checks every endpoint.
// Exit code 0 = all passed. Leaves nothing behind (temp folder removed, server stopped).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { autoTitle } from '../changes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'showcase.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-changes-'));
const ROOT = path.join(TMP, 'projects'), DATA = path.join(TMP, 'data');
fs.mkdirSync(ROOT, { recursive: true }); fs.mkdirSync(DATA, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const GITENV = { ...process.env, GIT_AUTHOR_NAME: 'Test Person', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 'Test Person', GIT_COMMITTER_EMAIL: 't@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(TMP, 'gitconfig'), GIT_TERMINAL_PROMPT: '0' };
fs.writeFileSync(GITENV.GIT_CONFIG_GLOBAL, '[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: GITENV, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).toString();
let clock = Date.parse('2026-03-01T10:00:00Z');
function commit(repo, file, text, msg) {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
  git(repo, 'add', '-A');
  clock += 60000; const when = new Date(clock).toISOString();
  execFileSync('git', ['commit', '-q', '-m', msg], { cwd: repo, env: { ...GITENV, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }, windowsHide: true });
  return git(repo, 'rev-parse', 'HEAD').trim();
}

// ---- repo 1: five commits in a line, Claude trailers on one, one uncommitted file, a worker log
const R1 = path.join(ROOT, 'alpha'); fs.mkdirSync(R1); git(R1, 'init', '-q');
const a = [];
a.push(commit(R1, 'README.md', '# alpha\n', 'Initial commit'));
a.push(commit(R1, 'ui/pill.css', '.pill{border-radius:22px}\n'.repeat(12), 'Add glass pill for the peek card'));
a.push(commit(R1, 'src/feed.js', 'export const feed = 1;\n', 'fix(feed): keep scroll pinned to the bottom\n\nLonger body line.\n\nCo-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_test123'));
a.push(commit(R1, 'big.txt', Array.from({ length: 9000 }, (_, i) => `line ${i} ${'x'.repeat(40)}`).join('\n') + '\n', 'Animus Showcase: warm glow around the window'));
a.push(commit(R1, 'src/a & b.js', 'let x = 1;\n', 'Update the API docs'));
fs.writeFileSync(path.join(R1, 'scratch notes.txt'), 'not committed\n');
fs.writeFileSync(path.join(R1, 'README.md'), '# alpha\nedited\n');
fs.mkdirSync(path.join(R1, '.anima'));
fs.writeFileSync(path.join(R1, '.anima', 'log.jsonl'), [
  { ts: '2026-03-01T10:02:30.000Z', who: 'Ada', type: 'start', task: 't1', text: 'picked up the pill' },
  { ts: '2026-03-01T10:03:30.000Z', who: 'Ada', type: 'msg', task: 't1', text: 'pill is in' },
  { ts: '2026-03-01T10:04:30.000Z', who: 'Bea', type: 'done', task: 't2', text: 'feed pinned' },
].map(o => JSON.stringify(o)).join('\n') + '\nnot json\n');
fs.writeFileSync(path.join(R1, '.gitignore'), '.anima/\n'); // (shows up as one more uncommitted file)

// ---- repo 2: folder name with a space, bare remote, pushed up to commit 2, third commit not pushed
const R2 = path.join(ROOT, 'beta two'); fs.mkdirSync(R2); git(R2, 'init', '-q');
const REMOTE = path.join(TMP, 'remote.git'); git(TMP, 'init', '-q', '--bare', REMOTE);
const b = [];
b.push(commit(R2, 'one.txt', '1\n', 'First version'));
b.push(commit(R2, 'two.txt', '2\n', 'Second version'));
git(R2, 'remote', 'add', 'origin', REMOTE); git(R2, 'push', '-q', '-u', 'origin', 'main');
b.push(commit(R2, 'three.txt', '3\n', 'Third version not pushed'));

// ---- repo 3: broken .git;  repo 4: nested "<name>/repo";  a plain folder that is no repo
const R3 = path.join(ROOT, 'broken'); fs.mkdirSync(path.join(R3, '.git'), { recursive: true }); fs.writeFileSync(path.join(R3, '.git', 'HEAD'), 'garbage\n');
const R4 = path.join(ROOT, 'gamma', 'repo'); fs.mkdirSync(R4, { recursive: true }); git(R4, 'init', '-q');
commit(R4, 'x.txt', 'x\n', 'Merge-free single commit');
fs.mkdirSync(path.join(ROOT, 'not-a-repo'));

// ---- stub hub + avatar
const hubLog = [];
const hubStreams = new Set(); let hubOpens = 0;
const hubEmit = o => { for (const r of hubStreams) r.write(`data: ${JSON.stringify(o)}\n\n`); };
let hubMode = 'ok';
const body = req => new Promise(r => { let s = ''; req.on('data', d => s += d); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch { r({}); } }); });
const hub = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const j = (c, o, h = {}) => { res.writeHead(c, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY' }); return res.end('<html>hub</html>'); }
  if (u.pathname === '/api/say' || u.pathname === '/api/send') { const bd = await body(req); hubLog.push({ path: u.pathname, body: bd }); return j(200, u.pathname === '/api/say' ? { ok: true, queued: 1 } : { ok: true, chat: bd.id }); }
  if (u.pathname === '/api/events') {                       // the hub's live stream; the test pushes lines into it with hubEmit()
    if (hubMode === 'noevents') return j(503, {});
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': hello\n\n');
    hubStreams.add(res); hubOpens++; req.on('close', () => hubStreams.delete(res)); return;
  }
  if (u.pathname === '/api/state') return j(200, { busy: true, speak: false, model: 'test-model', queued: 2 });
  if (u.pathname === '/api/history') { hubLog.push({ path: u.pathname, n: u.searchParams.get('n') }); return j(200, [{ role: 'user', text: 'hello', via: 'voice', at: 1 }, { role: 'kotone', text: 'Hi there.', at: 2 }, { role: 'divider', at: 3 }]); }
  if (u.pathname === '/api/new' && req.method === 'POST') { hubLog.push({ path: u.pathname }); return j(200, { ok: true }); }
  if (u.pathname === '/api/brief') { hubLog.push({ path: u.pathname }); return hubMode === 'nobrief' ? j(404, {}) : j(200, { needs: [{ id: 'c1', title: 'Needs you', status: 'needs', canSend: true }], active: [{ id: 'c2', title: 'Active chat', status: 'running' }, { id: 'c3', title: 'Locked', canSend: false }], recent: [{ id: 'c1', title: 'dup' }] }); }
  if (u.pathname === '/api/chats') { hubLog.push({ path: u.pathname }); return j(200, { chats: [{ id: 'x9', title: 'From chats' }] }); }
  j(404, {});
});
let summons = 0;
let lastSummon = '';
const avatar = http.createServer((req, res) => { if (req.url.startsWith('/summon')) { summons++; lastSummon = req.url; } res.writeHead(200); res.end(req.url.startsWith('/game') ? '0' : 'ok'); });
const studio = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>studio</html>'); });
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const freePort = async () => { const s = http.createServer(); const p = await listen(s); await new Promise(r => s.close(r)); return p; };

let child = null, PORT = 0, BASE = '';
async function startServer(env) {
  child = spawn(process.execPath, [SERVER], { env: { ...GITENV, SHOWCASE_PORT: String(PORT), SHOWCASE_DATA: DATA, SHOWCASE_GAME_URL: 'http://127.0.0.1:9/game', SHOWCASE_SKIP_PARTS: 'agents', ...env }, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
  for (let i = 0; i < 100; i++) { try { const r = await fetch(BASE + '/api/ping'); if (r.ok) return; } catch {} await sleep(100); }
  throw new Error('server did not start');
}
const stopServer = () => new Promise(r => { if (!child) return r(); const c = child; child = null; c.once('exit', () => r()); c.kill(); });
const get = async p => { const r = await fetch(BASE + p); return { status: r.status, j: await r.json().catch(() => null) }; };
const post = async (p, o, headers = {}) => { const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(o) }); return { status: r.status, j: await r.json().catch(() => null) }; };

async function main() {
  // ---- the namer, on its own
  console.log('naming');
  eq(autoTitle('Add glass pill for the peek card'), 'Glass Pill', 'Add ... -> Glass Pill');
  eq(autoTitle('fix(feed): keep scroll pinned to the bottom'), 'Scroll Pinned', 'conventional prefix stripped');
  eq(autoTitle('Animus Showcase: warm glow around the window'), 'Warm Glow', 'project label: title from after the colon');
  eq(autoTitle('Update the API docs'), 'API Docs', 'acronym kept upper case');
  eq(autoTitle("Merge branch 'feature/glass-pill' into main"), 'Merge Glass Pill', 'merge commit');
  eq(autoTitle('WIP', [{ path: 'src/drop-tray.js', ins: 9, del: 1 }, { path: 'a.md', ins: 1, del: 0 }]), 'Drop Tray', 'fallback: most-changed file');
  eq(autoTitle(''), 'Change', 'empty subject');
  ok(autoTitle('x'.repeat(90) + ' ' + 'y'.repeat(90)).length <= 40, 'title max 40 chars');

  const hubPort = await listen(hub), avatarPort = await listen(avatar), studioPort = await listen(studio);
  PORT = await freePort(); BASE = 'http://127.0.0.1:' + PORT;
  const ENV = { ANIMA_HUB_URL: 'http://127.0.0.1:' + hubPort, ANIMA_SUMMON_URL: `http://127.0.0.1:${avatarPort}/summon`, ANIMA_STUDIO_URL: 'http://127.0.0.1:' + studioPort };
  // a stand-in avatar file (the 12 byte GLB header and some padding) and a settings file that names her
  const VRM = path.join(TMP, 'avatar', 'Test Model.vrm'), SETTINGS = path.join(TMP, 'settings.json');
  fs.mkdirSync(path.dirname(VRM), { recursive: true });
  const glb = Buffer.alloc(4096); glb.write('glTF', 0, 'latin1'); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(4096, 8); fs.writeFileSync(VRM, glb);
  fs.writeFileSync(SETTINGS, '\uFEFF' + JSON.stringify({ assistant: { name: '  Mira  ' } }));
  const CONF1 = { popUp: false, sound: false, changes: { roots: [ROOT], repos: [R1], cacheSeconds: 30 }, anima: { model: VRM, settingsFile: SETTINGS } };
  fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify(CONF1));
  await startServer(ENV);

  console.log('old endpoints');
  let r = await get('/api/ping'); ok(r.j.ok === true && r.j.app === 'anima-showcase', '/api/ping');
  r = await get('/api/items'); ok(Array.isArray(r.j.items) && r.j.conf.popUp === false && r.j.conf.keep === 300, '/api/items + merged conf (defaults < defaults.json < showcase.json)');
  ok(r.j.conf.changes.perRepo === 120 && r.j.conf.changes.roots[0] === ROOT, 'changes config merged from showcase.defaults.json and showcase.json');
  r = await post('/api/show', { text: 'a note', title: 'Note', from: 'Test chat', note: 'hello.', link: 'https://example.invalid/chat/1', quiet: true });
  ok(r.j.ok && r.j.id, '/api/show (text)'); const itemId = r.j.id;
  r = await post('/api/item', { id: itemId, pinned: true }); ok(r.j.ok, '/api/item pin');
  r = await post('/api/conf', { peekSeconds: 9 }); ok(r.j.peekSeconds === 9, '/api/conf POST');
  const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'showcase.json'), 'utf8'));
  ok(saved.peekSeconds === 9 && saved.changes.roots[0] === ROOT && !('keep' in saved), 'showcase.json keeps only your own settings');

  // SSE: ui-open with section, and listen for later 'changes' events
  const events = []; const ac = new AbortController();
  (async () => { try { const res = await fetch(BASE + '/api/events', { signal: ac.signal }); const dec = new TextDecoder(); let buf = '';
    for await (const chunk of res.body) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); if (blk.startsWith('data: ')) events.push(JSON.parse(blk.slice(6))); } } } catch {} })();
  await sleep(150);
  await get('/api/ui?do=open&section=changes'); await get('/api/ui?do=open&section=evil'); await get('/api/ui?do=open&id=abc'); await get('/api/ui?do=hide');
  await sleep(150);
  eq(events.filter(e => e.type.startsWith('ui-')), [{ type: 'ui-open', id: null, section: 'changes' }, { type: 'ui-open', id: null }, { type: 'ui-open', id: 'abc' }, { type: 'ui-hide', id: null }], '/api/ui passes a valid section through, drops an unknown one');

  console.log('feed');
  let t = Date.now(); r = await get('/api/changes'); const cold = Date.now() - t;
  const f = r.j; ok(r.status === 200 && Array.isArray(f.entries), 'GET /api/changes 200 (cold ' + cold + ' ms)');
  ok(typeof f.generatedAt === 'string' && f.stale === false && f.next === null, 'generatedAt, stale:false, next:null');
  eq(f.errors.map(e => e.repo), ['broken'], 'broken repo reported in errors'); ok(typeof f.errors[0].error === 'string' && f.errors[0].error.length > 0, 'error has a message: ' + f.errors[0].error);
  const working = f.entries.filter(e => e.type === 'working'), commits = f.entries.filter(e => e.type === 'commit'), workers = f.entries.filter(e => e.type === 'worker');
  ok(f.entries[0].type === 'working' && working.length === 1, 'working card first, only for the dirty repo');
  const w = working[0];
  ok(w.id === 'w:alpha' && w.repo === 'alpha' && w.branch === 'main' && w.dirty === 3 && !isNaN(Date.parse(w.at)), 'working shape', JSON.stringify(w));
  eq(w.files.map(x => x.status + ' ' + x.path).sort(), ['? .gitignore', '? scratch notes.txt', 'M README.md'], 'working files + status letters');
  eq(commits.length, 9, 'all commits of the three good repos'); eq(workers.length, 3, 'three worker events (bad line skipped)');
  const rest = f.entries.slice(1); ok(rest.every((e, i) => i === 0 || rest[i - 1].at >= e.at), 'newest first by at');
  eq([...new Set(commits.map(c => c.repo))].sort(), ['alpha', 'beta two', 'gamma'], 'repo names: basename, space kept, "repo" folder takes its parent name');
  const c5 = commits.find(c => c.hash === a[4]), c4 = commits.find(c => c.hash === a[3]), c3 = commits.find(c => c.hash === a[2]), c2 = commits.find(c => c.hash === a[1]), c1 = commits.find(c => c.hash === a[0]);
  const keys = ['type', 'id', 'repo', 'hash', 'short', 'at', 'author', 'subject', 'body', 'branch', 'files', 'filesCount', 'ins', 'del', 'who', 'pushed', 'seq', 'title', 'name', 'namedBy', 'starred'];
  eq(Object.keys(c2), keys, 'commit entry keys exactly as the contract');
  ok(c2.id === 'c:alpha:' + a[1] && c2.short === a[1].slice(0, c2.short.length) && c2.short.length >= 7 && c2.author === 'Test Person' && c2.branch === 'main', 'commit basics');
  eq([c2.seq, c2.title, c2.name, c2.namedBy, c2.starred], [2, 'Glass Pill', 'v2 · Glass Pill', 'auto', false], 'seq + version name "v2 · Glass Pill"');
  eq([c1.seq, c3.seq, c4.seq, c5.seq], [1, 3, 4, 5], 'seq counts up through the history');
  eq([c2.files, c2.filesCount, c2.ins, c2.del], [[{ path: 'ui/pill.css', ins: 12, del: 0 }], 1, 12, 0], 'files + ins/del');
  eq(c5.files[0].path, 'src/a & b.js', 'odd file name comes through unquoted');
  eq(c3.who, { kind: 'claude', name: 'Claude', model: 'Fable 5.2', link: 'https://claude.ai/code/session_test123' }, 'who: Claude with model + chat link from trailers');
  eq(c2.who, { kind: 'human', name: 'Test Person' }, 'who: human');
  ok(c3.subject === 'fix(feed): keep scroll pinned to the bottom' && c3.body.startsWith('Longer body line.') && c3.at === new Date(c3.at).toISOString(), 'subject, body, ISO date');
  ok(commits.filter(c => c.repo === 'alpha').every(c => c.pushed === null), 'pushed:null without an upstream');
  const bb = h => commits.find(c => c.hash === h);
  eq([bb(b[0]).pushed, bb(b[1]).pushed, bb(b[2]).pushed], [true, true, false], 'pushed true/true/false against the remote');
  const k = workers[0]; ok(/^k:alpha:\d+:\d+$/.test(k.id) && k.who.kind === 'worker' && k.who.name === 'Bea' && k.event === 'done' && k.task === 't2' && k.text === 'feed pinned', 'worker entry shape', JSON.stringify(k));

  t = Date.now(); r = await get('/api/changes'); const warm = Date.now() - t;
  ok(warm < 50, 'cached call under 50 ms (' + warm + ' ms)');
  eq(r.j.entries.filter(e => e.type === 'commit').map(c => c.name), commits.map(c => c.name), 'names stable between calls');

  console.log('filters + paging');
  r = await get('/api/changes?repo=' + encodeURIComponent('beta two')); eq(r.j.entries.map(e => e.hash), [b[2], b[1], b[0]], 'repo filter (name with a space)'); eq(r.j.errors, [], 'no errors for a single good repo');
  r = await get('/api/changes?types=commit&n=4'); ok(r.j.entries.length === 4 && r.j.entries.every(e => e.type === 'commit') && r.j.next === r.j.entries[3].at, 'types=commit&n=4 -> next = at of the last entry');
  const seen = r.j.entries.map(e => e.id); let next = r.j.next, guard = 0;
  while (next && guard++ < 10) { const pg = await get('/api/changes?types=commit&n=4&before=' + encodeURIComponent(next)); ok(pg.j.entries.every(e => e.type !== 'working' && e.at < next), 'page before=' + next.slice(11, 19) + ' has only older entries'); seen.push(...pg.j.entries.map(e => e.id)); next = pg.j.next; }
  ok(seen.length === 9 && new Set(seen).size === 9, 'paging walks every commit exactly once');
  r = await get('/api/changes?types=worker'); ok(r.j.entries.length === 3 && r.j.entries.every(e => e.type === 'worker'), 'types=worker');
  r = await get('/api/changes?q=glass'); eq(r.j.entries.map(e => e.hash), [a[1]], 'q= search (matches the version name)');
  r = await get('/api/changes?q=pill.css&types=commit'); eq(r.j.entries.map(e => e.hash), [a[1]], 'q= search (matches a file)');
  r = await get('/api/changes?n=9999&types=commit'); ok(r.status === 200 && r.j.entries.length === 9, 'n is clamped');
  r = await get('/api/changes?repo=nope'); ok(r.status === 200 && r.j.entries.length === 0, 'unknown repo -> empty feed');

  console.log('repos');
  r = await get('/api/changes/repos'); const reps = r.j.repos;
  eq(reps.map(x => x.name), ['gamma', 'beta two', 'alpha', 'broken'], 'repos sorted by last commit, failing one last; explicit + scanned repo is listed once');
  const ra = reps.find(x => x.name === 'alpha'), rb = reps.find(x => x.name === 'beta two'), rx = reps.find(x => x.name === 'broken');
  eq(Object.keys(ra), ['name', 'path', 'branch', 'upstream', 'dirty', 'ahead', 'behind', 'last', 'hasWorkers', 'error'], 'repo row keys');
  ok(ra.path === R1 && ra.branch === 'main' && ra.dirty === 3 && ra.hasWorkers === true && ra.error === null && ra.last === c5.at && ra.upstream === null, 'alpha row', JSON.stringify(ra));
  ok(rb.upstream === 'origin/main' && rb.ahead === 1 && rb.behind === 0 && rb.dirty === 0 && rb.hasWorkers === false, 'beta row: ahead 1', JSON.stringify(rb));
  ok(typeof rx.error === 'string' && rx.last === null, 'broken row carries the error');

  console.log('commit diff');
  r = await get(`/api/changes/commit?repo=alpha&hash=${a[1]}`);
  eq(Object.keys(r.j), ['repo', 'hash', 'short', 'name', 'subject', 'body', 'stat', 'patch', 'truncated', 'bytes'], 'diff keys');
  ok(r.j.name === 'v2 · Glass Pill' && r.j.stat.includes('ui/pill.css') && r.j.patch.startsWith('diff --git ') && r.j.patch.includes('+.pill{border-radius:22px}') && r.j.truncated === false && r.j.bytes > 0, 'small diff: stat + patch');
  r = await get(`/api/changes/commit?repo=alpha&hash=${a[1].slice(0, 8)}`); ok(r.j.hash === a[1], 'short hash accepted');
  r = await get(`/api/changes/commit?repo=alpha&hash=${a[3]}`);
  ok(r.j.truncated === true && Buffer.byteLength(r.j.stat + r.j.patch) <= 200 * 1024 && r.j.bytes > 200 * 1024 && r.j.patch.endsWith('x'), 'big diff cut at 200 KB on a line boundary (' + r.j.bytes + ' bytes in all)');
  r = await get('/api/changes/commit?repo=alpha&hash=WORKING'); ok(r.j.hash === 'WORKING' && r.j.patch.includes('+edited') && r.j.stat.includes('scratch notes.txt') && r.j.name === 'Working now', 'hash=WORKING -> uncommitted diff + new files');
  r = await get('/api/changes/commit?repo=alpha&hash=--output=x'); ok(r.status === 400, 'bad hash -> 400');
  r = await get('/api/changes/commit?repo=alpha&hash=' + 'f'.repeat(40)); ok(r.status === 404, 'unknown hash -> 404');
  r = await get('/api/changes/commit?repo=nope&hash=' + a[1]); ok(r.status === 404, 'unknown repo -> 404');
  r = await get('/api/changes/commit?repo=broken&hash=' + a[1]); ok(r.status === 502, 'broken repo -> 502');

  console.log('rename + star');
  const before = events.length;
  r = await post('/api/changes/name', { repo: 'alpha', hash: a[1], name: 'v99 · Glass Morning' });
  eq(r.j, { ok: true, name: 'v2 · Glass Morning', title: 'Glass Morning', seq: 2 }, 'rename (leading "vN ·" stripped, seq kept)');
  r = await post('/api/changes/name', { repo: 'alpha', hash: a[4], name: 'T'.repeat(60) }); ok(r.j.title.length === 40, 'title capped at 40');
  r = await post('/api/changes/name', { repo: 'alpha', hash: a[4], name: '' }); eq([r.j.title, r.j.name], ['API Docs', 'v5 · API Docs'], 'empty name resets to auto');
  r = await post('/api/changes/star', { repo: 'alpha', hash: a[1], on: true }); eq(r.j, { ok: true, starred: true }, 'star on');
  r = await post('/api/changes/star', { repo: 'beta two', hash: b[2], on: true }); r = await post('/api/changes/star', { repo: 'beta two', hash: b[2], on: false }); eq(r.j, { ok: true, starred: false }, 'star off');
  r = await get('/api/changes?starred=1'); eq(r.j.entries.map(e => [e.hash, e.name, e.namedBy, e.starred]), [[a[1], 'v2 · Glass Morning', 'user', true]], 'starred=1 filter shows the renamed, starred version only');
  await sleep(100); ok(events.slice(before).some(e => e.type === 'changes' && e.repos.includes('alpha')), "SSE {type:'changes', repos:[...]} after a rename");
  r = await post('/api/changes/name', { repo: 'alpha', hash: 'zzz', name: 'x' }); ok(r.status === 400, 'rename with a bad hash -> 400');

  console.log('origin guard');
  for (const [p, o] of [['/api/changes/name', { repo: 'alpha', hash: a[0], name: 'Hacked' }], ['/api/changes/star', { repo: 'alpha', hash: a[0], on: true }], ['/api/changes/send', { repo: 'alpha', hash: a[0] }], ['/api/anima/say', { text: 'x' }], ['/api/anima/send', { id: 'c1', text: 'x' }], ['/api/open', { url: 'https://example.invalid/' }]]) {
    r = await post(p, o, { origin: 'https://evil.example' }); ok(r.status === 403, '403 from a foreign Origin: ' + p);
  }
  r = await post('/api/changes/star', { repo: 'alpha', hash: a[0], on: false }, { origin: BASE }); ok(r.status === 200, 'own Origin is fine');
  r = await post('/api/changes/star', { repo: 'alpha', hash: a[0], on: false }, { origin: 'http://localhost:' + PORT }); ok(r.status === 200, 'localhost Origin is fine');
  r = await post('/api/open', { url: 'file:///etc/passwd', how: 'link' }); ok(r.status === 400, '/api/open {url}: only http(s)');
  r = await post('/api/open', { url: 'javascript:alert(1)', how: 'link' }); ok(r.status === 400, '/api/open {url}: javascript: refused');
  r = await post('/api/open', { id: 'nope' }); ok(r.status === 404, '/api/open {id} still answers as before');

  console.log('send to Anima');
  hubLog.length = 0;
  r = await post('/api/changes/send', { repo: 'alpha', hash: a[1], ask: 'Keep this one?' });
  eq(r.j, { ok: true, to: 'anima', text: 'Version v2 · Glass Morning in alpha repo: Add glass pill for the peek card. Files: ui/pill.css. +12/-0. Commit ' + c2.short + '. Keep this one?' }, 'single version text');
  eq(hubLog, [{ path: '/api/say', body: { text: r.j.text, via: 'animus' } }], "hub got /api/say {text, via:'animus'}");
  r = await post('/api/changes/send', { items: [{ repo: 'alpha', hash: a[2] }] }); ok(r.j.text.includes('Chat: https://claude.ai/code/session_test123'), 'the chat that made a version is named in the text');
  hubLog.length = 0;
  r = await post('/api/changes/send', { items: [{ repo: 'alpha', hash: a[1] }, { repo: 'beta two', hash: b[2] }], chat: 'c2' });
  const lines = r.j.text.split('\n');
  ok(r.j.ok && r.j.to === 'chat' && r.j.chat === 'c2' && lines.length === 3 && lines[0].startsWith('1. Version v2 · Glass Morning in alpha repo') && lines[1].startsWith('2. Version v3 · Third Version in beta two repo') && lines[2] === 'Which of these versions is best, and why?', 'compare two: numbered list + default question', r.j.text);
  eq(hubLog, [{ path: '/api/send', body: { id: 'c2', text: r.j.text } }], 'hub got /api/send {id, text}');
  r = await post('/api/changes/send', { repo: 'alpha', hash: 'WORKING' }); ok(r.j.ok && r.j.text.startsWith('Uncommitted work in alpha repo (branch main): 3 files changed'), 'working card can be sent too');
  r = await post('/api/changes/send', {}); ok(r.status === 400, 'send with nothing -> 400');
  hubLog.length = 0;
  r = await post('/api/anima/say', { item: itemId, ask: 'Thoughts?' });
  eq(r.j, { ok: true, to: 'anima', text: 'Output "Note" (post) from Test chat. hello. a note Chat: https://example.invalid/chat/1 . Thoughts?' }, 'feed item text');
  r = await post('/api/anima/say', { item: { id: itemId } }); ok(r.j.ok && r.j.text.startsWith('Output "Note"'), 'item may be an object with an id');
  r = await post('/api/anima/say', { text: 'hello anima' }); eq([r.j.to, r.j.text], ['anima', 'hello anima'], 'plain text say');
  r = await post('/api/anima/say', { item: 'missing' }); ok(r.status === 404, 'unknown item -> 404');
  r = await post('/api/anima/send', { id: 'c1', text: 'direct' }); eq(r.j, { ok: true }, '/api/anima/send'); eq(hubLog.at(-1), { path: '/api/send', body: { id: 'c1', text: 'direct' } }, 'hub got the direct send');
  r = await get('/api/anima/chats'); eq(r.j, { ok: true, chats: [{ id: 'c1', title: 'Needs you', status: 'needs' }, { id: 'c2', title: 'Active chat', status: 'running' }] }, 'chats from /api/brief (canSend:false and duplicates dropped)');
  hubMode = 'nobrief'; r = await get('/api/anima/chats'); eq(r.j, { ok: true, chats: [{ id: 'x9', title: 'From chats' }] }, 'chats fall back to /api/chats'); hubMode = 'ok';
  r = await get('/api/anima/summon'); ok(r.j.ok === true && summons === 1, 'summon GET'); r = await post('/api/anima/summon', {}); ok(r.j.ok === true && summons === 2, 'summon POST');
  r = await get('/api/anima/status');
  eq(r.j, { hub: { up: true, url: `http://127.0.0.1:${hubPort}/`, frame: false }, studio: { up: true, url: `http://127.0.0.1:${studioPort}/?embed=1`, frame: true }, avatar: { up: true } }, 'status: hub up but not frameable (X-Frame-Options), studio frameable, avatar up');
  ok(summons === 2, 'status probe does not summon');

  console.log('the Anima page: model, profile, live state');
  r = await get('/api/anima/summon?talk=1'); ok(r.j.ok === true && summons === 3 && lastSummon === '/summon?talk=1', 'summon?talk=1 is passed on to the avatar', lastSummon);
  r = await get('/api/anima/summon'); ok(lastSummon === '/summon', 'plain summon carries no talk flag', lastSummon);
  r = await get('/api/anima/profile'); eq(r.j, { name: 'Mira', model: true }, 'profile: name from the settings file (BOM tolerated, trimmed), model found');
  let m = await fetch(BASE + '/api/anima/model'); const bytes = Buffer.from(await m.arrayBuffer());
  ok(m.status === 200 && m.headers.get('content-type') === 'model/gltf-binary' && bytes.equals(glb) && m.headers.get('content-length') === '4096', 'model: streamed whole as model/gltf-binary');
  const etag = m.headers.get('etag'), lastMod = m.headers.get('last-modified');
  ok(/^"[^"]+"$/.test(etag || '') && !Number.isNaN(Date.parse(lastMod || '')) && /no-cache/.test(m.headers.get('cache-control') || ''), 'model: ETag, Last-Modified and a revalidating cache header');
  m = await fetch(BASE + '/api/anima/model', { headers: { 'if-none-match': etag } }); ok(m.status === 304 && (await m.arrayBuffer()).byteLength === 0, 'model: If-None-Match -> 304');
  m = await fetch(BASE + '/api/anima/model', { headers: { 'if-modified-since': lastMod } }); ok(m.status === 304, 'model: If-Modified-Since -> 304'); await m.arrayBuffer();
  m = await fetch(BASE + '/api/anima/model', { headers: { 'if-none-match': '"other"' } }); ok(m.status === 200, 'model: another ETag -> 200'); await m.arrayBuffer();
  r = await get('/api/anima/state'); eq(r.j, { busy: true, speak: false, model: 'test-model', queued: 2 }, 'state: passed through from the hub');
  r = await get('/api/anima/history?n=7'); ok(Array.isArray(r.j) && r.j.length === 3 && r.j[1].role === 'kotone' && hubLog.at(-1).n === '7', 'history: array passed through, n forwarded');
  r = await get('/api/anima/history?n=99999'); ok(hubLog.at(-1).n === '200', 'history: n is capped');
  r = await post('/api/anima/new', {}); eq(r.j, { ok: true }, '/api/anima/new'); eq(hubLog.at(-1), { path: '/api/new' }, 'hub got the new conversation');
  r = await post('/api/anima/new', {}, { origin: 'https://evil.example' }); ok(r.status === 403, 'new conversation from another origin -> 403');
  r = await fetch(BASE + '/api/anima/events', { headers: { origin: 'https://evil.example' } }); ok(r.status === 403, 'event stream from another origin -> 403'); await r.arrayBuffer();
  {
    const got = [], raw = []; const acE = new AbortController();
    const reader = (async () => { try { const res = await fetch(BASE + '/api/anima/events', { signal: acE.signal }); got.type = res.headers.get('content-type'); const dec = new TextDecoder(); let buf = '';
      for await (const chunk of res.body) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); raw.push(blk); if (blk.startsWith('data: ')) got.push(JSON.parse(blk.slice(6))); } } } catch {} })();
    const until = async f => { for (let i = 0; i < 80 && !f(); i++) await sleep(50); return f(); };
    ok(await until(() => hubStreams.size === 1 && got.some(e => e.type === 'anima-link' && e.up === true)), 'events: one hub stream opened, page told the hub is there');
    ok(got.type === 'text/event-stream', 'events: content type is text/event-stream');
    hubEmit({ type: 'busy', busy: true }); hubEmit({ type: 'user', text: 'hello', via: 'voice' }); hubEmit({ type: 'partial', text: 'Hi' }); hubEmit({ type: 'divider' });
    ok(await until(() => got.length >= 5), 'events: hub lines arrive');
    eq(got.slice(1, 5), [{ type: 'busy', busy: true }, { type: 'user', text: 'hello', via: 'voice' }, { type: 'partial', text: 'Hi' }, { type: 'divider' }], 'events: passed through unchanged and in order');
    ok(raw.includes(': hello'), 'events: comment lines pass through raw too');
    // the hub drops the stream: the page side stays open and the proxy quietly connects again
    const before = hubOpens; for (const s of [...hubStreams]) s.destroy();
    ok(await until(() => got.some(e => e.type === 'anima-link' && e.up === false)), 'events: hub stream lost -> page told');
    ok(await until(() => hubOpens > before && hubStreams.size === 1) || (await sleep(3000), hubOpens > before), 'events: reconnects to the hub by itself');
    await until(() => got.filter(e => e.type === 'anima-link').at(-1).up === true);
    hubEmit({ type: 'busy', busy: false }); ok(await until(() => got.at(-1).type === 'busy' && got.at(-1).busy === false), 'events: stream carries on after the reconnect');
    acE.abort(); await reader;
    ok(await until(() => hubStreams.size === 0), 'events: closing the page closes the hub stream');
  }
  // settings: an explicit name wins; a missing model file falls back (here: to nothing) and the page gets a clean 404
  fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify({ ...CONF1, anima: { name: 'Her Name', model: path.join(TMP, 'avatar', 'gone.vrm') } }));
  await sleep(3200);                                         // the settings are re-read after 3 s, no restart
  r = await get('/api/anima/profile'); ok(r.j.name === 'Her Name', 'profile: anima.name wins, picked up without a restart');
  if (r.j.model === false) { r = await get('/api/anima/model'); ok(r.status === 404 && r.j.error === 'no-model', 'model: none -> 404 JSON'); } else console.log('  skip model 404 (this machine has a fallback avatar file)');
  fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify({ ...CONF1, anima: { model: path.join(TMP, 'settings.json') } }));
  await sleep(3200);
  r = await get('/api/anima/profile'); ok(r.j.model === false || fs.existsSync(path.join(os.homedir(), 'kotone', 'avatar')) || fs.existsSync(path.join(HERE, '..', '..', 'avatar', 'Kotone.vrm')), 'model: a path that is not a .vrm/.glb is never served');
  ok(r.j.name === 'Anima' || r.j.name !== 'Mira', 'profile: no name and no settings file -> "Anima" (or the app folder settings)');
  fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify(CONF1));

  console.log('restart: names and stars persist; hub and avatar down');
  ac.abort(); await stopServer();
  await new Promise(res => hub.close(res)); hub.closeAllConnections?.(); await new Promise(res => avatar.close(res)); await new Promise(res => studio.close(res));
  const nj = JSON.parse(fs.readFileSync(path.join(DATA, 'names.json'), 'utf8')), sj = JSON.parse(fs.readFileSync(path.join(DATA, 'stars.json'), 'utf8'));
  ok(nj.alpha[a[1]].title === 'Glass Morning' && nj.alpha[a[1]].by === 'user' && nj.alpha[a[1]].seq === 2 && nj['beta two'][b[2]].by === 'auto', 'names.json shape { repo: { hash: {seq,title,by,at} } }');
  ok(typeof sj.alpha[a[1]] === 'string' && !sj['beta two']?.[b[2]], 'stars.json shape { repo: { hash: ISO } }');
  // new commit on top: older versions must keep their numbers and names
  const a6 = commit(R1, 'src/new.js', '1\n', 'Add drop tray for sending versions');
  await startServer(ENV);
  r = await get('/api/changes?repo=alpha&types=commit'); const again = r.j.entries;
  eq(again.map(e => e.name), ['v6 · Drop Tray', 'v5 · API Docs', 'v4 · Warm Glow', 'v3 · Scroll Pinned', 'v2 · Glass Morning', 'v1 · Initial Commit'], 'after restart + a new commit: names and numbers unchanged, new one is v6');
  ok(again.find(e => e.hash === a[1]).starred === true && again.find(e => e.hash === a[1]).namedBy === 'user' && again[0].hash === a6, 'star + user rename survived the restart');
  r = await post('/api/changes/send', { repo: 'alpha', hash: a[1] }); ok(r.status === 502 && r.j.ok === false && r.j.error === 'hub-down' && r.j.text.startsWith('Version v2'), 'hub down -> 502 hub-down, text still returned for Copy');
  r = await post('/api/anima/say', { text: 'hi' }); ok(r.status === 502 && r.j.error === 'hub-down', 'say with hub down -> 502');
  r = await post('/api/anima/send', { id: 'c1', text: 'hi' }); ok(r.status === 502, 'send with hub down -> 502');
  r = await get('/api/anima/chats'); ok(r.status === 200 && r.j.ok === false && r.j.chats.length === 0, 'chats with hub down -> 200 {ok:false, chats:[]}');
  r = await get('/api/anima/summon'); ok(r.status === 502 && r.j.error === 'avatar-down', 'summon with avatar down -> 502 avatar-down');
  r = await get('/api/anima/status'); ok(r.j.hub.up === false && r.j.studio.up === false && r.j.avatar.up === false && r.j.hub.frame === false, 'status: everything down');
  r = await get('/api/anima/state'); ok(r.status === 502 && r.j.error === 'hub-down', 'state with hub down -> 502');
  r = await get('/api/anima/history'); ok(r.status === 502 && r.j.error === 'hub-down', 'history with hub down -> 502');
  r = await post('/api/anima/new', {}); ok(r.status === 502 && r.j.error === 'hub-down', 'new conversation with hub down -> 502');
  r = await get('/api/anima/profile'); ok(r.status === 200 && r.j.name === 'Mira' && r.j.model === true, 'profile needs no hub');
  {
    const acD = new AbortController(); let first = '';
    try { const res = await fetch(BASE + '/api/anima/events', { signal: acD.signal }); const dec = new TextDecoder();
      for await (const chunk of res.body) { first += dec.decode(chunk, { stream: true }); if (first.includes('anima-link')) break; } } catch {}
    acD.abort(); ok(first.includes('"type":"anima-link","up":false'), 'events with hub down: stream stays open and says the hub is away');
  }

  console.log('stale-while-revalidate');
  await stopServer();
  fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify({ popUp: false, changes: { roots: [ROOT], cacheSeconds: 1 } }));
  await startServer(ENV);
  const ev2 = []; const ac2 = new AbortController();
  (async () => { try { const res = await fetch(BASE + '/api/events', { signal: ac2.signal }); const dec = new TextDecoder(); let buf = '';
    for await (const chunk of res.body) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); if (blk.startsWith('data: ')) ev2.push(JSON.parse(blk.slice(6))); } } } catch {} })();
  r = await get('/api/changes?repo=beta%20two'); ok(r.j.entries.length === 3 && r.j.stale === false, 'fresh load');
  const b4 = commit(R2, 'four.txt', '4\n', 'Fourth version');
  await sleep(1200);
  r = await get('/api/changes?repo=beta%20two'); ok(r.j.stale === true && r.j.entries.length === 3, 'old data served at once, marked stale');
  for (let i = 0; i < 40 && !ev2.some(e => e.type === 'changes'); i++) await sleep(100);
  eq(ev2.filter(e => e.type === 'changes'), [{ type: 'changes', repos: ['beta two'] }], 'then one SSE changes event names the repo that moved');
  r = await get('/api/changes?repo=beta%20two'); ok(r.j.entries[0].hash === b4 && r.j.entries[0].name === 'v4 · Fourth Version' && r.j.entries[0].pushed === false, 'next call has the new commit');
  await sleep(1200); await get('/api/changes?repo=beta%20two'); await sleep(600);
  ok(ev2.filter(e => e.type === 'changes').length === 1, 'no event when nothing changed');
  r = await get('/api/changes?repo=beta%20two&fresh=1'); ok(r.j.stale === false, 'fresh=1 waits for a real refresh');
  ac2.abort();
}

let code = 0;
try { await main(); } catch (e) { fail++; console.log('  FAIL crashed: ' + (e.stack || e)); }
try { await stopServer(); } catch {}
for (const s of [hub, avatar, studio]) { try { s.closeAllConnections?.(); s.close(); } catch {} }
try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { console.log('  (could not remove ' + TMP + ': ' + e.message + ')'); }
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) code = 1;
process.exit(code);
