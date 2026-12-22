// Animus Agents: the roster of every Claude session on this PC (read-only observer).
//
// Sources, each optional above the first:
//   1. `claude agents --json --all` (the official list): chats, background workers, their state.
//      One CLI spawn at a time, never overlapping. Every 5 s while someone watches the roster (a GET /api/agents in
//      the last 15 s), 30 s otherwise, 60 s while game() says busy; 1 s after a hook hint.
//   2. Studio's GET :8772/api/overview: role, colour, task title and status line for its own workers.
//   3. Transcript files in ${CLAUDE_CONFIG_DIR || ~/.claude}/projects/<slug>/<sessionId>.jsonl (tail and head only,
//      cached by size and time) for the "doing" line and the first prompt; <sessionId>/subagents/agent-<id>.meta.json
//      + .jsonl for helpers. ~/.claude/jobs/<bgId>/state.json is optional garnish.
// Nothing from a transcript is stored, logged or posted: it lives in memory and goes only to the page. Obvious
// secrets are masked. The one file written is DATA/agents-state.json (ratings, what was seen and announced).
//
//   createAgents({dataDir, log, broadcast, activity, quiet:{ok,state}, game, env, getConf, setConf, stream,
//                 sources:{studioUrl, cursorUrl, usage}, say?, clock?, timer?}) -> { handle, stop, refresh, roster, fileFor, ... }
//
//   GET  /api/agents                -> {ok, at, cli, say, totals:{working,needsYou,idle,done,failed,stopped}, agents:[Agent]}
//   GET  /api/agents/agent?id=      -> {ok, agent: Agent + {taskFull, card, children:[Agent], steps:[Step] (last 30)}}
//   GET  /api/agents/brief          -> {ok, say, needs, active, recent}   each {id,title,ago,status,canSend:false,kind,project}
//   POST /api/agents/act            {id, do:'stop'|'open'|'talk'|'rate', confirm?, text?, value?}
//   POST /api/agents/hook           a Claude Code hook payload; a hint only: it triggers a refresh, nothing else
//   SSE  {type:'agents', totals, changed:[Agent], gone:[id]}
//
//   Agent = { id:'s:<sessionId>'|'u:<sessionId>:<agentId>'|'w:<studioProject>:<worker>', parent, kind:'chat'|'worker'|'helper',
//             name, project, cwd, state:'working'|'needs-you'|'idle'|'done'|'failed'|'stopped', since, waitingFor, doing, task,
//             model, startedAt, lastAt, tokens, bgId, sessionId, studio:{project,worker,role,color}|null, cursor:{color}|null,
//             rating, can:{stop,open,talk} }
//
// No dependencies. Node 18+.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createProfiles } from './agent-profiles.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TAIL_BYTES = 96 * 1024;          // the end of a transcript read for "doing" and steps
const HEAD_BYTES = 64 * 1024;          // the start, for the first prompt
const LINE_MAX = 256 * 1024;           // longer lines are skipped without parsing
const CLI_TIMEOUT = 30000;
const WATCH_MS = 15000;                // a GET /api/agents within this long means someone is watching
const HELPER_DAY = 24 * 3600 * 1000;   // helpers shown: unfinished, or written in the last day
const HELPERS_MAX = 12;                // per parent, newest first
const KEEP_SEEN = 7 * 24 * 3600 * 1000;
const STATES = ['working', 'needs-you', 'idle', 'done', 'failed', 'stopped'];
const SAFE_ARG = /^[A-Za-z0-9._:\/@=-]{1,200}$/;

// ---------- small pure helpers (exported for tests) ----------
const SECRET_RES = [
  [/\bsk-(?:ant-)?[A-Za-z0-9_-]{8,}/g, 'sk-•••'],
  [/\b(gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,})/g, 'gh•••'],
  [/\b(xox[abprs]-[A-Za-z0-9-]{8,})/g, 'xox•••'],
  [/\bAKIA[0-9A-Z]{12,}/g, 'AKIA•••'],
  [/\bAIza[0-9A-Za-z_-]{20,}/g, 'AIza•••'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{8,}/gi, '$1 •••'],
  [/\b((?:api[_-]?key|token|secret|password|passwd|pwd)\s*[=:]\s*)(["']?)[^\s"']{4,}\2/gi, '$1•••'],
  [/\b(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,})/g, 'jwt•••'],
];
export function mask(s) {
  let t = String(s == null ? '' : s);
  for (const [re, rep] of SECRET_RES) t = t.replace(re, rep);
  return t;
}
export const clip = (s, n = 140) => {
  const t = mask(String(s == null ? '' : s)).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};
export const slugOf = cwd => String(cwd || '').replace(/[^A-Za-z0-9]/g, '-');
const normPath = p => { if (!p) return ''; let r = path.resolve(String(p)).replace(/[\\/]+$/, ''); if (process.platform === 'win32') r = r.toLowerCase(); return r; };
const base = f => { const s = String(f || '').replace(/[\\/]+$/, ''); return s.split(/[\\/]/).pop() || s; };
const toMs = v => { if (v == null || v === '') return 0; if (typeof v === 'number') return v < 1e11 ? v * 1000 : v; const n = Date.parse(v); return Number.isFinite(n) ? n : 0; };
const iso = ms => ms ? new Date(ms).toISOString() : null;

// The state table: what `claude agents --json` says -> one of STATES. Studio's own view can only add "needs you"/"done".
export function stateOf(a, studioState) {
  const s = String(a && a.state || '').toLowerCase(), st = String(a && a.status || '').toLowerCase();
  let r;
  if (/^(failed|error|errored|crashed)$/.test(s)) r = 'failed';
  else if (/^(stopped|killed|cancell?ed|aborted)$/.test(s)) r = 'stopped';
  else if (/^(done|completed|complete|finished|exited|ended)$/.test(s)) r = 'done';
  else if (s === 'blocked' || st === 'waiting' || st === 'blocked' || (a && a.waitingFor)) r = 'needs-you';
  else if (st === 'busy' || st === 'working' || (/^(working|running|busy|active|starting)$/.test(s) && st !== 'idle')) r = 'working';
  else if (s === 'idle' || st === 'idle') r = 'idle';
  else if (a && a.pid == null && !s && !st) r = 'done';          // listed by --all, no process: the session has ended
  else r = 'idle';
  if (studioState === 'needs-you' && (r === 'working' || r === 'idle')) r = 'needs-you';
  else if (studioState === 'done' && r === 'idle') r = 'done';
  else if (studioState === 'failed' && (r === 'idle' || r === 'working')) r = 'failed';
  return r;
}

// one line for the newest tool call, by a fixed verb table
export function verbFor(name, input) {
  const i = input && typeof input === 'object' ? input : {};
  const file = base(i.file_path || i.notebook_path || i.path || '');
  switch (name) {
    case 'Read': return file ? `Reading ${file}` : 'Reading';
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return file ? `Editing ${file}` : 'Editing';
    case 'Write': return file ? `Writing ${file}` : 'Writing';
    case 'Bash': case 'PowerShell': {
      if (i.description) return clip(i.description, 100);
      const w = String(i.command || '').trim().split(/\s+/)[0];
      return w ? `Running ${clip(w, 40)}` : 'Running a command';
    }
    case 'Grep': return i.pattern ? `Searching for ${clip(i.pattern, 50)}` : 'Searching';
    case 'Glob': return i.pattern ? `Looking for ${clip(i.pattern, 50)}` : 'Looking for files';
    case 'WebFetch': { let h = ''; try { h = new URL(i.url).hostname.replace(/^www\./, ''); } catch {} return h ? `Reading ${h}` : 'Reading a web page'; }
    case 'WebSearch': return 'Searching the web';
    case 'Agent': case 'Task': return i.description ? `Started helper ${clip(i.description, 60)}` : 'Started a helper';
    case 'TodoWrite': return 'Updating its to-do list';
    case 'AskUserQuestion': return 'Asking you a question';
    case 'ExitPlanMode': return 'Showing you its plan';
    default: {
      const n = String(name || 'a tool').replace(/^mcp__[^_]+(?:_[^_]+)*?__/, '').replace(/_/g, ' ');
      return `Using ${clip(n, 40)}`;
    }
  }
}

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = n => (n >= 0 && n <= 10 ? NUM[n] : String(n));
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const names = list => list.length === 1 ? list[0] : list.length === 2 ? `${list[0]} and ${list[1]}` : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
const dayStart = now => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };

