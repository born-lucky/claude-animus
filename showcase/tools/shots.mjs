// owner: T1 "Shots and perf driver" (board/DECISION.md wave 2).
// Screenshots and perf numbers of the real showcase server, on fixture data only (tools/make-fixture-data.mjs).
//
//   node showcase/tools/shots.mjs [--views feed,notes,...] [--widths 1440,1100,900] [--accent icy|mint|icy,mint]
//                                 [--out <dir>] [--tag <prefix>] [--golden save|compare] [--golden-max 0.04]
//                                 [--theme dark|light] [--panes '<layout json>'] [--eval '<js>'] [--browser <path>] [--gate-url <url>] [--gate] [--settle 900] [--keep] [--json] [--no-studio]
//   --gate          ask the gate off Windows too (tests);  --plant-error  log one console.error after load (the run must fail)
//
// What it does:
//   1. On Windows it first asks the owner's running Animus (GET http://127.0.0.1:8774/api/quiet, or --gate-url) and refuses
//      (exit 3) unless it says {clear:true}: no answer counts as busy. It asks again before every width and stops if busy.
//   2. Builds a fixture world in a temp folder (items, git repos, usage corpus, vault, Studio boards, a fake `claude` first on
//      PATH, HOME/APPDATA redirected), starts a stub hub + avatar stage, ../studio/studio.mjs (if present) and showcase.mjs.
//      tools/make-fixture-claude.mjs (A1), when present, is called as makeFixtureClaude(dir) and its { env } is merged in.
//   3. Headless Chrome (Linux/macOS) or Edge (Windows) with its own --user-data-dir in the temp folder (never the owner's
//      profile), --disable-features=BackForwardCache, muted. CDP only: no virtual time (it hangs on SSE).
//   4. Every view at every width (and accent): one PNG <out>/<tag><view>-<accent>-<width>.png; perf per page load (DCL, load,
//      FCP, LCP, long tasks) and per view switch (setView -> drawn, long tasks while settling), plus every performance.mark /
//      measure the page made itself (e.g. notes-first-paint).
//   5. Console errors, uncaught exceptions and failed requests fail the run (exit 1). Allowed: the 404 of an optional part
//      (/ui/parts/{drag,agents,mind,talk}.{js,css}) while that part is not built yet; it is counted and printed.
//   6. --golden save writes a quarter-size PNG per shot to tools/goldens/; --golden compare diffs against them (share of
//      pixels off by more than 24/255 in any channel) and fails above --golden-max.
// Leaves nothing running: every process it started is stopped and the temp folder removed (unless --keep).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeFixtureData, seedItems } from './make-fixture-data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const WIN = process.platform === 'win32';
const args = process.argv.slice(2);
const has = k => args.includes('--' + k);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
const list = (k, d) => String(opt(k, d)).split(',').map(s => s.trim()).filter(Boolean);

const SECTIONS = (() => { const m = fs.readFileSync(path.join(ROOT, 'ui', 'index.html'), 'utf8').match(/const SECTIONS\s*=\s*\[([^\]]*)\]/); return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : ['feed']; })();
const VIEWS = list('views', SECTIONS.join(','));
const WIDTHS = list('widths', '1440,1100,900').map(Number);
const HEIGHT = { 1440: 900, 1100: 800, 900: 700 };
const ACCENTS = list('accent', 'icy');
const OUT = path.resolve(opt('out', path.join(ROOT, '..', 'out', 'shots')));
const TAG = opt('tag', '');
const GOLDEN = opt('golden', ''), GOLDEN_DIR = path.join(HERE, 'goldens'), GOLDEN_MAX = Number(opt('golden-max', '0.04'));
const SETTLE = Number(opt('settle', '900'));
const GATE_URL = opt('gate-url', 'http://127.0.0.1:8774/api/quiet');
const OPTIONAL_PART = /\/ui\/parts\/(drag|agents|mind|talk|panes|health)\.(js|css)(\?|$)/;
const EVAL = opt('eval', '');     // --eval '<js>': run in the page just before every shot (open a menu, type in a box); one extra settle after it
const THEME = opt('theme', '');   // --theme dark|light: parts/theme.js theme to start with (localStorage theme)
const PANES = opt('panes', '');   // --panes '<layout json>': parts/panes.js layout to start with (localStorage panes.layout)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = (...a) => { if (!has('json')) console.log(...a); };

