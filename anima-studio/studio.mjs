#!/usr/bin/env node
// Anima Studio: one hub for the Claude workers in all your projects.
// Thin layer over Claude Code's own background agents (claude --bg / agents / stop / logs).
// Zero npm dependencies. Node 20+.
//
//   node studio.mjs                 start the Studio server (127.0.0.1:8772)
//   node studio.mjs init <folder>   get a project ready (creates <folder>/.anima, registers it)
//   node studio.mjs status [folder] print a one-line summary
//
// The roster of running agents comes from Animus (GET http://127.0.0.1:8774/api/agents, or ANIMUS_URL / config "animusUrl")
// when it answers, so only one process polls `claude agents`; Studio polls the CLI itself only when Animus is not up.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = process.env.ANIMA_STUDIO_HOME || HERE;
const CONFIG_FILE = path.join(HOME, 'config.json');
const PROJECTS_FILE = path.join(HOME, 'projects.json');
const UI_FILE = path.join(HERE, 'ui', 'index.html');

const DEFAULT_CONFIG = {
  port: 8772,
  animaName: 'Anima',
  roots: [],
  maxWorkersGlobal: 4,
  gameProbe: 'http://127.0.0.1:8768/game',
  sayUrl: '',
  claudePath: '',
};
const DEFAULT_ROLES = [
  { id: 'coder', label: 'Coder', color: '#4F7CFF', brief: 'Writes and fixes code.' },
  { id: 'art', label: 'Art', color: '#E0559B', brief: 'Makes images, models, sounds and other assets.' },
  { id: 'tester', label: 'Tester', color: '#2DB37C', brief: 'Runs things, checks they work, reports bugs.' },
  { id: 'planner', label: 'Planner', color: '#E6A23C', brief: 'Breaks goals into tasks and keeps the board tidy.' },
];
const MODELS = new Set(['haiku', 'sonnet', 'opus', 'fable']);
const EFFORTS = new Set(['low', 'medium', 'high']);
const PERMS = new Set(['default', 'acceptEdits', 'plan', 'auto']); // never bypassPermissions
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,23}$/;
const TASK_RE = /^t-\d{4,6}$/;

// ---------- small helpers ----------
const now = () => new Date().toISOString();
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return d; } };
const writeJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n'); };
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
const clip = (s, n = 140) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function config() {
  const c = { ...DEFAULT_CONFIG, ...readJSON(CONFIG_FILE, {}) };
  if (!c.roots.length) {
    const guess = ['D:\\Projects', path.join(os.homedir(), 'Projects'), path.join(os.homedir(), 'projects')];
    c.roots = guess.filter((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } }).slice(0, 1);
  }
  return c;
}
function registry() { return readJSON(PROJECTS_FILE, { v: 1, current: null, projects: [] }); }
function saveRegistry(r) { writeJSON(PROJECTS_FILE, r); }