// The sentence Anima says about the roster. Built by template from facts only (no model, no cost).
export function sayFor(agents, now = Date.now()) {
  const top = (agents || []).filter(a => a && a.kind !== 'helper');
  const needs = top.filter(a => a.state === 'needs-you');
  const working = top.filter(a => a.state === 'working');
  const today = dayStart(now);
  const failed = top.filter(a => a.state === 'failed' && toMs(a.since || a.lastAt) >= today);
  const done = top.filter(a => a.state === 'done' && a.kind === 'worker' && toMs(a.since || a.lastAt) >= today);
  const parts = [];
  if (needs.length === 1) parts.push(`${needs[0].name} needs you${needs[0].waitingFor ? ': ' + clip(needs[0].waitingFor, 60).replace(/[.!?]+$/, '') : ''}.`);
  else if (needs.length > 1 && needs.length <= 3) parts.push(`${names(needs.map(a => a.name))} need you.`);
  else if (needs.length > 3) parts.push(`${cap(num(needs.length))} agents need you.`);
  if (failed.length === 1) parts.push(`${failed[0].name} failed.`);
  else if (failed.length > 1) parts.push(`${cap(num(failed.length))} failed today.`);
  if (working.length === 1) parts.push(`${working[0].name} is working${working[0].doing ? ': ' + clip(working[0].doing, 60).replace(/[.!?]+$/, '') : ''}.`);
  else if (working.length > 1 && working.length <= 3) parts.push(`${names(working.map(a => a.name))} are working.`);
  else if (working.length > 3) parts.push(`${cap(num(working.length))} agents are working.`);
  if (!needs.length && !working.length) {
    if (done.length === 1) parts.push(`${done[0].name} is done.`);
    else if (done.length === 2) parts.push(`Both workers are done.`);
    else if (done.length > 2) parts.push(`All ${num(done.length)} workers are done.`);
    else if (!failed.length) parts.push(top.length ? 'All quiet.' : 'No agents right now.');
  } else if (done.length) parts.push(`${cap(num(done.length))} finished today.`);
  return parts.join(' ');
}

export function totalsOf(agents) {
  const t = { working: 0, needsYou: 0, idle: 0, done: 0, failed: 0, stopped: 0 };
  for (const a of agents || []) {
    if (!a || a.kind === 'helper') continue;
    if (a.state === 'needs-you') t.needsYou++; else if (a.state in t) t[a.state]++;
  }
  return t;
}