for (const v of VIEWS) if (!SECTIONS.includes(v)) { console.error(`shots: unknown view "${v}" (known: ${SECTIONS.join(', ')})`); process.exit(2); }
if (GOLDEN && !['save', 'compare'].includes(GOLDEN)) { console.error('shots: --golden save|compare'); process.exit(2); }

// ---------- 1. the owner's quiet gate (Windows only: that is where the owner plays) ----------
async function gateClear() {
  try { const r = await fetch(GATE_URL, { signal: AbortSignal.timeout(1500) }); const j = await r.json(); return { clear: j && j.clear === true, why: j && j.host && j.host.why || (j && j.clear === true ? 'clear' : 'busy') }; }
  catch (e) { return { clear: false, why: 'no answer from ' + GATE_URL + ' (counts as busy)' }; }
}
const ASK_GATE = WIN || has('gate');
if (ASK_GATE) {
  const g = await gateClear();
  if (!g.clear) { console.error('shots: refused, the quiet gate says busy: ' + g.why); process.exit(3); }
  say('gate: clear');
} else say('gate: not Windows, the owner\'s gate is not asked');

// ---------- 2. fixture world and servers ----------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-shots-'));
const kids = [], servers = [];
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const free = async () => { const s = http.createServer(); const p = await listen(s); await new Promise(r => s.close(r)); return p; };
async function waitOk(url, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url, { signal: AbortSignal.timeout(800) })).ok) return true; } catch (e) { /* not up yet */ } await sleep(100); } return false; }
let exitCode = 0;
const result = { views: VIEWS, widths: WIDTHS, accents: ACCENTS, out: OUT, shots: [], loads: [], switches: [], marks: {}, console: [], optionalMissing: [], golden: [], failures: [] };
const fail = msg => { result.failures.push(msg); exitCode = 1; };

let chrome = null, ws = null, gateTimer = null, closeBrowser = null;
async function cleanup() {
  clearInterval(gateTimer);
  if (closeBrowser) { try { await Promise.race([closeBrowser(), sleep(1500)]); await sleep(300); } catch (e) { /* killed below */ } }
  try { ws && ws.close(); } catch (e) { /* closing anyway */ }
  for (const k of kids) { try { k.kill(WIN ? undefined : 'SIGKILL'); } catch (e) { /* already gone */ } }
  for (const s of servers) { try { s.closeAllConnections && s.closeAllConnections(); s.close(); } catch (e) { /* already closed */ } }
  await sleep(400);
  if (!has('keep')) { try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { say('could not remove ' + TMP + ': ' + e.message); } }
  else say('kept ' + TMP);
}
process.on('SIGINT', () => { cleanup().then(() => process.exit(130)); });

