// owner: T1 "Shots and perf driver" (board/DECISION.md wave 2).
// Builds a complete, synthetic world for the showcase server, so screenshots and perf runs never touch the owner's DATA,
// vault, Claude transcripts or settings. Nothing is read from the machine: every word, number and picture is generated
// with a seeded generator, so the same arguments always give the same files (git hashes and server-side times aside).
//
//   node showcase/tools/make-fixture-data.mjs <dir> [--seed 7] [--notes 300] [--today 2026-12-18]   (prints the env as JSON)
//   import { makeFixtureData, seedItems } from './make-fixture-data.mjs'
//
// makeFixtureData(dir, opts) writes:
//   <dir>/data/showcase.json        SHOWCASE_DATA: popUp off, sound on, changes.roots, notes.vault, icy accent
//   <dir>/projects/animus-ui        a git repo with 6 commits and an uncommitted file; projects/kotone-voice: 3 commits
//   <dir>/claude/projects/...       CLAUDE_CONFIG_DIR: a usage corpus (4 projects x 3 sessions x 30 turns, last 13 days)
//   <dir>/vault/                    tools/make-fixture-vault.mjs (obsidian.json + "Fixture Vault" with --notes notes)
//   <dir>/studio/home, /studio/Projects   ANIMA_STUDIO_HOME for ../studio/studio.mjs (5 boards, workers in every state)
//   <dir>/bin/claude(.cmd)          a fake `claude` CLI, first on PATH, so no real session is ever listed
//   <dir>/home                      HOME / USERPROFILE / APPDATA / XDG_CONFIG_HOME for the server processes
//   <dir>/assets/*.png              generated pictures (sky, poster, chart) for the seeded feed items
// and returns { dir, data, env, studioEnv, writeStudioConfig(port), assets, repo, vault, claudeDir, today }.
// seedItems(base) posts six outputs to a running server (POST /api/show) and pins one.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { makeFixtureVault, VAULT_IDS } from './make-fixture-vault.mjs';

const W = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o, null, 2)); };
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ---------- a tiny PNG writer (RGB, filter 0) ----------
function png(w, h, px) {         // px(x, y) -> [r, g, b]
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const o = y * (w * 3 + 1); raw[o] = 0; for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y); raw[o + 1 + x * 3] = r; raw[o + 2 + x * 3] = g; raw[o + 3 + x * 3] = b; } }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function makeAssets(dir, rnd) {
  const out = {};
  // an icy sky over soft hills with a low sun glow
  const stars = Array.from({ length: 60 }, () => [rnd() * 960, rnd() * 300, 0.4 + rnd() * 0.6]);
  out.sky = path.join(dir, 'sky.png');
  W(out.sky, png(960, 600, (x, y) => {
    let c = mix([168, 208, 240], [236, 246, 255], y / 600);
    const d = Math.hypot(x - 700, y - 360); c = mix(c, [255, 255, 255], Math.max(0, 1 - d / 260) * 0.8);
    const hill = 430 + Math.sin(x / 140) * 40 + Math.sin(x / 53) * 12, hill2 = 480 + Math.sin(x / 90 + 2) * 30;
    if (y > hill) c = mix([120, 160, 196], [200, 224, 240], (y - hill) / 200);
    if (y > hill2) c = mix([88, 124, 160], [170, 200, 224], (y - hill2) / 160);
    for (const [sx, sy, a] of stars) if (Math.abs(x - sx) < 1.5 && Math.abs(y - sy) < 1.5 && y < hill) c = mix(c, [255, 255, 255], a);
    return c.map(clamp);
  }));
  // a poster: glass rings on white
  out.poster = path.join(dir, 'poster.png');
  W(out.poster, png(600, 840, (x, y) => {
    let c = mix([250, 252, 255], [222, 236, 250], y / 840);
    for (const [cx, cy, r] of [[300, 330, 170], [220, 420, 110], [390, 470, 90]]) { const d = Math.abs(Math.hypot(x - cx, y - cy) - r); if (d < 10) c = mix(c, [120, 180, 230], (1 - d / 10) * 0.55); }
    if (y > 690 && y < 704 && x > 120 && x < 480) c = [40, 56, 80];
    if (y > 724 && y < 732 && x > 180 && x < 420) c = [120, 140, 170];
    return c.map(clamp);
  }));
  // a bar chart
  const bars = Array.from({ length: 12 }, () => 0.2 + rnd() * 0.75);
  out.chart = path.join(dir, 'chart.png');
  W(out.chart, png(800, 450, (x, y) => {
    let c = [252, 253, 255];
    if (y % 75 === 0) c = [228, 236, 246];
    const i = Math.floor((x - 40) / 60), inBar = x > 40 && (x - 40) % 60 > 12 && i < 12;
    if (inBar && y > 420 - bars[i] * 380 && y < 420) c = mix([110, 170, 225], [170, 210, 245], (x - 40) % 60 / 60);
    return c.map(clamp);
  }));
  out.snippet = path.join(dir, 'snippet.js');
  W(out.snippet, "// fixture snippet\nexport const greet = name => `Hello, ${name}.`;\nconsole.log(greet('Animus'));\n");
  return out;
}

