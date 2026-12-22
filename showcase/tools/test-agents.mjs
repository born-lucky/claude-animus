// Test for the agents roster:  node showcase/tools/test-agents.mjs
// Fixture data only (tools/make-fixture-claude.mjs: a fake config dir and a stub CLI, a stub Studio). Checks: the state
// table, the verb table, masking, the `say` template; chats, workers and helpers with their parents; Studio's workers
// merged (and one it starts that the CLI does not list yet); feed posts only for real changes and never twice; stop,
// open, talk and rate; the hook as a hint; never two CLI spawns at once; /api/ping under 100 ms while polling through
// the real server; poll periods; nothing written outside DATA; no secret leaves. Exit code 0 = all passed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeFixtureClaude } from './make-fixture-claude.mjs';
import { createAgents, stateOf, verbFor, mask, clip, sayFor, totalsOf, slugOf, stepsOfLine } from '../agents.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-agents-'));
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 5000, step = 40) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(step); } };
const cleanup = [];

// ---------- 1. pure parts ----------
console.log('state table');
const rows = [
  [{ kind: 'background', state: 'working', status: 'busy', pid: 1 }, null, 'working'],
  [{ kind: 'background', state: 'running', pid: 1 }, null, 'working'],
  [{ kind: 'background', state: 'blocked', pid: 1 }, null, 'needs-you'],
  [{ kind: 'background', state: 'done' }, null, 'done'],
  [{ kind: 'background', state: 'completed' }, null, 'done'],
  [{ kind: 'background', state: 'failed' }, null, 'failed'],
  [{ kind: 'background', state: 'stopped' }, null, 'stopped'],
  [{ kind: 'interactive', status: 'busy', pid: 1 }, null, 'working'],
  [{ kind: 'interactive', status: 'waiting', pid: 1 }, null, 'needs-you'],
  [{ kind: 'interactive', status: 'idle', pid: 1 }, null, 'idle'],
  [{ kind: 'interactive', status: 'idle', pid: 1, waitingFor: 'permission' }, null, 'needs-you'],
  [{ kind: 'interactive' }, null, 'done'],
  [{ kind: 'interactive', pid: 4 }, null, 'idle'],
  [{ kind: 'background', state: 'working', status: 'busy', pid: 1 }, 'needs-you', 'needs-you'],
  [{ kind: 'background', state: 'working', status: 'idle', pid: 1 }, 'done', 'done'],
  [{ kind: 'background', state: 'working', status: 'idle', pid: 1 }, null, 'idle'],
  [{ kind: 'background', state: 'idle', pid: 1 }, 'done', 'done'],
  [{ kind: 'background', state: 'failed' }, 'needs-you', 'failed'],
  [{ kind: 'background', state: 'stopped' }, 'running', 'stopped'],
  [{ kind: 'background', state: 'working', pid: 1 }, 'failed', 'failed'],
];
for (const [a, s, want] of rows) eq(stateOf(a, s), want, `${JSON.stringify(a)} + studio ${s} -> ${want}`);