try {
  const fx = makeFixtureData(path.join(TMP, 'fx'));
  let extraEnv = {};
  const fc = path.join(HERE, 'make-fixture-claude.mjs');
  if (fs.existsSync(fc)) {
    try {
      const m = await import(pathToFileURL(fc).href), f = m.makeFixtureClaude || m.default;
      const r = typeof f === 'function' ? await f(path.join(TMP, 'fx', 'claude-agents'), { claudeDir: fx.claudeDir }) : null;
      if (r && r.env) extraEnv = r.env;
      else if (r && r.configDir && r.bin) {                       // A1's shape: { configDir, bin }: its sessions + our usage corpus in one config dir
        fs.cpSync(path.join(fx.claudeDir, 'projects'), path.join(r.configDir, 'projects'), { recursive: true });
        extraEnv = { CLAUDE_CONFIG_DIR: r.configDir, ANIMUS_CLAUDE_BIN: r.bin };
      }
      say('fixture claude: tools/make-fixture-claude.mjs (' + (Object.keys(extraEnv).join(', ') || 'nothing used') + ')');
    } catch (e) { fail('make-fixture-claude.mjs failed: ' + e.message); }
  }

  // stub hub (Anima chat) and avatar stage (game flag always 0)
  const hub = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), j = o => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><body style="margin:0;font:14px/1.5 system-ui,sans-serif;background:transparent"><div style="padding:18px 22px;font-weight:600">Chat (stand-in hub page)</div><div style="padding:0 22px;opacity:.6">The real hub chat is shown here.</div></body>'); }
    if (u.pathname === '/api/events' || u.pathname === '/api/anima/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': hi\n\n'); return; }
    if (u.pathname === '/api/state') return j({ busy: false, state: 'idle' });
    if (u.pathname === '/api/history') return j([{ role: 'anima', text: 'Good morning. I kept an eye on the builds overnight, everything is green.', at: 2 }]);
    if (u.pathname === '/api/brief') return j({ needs: [{ id: 'c1', title: 'Release chat', canSend: true }], active: [{ id: 'c2', title: 'Icon chat', canSend: true }], recent: [] });
    return j({ ok: true });
  });
  const avatar = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(req.url.startsWith('/game') ? '0' : 'ok'); });
  servers.push(hub, avatar);
  const hubPort = await listen(hub), avPort = await listen(avatar);

  // Studio (the embedded board), on its own fixture home
  const studioJs = path.join(ROOT, '..', 'studio', 'studio.mjs');
  let studioUrl = 'http://127.0.0.1:' + avPort;
  if (fs.existsSync(studioJs) && !has('no-studio')) {
    const sp = await free(); fx.writeStudioConfig(sp);
    kids.push(spawn(process.execPath, [studioJs], { env: { ...process.env, ...fx.studioEnv }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }));
    studioUrl = 'http://127.0.0.1:' + sp;
    if (!await waitOk(studioUrl + '/api/health')) fail('studio did not start');
  }

  // the real showcase server
  const PORT = await free(), BASE = 'http://127.0.0.1:' + PORT;
  const serverErr = [];
  const srv = spawn(process.execPath, [path.join(ROOT, 'showcase.mjs')], {
    env: { ...process.env, ...fx.env, ...extraEnv, SHOWCASE_PORT: String(PORT), SHOWCASE_GAME_URL: `http://127.0.0.1:${avPort}/game`, ANIMA_HUB_URL: 'http://127.0.0.1:' + hubPort,
      ANIMA_SUMMON_URL: `http://127.0.0.1:${avPort}/summon`, ANIMA_STUDIO_URL: studioUrl, CLAUDE_CURSOR_URL: `http://127.0.0.1:${avPort}/cursor` },
    stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  srv.stderr.on('data', d => serverErr.push(String(d)));
  kids.push(srv);
  if (!await waitOk(BASE + '/api/ping')) throw new Error('showcase.mjs did not start: ' + serverErr.join('').slice(-800));
  // the fixture server has no host: report "quiet" to its own gate so it behaves like a calm desktop
  const report = () => fetch(BASE + '/api/quiet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quns: 5, fullscreen: false, fg: 'fixture', stage: 0 }) }).catch(e => serverErr.push('quiet report: ' + e.message));
  await report(); gateTimer = setInterval(report, 2000);
  result.items = await seedItems(BASE, fx);
  say(`server ${BASE} (studio ${studioUrl}), ${result.items} items, fixture ${TMP}`);

  // ---------- 3. the browser ----------
  const browser = opt('browser', process.env.SHOTS_BROWSER || (WIN
    ? ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(f => fs.existsSync(f))
    : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(f => fs.existsSync(f))));
  if (!browser || !fs.existsSync(browser)) throw new Error('no browser found (use --browser <path>)');
  const DBG = await free(), profile = path.join(TMP, 'browser-profile');
  const bargs = ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`, '--disable-features=BackForwardCache',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--mute-audio', '--hide-scrollbars',
    '--window-size=1440,900', '--force-device-scale-factor=1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'];
  if (!WIN && typeof process.getuid === 'function' && process.getuid() === 0) bargs.unshift('--no-sandbox');
  chrome = spawn(browser, bargs, { stdio: 'ignore', windowsHide: true }); kids.push(chrome);
  let wsUrl = '';
  for (let i = 0; i < 150 && !wsUrl; i++) { try { const l = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json(); wsUrl = (l.find(t => t.type === 'page') || {}).webSocketDebuggerUrl || ''; } catch (e) { /* not up yet */ } if (!wsUrl) await sleep(100); }
  if (!wsUrl) throw new Error('browser did not open its debugging port');
  ws = new WebSocket(wsUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let seq = 0; const waiting = new Map(), reqs = new Map();
  let phase = 'start';
  const consoleLine = (kind, text, url = '') => {
    if (OPTIONAL_PART.test(url) || (kind === 'log' && OPTIONAL_PART.test(text))) { const p = (url || text).match(OPTIONAL_PART)[0]; if (!result.optionalMissing.includes(p)) result.optionalMissing.push(p); return; }
    result.console.push(`[${phase}] ${kind}: ${text}${url ? ' ' + url : ''}`.slice(0, 400));
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { const { r, x } = waiting.get(m.id); waiting.delete(m.id); m.error ? x(new Error(JSON.stringify(m.error))) : r(m.result); return; }
    const p = m.params || {};
    if (m.method === 'Runtime.exceptionThrown') consoleLine('exception', (p.exceptionDetails.exception && p.exceptionDetails.exception.description) || p.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') consoleLine('console.error', p.args.map(a => a.value !== undefined ? a.value : a.description).join(' '));
    else if (m.method === 'Log.entryAdded' && p.entry.level === 'error') consoleLine('log', p.entry.text, p.entry.url || '');
    else if (m.method === 'Network.requestWillBeSent') reqs.set(p.requestId, p.request.url);
    else if (m.method === 'Network.loadingFailed' && !p.canceled && !/ERR_ABORTED/.test(p.errorText)) { const u = reqs.get(p.requestId) || ''; if (!/\/api\/(events|anima\/events)/.test(u)) consoleLine('request failed', p.errorText, u); }
  };
  const cdp = (method, params = {}) => new Promise((r, x) => { const id = ++seq; waiting.set(id, { r, x }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text); return r.result.value; };
  const until = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await ev(expr)) return true; } catch (e) { /* page busy or navigating */ } await sleep(120); } return false; };
  closeBrowser = () => cdp('Browser.close');
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Network.enable');
  // perf observers, installed before any page script
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const P = window.__shots = { lt: [], lcp: 0, fcp: 0 };
    ${THEME ? `try { localStorage.setItem('theme', ${JSON.stringify(THEME)}); } catch (e) { P.noTheme = true; }` : ''}
    ${PANES ? `try { localStorage.setItem('panes.layout', ${JSON.stringify(PANES)}); } catch (e) { P.noPanes = true; }` : ''}
    try { new PerformanceObserver(l => l.getEntries().forEach(e => P.lt.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ type: 'longtask', buffered: true }); } catch (e) { P.noLongtask = true; }
    try { new PerformanceObserver(l => l.getEntries().forEach(e => { P.lcp = Math.round(e.startTime); })).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) { P.noLcp = true; }
    try { new PerformanceObserver(l => l.getEntries().forEach(e => { if (e.name === 'first-contentful-paint') P.fcp = Math.round(e.startTime); })).observe({ type: 'paint', buffered: true }); } catch (e) { P.noPaint = true; }
  })();` });

  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  let nav = 0;
  async function load(w, acc) {
    phase = `load ${acc}-${w}`;
    await cdp('Page.navigate', { url: `${BASE}/?shots=${++nav}#open=feed` });
    if (!await until('document.readyState === "complete" && typeof mode !== "undefined" && mode === "stage"', 20000)) { fail(`app did not open at ${w}`); return false; }
    await ev(`(() => { if (typeof setAccent === 'function') setAccent(${JSON.stringify(acc)}, true); else document.body.dataset.accent = ${JSON.stringify(acc)}; return true; })()`);
    await sleep(1200);
    if (has('plant-error')) await ev(`console.error('shots: planted error'); true`);   // proves that console errors fail the run
    const t = await ev(`(() => { const n = performance.getEntriesByType('navigation')[0] || {}, P = window.__shots || {}; return { dcl: Math.round(n.domContentLoadedEventEnd || 0), load: Math.round(n.loadEventEnd || 0), fcp: P.fcp || 0, lcp: P.lcp || 0, longTasks: (P.lt || []).length, longMs: (P.lt || []).reduce((a, x) => a + x[1], 0), heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null }; })()`);
    result.loads.push({ width: w, accent: acc, ...t });
    return true;
  }
  const READY = {
    feed: '!!document.querySelector("#feed .post, #feed .empty")',
    saved: '!!document.querySelector("#feed .post, #feed .empty, .empty:not(.hidden)")',
    gallery: '!!document.querySelector(".thumb, #gallery img, .gallery")',
    changes: '!!document.querySelector("#changes .ver, #changes .empty")',
    usage: '(() => { const u = document.querySelector("#usage"); return !!u && u.children.length > 0 && !u.querySelector(".uskel, .loading"); })()',
    studio: '(() => { const f = document.querySelector("#studioFrame"); return !!f && !!f.getAttribute("src") && window.__studioLoaded === f.getAttribute("src"); })()',   // cross-origin: its load event
    anima: '!!document.querySelector("#aroom")',
    notes: '(() => { const n = document.querySelector("#notes"); return !!n && n.children.length > 0; })()',
  };
  async function visit(v, w, acc) {
    phase = `${v} ${acc}-${w}`;
    const t = await ev(`(async () => {
      const P = window.__shots, lt0 = P.lt.length;
      const sf = document.querySelector('#studioFrame');
      if (sf && !sf.__shots) { sf.__shots = 1; sf.addEventListener('load', () => { window.__studioLoaded = sf.getAttribute('src'); }); }
      performance.mark('shots:${v}:go');
      setView(${JSON.stringify(v)});
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      performance.mark('shots:${v}:drawn');
      const m = performance.measure('shots:${v}', 'shots:${v}:go', 'shots:${v}:drawn');
      window.__lt0 = lt0;
      return { drawn: Math.round(m.duration), view };
    })()`);
    if (t.view !== v) fail(`setView('${v}') left view = ${t.view}`);
    const t0 = Date.now(), ready = await until(READY[v] || 'true', v === 'studio' ? 15000 : 8000);
    const readyMs = Date.now() - t0;
    if (!ready) say(`  note: ${v} at ${w} not ready by its selector; shot taken anyway`);
    await sleep(SETTLE + (v === 'studio' ? 900 : 0));              // the board fetches its own data after its load event
    if (EVAL) { await ev(EVAL); await sleep(Math.max(400, SETTLE)); }
    const lt = await ev(`(() => { const l = window.__shots.lt.slice(window.__lt0); return [l.length, l.reduce((a, x) => a + x[1], 0), l.reduce((a, x) => Math.max(a, x[1]), 0)]; })()`);
    const name = `${TAG}${v}-${acc}-${w}`;
    const shot = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(shot.data, 'base64'));
    result.shots.push(path.join(OUT, name + '.png'));
    result.switches.push({ view: v, width: w, accent: acc, drawnMs: t.drawn, readyMs: ready ? readyMs : null, longTasks: lt[0], longMs: lt[1], maxLongMs: lt[2] });
    if (GOLDEN) {
      const h = HEIGHT[w] || Math.round(w * 0.625);
      const th = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 0.25 } });
      const gfile = path.join(GOLDEN_DIR, name.slice(TAG.length) + '.png'), buf = Buffer.from(th.data, 'base64');
      if (GOLDEN === 'save') { fs.mkdirSync(GOLDEN_DIR, { recursive: true }); fs.writeFileSync(gfile, buf); result.golden.push({ name, saved: true }); }
      else if (!fs.existsSync(gfile)) result.golden.push({ name, missing: true });
      else { const d = pngDiff(fs.readFileSync(gfile), buf); result.golden.push({ name, diff: d }); if (d === null || d > GOLDEN_MAX) fail(`golden ${name}: ${d === null ? 'size differs' : (d * 100).toFixed(1) + '% of pixels differ'} (max ${(GOLDEN_MAX * 100).toFixed(1)}%)`); }
    }
  }

  for (const acc of ACCENTS) for (const w of WIDTHS) {
    if (ASK_GATE) { const g = await gateClear(); if (!g.clear) { fail('stopped: the quiet gate turned busy (' + g.why + ')'); break; } }
    await size(w, HEIGHT[w] || Math.round(w * 0.625));
    if (!await load(w, acc)) continue;
    for (const v of VIEWS) { try { await visit(v, w, acc); } catch (e) { fail(`${v} at ${w}: ${e.message}`); } }
    // the page's own marks and measures (not the driver's), for this page load
    result.marks[`${acc}-${w}`] = await ev(`(() => { const o = {}; performance.getEntriesByType('measure').concat(performance.getEntriesByType('mark')).filter(e => !e.name.startsWith('shots:')).forEach(e => { o[e.entryType + ' ' + e.name] = Math.round(e.entryType === 'measure' ? e.duration : e.startTime); }); return o; })()`).catch(e => ({ error: e.message }));
  }
  phase = 'end';
  // the page's own one-line error reporter writes console.error('[animus] ...'): already in result.console
  if (result.console.length) fail(result.console.length + ' console error(s)');
  if (serverErr.join('').trim()) result.serverStderr = serverErr.join('').slice(-1500);
} catch (e) {
  fail('driver: ' + (e && e.stack || e));
} finally {
  await cleanup();
}