// one transcript line -> steps (the same shape agents-stream.mjs and agents-quality.mjs use)
export function stepsOfLine(o) {
  if (!o || typeof o !== 'object' || (o.type !== 'user' && o.type !== 'assistant')) return [];
  const at = o.timestamp || null, m = o.message || {}, out = [];
  const content = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : Array.isArray(m.content) ? m.content : [];
  for (const b of content) {
    if (!b || typeof b !== 'object') continue;
    if (o.type === 'assistant' && b.type === 'text' && b.text && String(b.text).trim()) out.push({ at, kind: 'say', text: clip(b.text, 400) });
    else if (o.type === 'assistant' && b.type === 'tool_use') {
      const i = b.input && typeof b.input === 'object' ? b.input : {};
      const s = { at, kind: b.name === 'Agent' || b.name === 'Task' ? 'helper' : 'tool', text: verbFor(b.name, i), tool: String(b.name || ''), id: b.id || undefined };
      if (i.file_path || i.notebook_path) s.file = mask(String(i.file_path || i.notebook_path)).slice(0, 300);
      if (b.name === 'Bash' || b.name === 'PowerShell') s.cmd = clip(i.command, 300);
      if (s.kind === 'helper') s.kind = 'tool';                     // the card counts it as a tool call; text says "Started helper"
      out.push(s);
    } else if (o.type === 'user' && b.type === 'tool_result') {
      const raw = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map(x => x && x.text || '').join(' ') : '';
      const denied = /user (doesn't|does not) want to proceed|permission (to use|for) .* (was )?denied|was rejected by the user|The user rejected/i.test(raw);
      out.push({ at, kind: 'result', text: clip(raw.split('\n')[0], 200), ok: !b.is_error, id: b.tool_use_id || undefined, ...(denied ? { denied: true } : {}) });
    } else if (o.type === 'user' && b.type === 'text' && !o.isMeta && b.text && !/^\s*<(command-|local-command|system-reminder)/.test(b.text) && !/^Caveat:/.test(b.text)) {
      out.push({ at, kind: 'user', text: clip(b.text, 400) });
    }
  }
  return out;
}
// complete lines of a text chunk; the first is dropped when the chunk did not start at a line start
function linesOf(buf, fromStart) {
  const s = buf.toString('utf8');
  const parts = s.split('\n');
  if (!fromStart) parts.shift();
  if (parts.length && !s.endsWith('\n')) parts.pop();               // a line still being written
  const out = [];
  for (const l of parts) {
    if (!l || l.length > LINE_MAX || l[0] !== '{') continue;
    // only conversation lines matter; the rest can be large request blobs
    if (!/"type"\s*:\s*"(user|assistant)"/.test(l.slice(0, 4096)) && !/"type"\s*:\s*"(user|assistant)"/.test(l.slice(-4096))) continue;
    try { out.push(JSON.parse(l)); } catch {}
  }
  return out;
}
async function readRange(file, start, len) {
  const fh = await fsp.open(file, 'r');
  try { const b = Buffer.alloc(len); const { bytesRead } = await fh.read(b, 0, len, start); return b.subarray(0, bytesRead); }
  finally { await fh.close(); }
}

// ---------- the module ----------
export function createAgents(opts = {}) {
  const { dataDir, log = () => {}, broadcast = () => {}, activity = () => {}, quiet = null, game = () => false, env = process.env,
    getConf = () => ({}), setConf = null, stream = null, sources = {}, say = null, clock = Date.now, timer = true } = opts;
  const STATE_FILE = path.join(dataDir || os.tmpdir(), 'agents-state.json');
  const CONFIG_DIR = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const PROJECTS = path.join(CONFIG_DIR, 'projects');
  const JOBS = path.join(CONFIG_DIR, 'jobs');
  const STUDIO = String(sources.studioUrl || env.ANIMA_STUDIO_URL || 'http://127.0.0.1:8772').replace(/\/+$/, '');
  const CURSOR = String(sources.cursorUrl || env.CLAUDE_CURSOR_URL || 'http://127.0.0.1:47811').replace(/\/+$/, '');
  const conf = () => { try { const c = getConf() || {}; return typeof c === 'object' ? c : {}; } catch { return {}; } };
  // poll periods: watch, base, game (tests may scale them with ANIMUS_AGENTS_POLL="watch,base,game" in ms)
  const P = (() => { const v = String(env.ANIMUS_AGENTS_POLL || '').split(',').map(Number); return { watch: v[0] > 0 ? v[0] : 5000, base: v[1] > 0 ? v[1] : 30000, game: v[2] > 0 ? v[2] : 60000, hook: v[3] > 0 ? v[3] : 1000 }; })();

  // ---------- state file (only ids, states, times, ratings) ----------
  let st = { v: 1, ratings: {}, seen: {}, posted: {}, cloud: [] };
  let fresh = true;                                    // no state file yet: the first poll only seeds, it posts nothing
  try {
    const o = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (o && typeof o === 'object') { st = { ...st, ...o }; fresh = false; }
    for (const k of ['ratings', 'seen', 'posted']) if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
    if (!Array.isArray(st.cloud)) st.cloud = [];
  } catch {}
  let stTimer = null, stChain = Promise.resolve(), stSeq = 0;
  const saveState = () => {
    clearTimeout(stTimer);
    stTimer = setTimeout(writeState, 500); stTimer.unref?.();
  };
  const writeState = () => (stChain = stChain.then(async () => {
    if (!dataDir) return;
    const tmp = STATE_FILE + '.' + process.pid + '.' + (++stSeq) + '.tmp';
    try { await fsp.writeFile(tmp, JSON.stringify(st)); await fsp.rename(tmp, STATE_FILE); }
    catch (e) { log('agents: state save failed', e.code || e.message); try { await fsp.unlink(tmp); } catch {} }
  }));

  // ---------- the CLI: one spawn at a time ----------
  let cliChain = Promise.resolve(), cliBusy = 0, cliRuns = 0, bin = null, binAt = 0;
  const NO_LAUNCH = env.SHOWCASE_NO_LAUNCH === '1';
  function which(name) {
    return new Promise(res => execFile(process.platform === 'win32' ? 'where.exe' : 'which', [name], { timeout: 5000, windowsHide: true }, (e, out) =>
      res(e ? [] : String(out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean))));
  }
  // how to start the CLI without a shell: {cmd, pre:[...], verbatim?}
  function plan(file) {
    if (/\.(mjs|cjs|js)$/i.test(file)) return { cmd: process.execPath, pre: [file] };
    if (process.platform === 'win32' && /\.ps1$/i.test(file)) return { cmd: 'powershell.exe', pre: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file] };
    if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)) return { cmd: env.ComSpec || 'cmd.exe', pre: ['/d', '/s', '/c'], cmdFile: file };
    return { cmd: file, pre: [] };
  }
  async function findBin() {
    if (bin && clock() - binAt < 10 * 60000) return bin;
    binAt = clock();
    const want = env.ANIMUS_CLAUDE_BIN || conf().claudePath;
    if (want) return (bin = plan(String(want)));
    if (process.platform !== 'win32') { const hits = await which('claude'); return (bin = hits.length ? plan(hits[0]) : null); }
    const hits = await which('claude');
    const exe = hits.find(h => /\.exe$/i.test(h)); if (exe) return (bin = plan(exe));
    for (const h of hits) {
      const pkg = path.join(path.dirname(h), 'node_modules', '@anthropic-ai', 'claude-code');
      for (const c of [path.join(pkg, 'bin', 'claude.exe'), path.join(pkg, 'cli.js')]) if (fs.existsSync(c)) return (bin = plan(c));
    }
    const local = path.join(os.homedir(), '.local', 'bin', 'claude.exe'); if (fs.existsSync(local)) return (bin = plan(local));
    const shim = hits.find(h => /\.(cmd|bat)$/i.test(h)) || hits.find(h => /\.ps1$/i.test(h));
    return (bin = shim ? plan(shim) : null);
  }
  function cli(args, timeout = CLI_TIMEOUT) {
    const job = cliChain.then(async () => {
      if (!args.every(a => SAFE_ARG.test(a))) return { ok: false, out: '', err: 'unsafe argument', missing: false };
      const b = await findBin();
      if (!b) return { ok: false, out: '', err: 'claude not found', missing: true };
      let cmd = b.cmd, argv = [...b.pre, ...args], extra = {};
      if (b.cmdFile) { argv = [...b.pre, `""${b.cmdFile}" ${args.join(' ')}"`]; extra = { windowsVerbatimArguments: true }; }
      cliBusy++; cliRuns++;
      try {
        return await new Promise(res => execFile(cmd, argv, { timeout, windowsHide: true, maxBuffer: 16 << 20, cwd: os.homedir(), env: { ...env, NO_COLOR: '1' }, ...extra },
          (e, out, err) => res({ ok: !e, out: String(out || ''), err: String(err || (e && e.message) || ''), missing: !!(e && e.code === 'ENOENT') })));
      } finally { cliBusy--; }
    });
    cliChain = job.catch(() => {});
    return job;
  }
  function parseList(out) {
    const s = String(out || '').trim();
    for (const start of [s.indexOf('['), s.indexOf('{')].filter(i => i >= 0).sort((a, b) => a - b)) {
      try {
        const v = JSON.parse(s.slice(start));
        const list = Array.isArray(v) ? v : Array.isArray(v.agents) ? v.agents : Array.isArray(v.sessions) ? v.sessions : null;
        if (list) return list.filter(x => x && typeof x === 'object');
      } catch {}
    }
    return null;
  }

  // ---------- Studio and Claude Cursor (optional) ----------
  async function getJSON(url, headers = {}, ms = 1500) {
    try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(ms) }); if (!r.ok) return null; return await r.json(); } catch { return null; }
  }
  async function studioPost(pathname, body) {
    try {
      const r = await fetch(STUDIO + pathname, { method: 'POST', headers: { 'content-type': 'application/json', 'x-anima': '1' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(20000) });
      let o = null; try { o = await r.json(); } catch {}
      return { ok: r.ok, status: r.status, body: o };
    } catch (e) { return { ok: false, status: 502, body: { error: 'studio unreachable' } }; }
  }

  // ---------- transcripts (cached by size + mtime) ----------
  const fileIdx = new Map();               // sessionId -> transcript path
  let scannedAt = 0;
  const tcache = new Map();                // file -> {key, info}
  async function scanProjects() {
    if (clock() - scannedAt < 60000) return; scannedAt = clock();
    let dirs = []; try { dirs = await fsp.readdir(PROJECTS, { withFileTypes: true }); } catch { return; }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      let files = []; try { files = await fsp.readdir(path.join(PROJECTS, d.name)); } catch { continue; }
      for (const f of files) if (f.endsWith('.jsonl')) fileIdx.set(f.slice(0, -6), path.join(PROJECTS, d.name, f));
    }
  }
  async function fileForSession(sid, cwd) {
    if (!sid || !/^[\w-]{1,100}$/.test(sid)) return null;
    const known = fileIdx.get(sid);
    if (known) { try { await fsp.access(known); return known; } catch { fileIdx.delete(sid); } }
    if (cwd) { const f = path.join(PROJECTS, slugOf(cwd), sid + '.jsonl'); try { await fsp.access(f); fileIdx.set(sid, f); return f; } catch {} }
    await scanProjects();
    return fileIdx.get(sid) || null;
  }
  // {doing, doingAt, lastAt, task, size, model, steps (last 30, only when asked)}
  async function readTranscript(file, wantSteps = false) {
    let s; try { s = await fsp.stat(file); } catch { return null; }
    const key = s.size + ':' + s.mtimeMs;
    const c = tcache.get(file);
    if (c && c.key === key && (!wantSteps || c.info.steps)) return c.info;
    const info = { lastAt: s.mtimeMs, size: s.size, doing: '', doingAt: 0, task: '', model: '', steps: null, prompt: '' };
    try {
      const start = Math.max(0, s.size - TAIL_BYTES);
      const tail = linesOf(await readRange(file, start, s.size - start), start === 0);
      const steps = [];
      for (const o of tail) {
        if (o.type === 'assistant' && o.message && o.message.model && o.message.model !== '<synthetic>') info.model = String(o.message.model).slice(0, 60);
        for (const x of stepsOfLine(o)) steps.push(x);
      }
      for (let i = steps.length - 1; i >= 0; i--) {
        const x = steps[i];
        if (x.kind === 'tool' || x.kind === 'say') { info.doing = x.kind === 'say' ? clip(x.text.split(/(?<=[.!?])\s/)[0], 120) : x.text; info.doingAt = toMs(x.at); break; }
      }
      if (wantSteps) info.steps = steps.slice(-30);
      const head = c && c.info.prompt != null && c.headFor === s.ino ? c.info.prompt : null;
      if (head !== null) info.prompt = head;
      else {
        const h = linesOf(await readRange(file, 0, Math.min(s.size, HEAD_BYTES)), true);
        for (const o of h) { const u = stepsOfLine(o).find(x => x.kind === 'user'); if (u) { info.prompt = clip(u.text, 300); break; } }
        if (!info.prompt && start === 0) { const u = steps.find(x => x.kind === 'user'); if (u) info.prompt = clip(u.text, 300); }
      }
    } catch (e) { log('agents: transcript read failed', e.code || e.message); }
    tcache.set(file, { key, info, headFor: s.ino });
    return info;
  }
  async function readJobs(bgId) {
    if (!bgId || !/^[\w-]{1,64}$/.test(bgId)) return null;
    try { const o = JSON.parse(await fsp.readFile(path.join(JOBS, bgId, 'state.json'), 'utf8')); return o && typeof o === 'object' ? o : null; } catch { return null; }
  }
  async function readHelpers(file, parentId, parentState) {
    const dir = path.join(file.slice(0, -6), 'subagents');
    let names = []; try { names = await fsp.readdir(dir); } catch { return []; }
    const out = [];
    for (const n of names) {
      const m = /^agent-([\w-]{1,80})\.jsonl$/.exec(n); if (!m) continue;
      const f = path.join(dir, n);
      let s; try { s = await fsp.stat(f); } catch { continue; }
      let meta = {}; try { meta = JSON.parse(await fsp.readFile(path.join(dir, `agent-${m[1]}.meta.json`), 'utf8')) || {}; } catch {}
      const finished = meta.finished === true || meta.status === 'completed' || meta.status === 'done';
      if (finished && clock() - s.mtimeMs > HELPER_DAY) continue;
      out.push({ agentId: m[1], file: f, mtime: s.mtimeMs, meta, finished });
    }
    out.sort((a, b) => b.mtime - a.mtime);
    const res = [];
    for (const h of out.slice(0, HELPERS_MAX)) {
      const t = await readTranscript(h.file);
      const recent = clock() - h.mtime < 120000;
      const state = h.finished ? (meta_failed(h.meta) ? 'failed' : 'done') : recent && parentState !== 'stopped' && parentState !== 'failed' ? 'working' : parentState === 'done' || parentState === 'stopped' ? 'stopped' : 'idle';
      const desc = clip(h.meta.description || h.meta.name || '', 80);
      res.push({ id: `u:${parentId.slice(2)}:${h.agentId}`, parent: parentId, kind: 'helper', name: desc || clip(h.meta.agentType || 'helper', 40),
        project: '', cwd: '', state, waitingFor: '', doing: t ? t.doing : '', task: desc || (t ? clip(t.prompt, 160) : ''),
        model: clip(h.meta.model || (t && t.model) || '', 60), agentType: clip(h.meta.agentType || '', 40), startedAt: iso(toMs(h.meta.startedAt)) || null,
        lastAt: iso(h.mtime), tokens: null, bgId: null, sessionId: null, studio: null, cursor: null, _file: h.file });
    }
    return res;
  }
  const meta_failed = m => m && (m.failed === true || m.status === 'failed' || m.error);

  // ---------- one refresh ----------
  let roster = [], rosterAt = 0, cliState = 'unknown', refreshing = null, lastWatch = 0, nextTimer = null, stopped = false, hookTimer = null;
  const byId = () => new Map(roster.map(a => [a.id, a]));
  // who each agent is: picture, name, role, its own customization (agent-profiles.mjs; private data in DATA)
  const profiles = createProfiles({ dataDir: dataDir || os.tmpdir(), log });
  const pub = a => {
    const o = { ...a, rating: st.ratings[a.id] || null, can: canOf(a) }; delete o._file;
    let pr = null; try { pr = profiles.forAgent(a); } catch (e) { log('profile failed', e.message); }
    if (pr) o.profile = pr;
    return o;
  };
  const canOf = a => ({
    stop: a.kind === 'worker' && !['done', 'stopped', 'failed'].includes(a.state) && !!(a.studio || a.bgId),
    open: a.kind === 'worker' && !!(a.studio || a.bgId) && !['stopped'].includes(a.state),
    talk: a.kind === 'worker' && !!a.studio,
  });

  async function build() {
    const r = await cli(['agents', '--json', '--all']);
    let list = null;
    if (r.ok) { list = parseList(r.out); cliState = list ? 'ok' : 'unreadable'; if (!list) log('agents: CLI output not understood'); }
    else { cliState = r.missing ? 'missing' : 'error'; if (!r.missing) log('agents: CLI failed', clip(r.err, 120)); }
    const [ov, cur] = await Promise.all([getJSON(STUDIO + '/api/overview'), getJSON(CURSOR + '/state', { 'X-Claude-Cursor': '1' }, 600)]);
    // Studio's workers by "<cwd>|<name>"
    const sw = new Map(), swAll = [];
    if (ov && Array.isArray(ov.projects)) for (const p of ov.projects) for (const w of Array.isArray(p.workers) ? p.workers : []) {
      const x = { project: String(p.id || ''), projectName: String(p.name || ''), path: p.path || '', worker: String(w.name || ''), role: w.roleLabel || w.role || '', color: w.roleColor || '',
        state: w.state, line: w.line || '', taskTitle: w.taskTitle || '', model: w.model || '', startedAt: w.startedAt || null };
      sw.set(normPath(x.path) + '|' + x.worker, x); swAll.push(x);
    }
    const colors = new Map();
    if (cur && Array.isArray(cur.cursors)) for (const c of cur.cursors) if (c && c.agent && c.color) colors.set(String(c.agent).toLowerCase(), String(c.color).slice(0, 32));
    const out = [], used = new Set();
    const now = clock();
    for (const a of list || []) {
      const sid = String(a.sessionId || a.session_id || '').slice(0, 100);
      const bgId = a.id != null ? String(a.id).slice(0, 64) : null;
      if (!sid && !bgId) continue;
      const cwd = String(a.cwd || '');
      const kindRaw = String(a.kind || '').toLowerCase();
      const background = /background|bg|job|worker/.test(kindRaw) || (!kindRaw && !!bgId);
      const s = sw.get(normPath(cwd) + '|' + String(a.name || ''));
      if (s) used.add(s);
      const state = stateOf(a, s && s.state);
      const id = sid ? 's:' + sid : 'b:' + bgId;
      const file = sid ? await fileForSession(sid, cwd) : null;
      const t = file ? await readTranscript(file) : null;
      const jobs = background ? await readJobs(bgId) : null;
      const name = clip(a.name || (s && s.worker) || '', 60) || `${base(cwd) || 'Claude'} ${background ? 'worker' : 'chat'}`;
      const doing = clip(s && s.line, 140) || (t && t.doing) || clip(jobs && jobs.detail, 140) || '';
      const task = clip(s && s.taskTitle, 160) || (t && clip(t.prompt, 160)) || clip(jobs && jobs.intent, 160) || '';
      const wf = a.waitingFor ? (typeof a.waitingFor === 'string' ? a.waitingFor : a.waitingFor.reason || a.waitingFor.type || a.waitingFor.message || 'your answer') : '';
      out.push({ id, parent: null, kind: background ? 'worker' : 'chat', name, project: (s && s.projectName) || base(cwd), cwd: mask(cwd).slice(0, 300),
        state, waitingFor: state === 'needs-you' ? clip(wf || (s && s.state === 'needs-you' ? s.line : '') || 'your OK on a prompt', 120) : '',
        doing, task, model: clip(a.model || (s && s.model) || (t && t.model) || '', 60),
        startedAt: iso(toMs(a.startedAt)) || iso(toMs(s && s.startedAt)), lastAt: iso(Math.max(t ? t.lastAt : 0, toMs(a.updatedAt), toMs(a.lastActivityAt))) || iso(toMs(a.startedAt)),
        tokens: jobs && Number.isFinite(+jobs.tokens) ? +jobs.tokens : jobs && jobs.tokens && typeof jobs.tokens === 'object' ? jobs.tokens : null,
        bgId: background ? bgId : null, sessionId: sid || null, pid: Number.isInteger(a.pid) ? a.pid : null,
        studio: s ? { project: s.project, worker: s.worker, role: s.role, color: s.color } : null,
        cursor: colors.get(name.toLowerCase()) ? { color: colors.get(name.toLowerCase()) } : null, _file: file });
      if (file && sid) for (const h of await readHelpers(file, id, state)) out.push(h);
    }
    if (!list && roster.length && cliState !== 'missing') {
      // the CLI hiccuped: keep the last good roster rather than flashing everyone away
      for (const a of roster) if (!a.id.startsWith('w:')) out.push(a);
    }
    // Studio workers the CLI does not list (starting, or just asked for you)
    for (const x of swAll) {
      if (used.has(x) || !['starting', 'needs-you', 'running'].includes(x.state)) continue;
      if (out.some(a => a.studio && a.studio.project === x.project && a.studio.worker === x.worker)) continue;
      const state = x.state === 'needs-you' ? 'needs-you' : 'working';
      out.push({ id: `w:${x.project}:${x.worker}`, parent: null, kind: 'worker', name: clip(x.worker, 60), project: x.projectName || base(x.path), cwd: mask(x.path).slice(0, 300),
        state, waitingFor: state === 'needs-you' ? clip(x.line || 'your answer', 120) : '', doing: clip(x.line, 140), task: clip(x.taskTitle, 160), model: clip(x.model, 60),
        startedAt: iso(toMs(x.startedAt)), lastAt: iso(toMs(x.startedAt)), tokens: null, bgId: null, sessionId: null, pid: null,
        studio: { project: x.project, worker: x.worker, role: x.role, color: x.color }, cursor: null, _file: null });
    }
    // since: when the current state began (kept across restarts)
    for (const a of out) {
      const seen = st.seen[a.id];
      // first sight: a state that is already settled dates from the transcript's last write, work from its start
      const first = !seen && (a.state === 'working' ? toMs(a.startedAt) : toMs(a.lastAt));
      if (!seen || seen.state !== a.state) st.seen[a.id] = { state: a.state, at: first && first <= now ? first : now, kind: a.kind };
      else st.seen[a.id].last = now;
      a.since = iso(st.seen[a.id].at);
    }
    for (const [id, v] of Object.entries(st.seen)) if (now - (v.last || v.at || 0) > KEEP_SEEN) { delete st.seen[id]; delete st.posted[id]; }
    const rank = { 'needs-you': 0, working: 1, failed: 2, idle: 3, done: 4, stopped: 5 };
    const tops = out.filter(a => a.kind !== 'helper').sort((a, b) => rank[a.state] - rank[b.state] || String(b.lastAt || '').localeCompare(String(a.lastAt || '')));
    const sorted = [];
    for (const a of tops) { sorted.push(a); for (const h of out) if (h.parent === a.id) sorted.push(h); }
    return sorted;
  }

  const sig = a => JSON.stringify([a.state, a.name, a.doing, a.task, a.waitingFor, a.model, a.lastAt, a.cursor, a.studio && a.studio.color, a.tokens]);
  async function refresh(reason = '') {
    if (stopped) return roster;
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const before = byId();
      let next;
      try { next = await build(); } catch (e) { log('agents: refresh failed', e.message); return roster; }
      const changed = [], gone = [];
      for (const a of next) { const o = before.get(a.id); if (!o || sig(o) !== sig(a)) changed.push(a); }
      for (const id of before.keys()) if (!next.some(a => a.id === id)) gone.push(id);
      const transitions = [];
      for (const a of next) { const o = before.get(a.id); transitions.push({ a, from: o ? o.state : null }); }
      roster = next; rosterAt = clock();
      if (changed.length || gone.length) broadcast({ type: 'agents', totals: totalsOf(roster), changed: changed.map(pub), gone });
      announce(transitions);
      saveState();
      return roster;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  // ---------- feed posts and spoken lines (facts by template) ----------
  const KIND_TEXT = { start: 'started', 'needs-you': 'needs you', done: 'finished', failed: 'failed', stopped: 'was stopped' };
  let sayQueue = [], lastSaid = 0, sayTimer = null;
  function announce(transitions) {
    const seed = fresh; if (cliState === 'ok') fresh = false;
    const now = clock();
    for (const { a, from } of transitions) {
      if (a.kind === 'helper') continue;
      let kind = null;
      if (a.state === 'needs-you') kind = 'needs-you';
      else if (a.state === 'failed') kind = 'failed';
      else if (a.kind === 'worker' && (a.state === 'done' || a.state === 'stopped')) kind = a.state;
      else if (a.state === 'working' && (from === null || from === undefined) && toMs(a.startedAt) > now - 10 * 60000) kind = 'start';
      else if (a.state === 'working' || a.state === 'idle') { if (st.posted[a.id] === 'needs-you' || st.posted[a.id] === 'failed') st.posted[a.id] = 'progress'; continue; }
      if (!kind || st.posted[a.id] === kind) continue;
      if (kind === 'start' && st.posted[a.id]) continue;
      const prev = st.posted[a.id];
      st.posted[a.id] = kind;
      if (seed) continue;                                              // first run ever: what is already so is not news
      if (kind === 'start' && a.kind === 'chat') continue;              // a chat starting is the owner's own doing
      if (kind === 'done' && prev === undefined && from === null) continue;
      if (!a.studio && conf().feed !== false) {
        try {
          activity({ id: `a:worker:agent:${a.id}:${kind}:${now}`, type: 'worker', at: new Date(now).toISOString(), title: a.name, text: `${a.name} ${KIND_TEXT[kind]}.`, from: a.project,
            ref: { agent: a.id, project: a.project, who: a.name, kind, agentKind: a.kind } });
        } catch (e) { log('agents: feed post failed', e.message); }
      }
      if (kind === 'needs-you' || kind === 'failed') queueSay(`${a.name} ${KIND_TEXT[kind]}.`);
    }
    // the digest: the last worker of a batch finished, nobody is working or waiting
    const tops = roster.filter(a => a.kind === 'worker');
    if (!seed && transitions.some(t => t.a.kind === 'worker' && t.from === 'working' && (t.a.state === 'done' || t.a.state === 'stopped'))
      && !roster.some(a => a.kind !== 'helper' && (a.state === 'working' || a.state === 'needs-you'))) {
      const today = tops.filter(a => a.state === 'done' && toMs(a.since) >= dayStart(now));
      if (today.length > 1) queueSay(today.length === 2 ? 'Both workers are done.' : `All ${num(today.length)} workers are done.`);
    }
  }
  // spoken lines are off unless agents.speak is true; behind the quiet gate; at most one a minute, merged
  function queueSay(text) {
    if (typeof say !== 'function' || conf().speak !== true) return;
    sayQueue.push(text); if (sayQueue.length > 6) sayQueue = sayQueue.slice(-6);
    flushSay();
  }
  function flushSay() {
    clearTimeout(sayTimer); sayTimer = null;
    if (!sayQueue.length || stopped) return;
    let ok = false; try { ok = quiet && typeof quiet.ok === 'function' ? !!quiet.ok() : !game(); } catch {}
    const wait = Math.max(0, 60000 - (clock() - lastSaid));
    if (!ok || wait > 0) { sayTimer = setTimeout(flushSay, ok ? wait : 15000); sayTimer.unref?.(); return; }
    const text = sayQueue.splice(0).join(' ');
    lastSaid = clock();
    try { Promise.resolve(say(text)).catch(() => {}); } catch {}
  }

  // ---------- the poll ----------
  const watching = () => clock() - lastWatch < WATCH_MS;
  const period = () => { let g = false; try { g = !!game(); } catch {} return g ? P.game : watching() ? P.watch : P.base; };
  function schedule(ms) {
    if (stopped || !timer) return;
    clearTimeout(nextTimer);
    nextTimer = setTimeout(async () => { nextTimer = null; await refresh('poll'); schedule(period()); }, ms);
    nextTimer.unref?.();
  }
  const firstPoll = refresh('start').then(() => schedule(period()));
  // a watcher arrived and the roster is older than the watch period: poll soon (never two at once: refresh() joins)
  function touchWatch() {
    const was = watching(); lastWatch = clock();
    let g = false; try { g = !!game(); } catch {}
    if (!was && !g && clock() - rosterAt > P.watch) schedule(50);
  }

  // ---------- endpoints ----------
  const ownOrigin = req => {
    const o = req.headers.origin, h = req.headers.host;
    if (o && (!h || o !== 'http://' + h)) return false;
    return req.headers['sec-fetch-site'] !== 'cross-site';
  };
  const ago = ms => { const s = Math.max(0, Math.round((clock() - ms) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
  function brief() {
    const tops = roster.filter(a => a.kind !== 'helper');
    const row = a => ({ id: a.id, title: a.name, ago: ago(toMs(a.since || a.lastAt)), status: a.state, canSend: false, kind: a.kind, project: a.project, doing: a.doing });
    const today = dayStart(clock());
    return { ok: true, say: sayFor(roster, clock()), needs: tops.filter(a => a.state === 'needs-you').map(row), active: tops.filter(a => a.state === 'working').map(row),
      recent: tops.filter(a => ['done', 'failed', 'stopped'].includes(a.state) && toMs(a.since) >= today - 86400000).slice(0, 10).map(row) };
  }
  function fileFor(id) { const a = roster.find(x => x.id === id); return a ? a._file || null : null; }
  async function quality() {
    try { const m = await import(pathToFileURL(path.join(HERE, 'agents-quality.mjs')).href); return typeof m.reportCard === 'function' ? m.reportCard : typeof m.default === 'function' ? m.default : null; } catch { return null; }
  }
  async function detail(id) {
    const a = roster.find(x => x.id === id);
    if (!a) return null;
    let steps = null;
    // agents-stream.mjs reads steps from the end and fills each tool's ok from its result; ours is the fallback
    if (stream && typeof stream.steps === 'function' && a._file) { try { steps = await stream.steps(a._file, 30); } catch {} }
    let prompt = a.task;
    if (a._file) { const t = await readTranscript(a._file, true); if (t) { if (!Array.isArray(steps)) steps = t.steps || []; if (t.prompt) prompt = t.prompt; } }
    if (!Array.isArray(steps)) steps = [];
    let card = null;
    // the card is over the whole transcript when agents-stream.mjs can read it, else over the last steps
    if (stream && typeof stream.report === 'function' && a._file) { try { card = await stream.report(a._file, { state: a.state }); } catch (e) { log('agents: report card failed', e.message); } }
    if (!card) { const rc = await quality(); if (rc) { try { card = rc(steps, { state: a.state }); } catch (e) { log('agents: report card failed', e.message); } } }
    if (card && a.sessionId && sources.usage && typeof sources.usage.session === 'function') {
      try { const u = sources.usage.session(a.sessionId); if (u && u.ok && Array.isArray(u.turns)) card.cost = Math.round(u.turns.reduce((n, t) => n + (+t.cost || 0), 0) * 10000) / 10000; } catch {}
    }
    if (card && st.ratings[id]) card.rating = st.ratings[id];
    return { ...pub(a), taskFull: (a.studio ? a.task : prompt) || a.task, card, children: roster.filter(x => x.parent === id).map(pub), steps };
  }

  async function act(b) {
    const a = roster.find(x => x.id === b.id);
    if (!a) return [404, { ok: false, error: 'no such agent' }];
    const what = String(b.do || '');
    if (what === 'rate') {
      const v = b.value === 'up' || b.value === 'down' ? b.value : null;
      if (v) st.ratings[a.id] = v; else delete st.ratings[a.id];
      saveState(); broadcast({ type: 'agents', totals: totalsOf(roster), changed: [pub(a)], gone: [] });
      return [200, { ok: true, rating: v }];
    }
    if (a.kind === 'chat') return [409, { ok: false, error: 'watch-only', say: 'Chats are watch-only here. Answer it in its own window.' }];
    if (a.kind === 'helper') return [409, { ok: false, error: 'watch-only', say: 'Helpers follow their parent; stop the parent instead.' }];
    const S = a.studio ? `/api/workers/${encodeURIComponent(a.studio.project)}/${encodeURIComponent(a.studio.worker)}` : '';
    if (what === 'stop') {
      if (b.confirm !== true) return [400, { ok: false, error: 'confirm', say: `Stop ${a.name}? Its work so far is kept.` }];
      if (a.studio) { const r = await studioPost(S + '/stop'); setTimeout(() => refresh('act'), 300).unref?.(); return [r.ok ? 200 : r.status || 502, { ok: r.ok, via: 'studio', ...(r.ok ? {} : { error: (r.body && r.body.error) || 'studio' }) }]; }
      if (!a.bgId) return [409, { ok: false, error: 'not running' }];
      const r = await cli(['stop', a.bgId], 20000);
      log('agents: stop', a.bgId, r.ok ? 'ok' : 'failed');
      setTimeout(() => refresh('act'), 300).unref?.();
      return [r.ok ? 200 : 502, { ok: r.ok, via: 'cli', ...(r.ok ? {} : { error: clip(r.err, 160) }) }];
    }
    if (what === 'open') {
      if (a.studio) { const r = await studioPost(S + '/attach'); return [r.ok ? 200 : r.status || 502, { ok: r.ok, via: 'studio', ...(r.body && r.body.deferred ? { deferred: true } : {}) }]; }
      if (!a.bgId || !SAFE_ARG.test(a.bgId)) return [409, { ok: false, error: 'not running' }];
      if (NO_LAUNCH) return [200, { ok: true, via: 'cli', dry: true }];
      const b2 = await findBin(); if (!b2) return [502, { ok: false, error: 'claude not found' }];
      try {
        const argv = b2.cmdFile ? [...b2.pre, `""${b2.cmdFile}" attach ${a.bgId}"`] : [...b2.pre, 'attach', a.bgId];
        const c = spawn(b2.cmd, argv, { cwd: a.cwd && fs.existsSync(a.cwd) ? a.cwd : os.homedir(), detached: true, stdio: 'ignore', windowsHide: false, ...(b2.cmdFile ? { windowsVerbatimArguments: true } : {}) });
        c.on('error', e => log('agents: attach failed', e.message)); c.unref();
      } catch (e) { return [502, { ok: false, error: e.message }]; }
      return [200, { ok: true, via: 'cli' }];
    }
    if (what === 'talk') {
      const text = String(b.text || '').trim().slice(0, 4000);
      if (!text) return [400, { ok: false, error: 'text' }];
      if (!a.studio) return [409, { ok: false, error: 'watch-only', say: 'Only Studio workers take messages from here.' }];
      const r = await studioPost(S + '/talk', { text, from: 'you' });
      return [r.ok ? 200 : r.status || 502, { ok: r.ok, via: 'studio' }];
    }
    return [400, { ok: false, error: 'do must be stop, open, talk or rate' }];
  }

  // a profile edit: re-send the agents it touches (all of them when a set or member changed) so every open view updates
  function profileChanged(ids) {
    const list = ids ? roster.filter(a => ids.includes(a.id)) : roster;
    if (list.length) broadcast({ type: 'agents', totals: totalsOf(roster), changed: list.map(pub), gone: [] });
  }

  async function handle(req, res, u, readBody, json) {
    const p = u.pathname;
    if (p === '/api/agents' && req.method === 'GET') {
      touchWatch();
      if (!rosterAt) await Promise.race([firstPoll, new Promise(r => setTimeout(r, 1200))]);
      json(res, 200, { ok: true, at: iso(rosterAt), cli: cliState, say: sayFor(roster, clock()), totals: totalsOf(roster), agents: roster.map(pub) });
      return true;
    }
    if (p.startsWith('/api/agents/') && await profiles.handle(req, res, u, readBody, json, { ownOrigin, changed: profileChanged })) return true;
    if (p === '/api/agents/brief' && req.method === 'GET') {
      if (!rosterAt) await Promise.race([firstPoll, new Promise(r => setTimeout(r, 1200))]);
      json(res, 200, brief()); return true;
    }
    if (p === '/api/agents/agent' && req.method === 'GET') {
      if (!ownOrigin(req)) { json(res, 403, { ok: false, error: 'origin' }); return true; }
      touchWatch();
      const d = await detail(String(u.searchParams.get('id') || ''));
      json(res, d ? 200 : 404, d ? { ok: true, agent: d } : { ok: false, error: 'no such agent' }); return true;
    }
    if (p === '/api/agents/act' && req.method === 'POST') {
      if (!ownOrigin(req)) { json(res, 403, { ok: false, error: 'origin' }); return true; }
      const b = await readBody(req);
      const [code, body] = await act(b && typeof b === 'object' ? b : {});
      json(res, code, body); return true;
    }
    if (p === '/api/agents/hook' && req.method === 'POST') {
      let b = {}; try { b = (await readBody(req)) || {}; } catch {}
      // a hint only: which session, which event. The truth is re-read; a forged post can only cause a refresh.
      const ev = String(b.hook_event_name || '').replace(/[^\w]/g, '').slice(0, 40);
      clearTimeout(hookTimer);
      hookTimer = setTimeout(() => { hookTimer = null; refresh('hook ' + ev); }, P.hook); hookTimer.unref?.();
      json(res, 200, { ok: true }); return true;
    }
    return false;
  }

  // for other parts (mind.mjs, agents-stream.mjs): the roster and an id's transcript file
  const api = { fileFor, roster: () => roster.map(pub), get: id => { const a = roster.find(x => x.id === id); return a ? { ...pub(a), file: a._file || null } : null; } };

  async function stop() {
    stopped = true; clearTimeout(nextTimer); clearTimeout(hookTimer); clearTimeout(sayTimer);
    clearTimeout(stTimer); await writeState(); try { await cliChain; } catch {}
  }

  return { handle, stop, refresh, brief, detail, act, fileFor, ...api, ready: firstPoll,
    stats: () => ({ cliRuns, cliBusy, cli: cliState, rosterAt, watching: watching(), period: period(), configDir: CONFIG_DIR }) };
}

export default createAgents;