// ---------- finding the claude CLI (run claude.exe directly; never through a shell) ----------
let CLAUDE = null;
function claudeBin() {
  if (CLAUDE) return CLAUDE;
  const c = config();
  if (c.claudePath && fs.existsSync(c.claudePath)) return (CLAUDE = c.claudePath);
  if (process.platform !== 'win32') return (CLAUDE = 'claude');
  let hits = [];
  try { hits = execFileSync('where.exe', ['claude'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).filter(Boolean); } catch {}
  for (const h of hits) if (h.toLowerCase().endsWith('.exe')) return (CLAUDE = h);
  for (const h of hits) {
    const dir = path.dirname(h);
    const cand = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (fs.existsSync(cand)) return (CLAUDE = cand);
  }
  const local = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
  if (fs.existsSync(local)) return (CLAUDE = local);
  throw new Error('Could not find claude.exe. Set "claudePath" in ' + CONFIG_FILE);
}
function claude(args, cwd, timeout = 60000) {
  return new Promise((resolve) => {
    execFile(claudeBin(), args, { cwd, timeout, windowsHide: true, maxBuffer: 8 << 20, env: { ...process.env, NO_COLOR: '1' } },
      (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') }));
  });
}

// ---------- project folder (.anima) ----------
const A = (p, ...x) => path.join(p, '.anima', ...x);

const WORKER_MD = `# Anima worker protocol

You are a worker in this project's Anima Studio. Your name, role and task id are in your first message.
Keep everything short. The user reads one line at a time.

1. Your task is \`.anima/tasks/<task id>.json\`. On start set its "status" to "doing" and "worker" to your name.
2. After each meaningful step, overwrite \`.anima/status/<your name>.json\` with
   {"state":"working","task":"<task id>","text":"<one plain line: what you are doing now>","seen":<last inbox id you read>}
   Use the Read, Write and Edit tools for every file in .anima (never shell commands for them: those ask the user for permission).
3. Before each step, read \`.anima/inbox/<your name>.jsonl\` (one JSON message per line, newest last) if it exists, act on any message
   with an id above your "seen", and update "seen".
4. If you need the user (a decision, a login, something only they can do), set state "needs-you" and put ONE short question in "text", then stop.
5. When the task is finished, set the task "status" to "review" with a one-line "note", set your state to "done", then stop.
6. Only write your own status file and your own task. Never start other workers or change other workers' files.
7. Never bypass permissions. If a tool is blocked, set "needs-you" and say what you need.
`;
const GITIGNORE = 'workers.json\nlog.jsonl\ninbox/\nstatus/\n';
const CLAUDE_MD_LINE = 'Anima workers: if you were started as an Anima worker, follow .anima/WORKER.md.';

function initProject(folder) {
  const p = path.resolve(folder);
  if (!fs.statSync(p).isDirectory()) throw new Error('Not a folder: ' + p);
  const made = [];
  const ensure = (rel, content) => {
    const f = A(p, rel);
    if (fs.existsSync(f)) return;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
    made.push(rel);
  };
  const name = path.basename(p);
  ensure('studio.json', { v: 1, id: slug(name), name, created: now().slice(0, 10),
    defaults: { model: 'sonnet', effort: 'medium', permissionMode: 'auto', maxWorkers: 3 } });
  ensure('roles.json', { roles: DEFAULT_ROLES });
  ensure('WORKER.md', WORKER_MD);
  ensure('.gitignore', GITIGNORE);
  for (const d of ['tasks', 'status', 'inbox']) fs.mkdirSync(A(p, d), { recursive: true });
  const cm = path.join(p, 'CLAUDE.md');
  const cur = fs.existsSync(cm) ? fs.readFileSync(cm, 'utf8') : '';
  if (!cur.includes('.anima/WORKER.md')) {
    fs.writeFileSync(cm, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + (cur ? '\n' : '') + CLAUDE_MD_LINE + '\n');
    made.push('CLAUDE.md line');
  }
  const r = registry();
  const studio = readJSON(A(p, 'studio.json'), {});
  let entry = r.projects.find((x) => path.resolve(x.path).toLowerCase() === p.toLowerCase());
  if (!entry) {
    let id = studio.id || slug(name);
    while (r.projects.some((x) => x.id === id)) id += '-2';
    entry = { id, name: studio.name || name, path: p, addedAt: now() };
    r.projects.push(entry);
  }
  r.current = entry.id;
  saveRegistry(r);
  return { project: entry, made };
}

function projectById(id) {
  const r = registry();
  return r.projects.find((x) => x.id === id) || (id ? null : r.projects.find((x) => x.id === r.current)) || null;
}
const roles = (p) => readJSON(A(p.path, 'roles.json'), { roles: DEFAULT_ROLES }).roles;
const studioCfg = (p) => readJSON(A(p.path, 'studio.json'), {});
const workersFile = (p) => A(p.path, 'workers.json');
const loadWorkers = (p) => readJSON(workersFile(p), { workers: [] }).workers;
const saveWorkers = (p, w) => writeJSON(workersFile(p), { workers: w });

function tasks(p) {
  const dir = A(p.path, 'tasks');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^t-\d+\.json$/.test(f)); } catch {}
  return files.map((f) => readJSON(path.join(dir, f), null)).filter(Boolean).sort((a, b) => a.id.localeCompare(b.id));
}
function newTask(p, { title, role, detail }) {
  const all = tasks(p);
  const n = all.reduce((m, t) => Math.max(m, parseInt(t.id.slice(2), 10) || 0), 0) + 1;
  const t = { id: 't-' + String(n).padStart(4, '0'), title: clip(title, 120), detail: String(detail || ''), status: 'todo',
    role: role || null, worker: null, created: now(), updated: now(), note: '' };
  writeJSON(A(p.path, 'tasks', t.id + '.json'), t);
  log(p, { who: 'you', type: 'task', task: t.id, text: t.title });
  return t;
}
function patchTask(p, id, patch) {
  if (!TASK_RE.test(id)) throw httpErr(400, 'bad task id');
  const f = A(p.path, 'tasks', id + '.json');
  const t = readJSON(f, null);
  if (!t) throw httpErr(404, 'no such task');
  for (const k of ['status', 'role', 'note', 'title', 'detail', 'worker']) if (k in patch) t[k] = patch[k];
  t.updated = now();
  writeJSON(f, t);
  return t;
}
function log(p, e) {
  const line = JSON.stringify({ ts: now(), ...e }) + '\n';
  try { fs.appendFileSync(A(p.path, 'log.jsonl'), line); } catch {}
  emit('log', { project: p.id, ...e });
}
function tailLog(p, n = 50) {
  try {
    const lines = fs.readFileSync(A(p.path, 'log.jsonl'), 'utf8').trim().split('\n');
    return lines.slice(-n).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}
function inbox(p, name) {
  try {
    return fs.readFileSync(A(p.path, 'inbox', name + '.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

// ---------- live state from the CLI ----------
// One process polls the CLI: Animus (anima-showcase/agents.mjs) when it is up, so Studio first asks it for its roster and only runs
// `claude agents` itself when Animus does not answer. The roster is read server-side (no Origin header, 127.0.0.1 only) and turned
// back into the CLI's shape, so derive() below reads both the same way.
let LIVE = []; // last roster, in the shape of `claude agents --json --all`
let LIVE_AT = 0;
let LIVE_FROM = 'none'; // 'animus' | 'cli' | 'none'
const ANIMUS_URL = () => String(process.env.ANIMUS_URL || config().animusUrl || 'http://127.0.0.1:8774').replace(/\/+$/, '');
// Animus folds Studio's own view into an agent's state (a Studio "needs you" or "failed" lifts the CLI's working/idle). Read back,
// that would echo forever, so for Studio's own workers:
//   - a needs-you whose reason is one of Studio's own status-file lines is Studio's echo, not the CLI's;
//   - a needs-you with Studio's permission line, or a failed, holds only while the transcript has not moved since it was first seen
//     (an agent that writes again is past the prompt, or was woken).
// Open issue for agents.mjs: carry the CLI's raw {state, status} on each Agent; then none of this is needed.
const PERMISSION_LINE = 'Waiting for your OK on a permission prompt. Press Open.';
const OWN_LINES = new Map(); // "<cwd>|<worker>" -> recent needs-you lines from status files (newest last)
const HELD_AT = new Map();   // "<cwd>|<worker>|<state>" -> the transcript's lastAt when that state was first seen
const wkey = (cwd, name) => path.resolve(String(cwd || '')).toLowerCase() + '|' + name;
function ownLine(p, w, line) {
  const k = wkey(p.path, w.name), l = OWN_LINES.get(k) || [];
  if (line && l[l.length - 1] !== line) { l.push(line); if (l.length > 6) l.shift(); OWN_LINES.set(k, l); }
}
const sameLine = (a, b) => { const n = (s) => String(s || '').replace(/…$/, '').replace(/\s+/g, ' ').trim().slice(0, 100); return !!n(a) && n(a) === n(b); };
function getLocalJSON(u, timeout = 1500) {
  return new Promise((resolve) => {
    let url; try { url = new URL(u); } catch { return resolve(null); }
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol !== 'http:') return resolve(null);
    // plain http.get: no Origin header, nothing but Host and Accept
    const req = http.get({ host: url.hostname, port: url.port || 80, path: url.pathname + url.search, headers: { accept: 'application/json' }, timeout }, (res) => {
      let b = ''; res.setEncoding('utf8');
      res.on('data', (d) => { b += d; if (b.length > 8e6) req.destroy(); });
      res.on('end', () => { if (res.statusCode !== 200) return resolve(null); try { resolve(JSON.parse(b)); } catch { resolve(null); } });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}
// one state that may be Studio's own echo: held while the transcript stays where it was when the state was first seen
function held(k, st, lastAt) {
  const key = k + '|' + st;
  if (!HELD_AT.has(key)) { HELD_AT.set(key, lastAt || ''); return true; }
  if (lastAt && HELD_AT.get(key) && lastAt !== HELD_AT.get(key)) { HELD_AT.delete(key); return false; }
  return true;
}
// Animus Agent -> the CLI's entry ({id: bgId, sessionId, cwd, name, state, status}); helpers and Studio-only entries are left out
function fromAnimus(list) {
  const out = [], seen = new Set();
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || a.kind === 'helper' || (!a.sessionId && !a.bgId)) continue;
    const k = a.studio ? wkey(a.cwd, a.studio.worker) : '';
    let s = a.state;
    if (k && s === 'needs-you') {
      if ((OWN_LINES.get(k) || []).some((l) => sameLine(l, a.waitingFor))) s = 'working';
      else if (sameLine(a.waitingFor, PERMISSION_LINE) && !held(k, 'needs-you', a.lastAt)) s = 'working';
      else seen.add(k + '|needs-you');
    }
    if (k && s === 'failed') { if (held(k, 'failed', a.lastAt)) seen.add(k + '|failed'); else s = 'working'; }
    let state, status;
    if (s === 'working') { state = 'working'; status = 'busy'; }
    else if (s === 'needs-you') { state = 'blocked'; status = 'waiting'; }
    else if (s === 'idle') { state = 'idle'; status = 'idle'; }
    else if (s === 'done') { state = 'done'; status = 'idle'; }
    else if (s === 'failed') { state = 'failed'; }
    else continue;                                         // stopped: as if the CLI no longer listed it
    out.push({ id: a.bgId || undefined, sessionId: a.sessionId || undefined, cwd: a.cwd || '', name: a.name || '', kind: a.kind === 'worker' ? 'background' : 'interactive',
      state, status, waitingFor: state === 'blocked' ? a.waitingFor || '' : undefined, startedAt: a.startedAt || undefined, from: 'animus' });
  }
  for (const key of HELD_AT.keys()) if (!seen.has(key)) HELD_AT.delete(key);
  return out;
}
async function pollAgents() {
  const j = await getLocalJSON(ANIMUS_URL() + '/api/agents');
  if (j && j.ok && Array.isArray(j.agents) && j.cli === 'ok') { LIVE = fromAnimus(j.agents); LIVE_AT = Date.now(); LIVE_FROM = 'animus'; return LIVE; }
  const r = await claude(['agents', '--json', '--all'], os.homedir(), 30000);
  if (!r.ok) return LIVE;
  try { const s = r.out.slice(r.out.indexOf('[')); LIVE = JSON.parse(s); LIVE_AT = Date.now(); LIVE_FROM = 'cli'; } catch {}
  return LIVE;
}
function liveFor(w) { return LIVE.find((a) => a.sessionId === w.sessionId) || (w.bgId && LIVE.find((a) => a.id === w.bgId)) || null; }

function derive(p, w) {
  const a = liveFor(w);
  const st = readJSON(A(p.path, 'status', w.name + '.json'), null);
  let state;
  if (w.stopped) state = 'stopped';
  else if (!a) state = Date.now() - (w.startedAt || 0) < 20000 ? 'starting' : 'stopped';
  else if (a.state === 'failed') state = 'failed';
  else if (a.state === 'blocked' || a.status === 'waiting') state = 'needs-you';
  else if (a.status === 'busy' || a.state === 'running' && a.status !== 'idle') state = 'running';
  else if (st && (st.state === 'needs-you' || st.state === 'blocked')) state = 'needs-you';
  else if (st && st.state === 'done') state = 'done';
  else if (a.status === 'idle') state = 'idle';
  else state = 'running';
  if (state === 'running' && st && st.state === 'needs-you') state = 'needs-you';
  let line = st ? clip(st.text) : w.lastLine || '';
  if (state === 'needs-you' && a && (a.state === 'blocked' || a.status === 'waiting') && !(st && st.state === 'needs-you')) line = PERMISSION_LINE;
  if (st && (st.state === 'needs-you' || st.state === 'blocked')) ownLine(p, w, clip(st.text));
  return { ...w, state, cli: a ? { state: a.state, status: a.status } : null, line, seen: st ? st.seen || 0 : 0, statusAt: st ? st.ts : null };
}
function projectWorkers(p) { return loadWorkers(p).map((w) => derive(p, w)); }

// remember transitions, deliver queued messages to idle workers
const LAST = new Map();
async function tick() {
  await pollAgents();
  for (const p of registry().projects) {
    if (!fs.existsSync(A(p.path))) continue;
    for (const w of projectWorkers(p)) {
      const key = p.id + '/' + w.name;
      const prev = LAST.get(key);
      const sig = w.state + '|' + w.line;
      if (prev !== sig) {
        LAST.set(key, sig);
        if (prev !== undefined) {
          const type = { 'needs-you': 'needs-you', done: 'done', failed: 'failed', running: 'progress' }[w.state] || w.state;
          log(p, { who: w.name, type, task: w.task, text: w.line });
          emit('worker', { project: p.id, worker: w });
          if (w.state === 'needs-you' && prev.split('|')[0] !== 'needs-you') announce(`${w.name} needs you. ${w.line}`);
        }
      }
      // queued messages: worker went idle/done/needs-you with unread inbox
      const box = inbox(p, w.name);
      const lastId = box.length ? box[box.length - 1].id : 0;
      if (lastId > (w.inboxSent || 0) && ['idle', 'done', 'needs-you'].includes(w.state)) await wake(p, w.name, lastId);
    }
  }
}

// ---------- speaking through Anima (optional) ----------
async function inGame() {
  const u = config().gameProbe;
  if (!u) return false;
  try { const r = await fetch(u, { signal: AbortSignal.timeout(800) }); return (await r.text()).trim() === '1'; } catch { return false; }
}
const HELD = [];
async function announce(text) {
  const u = config().sayUrl;
  if (!u) return;
  if (await inGame()) { HELD.push(text); return; }
  const msg = HELD.length ? HELD.splice(0).concat(text).join(' ') : text;
  try { await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: msg, source: { entry: 'cloud-chat', cwd: 'cloud:Anima Studio|' } }), signal: AbortSignal.timeout(3000) }); } catch {}
}

// ---------- worker actions ----------
function httpErr(code, msg) { const e = new Error(msg); e.code = code; return e; }
function countRunning() {
  let n = 0;
  for (const p of registry().projects) for (const w of projectWorkers(p)) if (['starting', 'running', 'idle', 'needs-you', 'done'].includes(w.state) && liveFor(w)) n++;
  return n;
}
const firstPrompt = (name, role, tid) => `You are Anima worker ${name} (role: ${role}). Read .anima/WORKER.md, then do task ${tid} in .anima/tasks/${tid}.json.`;
const wakePrompt = (name) => `New message for ${name} in .anima/inbox/${name}.jsonl. Read it, act on it, and update your status file.`;

async function startWorker(p, { role = 'coder', task, name, model, effort, permissionMode }) {
  const sc = studioCfg(p);
  const d = sc.defaults || {};
  const rl = roles(p).find((r) => r.id === role);
  if (!rl) throw httpErr(400, 'unknown role ' + role);
  const ws = loadWorkers(p);
  const live = projectWorkers(p).filter((w) => !['stopped', 'failed'].includes(w.state));
  if (live.length >= (d.maxWorkers || 3)) throw httpErr(409, `This project already has ${live.length} workers. Stop one first.`);
  if (countRunning() >= config().maxWorkersGlobal) throw httpErr(409, 'All worker slots are busy. Stop one first.');
  let t = task && TASK_RE.test(task) ? tasks(p).find((x) => x.id === task) : null;
  if (!t) t = newTask(p, { title: task || `${rl.label} work`, role });
  if (!name) { let i = 1; while (ws.some((w) => w.name === `${role}-${i}`)) i++; name = `${role}-${i}`; }
  if (!NAME_RE.test(name)) throw httpErr(400, 'bad worker name');
  const m = MODELS.has(model) ? model : (MODELS.has(rl.model) ? rl.model : d.model || 'sonnet');
  const e = EFFORTS.has(effort) ? effort : (d.effort || 'medium');
  const pm = PERMS.has(permissionMode) ? permissionMode : (PERMS.has(d.permissionMode) ? d.permissionMode : 'auto');
  const r = await claude(['--bg', '-n', name, '--model', m, '--effort', e, '--permission-mode', pm, firstPrompt(name, role, t.id)], p.path);
  const id = (r.out.match(/backgrounded\s*·\s*([0-9a-f]{8})/) || [])[1];
  if (!id) throw httpErr(500, 'claude did not start: ' + clip(r.err || r.out, 300));
  await pollAgents();
  const a = LIVE.find((x) => x.id === id);
  const w = { name, role, task: t.id, bgId: id, sessionId: a ? a.sessionId : null, model: m, startedAt: Date.now(), inboxSent: 0, stopped: false };
  const rest = ws.filter((x) => x.name !== name);
  saveWorkers(p, [...rest, w]);
  patchTask(p, t.id, { worker: name, status: t.status === 'todo' ? 'doing' : t.status, role });
  log(p, { who: name, type: 'start', task: t.id, text: t.title });
  emit('worker', { project: p.id });
  return derive(p, w);
}
function findWorker(p, name) {
  const ws = loadWorkers(p);
  const w = ws.find((x) => x.name === name);
  if (!w) throw httpErr(404, 'no worker ' + name);
  return { ws, w };
}
async function stopWorker(p, name) {
  const { ws, w } = findWorker(p, name);
  if (w.bgId) await claude(['stop', w.bgId], p.path);
  w.stopped = true;
  saveWorkers(p, ws);
  log(p, { who: name, type: 'stop', task: w.task, text: 'stopped' });
  emit('worker', { project: p.id });
  return derive(p, w);
}
// resume = stop (if alive) then `claude --bg --resume <sessionId> <prompt>`; keeps the same id
async function wake(p, name, upTo) {
  const { ws, w } = findWorker(p, name);
  if (!w.sessionId) throw httpErr(409, 'worker has no session yet');
  await pollAgents();
  if (liveFor(w)) await claude(['stop', w.bgId || w.sessionId.slice(0, 8)], p.path);
  const box = inbox(p, name);
  const prompt = box.length && (upTo || box[box.length - 1].id) > (w.inboxSent || 0) ? wakePrompt(name) : `Continue your task. Re-read .anima/WORKER.md and .anima/tasks/${w.task}.json.`;
  const r = await claude(['--bg', '--resume', w.sessionId, prompt], p.path);
  const id = (r.out.match(/backgrounded\s*·\s*([0-9a-f]{8})/) || [])[1];
  if (!id) throw httpErr(500, 'could not wake ' + name + ': ' + clip(r.err || r.out, 200));
  w.bgId = id; w.stopped = false; w.inboxSent = box.length ? box[box.length - 1].id : 0; w.startedAt = Date.now();
  saveWorkers(p, ws);
  emit('worker', { project: p.id });
  return derive(p, w);
}
async function talk(p, name, text, from = 'you', interrupt = false) {
  const targets = name === 'all' ? loadWorkers(p).filter((w) => !w.stopped).map((w) => w.name) : [name];
  const out = [];
  for (const n of targets) {
    const { w } = findWorker(p, n);
    const box = inbox(p, n);
    const id = (box.length ? box[box.length - 1].id : 0) + 1;
    fs.mkdirSync(A(p.path, 'inbox'), { recursive: true });
    fs.appendFileSync(A(p.path, 'inbox', n + '.jsonl'), JSON.stringify({ id, ts: now(), from, text: String(text).slice(0, 4000) }) + '\n');
    log(p, { who: from, type: 'msg', task: w.task, text: `to ${n}: ${clip(text, 100)}` });
    const d = derive(p, w);
    if (interrupt || d.state !== 'running') { out.push(await wake(p, n, id)); }
    else out.push({ ...d, queued: true });
  }
  return out;
}
async function removeWorker(p, name) {
  const { ws, w } = findWorker(p, name);
  if (w.bgId) { await claude(['stop', w.bgId], p.path); await claude(['rm', w.bgId], p.path); }
  saveWorkers(p, ws.filter((x) => x.name !== name));
  log(p, { who: name, type: 'remove', task: w.task, text: 'removed' });
  emit('worker', { project: p.id });
  return { removed: name };
}
// opens the worker's real Claude Code screen in its own terminal window (only when asked, never in a game)
async function attach(p, name) {
  const { w } = findWorker(p, name);
  if (await inGame()) return { deferred: true };
  if (!w.bgId) throw httpErr(409, 'worker is not running');
  const child = spawn(claudeBin(), ['attach', w.bgId], { cwd: p.path, detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return { opened: name };
}
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b[\]PX^_][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b./g, '');
async function workerLogs(p, name) {
  const { w } = findWorker(p, name);
  const r = await claude(['logs', w.bgId], p.path, 20000);
  const lines = stripAnsi(r.out).split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  // keep the assistant's own lines (⏺ ...) and the text right after them
  const said = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*⏺/.test(l)) {
      let s = l.replace(/^\s*⏺\s*/, '');
      for (let j = i + 1; j < lines.length && /^\s{2,}\S/.test(lines[j]) && !/^\s*⎿/.test(lines[j]); j++) s += ' ' + lines[j].trim();
      said.push(clip(s, 400));
    }
  }
  return { name, lines: said.slice(-30) };
}

// ---------- summaries and the voice router (no LLM, so it costs nothing) ----------
function summary(p) {
  const ws = projectWorkers(p).filter((w) => w.state !== 'stopped');
  if (!ws.length) return `${p.name}: no workers right now.`;
  const parts = ws.map((w) => {
    if (w.state === 'needs-you') return `${w.name} needs you${w.line ? ': ' + w.line : ''}`;
    if (w.state === 'done') return `${w.name} is done`;
    if (w.state === 'failed') return `${w.name} failed`;
    if (w.state === 'idle') return `${w.name} is waiting`;
    return `${w.name} is ${w.line ? w.line.charAt(0).toLowerCase() + w.line.slice(1) : 'working'}`;
  });
  return `${p.name}: ${ws.length} worker${ws.length > 1 ? 's' : ''}. ` + parts.join('. ') + '.';
}
function matchWorker(p, words) {
  const ws = projectWorkers(p);
  const byName = ws.find((w) => words.includes(w.name) || words.includes(w.name.replace(/-/g, ' ')));
  if (byName) return byName;
  const rl = roles(p).find((r) => new RegExp(`\\b(${r.id}|${r.label.toLowerCase()})\\b`).test(words));
  if (!rl) return null;
  return ws.filter((w) => w.role === rl.id).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0] || null;
}
async function voice(text, projectId) {
  const raw = String(text || '').trim();
  const s = raw.toLowerCase().replace(/^(hey|hi|ok)\s+\w+[,.!]?\s*/, '').replace(/[?.!]+$/, '');
  const r = registry();
  let m;
  if ((m = s.match(/^(?:switch|go|change) to (?:the )?(.+?)(?: project)?$/))) {
    const q = slug(m[1]);
    const hit = r.projects.find((x) => x.id === q) || r.projects.find((x) => x.id.includes(q) || slug(x.name).includes(q));
    if (!hit) return { say: `I can't find a project called ${m[1]}.`, action: 'none' };
    r.current = hit.id; saveRegistry(r); emit('project', { project: hit.id });
    return { say: `Switched to ${hit.name}.`, action: 'switch', project: hit.id };
  }
  if (/^(open|show)( me)? (the )?studio/.test(s)) return { say: 'Opening the studio.', action: 'open', url: `http://127.0.0.1:${config().port}/` };
  const p = projectById(projectId) || projectById(null);
  if (!p) return { say: 'No project is ready yet. Say get ready for it in a project first.', action: 'none' };
  if (/(what('| i)?s|what are).*(doing|up to|going on)|^status|how are (my|the) workers/.test(s)) return { say: summary(p), action: 'summary' };
  if ((m = s.match(/^(?:start|spin up|add|make)(?: a| an| another)? (?:(\w+) )?worker(?: on| for| to)? ?(.*)$/))) {
    const role = roles(p).find((x) => x.id === m[1] || x.label.toLowerCase() === m[1])?.id || 'coder';
    try { const w = await startWorker(p, { role, task: m[2] || undefined }); return { say: `Started ${w.name}.`, action: 'start', worker: w.name }; }
    catch (e) { return { say: e.message, action: 'none' }; }
  }
  if ((m = s.match(/^(?:stop|pause|kill)(?: the)? (.+?)(?: worker)?$/))) {
    if (/^(all|everyone|everything)( workers)?$/.test(m[1])) {
      for (const w of loadWorkers(p).filter((x) => !x.stopped)) await stopWorker(p, w.name);
      return { say: 'Stopped all workers.', action: 'stop' };
    }
    const w = matchWorker(p, m[1]);
    if (!w) return { say: `I can't find a ${m[1]} worker.`, action: 'none' };
    await stopWorker(p, w.name); return { say: `Stopped ${w.name}.`, action: 'stop', worker: w.name };
  }
  if ((m = raw.match(/^(?:(?:hey|hi|ok)\s+\w+[,.!]?\s*)?(?:tell|ask|message)(?: the)? ([\w-]+(?: worker)?)\s*(?:to |that |,|:)?\s*(.+)$/i))) {
    const who = m[1].toLowerCase().replace(/ worker$/, '');
    if (/^(everyone|all|everybody)$/.test(who)) { await talk(p, 'all', m[2], 'anima'); return { say: 'Told everyone.', action: 'talk' }; }
    const w = matchWorker(p, who);
    if (!w) return { say: `I can't find a ${who} worker.`, action: 'none' };
    const [res] = await talk(p, w.name, m[2], 'anima');
    return { say: res.queued ? `${w.name} is busy. I left the message for them.` : `Told ${w.name}.`, action: 'talk', worker: w.name };
  }
  return { say: '', action: 'unknown' };
}

// ---------- events (SSE) ----------
const CLIENTS = new Set();
function emit(type, data) { const s = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of CLIENTS) c.write(s); }

// ---------- HTTP ----------
function projectList() {
  const r = registry();
  const c = config();
  const known = new Set(r.projects.map((x) => path.resolve(x.path).toLowerCase()));
  const list = r.projects.map((x) => {
    const ws = fs.existsSync(A(x.path)) ? projectWorkers(x) : [];
    return { ...x, ready: fs.existsSync(A(x.path, 'studio.json')), active: ws.filter((w) => !['stopped', 'failed'].includes(w.state)).length,
      needsYou: ws.filter((w) => w.state === 'needs-you').length };
  });
  for (const root of c.roots) {
    let names = [];
    try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[._]/.test(d.name)).map((d) => d.name); } catch {}
    for (const n of names) {
      const fp = path.join(root, n);
      if (known.has(path.resolve(fp).toLowerCase())) continue;
      list.push({ id: null, name: n, path: fp, ready: false, active: 0, needsYou: 0 });
    }
  }
  return { current: r.current, animaName: c.animaName, projects: list };
}
// read-only: every registered project at once (workers, task counts per column, latest activity), needs-you first
const STATE_RANK = { 'needs-you': 0, failed: 1, running: 2, starting: 3, idle: 4, done: 5, stopped: 6 };
function overview() {
  const list = projectList();
  const projects = [];
  for (const x of list.projects) {
    if (!x.id) continue;
    const ready = fs.existsSync(A(x.path, 'studio.json'));
    const ts = ready ? tasks(x) : [];
    const rs = ready ? roles(x) : [];
    const byId = new Map(ts.map((t) => [t.id, t]));
    const ws = (ready ? projectWorkers(x) : []).map((w) => {
      const rl = rs.find((r) => r.id === w.role) || {};
      const t = byId.get(w.task);
      return { name: w.name, role: w.role, roleLabel: rl.label || w.role, roleColor: rl.color || '', model: w.model, task: w.task,
        taskTitle: t ? t.title : '', state: w.state, line: w.line, statusAt: w.statusAt || null, startedAt: w.startedAt || null };
    }).sort((a, b) => (STATE_RANK[a.state] ?? 9) - (STATE_RANK[b.state] ?? 9));
    const col = { todo: 0, doing: 0, review: 0, done: 0 };
    for (const t of ts) col[t.status === 'blocked' ? 'todo' : t.status] = (col[t.status === 'blocked' ? 'todo' : t.status] || 0) + 1;
    const log = ready ? tailLog(x, 6) : [];
    const count = (s) => ws.filter((w) => w.state === s).length;
    projects.push({ id: x.id, name: x.name, path: x.path, ready, current: x.id === list.current,
      roles: rs.map((r) => ({ id: r.id, label: r.label, color: r.color })), workers: ws, tasks: col, taskCount: ts.length,
      needsYou: count('needs-you'), running: count('running') + count('starting'), failed: count('failed'), done: count('done'),
      active: ws.filter((w) => !['stopped', 'failed'].includes(w.state)).length, stopped: count('stopped'),
      log, lastAt: log.length ? log[log.length - 1].ts : null, summary: ready ? summary(x) : '' });
  }
  projects.sort((a, b) => (b.needsYou > 0) - (a.needsYou > 0) || (b.failed > 0) - (a.failed > 0) || b.active - a.active ||
    String(b.lastAt || '').localeCompare(String(a.lastAt || '')) || a.name.localeCompare(b.name));
  const sum = (k) => projects.reduce((n, p) => n + p[k], 0);
  return { animaName: list.animaName, current: list.current, liveAt: LIVE_AT, liveFrom: LIVE_FROM,
    totals: { projects: projects.length, active: sum('active'), running: sum('running'), needsYou: sum('needsYou'), failed: sum('failed'), done: sum('done'),
      review: projects.reduce((n, p) => n + p.tasks.review, 0), todo: projects.reduce((n, p) => n + p.tasks.todo, 0) },
    projects, notReady: list.projects.filter((x) => !x.id).map((x) => ({ name: x.name, path: x.path })) };
}
function body(req) {
  return new Promise((res, rej) => {
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > 1e6) req.destroy(); });
    req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch { rej(httpErr(400, 'bad json')); } });
  });
}
function send(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); }
function needP(id) { const p = projectById(id); if (!p) throw httpErr(404, 'no such project'); return p; }

