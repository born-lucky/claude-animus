// Builds a fake Claude Code config dir and a stub `claude` CLI for the agents tests. Synthetic data only.
//
//   import { makeFixtureClaude } from './make-fixture-claude.mjs';
//   const fx = makeFixtureClaude(dir);   // -> { dir, configDir, bin, control, callsLog, work, ids, setAgents(list), setStub(patch), calls() }
//   node tools/make-fixture-claude.mjs <dir>     prints the paths as JSON
//
// The stub (fx.bin, a .mjs run with node; point ANIMUS_CLAUDE_BIN at it) answers:
//   claude agents --json --all   -> control.json "agents" (or garbage / a failure, by "mode")
//   claude stop <id>             -> marks that background agent stopped in control.json
//   claude attach <id>           -> exits at once
// Every call appends "start <ms> <pid> <args>" and "end <ms> <pid>" to calls.log, so a test can prove no two overlapped.
// "delay" (ms) in control.json makes each call slow.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const slug = cwd => String(cwd).replace(/[^A-Za-z0-9]/g, '-');
const line = o => JSON.stringify(o) + '\n';
const iso = ms => new Date(ms).toISOString();

const STUB = `#!/usr/bin/env node
// stub claude CLI (agents tests). No network, no real sessions.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const CONTROL = path.join(DIR, '..', 'control.json');
const LOG = path.join(DIR, '..', 'calls.log');
const args = process.argv.slice(2);
const now = () => Date.now();
fs.appendFileSync(LOG, 'start ' + now() + ' ' + process.pid + ' ' + args.join(' ') + '\\n');
const c = JSON.parse(fs.readFileSync(CONTROL, 'utf8'));
const done = code => { fs.appendFileSync(LOG, 'end ' + now() + ' ' + process.pid + '\\n'); process.exit(code); };
setTimeout(() => {
  if (args[0] === 'agents') {
    if (c.mode === 'fail') { process.stderr.write('boom\\n'); return done(2); }
    if (c.mode === 'garbage') { process.stdout.write('not json at all\\n'); return done(0); }
    process.stdout.write((c.banner || '') + JSON.stringify(c.agents || []) + '\\n');
    return done(0);
  }
  if (args[0] === 'stop') {
    const a = (c.agents || []).find(x => x.id === args[1]);
    if (!a) { process.stderr.write('no such agent\\n'); return done(1); }
    a.state = 'stopped'; delete a.status;
    fs.writeFileSync(CONTROL, JSON.stringify(c, null, 1));
    process.stdout.write('stopped ' + args[1] + '\\n'); return done(0);
  }
  if (args[0] === 'attach') return done(0);
  process.stderr.write('unknown command\\n'); done(1);
}, Number(c.delay) || 0);
`;