console.log('verb table and masking');
eq(verbFor('Read', { file_path: '/x/y/feed.js' }), 'Reading feed.js', 'Read');
eq(verbFor('Read', { file_path: 'C:\\x\\feed.js' }), 'Reading feed.js', 'Read, Windows path');
eq(verbFor('Edit', { file_path: '/a/b.mjs' }), 'Editing b.mjs', 'Edit');
eq(verbFor('Write', { file_path: '/a/c.md' }), 'Writing c.md', 'Write');
eq(verbFor('Bash', { command: 'npm test', description: 'Run the tests' }), 'Run the tests', 'Bash uses its description');
eq(verbFor('Bash', { command: 'git status --short' }), 'Running git', 'Bash without description');
eq(verbFor('Agent', { description: 'St 2 (verifier)' }), 'Started helper St 2 (verifier)', 'Agent');
eq(verbFor('WebFetch', { url: 'https://www.example.com/a' }), 'Reading example.com', 'WebFetch');
eq(verbFor('mcp__claude-in-chrome__navigate', {}), 'Using navigate', 'MCP tool');
ok(!/SECRET/.test(mask('key sk-ant-api03-SECRETSECRETSECRET and ghp_SECRETSECRETSECRET1 Bearer SECRETSECRETSECRET')), 'mask: sk-, ghp_, Bearer');
ok(!/hunter22/.test(mask('password=hunter22 token: hunter22')), 'mask: password=, token:');
eq(clip('a   b\n c', 20), 'a b c', 'clip folds whitespace');
eq(clip('x'.repeat(50), 10).length, 10, 'clip length');
eq(slugOf('C:\\Users\\a b\\proj'), 'C--Users-a-b-proj', 'slug like Claude Code');
const st1 = stepsOfLine({ type: 'assistant', timestamp: 't', message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'curl -H "Authorization: Bearer abcdefghijklmnop"', description: 'Call the API' } }] } });
ok(st1.length === 1 && st1[0].kind === 'tool' && st1[0].tool === 'Bash' && !/abcdefghijklmnop/.test(st1[0].cmd), 'step: tool with masked cmd', JSON.stringify(st1));
eq(stepsOfLine({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }), [], 'step: slash-command lines dropped');
eq(stepsOfLine({ type: 'summary', x: 1 }), [], 'step: non-conversation lines dropped');

console.log('say template');
const A = (name, state, extra = {}) => ({ id: name, kind: 'worker', name, state, since: new Date().toISOString(), ...extra });
eq(sayFor([]), 'No agents right now.', 'empty');
eq(sayFor([A('a', 'idle', { kind: 'chat' })]), 'All quiet.', 'all quiet');
eq(sayFor([A('coder-1', 'needs-you', { waitingFor: 'permission to run tests.' })]), 'coder-1 needs you: permission to run tests.', 'one needs you');
eq(sayFor([A('a', 'needs-you'), A('b', 'needs-you')]), 'a and b need you.', 'two need you');
eq(sayFor(['a', 'b', 'c', 'd'].map(n => A(n, 'needs-you'))), 'Four agents need you.', 'four need you');
eq(sayFor([A('a', 'working', { doing: 'Reading feed.js' })]), 'a is working: Reading feed.js.', 'one working');
eq(sayFor([A('a', 'working'), A('b', 'working'), A('c', 'done')]), 'a and b are working. One finished today.', 'working + finished');
eq(sayFor([A('a', 'done'), A('b', 'done'), A('c', 'done')]), 'All three workers are done.', 'digest');
eq(sayFor([A('a', 'done'), A('b', 'done')]), 'Both workers are done.', 'digest of two');
eq(sayFor([A('a', 'failed')]), 'a failed.', 'failed');
eq(sayFor([A('a', 'working'), A('h', 'working', { kind: 'helper' })]), 'a is working.', 'helpers are not counted');
eq(totalsOf([A('a', 'working'), A('b', 'needs-you'), A('c', 'done'), A('h', 'working', { kind: 'helper' })]), { working: 1, needsYou: 1, idle: 0, done: 1, failed: 0, stopped: 0 }, 'totals skip helpers');

// ---------- helpers for the module tests ----------
function stubStudio(overview) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', d => b += d); req.on('end', () => {
      calls.push({ method: req.method, url: req.url, anima: req.headers['x-anima'], body: b });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/overview') return res.end(JSON.stringify(overview));
      if (req.method === 'POST' && /^\/api\/workers\/[^/]+\/[^/]+\/(stop|talk|attach)$/.test(req.url)) return res.end(JSON.stringify({ ok: true }));
      res.statusCode = 404; res.end('{}');
    });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, calls, url: `http://127.0.0.1:${srv.address().port}` })));
}
function mount(ag) {
  const readBody = req => new Promise((res, rej) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { rej(e); } }); });
  const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try { if (!(await ag.handle(req, res, u, readBody, json))) { res.writeHead(404); res.end(); } } catch (e) { json(res, 400, { error: e.message }); }
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
}
const req = async (base, p, { method = 'GET', body, headers = {} } = {}) => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
};
function snapshot(dir) {
  const out = {};
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { const s = fs.statSync(f); out[path.relative(dir, f)] = s.size + ':' + s.mtimeMs; } } };
  walk(dir); return out;
}
const overlaps = calls => {
  const open = new Set(); let bad = 0;
  for (const c of calls.sort((a, b) => a.ms - b.ms || (a.ev === 'end' ? -1 : 1))) { if (c.ev === 'start') { if (open.size) bad++; open.add(c.pid); } else open.delete(c.pid); }
  return bad;
};

