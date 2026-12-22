// Animus Agents: transcript tail + live stream (read only).
//
// Reads Claude Code's own transcripts, never copies them:
//   ${CLAUDE_CONFIG_DIR || ~/.claude}/projects/<slug>/<sessionId>.jsonl                      a session
//   ${...}/projects/<slug>/<sessionId>/subagents/agent-<agentId>.jsonl                      its helpers
//   (older layout: ${...}/projects/<slug>/subagents/agent-<agentId>.jsonl)
// Only `type: user | assistant` lines become steps; every other line (request blobs, summaries) is passed over
// without parsing, and any line over 5 MB is skipped without being parsed or even kept in memory.
//
// HTTP (routed here by showcase.mjs, which has already checked Host and Origin):
//   GET /api/agents/stream?id=<id>[&n=200]   SSE. First message  {id, backlog:[step, ...]}  (up to n, default 200,
//                                            oldest first), then one {step} per new step as the file grows (within
//                                            ~0.5 s; fs.watch plus a 400 ms stat poll), `: ping` every 15 s.
//                                            404 {ok:false,error:'no-transcript'} when the file is not found.
//   id is "s:<sessionId>", "u:<sessionId>:<agentId>" (a helper) or a bare sessionId.
//
// step = { at, kind:'say'|'tool'|'result'|'user'|'helper', text, tool, ok, id?, file?, cmd?, denied? }
//   at      ms since epoch (the line's timestamp) or null
//   say     the agent's words (text blocks; thinking is never shown)
//   tool    a tool call, text is a one-line "doing" (see VERBS); ok is null on the wire, the matching result
//           carries ok. In backlog/steps() the tool step's ok is filled from its result when both are present.
//   helper  a tool call that started a helper (Agent / Task): text "Started helper <description>"
//   result  a tool's result: text (clipped 2000), tool (name, when the call is known), ok (false = error),
//           denied:true when the owner or a permission rule refused it
//   user    the owner's words (tool results and meta lines are not "user")
//   id      tool_use id on tool / helper / result steps, so a result can tick its row
//   file    the path, on Read / Edit / Write / MultiEdit / NotebookEdit tool steps
//   cmd     the shell command (clipped 300) on Bash tool steps
// Every text, cmd and file goes through mask(): sk-..., ghp_/gho_/ghs_/ghu_/ghr_/github_pat_..., xox?-...,
// AKIA..., "Bearer ..." and "api_key=..." style values become "…".
//
// For agents.mjs (receives this instance as `stream`):
//   stream.find(id)                 -> Promise<path|null>   the transcript for an id
//   stream.doing(fileOrId)          -> Promise<string|null> one line: the newest tool through the verb table, or the
//                                      agent's newest sentence when it spoke after its last tool. Reads <= 512 KB.
//   stream.doingStep(fileOrId)      -> Promise<step|null>   the step behind that line (with .at)
//   stream.steps(fileOrId, n=30)    -> Promise<step[]>      the last n steps, oldest first (reads from the end)
//   stream.firstPrompt(fileOrId)    -> Promise<string|null> the owner's first message, clipped to 200 (reads <= 512 KB from the start)
//   stream.allSteps(fileOrId, max)  -> Promise<step[]>      every step (keeps the last max, default 20000), whole file
//   stream.report(fileOrId, opts)   -> Promise<card|null>   agents-quality.mjs reportCard() over allSteps; add cost yourself
//   stream.stats()                  -> {followers, clients, skippedBig, watchers, timers}
//   stream.stop()                   closes every follower and SSE client
// Pure helpers are exported too: mask, verb, stepsFromRecord, readTail, readAll, findTranscript.
//
// createAgentsStream({ log, env, getConf, projectsDir, pollMs })   no npm dependencies.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { reportCard } from './agents-quality.mjs';

export const MAX_LINE = 5 * 1024 * 1024;       // a line longer than this is skipped unread
const CHUNK = 1024 * 1024;
const TEXT_MAX = 2000;
const BACKLOG = 200;
const PING_MS = 15000;
const ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