export function makeFixtureClaude(dir, { now = Date.now() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const configDir = path.join(dir, 'config');
  const work = path.join(dir, 'work');
  const projects = path.join(configDir, 'projects');
  const binDir = path.join(dir, 'bin');
  for (const d of [configDir, projects, binDir, path.join(work, 'alpha'), path.join(work, 'beta'), path.join(work, 'gamma')]) fs.mkdirSync(d, { recursive: true });
  const alpha = path.join(work, 'alpha'), beta = path.join(work, 'beta'), gamma = path.join(work, 'gamma');

  const ids = {
    chatBusy: '11111111-aaaa-4aaa-8aaa-000000000001',
    chatWaiting: '11111111-aaaa-4aaa-8aaa-000000000002',
    chatIdle: '11111111-aaaa-4aaa-8aaa-000000000003',
    worker: '22222222-bbbb-4bbb-8bbb-000000000001',     // a Studio worker (coder-1 in alpha)
    bgDone: '22222222-bbbb-4bbb-8bbb-000000000002',
    bgFailed: '22222222-bbbb-4bbb-8bbb-000000000003',
    bgBlocked: '22222222-bbbb-4bbb-8bbb-000000000004',
    chatEnded: '11111111-aaaa-4aaa-8aaa-000000000004',
    helperDone: 'a1f0000000000001',
    helperBusy: 'a1f0000000000002',
    bgWorker: 'c0de0001', bgDoneId: 'c0de0002', bgFailedId: 'c0de0003', bgBlockedId: 'c0de0004',
  };
  const t = k => iso(now - k * 60000);

  // ---- transcripts ----
  const write = (cwd, sid, lines, mtimeAgoMin = 0) => {
    const d = path.join(projects, slug(cwd));
    fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, sid + '.jsonl');
    fs.writeFileSync(f, lines.map(line).join(''));
    const m = (now - mtimeAgoMin * 60000) / 1000; fs.utimesSync(f, m, m);
    return f;
  };
  const user = (sid, cwd, text, at) => ({ type: 'user', sessionId: sid, cwd, timestamp: at, message: { role: 'user', content: text } });
  const said = (sid, text, at, model = 'claude-opus-5-5') => ({ type: 'assistant', sessionId: sid, timestamp: at, message: { role: 'assistant', model, content: [{ type: 'text', text }] } });
  const tool = (sid, name, input, at, id) => ({ type: 'assistant', sessionId: sid, timestamp: at, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name, input }] } });
  const result = (sid, id, text, at, err = false) => ({ type: 'user', sessionId: sid, timestamp: at, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: err }] } });
  const blob = { type: 'summary', huge: 'x'.repeat(300 * 1024) };       // a large non-conversation line: must be skipped

  const files = {};
  files.chatBusy = write(alpha, ids.chatBusy, [
    { type: 'system', content: 'session start' },
    user(ids.chatBusy, alpha, '<command-name>/clear</command-name>', t(30)),
    user(ids.chatBusy, alpha, 'Make the feed load faster and keep the scroll where it was.', t(29)),
    said(ids.chatBusy, 'Looking at the feed first.', t(28)),
    blob,
    tool(ids.chatBusy, 'Bash', { command: 'export KEY=sk-ant-api03-SECRETSECRETSECRET && npm test', description: 'Run the tests with key sk-ant-api03-SECRETSECRETSECRET' }, t(5), 'tu1'),
    result(ids.chatBusy, 'tu1', 'ok 12 tests', t(4)),
    tool(ids.chatBusy, 'Agent', { description: 'St 2 (verifier)', prompt: 'check it' }, t(3), 'tu2'),
    result(ids.chatBusy, 'tu2', 'done', t(2)),
    tool(ids.chatBusy, 'Read', { file_path: path.join(alpha, 'ui', 'feed.js') }, t(1), 'tu3'),
  ], 0);
  // helpers of the busy chat
  const sub = path.join(projects, slug(alpha), ids.chatBusy, 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(sub, `agent-${ids.helperDone}.meta.json`), JSON.stringify({ description: 'St 1 (explorer)', agentType: 'Explore', model: 'claude-haiku-5-5', finished: true }));
  fs.writeFileSync(path.join(sub, `agent-${ids.helperDone}.jsonl`), [user('h1', alpha, 'Find where the feed renders.', t(20)), said('h1', 'It renders in feed.js.', t(19), 'claude-haiku-5-5')].map(line).join(''));
  fs.writeFileSync(path.join(sub, `agent-${ids.helperBusy}.meta.json`), JSON.stringify({ description: 'St 2 (verifier)', agentType: 'general-purpose', model: 'claude-opus-5-5' }));
  fs.writeFileSync(path.join(sub, `agent-${ids.helperBusy}.jsonl`), [user('h2', alpha, 'check it', t(3)), tool('h2', 'Grep', { pattern: 'renderFeed' }, t(1), 'hx')].map(line).join(''));
  // an old finished helper: older than a day, not shown
  const oldH = path.join(sub, 'agent-a1f0000000000009.jsonl');
  fs.writeFileSync(path.join(sub, 'agent-a1f0000000000009.meta.json'), JSON.stringify({ description: 'Old helper', finished: true }));
  fs.writeFileSync(oldH, line(user('h9', alpha, 'old', t(3000))));
  const old = (now - 3 * 86400000) / 1000; fs.utimesSync(oldH, old, old);

  files.chatWaiting = write(beta, ids.chatWaiting, [
    user(ids.chatWaiting, beta, 'Deploy the docs site.', t(15)),
    tool(ids.chatWaiting, 'Bash', { command: 'rm -rf dist && npm run build', description: 'Clean and build the docs' }, t(2), 'w1'),
  ], 2);
  files.chatIdle = write(beta, ids.chatIdle, [
    user(ids.chatIdle, beta, 'What does quiet.mjs do?', t(90)),
    said(ids.chatIdle, 'It decides whether Animus may pop up. It fails closed.', t(89)),
  ], 89);
  files.worker = write(alpha, ids.worker, [
    user(ids.worker, alpha, 'You are Anima worker coder-1 (role: coder). Read .anima/WORKER.md', t(12)),
    tool(ids.worker, 'Edit', { file_path: path.join(alpha, 'agents.mjs'), old_string: 'a', new_string: 'b' }, t(1), 'e1'),
  ], 1);
  files.bgDone = write(gamma, ids.bgDone, [user(ids.bgDone, gamma, 'Write the changelog.', t(50)), said(ids.bgDone, 'Changelog written.', t(40))], 40);
  files.bgFailed = write(gamma, ids.bgFailed, [user(ids.bgFailed, gamma, 'Bump the version.', t(45)), result(ids.bgFailed, 'x', 'Error: permission denied', t(44), true)], 44);
  files.bgBlocked = write(gamma, ids.bgBlocked, [user(ids.bgBlocked, gamma, 'Publish the package.', t(10)), tool(ids.bgBlocked, 'Bash', { command: 'npm publish' }, t(9), 'p1')], 9);

  // optional jobs garnish
  fs.mkdirSync(path.join(configDir, 'jobs', ids.bgBlockedId), { recursive: true });
  fs.writeFileSync(path.join(configDir, 'jobs', ids.bgBlockedId, 'state.json'), JSON.stringify({ detail: 'Waiting to publish', intent: 'Publish the package', tokens: 12345 }));

  // ---- the CLI's list ----
  const agents = [
    { kind: 'interactive', sessionId: ids.chatBusy, cwd: alpha, startedAt: t(30), pid: 101, status: 'busy', name: 'feed-speed' },
    { kind: 'interactive', sessionId: ids.chatWaiting, cwd: beta, startedAt: t(15), pid: 102, status: 'waiting', waitingFor: 'permission to run rm -rf dist' },
    { kind: 'interactive', sessionId: ids.chatIdle, cwd: beta, startedAt: t(90), pid: 103, status: 'idle' },
    { kind: 'interactive', sessionId: ids.chatEnded, cwd: gamma, startedAt: t(600) },
    { kind: 'background', id: ids.bgWorker, sessionId: ids.worker, cwd: alpha, startedAt: t(12), pid: 201, state: 'working', status: 'busy', name: 'coder-1' },
    { kind: 'background', id: ids.bgDoneId, sessionId: ids.bgDone, cwd: gamma, startedAt: t(50), state: 'done', name: 'changelog' },
    { kind: 'background', id: ids.bgFailedId, sessionId: ids.bgFailed, cwd: gamma, startedAt: t(45), state: 'failed', name: 'bumper' },
    { kind: 'background', id: ids.bgBlockedId, sessionId: ids.bgBlocked, cwd: gamma, startedAt: t(10), pid: 204, state: 'blocked', name: 'publisher' },
  ];
  const control = path.join(dir, 'control.json');
  fs.writeFileSync(control, JSON.stringify({ delay: 0, mode: 'ok', banner: '', agents }, null, 1));
  const bin = path.join(binDir, 'claude-stub.mjs');
  fs.writeFileSync(bin, STUB);
  try { fs.chmodSync(bin, 0o755); } catch {}
  const callsLog = path.join(dir, 'calls.log');
  fs.writeFileSync(callsLog, '');

  // Studio's /api/overview for the same PC
  const overview = { animaName: 'Anima', current: 'alpha', liveAt: now, totals: {}, notReady: [], projects: [
    { id: 'alpha', name: 'alpha', path: alpha, ready: true, roles: [{ id: 'coder', label: 'Coder', color: '#7cc7ff' }],
      workers: [
        { name: 'coder-1', role: 'coder', roleLabel: 'Coder', roleColor: '#7cc7ff', model: 'sonnet', task: 'T-1', taskTitle: 'Wire the roster', state: 'running', line: 'Wiring the roster into Studio', startedAt: now - 12 * 60000 },
        { name: 'tester-1', role: 'tester', roleLabel: 'Tester', roleColor: '#b7f0d0', model: 'haiku', task: 'T-2', taskTitle: 'Test the roster', state: 'starting', line: '', startedAt: now - 5000 },
        { name: 'old-1', role: 'coder', roleLabel: 'Coder', roleColor: '#7cc7ff', model: 'sonnet', task: 'T-0', taskTitle: 'Old', state: 'stopped', line: '', startedAt: now - 86400000 },
      ] },
  ] };

  const readControl = () => JSON.parse(fs.readFileSync(control, 'utf8'));
  return {
    dir, configDir, projects, bin, control, callsLog, work: { alpha, beta, gamma }, ids, files, overview, agents,
    setAgents(list) { const c = readControl(); c.agents = list; fs.writeFileSync(control, JSON.stringify(c, null, 1)); },
    setStub(patch) { fs.writeFileSync(control, JSON.stringify({ ...readControl(), ...patch }, null, 1)); },
    readControl,
    calls() {
      return fs.readFileSync(callsLog, 'utf8').split('\n').filter(Boolean).map(l => { const [ev, ms, pid, ...a] = l.split(' '); return { ev, ms: +ms, pid: +pid, args: a }; });
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node tools/make-fixture-claude.mjs <dir>'); process.exit(2); }
  const fx = makeFixtureClaude(path.resolve(dir));
  console.log(JSON.stringify({ configDir: fx.configDir, bin: fx.bin, control: fx.control, callsLog: fx.callsLog }, null, 1));
}