// ---------- 2. the module on fixtures ----------
console.log('roster from fixtures');
const fx = makeFixtureClaude(path.join(TMP, 'fx'));
const studio = await stubStudio(fx.overview); cleanup.push(() => studio.srv.close());
const DATA = path.join(TMP, 'data'); fs.mkdirSync(DATA);
const before = snapshot(fx.dir);
const posts = [], msgs = [], said = [];
let gameFlag = false, quietOk = true, conf = {};
const env = { ...process.env, CLAUDE_CONFIG_DIR: fx.configDir, ANIMUS_CLAUDE_BIN: fx.bin, ANIMA_STUDIO_URL: studio.url, CLAUDE_CURSOR_URL: 'http://127.0.0.1:9', SHOWCASE_NO_LAUNCH: '1', ANIMUS_AGENTS_POLL: '200,400,800,150' };
const make = (extra = {}) => createAgents({ dataDir: DATA, log: () => {}, broadcast: m => msgs.push(m), activity: p => posts.push(p), quiet: { ok: () => quietOk, state: () => ({}) },
  game: () => gameFlag, env, getConf: () => conf, say: t => said.push(t), timer: false, ...extra });
let ag = make();
await ag.ready;
const R = () => ag.roster();
const byId = id => R().find(a => a.id === id);
const I = fx.ids;
eq(R().length, 11, '8 sessions + 2 helpers + 1 Studio worker starting (old helper hidden, stopped Studio worker left out)');
const busy = byId('s:' + I.chatBusy);
ok(busy && busy.kind === 'chat' && busy.state === 'working' && busy.name === 'feed-speed', 'busy chat: kind, state, -n name');
eq(busy && busy.doing, 'Reading feed.js', 'busy chat: doing from the last tool');
eq(busy && busy.task, 'Make the feed load faster and keep the scroll where it was.', 'busy chat: task is the first real prompt (slash command skipped)');
eq(busy && busy.model, 'claude-opus-5-5', 'busy chat: model from the transcript');
const helpers = R().filter(a => a.parent === 's:' + I.chatBusy);
eq(helpers.map(h => [h.kind, h.name, h.state]).sort(), [['helper', 'St 1 (explorer)', 'done'], ['helper', 'St 2 (verifier)', 'working']], 'helpers nested under their parent with names from meta');
ok(helpers.every(h => h.id.startsWith('u:' + I.chatBusy + ':')), 'helper ids u:<session>:<agent>');
const order = R().map(a => a.id); ok(helpers.every(h => order.indexOf(h.id) > order.indexOf('s:' + I.chatBusy)), 'helpers follow their parent');
const wait = byId('s:' + I.chatWaiting);
ok(wait && wait.state === 'needs-you' && /permission to run rm -rf dist/.test(wait.waitingFor), 'waiting chat: needs-you with waitingFor');
eq(wait && wait.name, 'beta chat', 'unnamed chat: project + chat');
eq(byId('s:' + I.chatIdle).state, 'idle', 'idle chat');
eq(byId('s:' + I.chatEnded).state, 'done', 'ended chat (no pid) is done');
const w = byId('s:' + I.worker);
ok(w && w.kind === 'worker' && w.studio && w.studio.project === 'alpha' && w.studio.role === 'Coder' && w.studio.color === '#7cc7ff', 'Studio worker matched by folder + name');
eq(w && w.doing, 'Wiring the roster into Studio', 'Studio worker: doing is Studio\'s status line');
eq(w && w.task, 'Wire the roster', 'Studio worker: task is Studio\'s task title');
ok(w && w.can.stop && w.can.talk && w.can.open, 'Studio worker: can stop, talk, open');
const starting = byId('w:alpha:tester-1');
ok(starting && starting.kind === 'worker' && starting.state === 'working' && starting.studio.worker === 'tester-1', 'a Studio worker the CLI does not list yet is shown');
ok(!byId('w:alpha:old-1'), 'a stopped Studio worker the CLI does not list is left out');
eq(byId('s:' + I.bgBlocked).state, 'needs-you', 'blocked background -> needs-you');
eq(byId('s:' + I.bgFailed).state, 'failed', 'failed background');
eq(byId('s:' + I.bgDone).state, 'done', 'done background');
eq(byId('s:' + I.bgBlocked).tokens, 12345, 'jobs garnish: tokens');
ok(!byId('s:' + I.chatBusy).can.stop && !byId('s:' + I.chatBusy).can.talk, 'chats are watch-only');
ok(!JSON.stringify(R()).includes('SECRETSECRET'), 'roster carries no secret');
eq(posts.length, 0, 'first run ever: nothing posted (seed only)');
ok(msgs.some(m => m.type === 'agents' && m.totals && Array.isArray(m.changed) && m.changed.length === 11), 'SSE {type:agents, totals, changed}');
eq(ag.stats().cliRuns, 1, 'one CLI run per refresh');

