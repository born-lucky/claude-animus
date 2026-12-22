#!/usr/bin/env node
// anima-tools: a zero-dependency MCP stdio server that wraps the Anima PC scripts
// (voice, "need the person" prompts, PC doctor, Animus viewer, Claude Cursor, safe deploys)
// so every Claude agent sees them as real tools instead of writing new scripts.
// Transport: newline-delimited JSON-RPC 2.0 on stdin/stdout. Nothing but JSON-RPC goes to stdout.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const VERSION = '1.0.0';
const HOME = process.env.USERPROFILE || os.homedir();
const ANIMA_HOME = process.env.ANIMA_HOME || path.join(HOME, 'kotone');
const CURSOR_HOME = process.env.CLAUDE_CURSOR_HOME || path.join(HOME, 'Apps', 'ClaudeCursor');
const ANIMUS_URL = (process.env.ANIMUS_URL || 'http://127.0.0.1:8774').replace(/\/+$/, '');
const STAGE_URL = (process.env.STAGE_URL || 'http://127.0.0.1:8768').replace(/\/+$/, '');
// Tool name for asking the person: need_<ANIMA_OWNER> (default need_you).
const OWNER = (process.env.ANIMA_OWNER || 'you').toLowerCase().replace(/[^a-z0-9]/g, '') || 'you';
const NEED = `need_${OWNER}`;
const POWERSHELL = process.env.ANIMA_POWERSHELL || (process.platform === 'win32' ? 'powershell.exe' : 'pwsh');

const INSTRUCTIONS = [
  'anima-tools wraps the scripts already installed on this PC. Use these tools instead of writing new scripts or calling the scripts by hand.',
  'Finished a task that made something? Call animus_show with a title and say, so it lands in the Animus feed and Anima tells the person. Voice: one voice at a time. Keep anima_say short and plain, and never speak or pop things up during a full-screen game (call game_check first when unsure).',
  `Need the person: ${NEED} to ask for one action (it brings the window up and speaks), ${NEED}_done when it is handled.`,
  'Driving apps: use cursor with bg- actions first (background, no focus or pointer theft); never approve permission prompts, UAC or payments.',
  'Changing files in the Anima folder: deploy_begin, change the files, deploy_finish; if anything breaks, deploy_rollback.',
].join(' ');

// ---------- helpers ----------
class ToolError extends Error {}
const fail = (msg) => { throw new ToolError(msg); };
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);

function run(file, args, timeoutMs, cwd) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, cwd, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          code: err ? (typeof err.code === 'number' ? err.code : -1) : 0,
          timedOut: !!(err && err.killed),
          error: err && typeof err.code !== 'number' ? err.message : '',
          stdout: String(stdout || ''), stderr: String(stderr || ''),
        });
      });
  });
}

function ps(script, args, timeoutMs) {
  const file = path.join(ANIMA_HOME, script);
  if (!fs.existsSync(file)) fail(`${script} not found in ANIMA_HOME (${ANIMA_HOME})`);
  return run(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], timeoutMs, ANIMA_HOME);
}

function check(r, what) {
  if (r.timedOut) fail(`${what} timed out`);
  if (r.code !== 0) fail(`${what} failed (exit ${r.code}): ${oneLine(r.stderr || r.stdout || r.error)}`);
  return r.stdout.trim();
}

async function fetchText(url, opts = {}, timeoutMs = 4000) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  return { status: res.status, ok: res.ok, text: await res.text() };
}

async function gameState() {
  try {
    const r = await fetchText(`${STAGE_URL}/game`, {}, 2500);
    if (!r.ok) return 'unknown';
    const t = r.text.trim();
    let v = t;
    try { const j = JSON.parse(t); v = (j && typeof j === 'object') ? (j.game ?? j.value ?? j.full_screen) : j; } catch { /* plain text */ }
    if (v === true || v === 1 || v === '1') return 1;
    if (v === false || v === 0 || v === '0') return 0;
    return 'unknown';
  } catch { return 'unknown'; }
}