async function route(req, res) {
  const u = new URL(req.url, 'http://x');
  const seg = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const M = req.method;
  const port = config().port;
  // only our own page or local tools may change things
  if (M !== 'GET') {
    const okHost = [`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host);
    if (!okHost || req.headers['x-anima'] !== '1') return send(res, 403, { error: 'forbidden' });
  }
  if (M === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(fs.readFileSync(UI_FILE));
  }
  if (seg[0] !== 'api') return send(res, 404, { error: 'not found' });
  const [, a, b, c, d] = seg;
  if (a === 'health') return send(res, 200, { ok: true, game: await inGame(), workers: countRunning(), liveAt: LIVE_AT, liveFrom: LIVE_FROM });
  if (a === 'events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write('retry: 3000\n\n'); CLIENTS.add(res); req.on('close', () => CLIENTS.delete(res)); return;
  }
  if (a === 'projects' && !b && M === 'GET') return send(res, 200, projectList());
  if (a === 'overview' && !b && M === 'GET') return send(res, 200, overview());
  if (a === 'projects' && !b && M === 'POST') {
    const { path: fp } = await body(req);
    const roots = config().roots.map((r) => path.resolve(r).toLowerCase());
    const rp = path.resolve(String(fp || ''));
    if (!roots.some((r) => rp.toLowerCase().startsWith(r + path.sep)) && !registry().projects.some((x) => path.resolve(x.path).toLowerCase() === rp.toLowerCase()))
      throw httpErr(400, 'folder must be inside ' + config().roots.join(', '));
    const out = initProject(rp); emit('project', { project: out.project.id }); return send(res, 200, out);
  }
  if (a === 'current' && M === 'POST') {
    const { project } = await body(req); const p = needP(project); const r = registry(); r.current = p.id; saveRegistry(r); return send(res, 200, { current: p.id });
  }
  if (a === 'projects' && b && M === 'GET') {
    const p = needP(b);
    return send(res, 200, { project: p, studio: studioCfg(p), roles: roles(p), tasks: tasks(p), workers: projectWorkers(p), log: tailLog(p), summary: summary(p) });
  }
  if (a === 'workers' && !b && M === 'GET') {
    const ps = u.searchParams.get('project') ? [needP(u.searchParams.get('project'))] : registry().projects;
    return send(res, 200, ps.flatMap((p) => projectWorkers(p).map((w) => ({ project: p.id, ...w }))));
  }
  if (a === 'workers' && !b && M === 'POST') { const q = await body(req); return send(res, 200, await startWorker(needP(q.project), q)); }
  if (a === 'workers' && b && c) {
    const p = needP(b);
    if (d === 'logs' && M === 'GET') return send(res, 200, await workerLogs(p, c));
    if (d === 'talk' && M === 'POST') { const q = await body(req); return send(res, 200, await talk(p, c, q.text, q.from || 'you', !!q.interrupt)); }
    if (d === 'stop' && M === 'POST') return send(res, 200, await stopWorker(p, c));
    if (d === 'resume' && M === 'POST') return send(res, 200, await wake(p, c));
    if (d === 'remove' && M === 'POST') return send(res, 200, await removeWorker(p, c));
    if (d === 'attach' && M === 'POST') return send(res, 200, await attach(p, c));
  }
  if (a === 'tasks' && !b && M === 'POST') { const q = await body(req); return send(res, 200, newTask(needP(q.project), q)); }
  if (a === 'tasks' && b && c && (M === 'PATCH' || M === 'POST')) { const q = await body(req); const t = patchTask(needP(b), c, q); emit('task', { project: b }); return send(res, 200, t); }
  if (a === 'summary') { const p = projectById(u.searchParams.get('project')); return send(res, 200, { say: p ? summary(p) : 'No project is ready yet.' }); }
  if (a === 'voice' && M === 'POST') { const q = await body(req); return send(res, 200, await voice(q.text, q.project)); }
  return send(res, 404, { error: 'not found' });
}

function serve() {
  const c = config();
  if (!fs.existsSync(CONFIG_FILE)) writeJSON(CONFIG_FILE, c);
  const srv = http.createServer((req, res) => route(req, res).catch((e) => send(res, e.code && e.code < 600 ? e.code : 500, { error: e.message })));
  srv.listen(c.port, '127.0.0.1', () => console.log(`Anima Studio on http://127.0.0.1:${c.port}`));
  let busy = false;
  const loop = async () => {
    if (!busy) { busy = true; try { await tick(); } catch (e) { console.error(e.message); } busy = false; }
    const game = await inGame();
    setTimeout(loop, game ? 60000 : CLIENTS.size ? 5000 : 30000);
  };
  loop();
}

// ---------- CLI ----------
const [cmd, arg] = process.argv.slice(2);
if (cmd === 'init') {
  const { project, made } = initProject(arg || process.cwd());
  const p = projectById(project.id);
  const live = fs.existsSync(A(p.path)) ? (await pollAgents(), projectWorkers(p).filter((w) => !['stopped', 'failed'].includes(w.state)).length) : 0;
  console.log(`Ready: ${project.name}${made.length ? '' : ' (already set up)'}`);
  console.log(`Workers: ${live} running · roles: ${roles(p).map((r) => r.id).join(', ')}`);
  console.log(`Studio: http://127.0.0.1:${config().port}`);
} else if (cmd === 'status') {
  await pollAgents();
  const p = arg ? registry().projects.find((x) => path.resolve(x.path).toLowerCase() === path.resolve(arg).toLowerCase()) : projectById(null);
  console.log(p ? summary(p) : 'No project is ready yet.');
} else {
  serve();
}