console.log('endpoints');
const m1 = await mount(ag); cleanup.push(() => m1.srv.close());
let r = await req(m1.base, '/api/agents');
ok(r.status === 200 && r.body.ok && r.body.agents.length === 11 && r.body.cli === 'ok', 'GET /api/agents');
eq(r.body.totals, { working: 3, needsYou: 2, idle: 1, done: 2, failed: 1, stopped: 0 }, 'totals');
ok(/^beta chat and publisher need you\. bumper failed\. (feed-speed|coder-1|tester-1), (feed-speed|coder-1|tester-1) and (feed-speed|coder-1|tester-1) are working\. One finished today\.$/.test(r.body.say), 'say sentence', r.body.say);
ok(ag.stats().watching && ag.stats().period === 200, 'a GET makes it "watching": 5 s period (scaled)');
r = await req(m1.base, '/api/agents/brief');
ok(r.body.ok && r.body.needs.length === 2 && r.body.active.length === 3 && Array.isArray(r.body.recent) && r.body.needs.every(x => x.canSend === false && x.title && x.ago && x.status === 'needs-you'), 'brief: needs/active/recent rows', JSON.stringify(r.body));
r = await req(m1.base, '/api/agents/agent?id=' + encodeURIComponent('s:' + I.chatBusy));
const d = r.body.agent;
ok(r.status === 200 && d && d.children.length === 2 && Array.isArray(d.steps) && d.steps.length > 0 && d.steps.length <= 30, 'detail: children and steps');
ok(d && d.card && typeof d.card.errors === 'number', 'detail: report card from agents-quality.mjs', JSON.stringify(d && d.card));
ok(d && d.taskFull.startsWith('Make the feed'), 'detail: full task');
ok(!JSON.stringify(r.body).includes('SECRETSECRET'), 'detail carries no secret');
r = await req(m1.base, '/api/agents/agent?id=s:nope'); eq(r.status, 404, 'detail: unknown id 404');
r = await req(m1.base, '/api/agents/agent?id=' + encodeURIComponent('s:' + I.chatBusy), { headers: { origin: 'http://evil.example' } }); eq(r.status, 403, 'detail: foreign origin 403');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.chatBusy, do: 'rate', value: 'up' }, headers: { origin: 'http://evil.example' } }); eq(r.status, 403, 'act: foreign origin 403');