async function refuseDuringGame(force) {
  if (force) return;
  if ((await gameState()) === 1) fail('A full-screen game is running; not interrupting it. Try again after the game (or pass force:true if the person asked).');
}

function lastJsonLine(out) {
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].startsWith('{') || lines[i].startsWith('[')) return lines[i];
  return lines.at(-1) || '';
}

async function doctorJson(fix = false) {
  const r = await ps('doctor.ps1', fix ? ['-Json', '-Fix'] : ['-Json'], 90000);
  if (r.timedOut) fail('doctor.ps1 timed out');
  const line = lastJsonLine(r.stdout);
  if (!line) fail(`doctor.ps1 printed nothing (exit ${r.code}): ${oneLine(r.stderr)}`);
  return line;
}

const str = (v, name, { required = false, max = 4000 } = {}) => {
  if (v === undefined || v === null || v === '') { if (required) fail(`${name} is required`); return undefined; }
  if (typeof v !== 'string' && typeof v !== 'number') fail(`${name} must be a string`);
  const s = String(v);
  if (s.length > max) fail(`${name} is too long (max ${max} characters)`);
  return s;
};
const num = (v, name) => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) fail(`${name} must be a number`);
  return String(Math.round(n));
};
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
const stamp = () => {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const writeBomUtf8 = (file, text) => fs.writeFileSync(file, '\ufeff' + text, 'utf8');
const lockFile = () => path.join(ANIMA_HOME, 'deploy.lock');
const lastFile = () => path.join(ANIMA_HOME, 'deploy.last');

function insideAnimaHome(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) fail(`not an absolute path: ${p}`);
  const full = path.resolve(p);
  const rel = path.relative(path.resolve(ANIMA_HOME), full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) fail(`path is not inside ANIMA_HOME: ${p}`);
  return { full, rel };
}

// ---------- tools ----------
const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });

const TOOLS = [
  {
    name: 'game_check',
    description: 'Use when you are about to speak, pop something up or move windows and need to know if the person is in a full-screen game. Returns {game: 0|1|"unknown"}.',
    inputSchema: S({}),
    run: async () => ({ game: await gameState() }),
  },
  {
    name: 'anima_say',
    description: 'Use when you want to tell the person something out loud (a short status, a finished task, a question). Plain text, under ~40 words, one voice at a time. Refused during a full-screen game unless force is true.',
    inputSchema: S({
      text: { type: 'string', description: 'What to say: plain words, under ~40 words.' },
      from: { type: 'string', description: 'Who is speaking (task or agent name).' },
      link: { type: 'string', description: 'Optional link or path shown with the message.' },
      force: { type: 'boolean', description: 'Speak even during a game. Only if the person asked for it.' },
    }, ['text']),
    run: async (a) => {
      const text = str(a.text, 'text', { required: true, max: 600 });
      await refuseDuringGame(a.force === true);
      const args = ['-Text', text];
      const from = str(a.from, 'from'); if (from) args.push('-From', from);
      const link = str(a.link, 'link'); if (link) args.push('-Link', link);
      if (a.force === true) args.push('-Force');
      const out = check(await ps('say.ps1', args, 15000), 'say.ps1');
      return { ok: true, said: text, output: oneLine(out) || undefined };
    },
  },
  {
    name: NEED,
    description: `Use when you need the person to do one thing on the PC (approve, sign in, choose, click): brings that window to the front and says what is needed. Call ${NEED}_done once it is handled. Refused during a full-screen game.`,
    inputSchema: S({
      need: { type: 'string', description: 'The one thing the person needs to do, in plain words.' },
      window: { type: 'string', description: 'Part of the title of the window to bring up.' },
      say: { type: 'string', description: 'What to say aloud (defaults to the need).' },
      secs: { type: 'number', description: 'How long to keep reminding, in seconds (default 90).' },
      x: { type: 'number', description: 'Screen X of the spot to point at.' },
      y: { type: 'number', description: 'Screen Y of the spot to point at.' },
    }, ['need']),
    run: async (a) => {
      const need = str(a.need, 'need', { required: true, max: 600 });
      await refuseDuringGame(false);
      const args = ['-Need', need];
      const win = str(a.window, 'window'); if (win) args.push('-Window', win);
      const say = str(a.say, 'say', { max: 600 }); if (say) args.push('-Say', say);
      const secs = num(a.secs, 'secs'); if (secs) args.push('-Secs', secs);
      const x = num(a.x, 'x'); const y = num(a.y, 'y');
      if ((x === undefined) !== (y === undefined)) fail('give both x and y, or neither');
      if (x !== undefined) args.push('-X', x, '-Y', y);
      const out = check(await ps('need.ps1', args, 20000), 'need.ps1');
      return { ok: true, output: oneLine(out) || undefined };
    },
  },
  {
    name: `${NEED}_done`,
    description: `Use when the thing you asked for with ${NEED} has been handled (or is no longer needed): clears the prompt.`,
    inputSchema: S({}),
    run: async () => ({ ok: true, output: oneLine(check(await ps('need.ps1', ['-Done'], 20000), 'need.ps1 -Done')) || undefined }),
  },
  {
    name: 'pc_doctor',
    description: 'Use when something on the PC seems broken (voice, stage, servers, Claude Cursor) or after changing Anima files: runs the health check and returns its JSON. fix:true also repairs what it safely can.',
    inputSchema: S({ fix: { type: 'boolean', description: 'Also apply safe fixes.' } }),
    run: async (a) => doctorJson(a.fix === true),
  },
  {
    name: 'animus_show',
    description: 'Use when you finish any task that made a result (a fix, image, file, report, page), and whenever you want to show the person something: it pops a card in the Animus feed on the main monitor and, with say, Anima says what it is at the same moment (held during a game, spoken once it clears). Give one of path, url or text, plus a title and say.',
    inputSchema: S({
      path: { type: 'string', description: 'Absolute path of a local file to show.' },
      url: { type: 'string', description: 'URL to show.' },
      text: { type: 'string', description: 'Text or markdown to show.' },
      title: { type: 'string', description: 'Title of the card.' },
      from: { type: 'string', description: 'Who is showing it (task or agent name).' },
      note: { type: 'string', description: 'A short note under the title.' },
      link: { type: 'string', description: 'A related link (the chat that made it).' },
      say: { type: 'string', description: 'One short spoken line, under ~25 words, telling the person what this is and why it matters.' },
    }, ['title']),
    run: async (a) => {
      const body = {};
      for (const k of ['path', 'url', 'text', 'title', 'from', 'note', 'link', 'say']) {
        const v = str(a[k], k, { max: 200000 }); if (v !== undefined) body[k] = v;
      }
      if (!body.title) fail('title is required');
      if (!body.path && !body.url && !body.text) fail('give one of path, url or text');
      let r;
      try {
        r = await fetchText(`${ANIMUS_URL}/api/show`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        }, 10000);
      } catch (e) { fail(`Animus is not reachable at ${ANIMUS_URL}: ${oneLine(e.cause?.code || e.message)}`); }
      if (!r.ok) fail(`Animus answered HTTP ${r.status}: ${oneLine(r.text)}`);
      try { return JSON.parse(r.text); } catch { return { ok: true, response: oneLine(r.text) }; }
    },
  },
  {
    name: 'cursor',
    description: 'Use when you need to look at or operate a desktop app with Claude Cursor. Prefer bg- actions (bg-find, bg-read, bg-type, bg-click, bg-key, bg-drag, bg-scroll, bg-open): they work in the background without taking the keyboard, pointer or focus. Other actions: bringup, windows, screens, state, shot. Never approve permission prompts, UAC dialogs or payments.',
    inputSchema: S({
      action: { type: 'string', description: 'cc.py action, e.g. bg-find, bg-click, bg-type, bg-read, bg-key, bg-drag, bg-scroll, bg-open, bringup, windows, screens, state, shot.' },
      args: { type: 'object', description: 'Action arguments as key/value pairs, e.g. {"window":"Notepad","text":"hello"}. Each is passed as key=value.', additionalProperties: true },
      agent: { type: 'string', description: 'Agent name for its own cursor (defaults to Claude).' },
    }, ['action']),
    run: async (a) => {
      const action = str(a.action, 'action', { required: true, max: 40 });
      if (!/^[a-z][a-z0-9_-]*$/i.test(action)) fail(`invalid action: ${action}`);
      const py = path.join(CURSOR_HOME, '.venv', 'Scripts', 'python.exe');
      const cc = path.join(CURSOR_HOME, 'cc.py');
      if (!fs.existsSync(cc)) fail(`cc.py not found in CLAUDE_CURSOR_HOME (${CURSOR_HOME})`);
      const argv = [cc, action];
      const extra = a.args ?? {};
      if (typeof extra !== 'object' || Array.isArray(extra)) fail('args must be an object of key/value pairs');
      for (const [k, v] of Object.entries(extra)) {
        if (!/^[a-z_][a-z0-9_]*$/i.test(k)) fail(`invalid argument name: ${k}`);
        if (k === 'agent') continue;
        argv.push(`${k}=${typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}`);
      }
      const agent = str(a.agent ?? extra.agent, 'agent', { max: 60 }); if (agent) argv.push(`agent=${agent}`);
      const r = await run(fs.existsSync(py) ? py : 'python', argv, 60000, CURSOR_HOME);
      const out = check(r, `cc.py ${action}`);
      const line = lastJsonLine(out);
      try { return JSON.parse(line); } catch { return { output: out.slice(0, 20000) }; }
    },
  },
  {
    name: 'deploy_begin',
    description: 'Use when you are about to replace or edit files in the Anima folder: backs them up, writes a rollback script and takes the deploy lock. Then change the files and call deploy_finish (or deploy_rollback if it goes wrong). Refused during a game or while another deploy holds the lock.',
    inputSchema: S({
      files: { type: 'array', items: { type: 'string' }, description: 'Absolute paths inside the Anima folder that will be replaced.' },
      restart: { type: 'array', items: { type: 'string' }, description: 'PowerShell lines appended to rollback.ps1 (e.g. restart a service after restoring).' },
    }, ['files']),
    run: async (a) => {
      if (!Array.isArray(a.files) || a.files.length === 0) fail('files must be a non-empty array of absolute paths');
      const restart = a.restart ?? [];
      if (!Array.isArray(restart) || restart.some((l) => typeof l !== 'string')) fail('restart must be an array of strings');
      const items = a.files.map(insideAnimaHome);
      if ((await gameState()) === 1) fail('A full-screen game is running; deploy later.');
      if (fs.existsSync(lockFile())) fail(`another deploy is in progress (${lockFile()} exists); finish or roll it back first`);
      const backup = path.join(ANIMA_HOME, `deploy-backup-${stamp()}`);
      if (fs.existsSync(backup)) fail(`backup folder already exists: ${backup}`);
      fs.mkdirSync(backup, { recursive: true });
      const lines = ['# Rollback written by anima-tools deploy_begin', '$ErrorActionPreference = "Stop"'];
      const saved = []; const added = [];
      for (const { full, rel } of items) {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          const dst = path.join(backup, rel);
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          fs.copyFileSync(full, dst);
          saved.push(full);
          lines.push(`New-Item -ItemType Directory -Force -Path ${psq(path.dirname(full))} | Out-Null`);
          lines.push(`Copy-Item -LiteralPath ${psq(dst)} -Destination ${psq(full)} -Force`);
        } else {
          added.push(full);
          lines.push(`if (Test-Path -LiteralPath ${psq(full)}) { Remove-Item -LiteralPath ${psq(full)} -Force }`);
        }
      }
      lines.push(`if (Test-Path -LiteralPath ${psq(lockFile())}) { Remove-Item -LiteralPath ${psq(lockFile())} -Force }`);
      if (restart.length) lines.push('# restart lines', ...restart);
      lines.push('Write-Output "rollback done"');
      const rollback = path.join(backup, 'rollback.ps1');
      writeBomUtf8(rollback, lines.join('\r\n') + '\r\n');
      fs.writeFileSync(lockFile(), `${new Date().toISOString()}\r\n${rollback}\r\n`, 'utf8');
      return { backup, rollback, saved, new_files: added };
    },
  },
  {
    name: 'deploy_finish',
    description: 'Use when you have finished changing the files you passed to deploy_begin: releases the lock, remembers the rollback for later, and runs the health check.',
    inputSchema: S({ rollback: { type: 'string', description: 'The rollback path returned by deploy_begin.' } }, ['rollback']),
    run: async (a) => {
      const rollback = str(a.rollback, 'rollback', { required: true });
      if (!fs.existsSync(rollback)) fail(`rollback script not found: ${rollback}`);
      if (fs.existsSync(lockFile())) fs.unlinkSync(lockFile());
      fs.writeFileSync(lastFile(), rollback + '\r\n', 'utf8');
      return { ok: true, rollback, doctor: safeJson(await doctorJson(false)) };
    },
  },
  {
    name: 'deploy_rollback',
    description: 'Use when a deploy broke something: restores the backed-up files (default: the last finished deploy), runs its restart lines, then the health check.',
    inputSchema: S({ rollback: { type: 'string', description: 'rollback.ps1 path; defaults to the one in deploy.last.' } }),
    run: async (a) => {
      let rollback = str(a.rollback, 'rollback');
      if (!rollback) {
        if (!fs.existsSync(lastFile())) fail('no rollback given and deploy.last does not exist');
        rollback = fs.readFileSync(lastFile(), 'utf8').split(/\r?\n/)[0].trim();
      }
      if (!fs.existsSync(rollback)) fail(`rollback script not found: ${rollback}`);
      const r = await run(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', rollback], 60000, ANIMA_HOME);
      const out = check(r, 'rollback.ps1');
      return { ok: true, rollback, output: oneLine(out), doctor: safeJson(await doctorJson(false)) };
    },
  },
];