// ---------- report ----------
if (has('json')) console.log(JSON.stringify(result, null, 1));
else {
  console.log(`\nshots: ${result.shots.length} written to ${OUT}`);
  console.log('page loads (ms):  width accent   DCL  load   FCP   LCP  longTasks(ms)  heapMB');
  for (const l of result.loads) console.log(`                  ${String(l.width).padStart(5)} ${l.accent.padEnd(5)} ${String(l.dcl).padStart(5)} ${String(l.load).padStart(5)} ${String(l.fcp).padStart(5)} ${String(l.lcp).padStart(5)}  ${String(l.longTasks).padStart(3)} (${l.longMs})${' '.repeat(6)}${l.heapMB ?? '-'}`);
  console.log('view switches (ms): view      width  drawn  ready  longTasks (sum / max)');
  for (const s of result.switches) console.log(`                    ${s.view.padEnd(9)} ${String(s.width).padStart(5)} ${String(s.drawnMs).padStart(6)} ${String(s.readyMs ?? '-').padStart(6)}  ${s.longTasks} (${s.longMs} / ${s.maxLongMs})`);
  for (const [load, m] of Object.entries(result.marks || {})) { const mk = Object.entries(m || {}); console.log(`page marks ${load}: ` + (mk.length ? mk.map(([k, v]) => `${k}=${v}`).join(', ') : '(none)')); }
  if (result.optionalMissing.length) console.log('optional parts not built yet (404 allowed): ' + result.optionalMissing.join(', '));
  if (result.golden.length) console.log('goldens: ' + result.golden.map(g => `${g.name}:${g.saved ? 'saved' : g.missing ? 'missing' : g.diff === null ? 'size' : (g.diff * 100).toFixed(1) + '%'}`).join(' '));
  if (result.console.length) console.log('console errors:\n  ' + result.console.join('\n  '));
  if (result.serverStderr) console.log('server stderr (tail):\n' + result.serverStderr);
  console.log(result.failures.length ? 'FAILED:\n  ' + result.failures.join('\n  ') : 'ok');
}
process.exit(exitCode);

// ---------- a small PNG reader for the golden diff (8-bit RGB/RGBA, non-interlaced: what Chrome writes) ----------
function pngPixels(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12] !== 0) throw new Error('png: only 8-bit non-interlaced'); }
    else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : ct === 0 ? 1 : ct === 4 ? 2 : 0; if (!bpp) throw new Error('png: colour type ' + ct);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[o - stride + x] : 0, c = x >= bpp && y ? out[o - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[o + x] = v & 255;
    }
  }
  return { w, h, bpp, px: out };
}
function pngDiff(a, b) {
  const A = pngPixels(a), B = pngPixels(b);
  if (A.w !== B.w || A.h !== B.h) return null;
  let off = 0; const n = A.w * A.h;
  for (let i = 0; i < n; i++) for (let c = 0; c < Math.min(3, A.bpp, B.bpp); c++) if (Math.abs(A.px[i * A.bpp + c] - B.px[i * B.bpp + c]) > 24) { off++; break; }
  return off / n;
}