// with agents-stream.mjs present (A2), the detail's steps and card come from it
if (fs.existsSync(path.join(APP, 'agents-stream.mjs'))) {
  const { createAgentsStream } = await import('../agents-stream.mjs');
  const stream = createAgentsStream({ log: () => {}, env, getConf: () => ({}) });
  const ags = make({ stream, dataDir: path.join(TMP, 'data-stream') }); fs.mkdirSync(path.join(TMP, 'data-stream'), { recursive: true });
  await ags.ready;
  const ds = await ags.detail('s:' + I.chatBusy);
  ok(ds && ds.steps.length > 0 && ds.steps.every(x => typeof x.at === 'number' || x.at === null) && ds.card && typeof ds.card.errors === 'number', 'with agents-stream: steps and card from it');
  ok(ds && !JSON.stringify(ds).includes('SECRETSECRET'), 'with agents-stream: no secret');
  const dh = await ags.detail('u:' + I.chatBusy + ':' + I.helperBusy);
  ok(dh && dh.steps.some(x => /renderFeed/.test(x.text)), 'with agents-stream: a helper\'s own steps');
  await ags.stop(); stream.stop();
}

console.log('actions');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.chatBusy, do: 'rate', value: 'up' } });
ok(r.status === 200 && r.body.rating === 'up' && byId('s:' + I.chatBusy).rating === 'up', 'rate up');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.chatBusy, do: 'stop', confirm: true } }); eq([r.status, r.body.error], [409, 'watch-only'], 'stop a chat: watch-only');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.chatBusy, do: 'talk', text: 'hi' } }); eq(r.status, 409, 'talk to a chat: watch-only');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 'u:' + I.chatBusy + ':' + I.helperBusy, do: 'stop', confirm: true } }); eq(r.status, 409, 'stop a helper: refused');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.bgBlocked, do: 'stop' } }); eq([r.status, r.body.error], [400, 'confirm'], 'stop without confirm: 400');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:nope', do: 'stop', confirm: true } }); eq(r.status, 404, 'act: unknown id 404');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.bgBlocked, do: 'fly' } }); eq(r.status, 400, 'act: unknown verb 400');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.bgBlocked, do: 'stop', confirm: true } });
ok(r.status === 200 && r.body.via === 'cli', 'stop a plain background agent through the CLI');
ok(fx.calls().some(c => c.ev === 'start' && c.args.join(' ') === 'stop ' + I.bgBlockedId), 'CLI got "stop <id>"');
ok(await until(() => byId('s:' + I.bgBlocked).state === 'stopped'), 'roster shows it stopped after the act');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.worker, do: 'stop', confirm: true } });
ok(r.status === 200 && r.body.via === 'studio' && studio.calls.some(c => c.method === 'POST' && c.url === '/api/workers/alpha/coder-1/stop' && c.anima === '1'), 'stop a Studio worker through Studio\'s API');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.worker, do: 'talk', text: 'Use the icy colours.' } });
ok(r.status === 200 && studio.calls.some(c => c.url === '/api/workers/alpha/coder-1/talk' && JSON.parse(c.body).text === 'Use the icy colours.'), 'talk to a Studio worker through Studio');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.worker, do: 'open' } });
ok(r.status === 200 && studio.calls.some(c => c.url === '/api/workers/alpha/coder-1/attach'), 'open a Studio worker through Studio');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.bgFailed, do: 'open' } });
ok(r.status === 200 && r.body.dry === true, 'open a plain background agent (no launch in tests)');
r = await req(m1.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.bgFailed, do: 'talk', text: 'x' } }); eq(r.status, 409, 'talk to a non-Studio worker: refused');