// ---------- git ----------
function makeRepos(root, tmp, now) {
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Claude', GIT_AUTHOR_EMAIL: 'claude@example.invalid', GIT_COMMITTER_NAME: 'Claude', GIT_COMMITTER_EMAIL: 'claude@example.invalid',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig') };
  W(env.GIT_CONFIG_GLOBAL, '[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n');
  const repos = {
    'animus-ui': ['Add glass pill for the peek card', 'Feed: newest at the bottom like a chat', 'Changes view with version names', 'Open animation', 'Icy accent in :root', 'Top-left: New, Hide sidebar, Back, Forward'],
    'kotone-voice': ['Wake word on the new mic', 'Lower first-audio latency', 'Breath between lines'],
  };
  const out = {};
  let k = Object.values(repos).flat().length;                    // distinct commit times (newest = 20 min ago): a stable order
  for (const [name, msgs] of Object.entries(repos)) {
    const repo = path.join(root, name); fs.mkdirSync(repo, { recursive: true });
    const git = (a, extra) => execFileSync('git', a, { cwd: repo, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    git(['init', '-q']);
    msgs.forEach((m, i) => {
      const at = new Date(now - (20 + 47 * --k) * 60000).toISOString(), when = { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at };
      W(path.join(repo, `part${i}.css`), `.p${i}{margin:${i}px}\n`.repeat(4 + i * 3)); git(['add', '-A']); git(['commit', '-q', '-m', m], when);
    });
    W(path.join(repo, 'wip.css'), '.wip{opacity:.5}\n');
    out[name] = repo;
  }
  return out;
}

// ---------- Claude usage corpus ----------
function makeUsage(claudeDir, rnd, now) {
  const PROJ = [['-home-me-animus-ui', '/home/me/animus-ui', 'claude-opus-5-5'], ['-home-me-kotone-voice', '/home/me/kotone-voice', 'claude-opus-5-5'],
    ['-home-me-anima-hub', '/home/me/anima-hub', 'claude-sonnet-5-5'], ['-home-me-notes', '/home/me/notes', 'claude-haiku-5-5']];
  const SUM = ['Release build', 'Glass icon export', 'Usage view', 'Hub reconnect fix', 'Daily notes'];
  let mid = 0;
  for (const [dir, cwd, model] of PROJ) for (let s = 0; s < 3; s++) {
    const sid = `${dir.slice(-8)}-s${s}`, lines = [JSON.stringify({ type: 'summary', summary: SUM[(s + mid) % SUM.length] })];
    for (let k = 0; k < 30; k++) {
      mid++; const ts = new Date(now - Math.floor(rnd() * 13 * 86400e3)).toISOString();
      lines.push(JSON.stringify({ parentUuid: null, isSidechain: false, cwd, sessionId: sid, type: 'assistant', uuid: 'u' + mid, timestamp: ts, requestId: 'r' + mid,
        message: { id: 'm' + mid, role: 'assistant', model, content: [], usage: { input_tokens: Math.floor(rnd() * 4000), output_tokens: Math.floor(rnd() * 9000), cache_creation_input_tokens: Math.floor(rnd() * 40000), cache_read_input_tokens: Math.floor(rnd() * 500000) } } }));
    }
    W(path.join(claudeDir, 'projects', dir, sid + '.jsonl'), lines.join('\n') + '\n');
  }
}

// ---------- Studio boards (for ../studio/studio.mjs) ----------
const ROLES = [{ id: 'coder', label: 'Coder', color: '#7FB8E8' }, { id: 'art', label: 'Art', color: '#A9C8F0' }, { id: 'tester', label: 'Tester', color: '#8FD3E0' }, { id: 'planner', label: 'Planner', color: '#B7C4D8' }];
const BOARDS = {
  starfall: { tasks: [['Save system with three slots', 'doing', 'coder', 'ada'], ['Title screen art pass', 'doing', 'art', 'mira'], ['Controller rebinding menu', 'todo', 'coder'], ['Double jump feel', 'review', 'tester', 'juno'], ['Project setup', 'done', 'planner', 'otto']],
    workers: [['ada', 'coder', 1, 'busy', 'Writing the slot picker and wiring it to the pause menu.'], ['mira', 'art', 2, 'needs', 'Which logo for the title screen: the white one or the glass one?'], ['juno', 'tester', 4, 'done', 'Double jump works on all three maps. Ready for review.'], ['otto', 'planner', 5, 'idle', 'Waiting for the next task.']] },
  'animus-ui': { tasks: [['Studio overview of all projects', 'doing', 'coder', 'lumen'], ['Icy white icon pass', 'review', 'art', 'frost'], ['Sound table', 'doing', 'coder', 'echo'], ['Usage per project', 'done', 'coder']],
    workers: [['lumen', 'coder', 1, 'busy', 'Building the glass cards for each project.'], ['echo', 'coder', 3, 'needs', 'Waiting for your OK on a permission prompt.'], ['frost', 'art', 2, 'done', 'Three icon variants exported at 64 and 256.']] },
  'kotone-voice': { tasks: [['Wake word on the new mic', 'doing', 'coder', 'vox'], ['Voice latency check', 'review', 'tester', 'hertz']],
    workers: [['vox', 'coder', 1, 'failed', 'Crashed: the audio device was busy.'], ['hertz', 'tester', 2, 'done', 'Median reply latency is 640 ms.']] },
  'clip-farming': { tasks: [['Cut the best 30 s from last night', 'doing', 'art', 'reel'], ['Upload schedule', 'todo', 'planner']], workers: [['reel', 'art', 1, 'busy', 'Scoring clips, 14 of 52 done.']] },
  website: { tasks: [['New landing hero', 'todo', 'art'], ['Fix mobile nav', 'todo', 'coder']], workers: [] },
};
function makeStudio(dir, now, claudePath) {
  const ago = m => new Date(now - m * 60000).toISOString();
  const home = path.join(dir, 'home'), root = path.join(dir, 'Projects'), reg = { v: 1, current: 'starfall', projects: [] }, agents = [];
  let n = 0;
  for (const [id, d] of Object.entries(BOARDS)) {
    const p = path.join(root, id), a = (...x) => path.join(p, '.anima', ...x);
    W(a('studio.json'), { v: 1, id, name: id, defaults: { model: 'sonnet', effort: 'medium', permissionMode: 'auto', maxWorkers: 4 } });
    W(a('roles.json'), { roles: ROLES });
    d.tasks.forEach(([title, status, role, worker], i) => { const tid = 't-' + String(i + 1).padStart(4, '0'); W(a('tasks', tid + '.json'), { id: tid, title, detail: '', status, role, worker: worker || null, created: ago(90), updated: ago(5), note: '' }); });
    const ws = d.workers.map(([name, role, ti, kind, line]) => {
      const bg = (++n).toString(16).padStart(8, 'a'), sid = 'sess-' + bg;
      agents.push({ id: bg, sessionId: sid, state: kind === 'failed' ? 'failed' : 'running', status: { busy: 'busy', needs: 'busy', done: 'idle', idle: 'idle', failed: 'idle' }[kind] });
      W(a('status', name + '.json'), { state: { busy: 'working', needs: 'needs-you', done: 'done', idle: 'working', failed: 'working' }[kind], task: 't-' + String(ti).padStart(4, '0'), text: line, seen: 0, ts: ago(2) });
      return { name, role, task: 't-' + String(ti).padStart(4, '0'), bgId: bg, sessionId: sid, model: 'sonnet', startedAt: now - 3600e3, inboxSent: 0, stopped: false };
    });
    W(a('workers.json'), { workers: ws });
    W(a('log.jsonl'), ws.map((w, i) => JSON.stringify({ ts: ago(5 + i * 7), who: w.name, type: 'start', text: d.tasks[0][0] })).join('\n') + '\n');
    reg.projects.push({ id, name: id, path: p, addedAt: ago(1000) });
  }
  W(path.join(dir, 'agents.json'), agents);
  const writeConfig = port => {
    W(path.join(home, 'config.json'), { port, animaName: 'Anima', roots: [root], maxWorkersGlobal: 8, gameProbe: '', sayUrl: '', claudePath });
    W(path.join(home, 'projects.json'), reg);
  };
  return { home, root, writeConfig };
}

// ---------- a fake `claude` (first on PATH) ----------
function makeFakeClaude(binDir, agentsJson) {
  const js = path.join(binDir, 'fake-claude.mjs');
  W(js, `#!/usr/bin/env node
// fixture stand-in for the Claude Code CLI (tools/make-fixture-data.mjs). Never calls the real one.
import fs from 'node:fs';
const a = process.argv.slice(2);
if (a[0] === 'agents') { try { process.stdout.write(fs.readFileSync(${JSON.stringify(agentsJson)}, 'utf8')); } catch { process.stdout.write('[]'); } }
else if (a[0] === 'logs') process.stdout.write('* Read the pause menu scene.\\n* Added SlotPicker with three slots.\\n');
else if (a[0] === '--version' || a[0] === '-v') process.stdout.write('0.0.0 (fixture)\\n');
else process.stdout.write('');
`);
  const sh = path.join(binDir, 'claude');
  W(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`); fs.chmodSync(sh, 0o755); fs.chmodSync(js, 0o755);
  W(path.join(binDir, 'claude.cmd'), `@echo off\r\n"${process.execPath}" "${js}" %*\r\n`);
  return process.platform === 'win32' ? path.join(binDir, 'claude.cmd') : sh;
}

export function makeFixtureData(dir, { seed = 7, notes = 300, today = '' } = {}) {
  dir = path.resolve(dir); fs.mkdirSync(dir, { recursive: true });
  const rnd = mulberry32(seed), now = Date.now();
  const data = path.join(dir, 'data'), home = path.join(dir, 'home'), bin = path.join(dir, 'bin');
  for (const d of [data, home, path.join(home, 'AppData', 'Roaming'), path.join(home, 'AppData', 'Local'), path.join(home, '.config')]) fs.mkdirSync(d, { recursive: true });
  const assets = makeAssets(path.join(dir, 'assets'), rnd);
  const repos = makeRepos(path.join(dir, 'projects'), dir, now);
  const claudeDir = path.join(dir, 'claude'); makeUsage(claudeDir, rnd, now);
  const vault = makeFixtureVault(path.join(dir, 'vault'), { n: notes, seed, today });
  const claudePath = makeFakeClaude(bin, path.join(dir, 'studio', 'agents.json'));
  const studio = makeStudio(path.join(dir, 'studio'), now, claudePath);
  W(path.join(data, 'showcase.json'), {
    popUp: false, sound: true, autoplay: false, watchDownloads: false,
    changes: { roots: [path.join(dir, 'projects')] },
    notes: { vault: VAULT_IDS.main, folder: 'Animus' },
    anima: { name: 'Anima', model: path.join(dir, 'no-model.vrm') },
    ui: { accent: 'icy' },
  });
  // calendar.json: two appointments today (one being told now) and one tomorrow, synced just now (no claude call)
  const H = 3600000, ev = (id, title, dt, len, location = '') => ({ id, title, start: now + dt, end: now + dt + len, allDay: false, location, calendar: 'Fixture', link: '', private: false });
  const cal = [ev('fx-c1', 'Fixture dentist', 25 * 60000, H, 'Fixture St 1'), ev('fx-c2', 'Fixture call with the team', 4 * H, H / 2), ev('fx-c3', 'Fixture haircut', 26 * H, H)];
  W(path.join(data, 'calendar.json'), { events: cal, syncedAt: now, error: '', marks: { [`fx-c1@${now + 25 * 60000}`]: { state: 'told', at: now, n: 1 } }, morningDay: '' });
  const sep = process.platform === 'win32' ? ';' : ':';
  const homeEnv = { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: path.join(home, '.config') };
  const env = {
    ...homeEnv, PATH: bin + sep + (process.env.PATH || process.env.Path || ''),
    SHOWCASE_DATA: data, SHOWCASE_NO_LAUNCH: '1', CLAUDE_CONFIG_DIR: claudeDir, ANIMUS_OBSIDIAN_JSON: vault.obsidianJson,
    ANIMUS_CLAUDE_BIN: claudePath,
  };
  const studioEnv = { ...homeEnv, PATH: env.PATH, ANIMA_STUDIO_HOME: studio.home, CLAUDE_CONFIG_DIR: claudeDir };
  return { dir, data, env, studioEnv, writeStudioConfig: studio.writeConfig, assets, repos, repo: repos['animus-ui'], vault, claudeDir, claudePath, today: vault.today };
}

// six outputs, newest last; the poster is pinned (Saved)
export async function seedItems(base, fx) {
  const show = b => fetch(base + '/api/show', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const a = fx.assets, made = [];
  for (const b of [
    { text: 'Morning. Three builds went green overnight and the icon set is exported in every size.', from: 'Studio worker' },
    { path: a.chart, title: 'Tokens per day', from: 'Usage chat', note: 'Two weeks, all projects.' },
    { path: a.sky, title: 'Winter sky over the hills', from: 'Image chat', note: 'Second pass with a softer glow.' },
    { path: a.snippet, title: 'greet.js', from: 'Claude Code' },
    { url: 'https://example.com/docs/animus', title: 'Animus design notes', from: 'Research chat' },
    { path: a.poster, title: 'Poster draft', from: 'Image chat' },
  ]) { made.push(await show(b)); await wait(30); }
  const items = (await (await fetch(base + '/api/items')).json()).items || [];
  const poster = items.find(i => i.title === 'Poster draft');
  if (poster) await fetch(base + '/api/item', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: poster.id, pinned: true }) });
  return items.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  const dir = a.find(x => !x.startsWith('--') && !Object.values({ s: opt('seed'), n: opt('notes'), t: opt('today') }).includes(x));
  if (!dir) { console.error('usage: node make-fixture-data.mjs <dir> [--seed 7] [--notes 300] [--today YYYY-MM-DD]'); process.exit(2); }
  const fx = makeFixtureData(dir, { seed: Number(opt('seed') || 7), notes: Number(opt('notes') || 300), today: opt('today') || '' });
  console.log(JSON.stringify({ dir: fx.dir, env: fx.env, studioEnv: fx.studioEnv, vault: fx.vault.vault, repo: fx.repo }, null, 1));
}