// ---------- secrets ----------
const SECRET_RES = [
  [/\bsk-(?:ant-)?[A-Za-z0-9_-]{8,}/g, 'sk-…'],
  [/\b(gh[pousr]_)[A-Za-z0-9]{8,}/g, '$1…'],
  [/\bgithub_pat_[A-Za-z0-9_]{8,}/g, 'github_pat_…'],
  [/\b(xox[abprs]-)[A-Za-z0-9-]{8,}/g, '$1…'],
  [/\bAKIA[0-9A-Z]{12,}/g, 'AKIA…'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 …'],
  [/\b((?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|passwd)["']?\s*[:=]\s*["']?)[^\s"'&,;]{4,}/gi, '$1…'],
];
export function mask(s) {
  if (s == null) return s;
  let t = String(s);
  for (const [re, to] of SECRET_RES) t = t.replace(re, to);
  return t;
}
const clip = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();
const base = p => { const s = String(p || ''); const m = s.split(/[\\/]/).filter(Boolean); return m.length ? m[m.length - 1] : s; };
const hostOf = u => { try { return new URL(String(u)).host; } catch { return clip(oneLine(u), 60); } };

// ---------- the doing-verb table ----------
// tool name -> one line the owner reads. Unknown tools: "Using <name>". MCP tools (mcp__server__tool): "Using <tool>".
export const VERBS = {
  Read: i => 'Reading ' + base(i.file_path || i.path),
  Edit: i => 'Editing ' + base(i.file_path),
  MultiEdit: i => 'Editing ' + base(i.file_path),
  Write: i => 'Writing ' + base(i.file_path),
  NotebookEdit: i => 'Editing ' + base(i.notebook_path || i.file_path),
  Bash: i => i.description ? clip(oneLine(i.description), 120) : 'Running ' + clip(oneLine(i.command), 80),
  BashOutput: () => 'Checking a running command',
  KillShell: () => 'Stopping a running command',
  Grep: i => 'Searching for ' + clip(oneLine(i.pattern), 60),
  Glob: i => 'Looking for ' + clip(oneLine(i.pattern), 60),
  LS: i => 'Looking in ' + base(i.path),
  WebFetch: i => 'Reading ' + hostOf(i.url),
  WebSearch: i => 'Searching the web for ' + clip(oneLine(i.query), 60),
  TodoWrite: () => 'Updating the to-do list',
  TaskCreate: () => 'Updating the to-do list',
  TaskUpdate: () => 'Updating the to-do list',
  AskUserQuestion: () => 'Asking you a question',
  ExitPlanMode: () => 'Showing you a plan',
  Agent: i => 'Started helper ' + clip(oneLine(i.description || i.subagent_type || ''), 80),
  Task: i => 'Started helper ' + clip(oneLine(i.description || i.subagent_type || ''), 80),
  Skill: i => 'Using skill ' + clip(oneLine(i.skill || i.name || ''), 60),
};
const HELPER_TOOLS = new Set(['Agent', 'Task']);
const FILE_TOOLS = new Set(['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
export function verb(tool, input) {
  const i = input && typeof input === 'object' ? input : {};
  const f = VERBS[tool];
  let t;
  try { t = f ? f(i) : null; } catch { t = null; }
  if (!t) {
    const m = /^mcp__.+?__(.+)$/.exec(String(tool || ''));
    t = 'Using ' + (m ? m[1] : String(tool || 'a tool')).replace(/_/g, ' ');
  }
  return mask(oneLine(t).trim());
}

// ---------- records -> steps ----------
const DENIED_RE = /doesn't want to proceed|does not want to proceed|permission to use .{0,80}(has been|was) denied|haven't granted|denied by (the )?user|rejected by (the )?user|user rejected|tool use was rejected/i;
const resultText = c => {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(b => b && (b.type === 'text' ? b.text : b.type === 'image' ? '[image]' : '')).filter(Boolean).join('\n');
  return c == null ? '' : JSON.stringify(c);
};
const userText = c => {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.filter(b => b && b.type === 'text').map(b => b.text).join('\n');
  return '';
};
// a parsed transcript line -> 0..n steps, in order. `opts.sidechain` keeps isSidechain lines (subagent files).
export function stepsFromRecord(rec, opts = {}) {
  if (!rec || (rec.type !== 'user' && rec.type !== 'assistant')) return [];
  if (rec.isSidechain && !opts.sidechain) return [];
  const msg = rec.message || {}, at = Date.parse(rec.timestamp) || null, out = [];
  const c = msg.content;
  if (rec.type === 'assistant') {
    for (const b of Array.isArray(c) ? c : typeof c === 'string' ? [{ type: 'text', text: c }] : []) {
      if (!b) continue;
      if (b.type === 'text' && String(b.text || '').trim()) out.push({ at, kind: 'say', text: mask(clip(String(b.text).trim(), TEXT_MAX)), tool: null, ok: null });
      else if (b.type === 'tool_use') {
        const inp = b.input && typeof b.input === 'object' ? b.input : {};
        const s = { at, kind: HELPER_TOOLS.has(b.name) ? 'helper' : 'tool', text: verb(b.name, inp), tool: String(b.name || ''), ok: null, id: b.id || null };
        if (FILE_TOOLS.has(b.name) && (inp.file_path || inp.notebook_path || inp.path)) s.file = mask(String(inp.file_path || inp.notebook_path || inp.path));
        if (b.name === 'Bash' && inp.command) s.cmd = mask(clip(oneLine(inp.command), 300));
        out.push(s);
      }
    }
    return out;
  }
  // user
  if (rec.isMeta || rec.isCompactSummary || rec.isVisibleInTranscriptOnly) return out;
  if (Array.isArray(c)) {
    for (const b of c) if (b && b.type === 'tool_result') {
      const text = resultText(b.content), denied = DENIED_RE.test(text.slice(0, 2000));
      const s = { at, kind: 'result', text: mask(clip(text, TEXT_MAX)), tool: null, ok: !b.is_error && !denied, id: b.tool_use_id || null };
      if (denied) s.denied = true;
      out.push(s);
    }
  }
  const t = userText(c).trim();
  if (t && !/^<(command-name|command-message|local-command-stdout|local-command-stderr)>/.test(t)) {
    out.push({ at, kind: 'user', text: mask(clip(t, TEXT_MAX)), tool: null, ok: null });
  }
  return out;
}

// cheap gate before JSON.parse: only user/assistant lines can give steps
const T_USER = Buffer.from('"type":"user"'), T_ASST = Buffer.from('"type":"assistant"');
const mayStep = b => b.indexOf(T_USER) !== -1 || b.indexOf(T_ASST) !== -1;
function lineSteps(buf, opts, counters) {
  if (!buf.length || !mayStep(buf)) return [];
  let rec; try { rec = JSON.parse(buf.toString('utf8')); } catch { if (counters) counters.bad++; return []; }
  return stepsFromRecord(rec, opts);
}
// forward pass: a result learns its tool's name, a tool its result's ok
function link(steps, names = new Map()) {
  const toolById = new Map();
  for (const s of steps) {
    if ((s.kind === 'tool' || s.kind === 'helper') && s.id) { names.set(s.id, s.tool); toolById.set(s.id, s); }
    else if (s.kind === 'result' && s.id) {
      if (!s.tool && names.has(s.id)) s.tool = names.get(s.id);
      const t = toolById.get(s.id); if (t) t.ok = s.ok;
    }
  }
  return names;
}

// ---------- read from the end ----------
// -> { steps (oldest first, at most maxSteps), end (byte offset just after the last whole line), skipped }
// Stops after maxSteps steps or maxBytes read. A half-written last line is left for the follower.
export async function readTail(file, { maxSteps = BACKLOG, maxBytes = Infinity, sidechain, counters } = {}) {
  const fh = await fsp.open(file, 'r');
  try {
    const size = (await fh.stat()).size;
    const opts = { sidechain: sidechain ?? /[\\/]subagents[\\/]/.test(file) };
    const lines = [];       // newest first: arrays of steps
    let got = 0, pos = size, end = null, pending = [], pendingLen = 0, tooLong = false, read = 0, skipped = 0;
    // a line runs from just after one '\n' to the next; the bytes after the last '\n' are an unfinished line
    // (left for the follower) and fix `end`. Lines come newest first.
    const take = buf => {
      if (end === null) return false;
      if (tooLong) { skipped++; return false; }
      const st = lineSteps(buf, opts, counters);
      if (st.length) { lines.push(st); got += st.length; }
      return true;
    };
    while (pos > 0 && got < maxSteps && read < maxBytes) {
      const start = Math.max(0, pos - CHUNK), len = pos - start, buf = Buffer.allocUnsafe(len);
      let off = 0;
      while (off < len) { const { bytesRead } = await fh.read(buf, off, len - off, start + off); if (!bytesRead) break; off += bytesRead; }
      read += len;
      let e = len, i;
      while (got < maxSteps && e > 0 && (i = buf.lastIndexOf(10, e - 1)) !== -1) {
        const piece = buf.subarray(i + 1, e);
        if (end === null) end = start + i + 1;       // the unfinished tail starts here (empty when the file ends in '\n')
        else take(tooLong ? null : (pending.length ? Buffer.concat([piece, ...pending]) : piece));
        pending = []; pendingLen = 0; tooLong = false;
        e = i;
      }
      if (got >= maxSteps) break;
      if (!tooLong && e > 0) {
        pending.unshift(buf.subarray(0, e)); pendingLen += e;
        if (pendingLen > MAX_LINE) { tooLong = true; pending = []; pendingLen = 0; }
      }
      pos = start;
    }
    if (pos === 0 && got < maxSteps && (pending.length || tooLong)) {
      if (end === null) end = 0;                       // no newline anywhere: the whole file is one unfinished line
      else take(tooLong ? null : Buffer.concat(pending));
    }
    if (end === null) end = size;
    const steps = [];
    for (let k = lines.length - 1; k >= 0; k--) steps.push(...lines[k]);
    const names = link(steps);
    if (counters) counters.skippedBig += skipped;
    return { steps: steps.length > maxSteps ? steps.slice(steps.length - maxSteps) : steps, end, names, skipped };
  } finally { await fh.close(); }
}

// ---------- whole-file forward read (report card) ----------
export async function readAll(file, { max = 20000, sidechain, counters } = {}) {
  const opts = { sidechain: sidechain ?? /[\\/]subagents[\\/]/.test(file) };
  const steps = [];
  const sp = new LineSplitter(buf => {
    const st = lineSteps(buf, opts, counters);
    for (const s of st) steps.push(s);
    if (steps.length > max * 2) steps.splice(0, steps.length - max);
  }, () => { if (counters) counters.skippedBig++; });
  await new Promise((resolve, reject) => {
    const rs = fs.createReadStream(file, { highWaterMark: CHUNK });
    rs.on('data', b => sp.push(b)); rs.on('end', resolve); rs.on('error', reject);
  });
  link(steps);
  return steps.length > max ? steps.slice(steps.length - max) : steps;
}

// whole lines out of a byte stream; a line over MAX_LINE is dropped as it grows (never held whole)
class LineSplitter {
  constructor(onLine, onSkip) { this.onLine = onLine; this.onSkip = onSkip; this.parts = []; this.len = 0; this.skipping = false; this.consumed = 0; }
  push(buf) {
    let s = 0, i;
    while ((i = buf.indexOf(10, s)) !== -1) {
      const piece = buf.subarray(s, i);
      this.consumed += i + 1 - s;
      if (this.skipping) { this.skipping = false; this.onSkip && this.onSkip(); }
      else if (this.len + piece.length > MAX_LINE) { this.onSkip && this.onSkip(); }
      else { const line = this.parts.length ? Buffer.concat([...this.parts, piece]) : piece; this.onLine(line, this.consumed); }
      this.parts = []; this.len = 0; s = i + 1;
    }
    if (s < buf.length) {
      this.consumed += buf.length - s;
      if (!this.skipping) {
        this.parts.push(Buffer.from(buf.subarray(s))); this.len += buf.length - s;
        if (this.len > MAX_LINE) { this.skipping = true; this.parts = []; this.len = 0; }
      }
    }
  }
  reset() { this.parts = []; this.len = 0; this.skipping = false; }
}

// ---------- finding a transcript ----------
export function parseId(id) {
  const s = String(id || '').trim();
  let m;
  if ((m = /^u:([^:]+):([^:]+)$/.exec(s))) return ID_RE.test(m[1]) && ID_RE.test(m[2]) ? { session: m[1], agent: m[2] } : null;
  if ((m = /^s:([^:]+)$/.exec(s))) return ID_RE.test(m[1]) ? { session: m[1] } : null;
  return ID_RE.test(s) ? { session: s } : null;
}
const isFile = async f => { try { return (await fsp.stat(f)).isFile(); } catch { return false; } };
export async function findTranscript(root, id) {
  const p = parseId(id); if (!p) return null;
  let dirs = [];
  try { dirs = (await fsp.readdir(root, { withFileTypes: true })).filter(d => d.isDirectory()).map(d => path.join(root, d.name)); } catch { return null; }
  for (const d of dirs) {
    if (p.agent) {
      for (const f of [path.join(d, p.session, 'subagents', 'agent-' + p.agent + '.jsonl'), path.join(d, 'subagents', 'agent-' + p.agent + '.jsonl')]) if (await isFile(f)) return f;
    } else {
      const f = path.join(d, p.session + '.jsonl'); if (await isFile(f)) return f;
    }
  }
  return null;
}

// ---------- the module ----------
export function createAgentsStream({ log = () => {}, env = process.env, getConf = () => ({}), projectsDir, pollMs = 400 } = {}) {
  const root = () => {
    if (projectsDir) return projectsDir;
    const c = (getConf && getConf()) || {};
    if (c.projectsDir) return String(c.projectsDir);
    return path.join(c.configDir || env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  };
  const counters = { skippedBig: 0, bad: 0 };
  const open = { watchers: 0, timers: 0 };         // live OS watchers and intervals, so a test can see none are left
  const found = new Map();                         // id -> file
  const followers = new Map();                     // file -> Follower
  const clients = new Set();
  let stopped = false;

  async function find(id) {
    const hit = found.get(id);
    if (hit && await isFile(hit)) return hit;
    const f = await findTranscript(root(), id);
    if (f) { found.set(id, f); if (found.size > 500) found.delete(found.keys().next().value); }
    return f;
  }
  // a file path (absolute, under the projects root or given by agents.mjs) or an id
  async function resolve(x) {
    if (!x) return null;
    const s = String(x);
    if (path.isAbsolute(s) && s.endsWith('.jsonl')) return (await isFile(s)) ? s : null;
    return find(s);
  }

  // one follower per file, shared by every SSE client on it
  class Follower {
    constructor(file, offset, names) {
      this.file = file; this.offset = offset; this.names = names || new Map(); this.subs = new Set();
      this.busy = false; this.again = false; this.closed = false;
      this.opts = { sidechain: /[\\/]subagents[\\/]/.test(file) };
      this.split = new LineSplitter((buf, end) => this.line(buf, end), () => { counters.skippedBig++; });
      this.base = offset;
      try {
        this.watcher = fs.watch(file, { persistent: false }, () => this.check()); open.watchers++;
        this.watcher.on('error', () => this.unwatch());
      } catch { this.watcher = null; }
      this.timer = setInterval(() => this.check(), pollMs); this.timer.unref && this.timer.unref(); open.timers++;
    }
    line(buf, consumedEnd) {
      const steps = lineSteps(buf, this.opts, counters);
      if (!steps.length) return;
      link(steps, this.names);
      const lineEnd = this.base + consumedEnd;
      for (const sub of this.subs) if (lineEnd > sub.since) for (const s of steps) sub.send(s);
    }
    async check() {
      if (this.closed) return;
      if (this.busy) { this.again = true; return; }
      this.busy = true;
      try {
        do {
          this.again = false;
          let st; try { st = await fsp.stat(this.file); } catch { break; }
          if (st.size < this.offset) { this.offset = st.size; this.base = st.size; for (const sub of this.subs) sub.since = -1; this.split = new LineSplitter((b, e) => this.line(b, e), () => { counters.skippedBig++; }); continue; }
          if (st.size === this.offset) continue;
          const fh = await fsp.open(this.file, 'r');
          try {
            while (this.offset < st.size && !this.closed) {
              const len = Math.min(CHUNK * 4, st.size - this.offset), buf = Buffer.allocUnsafe(len);
              const { bytesRead } = await fh.read(buf, 0, len, this.offset);
              if (!bytesRead) break;
              this.offset += bytesRead;
              this.split.push(bytesRead === len ? buf : buf.subarray(0, bytesRead));
            }
          } finally { await fh.close(); }
        } while (this.again && !this.closed);
      } catch (e) { log('agents-stream read', e.message); }
      finally { this.busy = false; }
    }
    unwatch() { if (this.watcher) { try { this.watcher.close(); } catch {} this.watcher = null; open.watchers--; } }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.unwatch();
      if (this.timer) { clearInterval(this.timer); this.timer = null; open.timers--; }
      if (followers.get(this.file) === this) followers.delete(this.file);
    }
  }

  async function subscribe(file, since, names, send) {
    let f = followers.get(file);
    if (!f) { f = new Follower(file, since, names); followers.set(file, f); }
    else for (const [k, v] of names) if (!f.names.has(k)) f.names.set(k, v);
    const sub = { since, send };
    if (f.offset > since) {
      // the shared follower already passed lines this client's backlog did not reach: send those first
      const len = Math.min(f.offset - since, 64 * CHUNK), buf = Buffer.allocUnsafe(len);
      try {
        const fh = await fsp.open(file, 'r');
        try { await fh.read(buf, 0, len, since); } finally { await fh.close(); }
        const opts = { sidechain: f.opts.sidechain }, got = [];
        new LineSplitter(b => { for (const x of lineSteps(b, opts, counters)) got.push(x); }, () => { counters.skippedBig++; }).push(buf);
        link(got, new Map(f.names));
        for (const x of got) send(x);
      } catch {}
      sub.since = f.offset;
      if (f.closed) { f = followers.get(file) || new Follower(file, sub.since, names); followers.set(file, f); }
    }
    f.subs.add(sub);
    f.check();
    const mine = f;
    return () => { mine.subs.delete(sub); if (!mine.subs.size) mine.close(); };
  }

  async function handle(req, res, u, readBody, json) {
    if (u.pathname !== '/api/agents/stream') return false;
    if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'method' }); return true; }
    if (stopped) { json(res, 503, { ok: false, error: 'stopping' }); return true; }
    const id = u.searchParams.get('id') || '';
    if (!parseId(id)) { json(res, 400, { ok: false, error: 'bad-id' }); return true; }
    const file = await find(id);
    if (!file) { json(res, 404, { ok: false, error: 'no-transcript' }); return true; }
    const n = Math.max(0, Math.min(1000, Number(u.searchParams.get('n')) || BACKLOG));
    let tail;
    try { tail = await readTail(file, { maxSteps: n, counters }); } catch (e) { json(res, 500, { ok: false, error: 'read' }); log('agents-stream backlog', e.message); return true; }
    if (req.destroyed || res.destroyed) return true;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const write = o => { try { res.write('data: ' + JSON.stringify(o) + '\n\n'); } catch {} };
    res.write('retry: 2000\n\n');
    write({ id, backlog: n ? tail.steps : [] });
    const client = { res, off: null, ping: null };
    clients.add(client);
    client.ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, PING_MS); client.ping.unref && client.ping.unref(); open.timers++;
    client.off = await subscribe(file, tail.end, tail.names, s => write({ step: s }));
    const done = () => {
      if (!clients.has(client)) return;
      clients.delete(client); clearInterval(client.ping); open.timers--;
      try { client.off && client.off(); } catch {}
    };
    client.done = done;
    req.on('close', done); res.on('close', done); res.on('error', done);
    if (req.destroyed || res.destroyed) done();
    return true;
  }

  async function steps(x, n = 30) {
    const f = await resolve(x); if (!f) return [];
    try { return (await readTail(f, { maxSteps: Math.max(1, Math.min(2000, n | 0 || 30)), counters })).steps; } catch { return []; }
  }
  async function doingStep(x) {
    const f = await resolve(x); if (!f) return null;
    let st; try { st = (await readTail(f, { maxSteps: 40, maxBytes: 512 * 1024, counters })).steps; } catch { return null; }
    for (let i = st.length - 1; i >= 0; i--) { const s = st[i]; if (s.kind === 'tool' || s.kind === 'helper' || s.kind === 'say') return s; }
    return null;
  }
  async function doing(x) {
    const s = await doingStep(x); if (!s) return null;
    if (s.kind === 'say') { const l = oneLine(String(s.text).split(/\n/).find(t => t.trim()) || s.text); return clip(l, 120); }
    return s.text;
  }
  async function firstPrompt(x) {
    const f = await resolve(x); if (!f) return null;
    let fh; try { fh = await fsp.open(f, 'r'); } catch { return null; }
    try {
      const buf = Buffer.allocUnsafe(512 * 1024), { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      const opts = { sidechain: /[\\/]subagents[\\/]/.test(f) };
      let s = 0, i; const b = buf.subarray(0, bytesRead);
      while ((i = b.indexOf(10, s)) !== -1) {
        const st = lineSteps(b.subarray(s, i), opts, counters).find(x => x.kind === 'user' && !/^\s*\[Request interrupted/.test(x.text));
        if (st) return clip(oneLine(st.text), 200);
        s = i + 1;
      }
      return null;
    } catch { return null; } finally { await fh.close(); }
  }
  async function allSteps(x, max = 20000) {
    const f = await resolve(x); if (!f) return [];
    try { return await readAll(f, { max, counters }); } catch { return []; }
  }
  async function report(x, opts = {}) {
    const f = await resolve(x); if (!f) return null;
    return reportCard(await allSteps(f), opts);
  }
  function stats() { return { followers: followers.size, clients: clients.size, skippedBig: counters.skippedBig, watchers: open.watchers, timers: open.timers }; }
  function stop() {
    stopped = true;
    for (const c of [...clients]) { try { c.done && c.done(); c.res.end(); } catch {} }
    for (const f of [...followers.values()]) f.close();
  }
  return { handle, find, doing, doingStep, steps, firstPrompt, allSteps, report, stats, stop, root };
}

export const createStream = createAgentsStream;
export default createAgentsStream;