console.log('changes, feed posts, spoken lines');
posts.length = 0; msgs.length = 0;
conf = { speak: true };
const list = fx.readControl().agents;
const set = (sid, patch) => { const a = list.find(x => x.sessionId === sid); for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete a[k]; else a[k] = v; } };
set(I.chatIdle, { status: 'waiting', waitingFor: 'your answer' });
set(I.bgDone, {});                                                          // unchanged
const newSid = '33333333-cccc-4ccc-8ccc-000000000001';
list.push({ kind: 'background', id: 'c0de0009', sessionId: newSid, cwd: fx.work.gamma, startedAt: new Date().toISOString(), pid: 300, state: 'working', status: 'busy', name: 'docs-bot' });
fx.setAgents(list);
await ag.refresh();
const kinds = posts.map(p => p.ref.agent + ' ' + p.ref.kind).sort();
eq(kinds, ['s:' + I.chatIdle + ' needs-you', 's:' + newSid + ' start'].sort(), 'posts: a chat now needs you, a new worker started');
ok(posts.every(p => p.type === 'worker' && p.id.startsWith('a:worker:') && p.ref.agent && p.title && p.text), 'posts are worker posts with ref.agent');
ok(!posts.some(p => p.ref.agent === 's:' + I.worker), 'no post for Studio\'s own worker (Studio logs it)');
ok(!posts.some(p => /Make the feed|quiet\.mjs/.test(JSON.stringify(p))), 'posts carry no transcript text');
const ch = msgs.find(m => m.type === 'agents');
ok(ch && ch.changed.some(a => a.id === 's:' + I.chatIdle) && !ch.changed.some(a => a.id === 's:' + I.bgDone), 'SSE changed lists only what changed');
eq(said, ['beta chat needs you.'], 'spoken: once for needs-you (speak on, quiet ok)');
posts.length = 0;
await ag.refresh();
eq(posts.length, 0, 'same state again: no second post');
set(newSid, { state: 'done', status: undefined, pid: undefined }); fx.setAgents(list);
set(I.worker, {});
await ag.refresh();
eq(posts.map(p => p.ref.kind), ['done'], 'worker done: one post');
// restart: the state file keeps what was posted
await ag.stop(); posts.length = 0;
ag = make(); await ag.ready;
eq(posts.length, 0, 'after a restart: nothing posted again');
eq(byId('s:' + I.chatBusy).rating, 'up', 'rating kept across a restart');
ok(byId('s:' + I.chatIdle).since && Date.parse(byId('s:' + I.chatIdle).since) <= Date.now(), 'since kept');

console.log('quiet gate on spoken lines');
said.length = 0; quietOk = false;
set(I.chatBusy, { status: 'waiting', waitingFor: 'a question' }); fx.setAgents(list);
await ag.refresh();
eq(said.length, 0, 'busy: nothing spoken');
conf = {};
set(I.bgFailed, {}); set(newSid, { state: 'failed' }); fx.setAgents(list);
await ag.refresh();
eq(said.length, 0, 'speak off (the default): nothing spoken');
quietOk = true;

console.log('CLI trouble');
fx.setStub({ mode: 'fail' }); await ag.refresh();
ok(ag.stats().cli === 'error' && R().length >= 10, 'CLI fails: last roster kept');
fx.setStub({ mode: 'garbage' }); await ag.refresh();
ok(ag.stats().cli === 'unreadable' && R().length >= 10, 'CLI prints garbage: last roster kept');
fx.setStub({ mode: 'ok', banner: 'Update available!\n' }); await ag.refresh();
ok(ag.stats().cli === 'ok', 'a banner before the JSON is skipped');
await ag.stop();
const ag2 = createAgents({ dataDir: path.join(TMP, 'data2'), env: { ...env, ANIMUS_CLAUDE_BIN: path.join(TMP, 'no-such-claude') }, timer: false });
fs.mkdirSync(path.join(TMP, 'data2'), { recursive: true });
await ag2.ready;
ok(['missing', 'error'].includes(ag2.stats().cli) && ag2.roster().some(a => a.id === 'w:alpha:tester-1'), 'no CLI: Studio workers still listed', ag2.stats().cli);
await ag2.stop();