function safeJson(s) { try { return JSON.parse(s); } catch { return s; } }

// ---------- JSON-RPC over stdio ----------
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const replyErr = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg || {};
  const isRequest = id !== undefined && id !== null;
  try {
    switch (method) {
      case 'initialize':
        return reply(id, {
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'anima-tools', version: VERSION },
          instructions: INSTRUCTIONS,
        });
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return;
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      case 'tools/call': {
        const tool = TOOLS.find((t) => t.name === params?.name);
        if (!tool) return reply(id, { content: [{ type: 'text', text: `Unknown tool: ${params?.name}` }], isError: true });
        try {
          const result = await tool.run(params?.arguments || {});
          const text = typeof result === 'string' ? result : JSON.stringify(result);
          return reply(id, { content: [{ type: 'text', text }], isError: false });
        } catch (e) {
          const why = e instanceof ToolError ? e.message : `${tool.name} failed: ${oneLine(e?.message || e)}`;
          return reply(id, { content: [{ type: 'text', text: oneLine(why) }], isError: true });
        }
      }
      default:
        if (isRequest) return replyErr(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (isRequest) replyErr(id, -32603, oneLine(e?.message || e));
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    if (Array.isArray(msg)) msg.forEach((m) => handle(m)); else handle(msg);
  }
});
process.stdin.on('end', () => process.exit(0));
process.on('uncaughtException', (e) => process.stderr.write(`anima-tools: ${e?.stack || e}\n`));
process.on('unhandledRejection', (e) => process.stderr.write(`anima-tools: ${e?.stack || e}\n`));