console.log('one spawn at a time');
fs.writeFileSync(fx.callsLog, '');
fx.setStub({ delay: 120, mode: 'ok', banner: '' });
ag = make();
await ag.ready;
const m2 = await mount(ag); cleanup.push(() => m2.srv.close());
await Promise.all([
  ...Array.from({ length: 6 }, () => ag.refresh()),
  req(m2.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.bgDone, do: 'stop', confirm: true } }),
  ...Array.from({ length: 5 }, () => req(m2.base, '/api/agents/hook', { method: 'POST', body: { session_id: 'x', hook_event_name: 'Stop' } })),
  req(m2.base, '/api/agents/act', { method: 'POST', body: { id: 's:' + I.chatEnded, do: 'stop', confirm: true } }),
]);
await sleep(600);
await ag.refresh();
let calls = fx.calls();
eq(overlaps(calls), 0, `no two CLI calls overlapped (${calls.filter(c => c.ev === 'start').length} calls)`);
ok(calls.filter(c => c.ev === 'start' && c.args[0] === 'agents').length <= 5, 'concurrent refreshes join one run (hooks debounced)', String(calls.filter(c => c.ev === 'start').length));

console.log('hook is a hint');
fs.writeFileSync(fx.callsLog, '');
r = await req(m2.base, '/api/agents/hook', { method: 'POST', body: { session_id: 'forged', hook_event_name: 'Notification', notification_type: 'permission_prompt' } });
ok(r.status === 200 && r.body.ok, 'hook answers at once');
ok(await until(() => fx.calls().some(c => c.ev === 'end' && c.args.length === 0) && fx.calls().some(c => c.args[0] === 'agents'), 2000), 'hook triggers one refresh');
ok(!R().some(a => a.id.includes('forged')), 'a forged hook adds nothing');
await ag.stop();

console.log('poll periods');
ag = make({ timer: true }); await ag.ready;
eq(ag.stats().period, 400, 'nobody watching: base period');
await ag.handle({ method: 'GET', headers: {} }, { writeHead() {}, end() {} }, new URL('http://x/api/agents'), null, () => {});
eq(ag.stats().period, 200, 'watching: watch period');
gameFlag = true; eq(ag.stats().period, 800, 'game: game period wins');
gameFlag = false;
fs.writeFileSync(fx.callsLog, ''); fx.setStub({ delay: 0 });
await sleep(1500);
const watched = fx.calls().filter(c => c.ev === 'start').length;
gameFlag = true; fs.writeFileSync(fx.callsLog, ''); await sleep(1500);
const inGame = fx.calls().filter(c => c.ev === 'start').length;
gameFlag = false;
ok(watched >= 4 && inGame <= 3 && watched > inGame, `polls in 1.5 s: watching ${watched}, game ${inGame}`);
await ag.stop();
fs.writeFileSync(fx.callsLog, ''); await sleep(500);
eq(fx.calls().length, 0, 'stop(): no polls after');

console.log('nothing written outside DATA');
const after = snapshot(fx.dir);
const changedFiles = Object.keys({ ...before, ...after }).filter(k => before[k] !== after[k]);
eq(changedFiles.sort(), ['calls.log', 'control.json'].sort(), 'fixture tree: only the stub\'s own files changed');
eq(fs.readdirSync(DATA).sort(), ['agents-state.json'], 'DATA holds only agents-state.json');
const stateText = fs.readFileSync(path.join(DATA, 'agents-state.json'), 'utf8');
ok(!/Make the feed|quiet\.mjs|SECRET|rm -rf/.test(stateText), 'state file holds no transcript text');

// ---------- 3. through the real server: ping stays fast while polling ----------
console.log('real server: ping while polling');
const big = makeFixtureClaude(path.join(TMP, 'big'));
{
  const lst = big.readControl().agents;
  const pad = JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'y'.repeat(2000) }] } }) + '\n';
  const chunk = pad.repeat(500);
  for (let i = 0; i < 40; i++) {
    const sid = `44444444-dddd-4ddd-8ddd-${String(i).padStart(12, '0')}`;
    const d2 = path.join(big.projects, slugOf(big.work.alpha)); fs.mkdirSync(d2, { recursive: true });
    const f = path.join(d2, sid + '.jsonl');
    fs.writeFileSync(f, JSON.stringify({ type: 'user', message: { content: 'Task ' + i } }) + '\n');
    for (let k = 0; k < 2; k++) fs.appendFileSync(f, chunk);              // ~2 MB each
    lst.push({ kind: 'interactive', sessionId: sid, cwd: big.work.alpha, startedAt: new Date().toISOString(), pid: 1000 + i, status: i % 3 ? 'idle' : 'busy', name: 'bulk-' + i });
  }
  big.setAgents(lst); big.setStub({ delay: 150 });
}
const port = await new Promise(r => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const SDATA = path.join(TMP, 'sdata'); fs.mkdirSync(SDATA);
const child = spawn(process.execPath, [path.join(APP, 'showcase.mjs')], { env: { ...process.env, SHOWCASE_PORT: String(port), SHOWCASE_DATA: SDATA, SHOWCASE_GAME_URL: 'http://127.0.0.1:9/game',
  SHOWCASE_NO_LAUNCH: '1', SHOWCASE_SKIP_PARTS: 'quiet,mind', CLAUDE_CONFIG_DIR: big.configDir, ANIMUS_CLAUDE_BIN: big.bin, ANIMA_STUDIO_URL: studio.url,
  CLAUDE_CURSOR_URL: 'http://127.0.0.1:9', ANIMA_HUB_URL: 'http://127.0.0.1:9', ANIMUS_AGENTS_POLL: '250,1000,2000,200' }, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
cleanup.push(() => { try { child.kill(); } catch {} });
const B = `http://127.0.0.1:${port}`;
ok(await until(async () => { try { return (await fetch(B + '/api/ping')).ok; } catch { return false; } }, 8000), 'server up');
r = await req(B, '/api/agents');
ok(r.status === 200 && r.body.agents.filter(a => a.kind !== 'helper').length >= 48, 'GET /api/agents through showcase.mjs', r.status + ' ' + (r.body && r.body.agents && r.body.agents.length));
const times = [];
const t0 = Date.now();
while (Date.now() - t0 < 3000) {
  const s = performance.now(); await fetch(B + '/api/ping').then(x => x.json()); times.push(performance.now() - s);
  if (times.length % 10 === 0) await req(B, '/api/agents');      // keep watching
  await sleep(15);
}
times.sort((a, b) => a - b);
const runs = big.calls().filter(c => c.ev === 'start' && c.args[0] === 'agents').length;
ok(runs >= 4, `CLI polled during the window (${runs} runs)`);
ok(times[times.length - 1] < 100, `ping max ${times[times.length - 1].toFixed(1)} ms over ${times.length} pings (p50 ${times[times.length >> 1].toFixed(1)} ms)`);
eq(overlaps(big.calls()), 0, 'server: no overlapping CLI calls');
r = await req(B, '/api/agents/agent?id=' + encodeURIComponent('s:' + big.ids.chatBusy));
ok(r.status === 200 && r.body.agent.children.length === 2 && r.body.agent.steps.length > 0, 'server: GET /api/agents/agent');
r = await req(B, '/api/agents/brief', { headers: { origin: 'http://evil.example' } }); eq(r.status, 403, 'server: foreign origin refused on the brief');
r = await req(B, '/api/agents/hook', { method: 'POST', body: { hook_event_name: 'Stop' } }); eq(r.status, 200, 'server: plain hook POST passes');
child.kill('SIGTERM');
await until(() => child.exitCode !== null, 3000);
ok(fs.existsSync(path.join(SDATA, 'agents-state.json')), 'server: state saved in DATA on exit');

for (const c of cleanup) { try { c(); } catch {} }
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
