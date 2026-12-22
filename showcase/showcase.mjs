// Anima Showcase server: http://127.0.0.1:8774
// Collects what your Claude chats produce (images, videos, audio, pages, documents, links) and shows them
// in a glass showcase window, instead of a small attachment chip you have to hunt for.
//
// Ways an output gets in:
//   1. Drop a file into  <showcase>/inbox/  (cloud chats copy files there). Optional sidecar
//      "<file>.json" = {"title","from","note","link"} is picked up with it.
//   2. POST /api/show  {"path"|"url"|"text", "title", "from", "note", "link"}  (text = a note post in the feed)  (show.ps1, the Claude Code hook)
//   3. Claude Code hook (tools/claude-hook.mjs): files Claude writes that are media/pages show up by themselves.
//
// No npm dependencies. Node 18+.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createChanges } from './changes.mjs';
import { createUsage } from './usage.mjs';
import { createTimeline } from './timeline.mjs';
import { createHistory } from './history.mjs';
import { createNeeds } from './needs.mjs';
import { createAnimaSettings } from './anima-settings.mjs';
import { createAvatarUpload } from './avatar-upload.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SHOWCASE_PORT || 8774);
const DATA = process.env.SHOWCASE_DATA || HERE;
const INBOX = path.join(DATA, 'inbox');
const MEDIA = path.join(DATA, 'media');
const DB = path.join(DATA, 'items.json');
const CONF = path.join(DATA, 'showcase.json');
const LOG = path.join(DATA, 'showcase.log');
const GAME_URL = process.env.SHOWCASE_GAME_URL || 'http://127.0.0.1:8768/game';   // optional: Anima's "a game is in front" flag
const BODY_MAX = 2 * 1024 * 1024;                                  // request bodies above this get 413
// optional parts (quiet, agents, agents-stream, mind) load from here; tests point it at fixtures or skip parts by name
const PARTS_DIR = process.env.SHOWCASE_PARTS_DIR ? path.resolve(process.env.SHOWCASE_PARTS_DIR) : HERE;
const SKIP_PARTS = new Set(String(process.env.SHOWCASE_SKIP_PARTS || '').split(',').map(s => s.trim()).filter(Boolean));

for (const d of [INBOX, MEDIA]) fs.mkdirSync(d, { recursive: true });

const log = (...a) => { try { fs.appendFileSync(LOG, new Date().toISOString().slice(11, 19) + ' ' + a.join(' ') + '\n'); } catch {} };
// a bug in one request or timer is logged and the server stays up (the window would otherwise go blank for good)
process.on('uncaughtException', e => log('uncaught', (e && e.stack || String(e)).split('\n').slice(0, 4).join(' | ')));
process.on('unhandledRejection', e => log('unhandled rejection', (e && e.stack || String(e)).split('\n').slice(0, 4).join(' | ')));

// ---------- settings ----------
const DEFAULTS = {
  popUp: true,          // peek card appears when something new arrives
  peekSeconds: 14,      // how long the peek card stays if you don't touch it (0 = until dismissed)
  sound: true,          // soft chime on arrival
  autoplay: true,       // videos play (muted) in the peek card
  watchDownloads: false,// also show new media that lands in your Downloads folder
  keep: 300,            // items kept in the gallery
};
// extra inbox folders (edit showcase.json: "inboxes": ["D:\\Shared\\showcase-inbox"]), e.g. a folder cloud chats can write to
const EXTRA = 'inboxes';
// load order: DEFAULTS < showcase.defaults.json (shipped next to this file) < showcase.json (yours, in the data folder)
const readConf = f => { try { const o = JSON.parse(fs.readFileSync(f, 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const shipped = readConf(path.join(HERE, 'showcase.defaults.json'));
const userConf = readConf(CONF);
// sections that are objects merge key by key, so one changed key in showcase.json keeps the other shipped defaults
const DEEP = ['changes', 'notes', 'timeline', 'ui', 'agents', 'mind', 'calendar', 'health', 'history', 'needs', 'anima'];
const section = k => ({ ...(shipped[k] && typeof shipped[k] === 'object' ? shipped[k] : {}), ...(userConf[k] && typeof userConf[k] === 'object' ? userConf[k] : {}) });
let conf = { ...DEFAULTS, ...shipped, ...userConf, ...Object.fromEntries(DEEP.map(k => [k, section(k)])) };
// only your own choices are written back, so a newer showcase.defaults.json still applies
// atomic (temp file + rename) and serialised, so a reader never sees a half-written file and writes land in order
let confWrite = Promise.resolve(), confSeq = 0;
const saveConf = () => (confWrite = confWrite.then(async () => {
  const tmp = CONF + '.' + process.pid + '.' + (++confSeq) + '.tmp';
  try { await fsp.writeFile(tmp, JSON.stringify(userConf, null, 2)); await fsp.rename(tmp, CONF); }
  catch { try { await fsp.unlink(tmp); } catch {} }
}));
// one section of your settings (notes, timeline, ui): only the keys in `patch` change, and only your choices are saved
function setConf(name, patch) {
  if (!DEEP.includes(name) || !patch || typeof patch !== 'object' || Array.isArray(patch)) return Promise.resolve();
  userConf[name] = { ...(userConf[name] && typeof userConf[name] === 'object' ? userConf[name] : {}), ...patch };
  conf[name] = section(name);
  return saveConf();
}

// ---------- items ----------
// items.json is written atomically (temp file + rename) and the last good copy is kept as items.json.bak.
// A file that does not parse is kept aside as items.json.bad-<time>, the .bak is loaded instead, and an empty
// list is never written over what could not be read.
const BAK = DB + '.bak';
const readItems = f => { const a = JSON.parse(fs.readFileSync(f, 'utf8')); if (!Array.isArray(a)) throw new Error('not a list'); return a.filter(o => o && typeof o === 'object' && o.id); };
let items = [], dbGood = true, loadFailed = false;
if (fs.existsSync(DB)) {
  try { items = readItems(DB); }
  catch (e) {
    dbGood = false;
    const aside = DB + '.bad-' + new Date().toISOString().replace(/[:.]/g, '-');
    try { fs.copyFileSync(DB, aside); } catch {}
    log('items.json unreadable (' + e.message + '), kept as', path.basename(aside));
    try { items = readItems(BAK); log('items loaded from items.json.bak:', items.length); } catch { loadFailed = true; log('no usable items.json.bak'); }
  }
} else if (fs.existsSync(BAK)) {
  try { items = readItems(BAK); log('items.json missing, loaded items.json.bak:', items.length); } catch { loadFailed = true; }
}
let saveTimer, itemsWrite = Promise.resolve(), itemsSeq = 0;
function writeItemsNow() {
  if (loadFailed && !items.length) return itemsWrite;                 // never replace an unreadable file with nothing
  const body = JSON.stringify(items, null, 1);
  return (itemsWrite = itemsWrite.then(async () => {
    const tmp = DB + '.' + process.pid + '.' + (++itemsSeq) + '.tmp';
    try {
      await fsp.writeFile(tmp, body);
      if (dbGood) { try { await fsp.copyFile(DB, BAK); } catch (e) { if (e.code !== 'ENOENT') log('items backup failed', e.message); } }
      await fsp.rename(tmp, DB); dbGood = true; loadFailed = false;
    } catch (e) { log('items save failed', e.message); try { await fsp.unlink(tmp); } catch {} }
  }));
}
let savePending = false;
const saveItems = () => { clearTimeout(saveTimer); savePending = true; saveTimer = setTimeout(() => { savePending = false; writeItemsNow(); }, 200); };
// on exit: a pending save is written now, behind any write already under way
const flushItems = () => { if (!savePending) return itemsWrite; clearTimeout(saveTimer); savePending = false; return writeItemsNow(); };

const EXT = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg', 'ico'],
  video: ['mp4', 'webm', 'mov', 'm4v', 'mkv'],
  audio: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac', 'opus'],
  page: ['html', 'htm'],
  pdf: ['pdf'],
  text: ['md', 'txt', 'json', 'csv', 'log', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'ps1', 'cs', 'css', 'yml', 'yaml', 'toml', 'xml', 'sh', 'bat', 'ini', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'lua', 'gd'],
  model: ['glb', 'gltf', 'vrm', 'fbx', 'obj', 'blend'],
};
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp',
  svg: 'image/svg+xml', ico: 'image/x-icon', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac', opus: 'audio/ogg',
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', pdf: 'application/pdf', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', wav_: 'audio/wav', glb: 'model/gltf-binary', gltf: 'model/gltf+json', vrm: 'model/gltf-binary',
};
const extOf = p => path.extname(p).slice(1).toLowerCase();
const kindOf = p => { const e = extOf(p); for (const [k, list] of Object.entries(EXT)) if (list.includes(e)) return k; return 'file'; };
const SHOWABLE = new Set(['image', 'video', 'audio', 'page', 'pdf']);
const prettyTitle = p => path.basename(p).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

async function addItem({ file, url, text, title, from, note, link, say = '', copy = true, quiet = false, moved = false }) {
  const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const it = { id, at: new Date().toISOString(), from: (from || '').slice(0, 80), note: (note || '').slice(0, 600), link: link || '' };
  if (say) it.said = String(say).replace(/\s+/g, ' ').replace(/"/g, "'").trim().slice(0, 300);   // Anima's one spoken line about this result
  if (file) {
    let src = path.resolve(file);
    const st = await fsp.stat(src);
    if (!st.isFile()) throw new Error('not a file');
    let stored = src;
    if (copy && !src.startsWith(MEDIA)) {         // keep our own copy, so the gallery survives the chat cleaning up
      stored = path.join(MEDIA, id + '-' + path.basename(src).replace(/[^\w.\- ]+/g, '_'));
      if (st.size <= 2 * 1024 ** 3) await fsp.copyFile(src, stored); else stored = src;
    }
    Object.assign(it, { kind: kindOf(src), name: path.basename(src), path: stored, origin: moved ? stored : src, size: st.size, title: title || prettyTitle(src) });
    if (it.kind === 'text') { try { it.preview = (await fsp.readFile(stored, 'utf8')).slice(0, 4000); } catch {} }
  } else if (url) {
    if (!/^https?:\/\//i.test(url)) throw new Error('url must be http(s)');
    let host = ''; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch {}
    Object.assign(it, { kind: 'link', url, title: title || host || url, host });
  } else if (text) {
    Object.assign(it, { kind: 'post', text: String(text).slice(0, 4000), title: title || '' });
  } else throw new Error('need path, url or text');
  // same file shown again within a minute (hook + chat both reporting it): refresh instead of duplicating
  const dup = items.find(o => (o.origin && o.origin === it.origin || o.url && o.url === it.url) && Date.now() - Date.parse(o.at) < 60000);
  if (dup) { if (it.said && !dup.said) { dup.said = it.said; if (!quiet) speakResult(dup); } Object.assign(dup, { from: it.from || dup.from, note: it.note || dup.note, title: title || dup.title, link: it.link || dup.link }); saveItems(); broadcast({ type: 'update', item: pub(dup) }); return dup; }
  items.unshift(it);
  while (items.length > conf.keep) { const old = items.pop(); if (old.path && old.path.startsWith(MEDIA) && !old.pinned) fsp.unlink(old.path).catch(() => {}); }
  saveItems();
  const busy = !gateOk();
  if (busy) held++;
  broadcast({ type: 'new', item: pub(it), peek: conf.popUp && !quiet && !busy });
  if (it.said && !quiet) speakResult(it);                            // she says what it is as the card pops up
  log('new', it.kind, it.title, busy ? '(held: busy)' : '');
  return it;
}
const pub = it => { const o = { ...it }; delete o.path; if (it.path) o.src = '/media/' + it.id; return o; };

// ---------- the quiet gate: nothing pops, speaks or opens by itself unless gateOk() ----------
// quiet.mjs (fed by the host through POST /api/quiet) is the gate; no report there means busy.
// The avatar stage's game flag (:8768/game) is one more "busy" signal. Without quiet.mjs only the stage flag counts
// (the old behaviour: no stage answering means not busy). Held peeks become one catch-up card once it clears.
async function loadPart(name, factories) {
  if (SKIP_PARTS.has(name)) return null;
  const file = path.join(PARTS_DIR, name + '.mjs');
  if (!fs.existsSync(file)) return null;
  try {
    const m = await import(pathToFileURL(file).href);
    for (const f of factories) if (typeof m[f] === 'function') return m[f];
    if (typeof m.default === 'function') return m.default;
    log('part', name, 'has no', factories[0]);
  } catch (e) { log('part', name, 'failed to load:', e.message); }
  return null;
}
let quiet = null;
{
  const createQuiet = await loadPart('quiet', ['createQuiet']);
  if (createQuiet) { try { quiet = createQuiet({ log }); } catch (e) { log('quiet failed to start', e.message); } }
}
let held = 0, stageBusy = false, lastOk = null;
function gateOk() {
  if (stageBusy) return false;
  if (!quiet) return true;
  try { return !!quiet.ok(); } catch (e) { log('quiet.ok failed', e.message); return false; }
}
const gateState = () => {
  let host = null; if (quiet && typeof quiet.state === 'function') { try { host = quiet.state(); } catch {} }
  return { ok: true, clear: gateOk(), gate: quiet ? 'quiet' : 'stage', stage: stageBusy, held, host };
};
async function pollStage() {
  try { const r = await fetch(GAME_URL, { signal: AbortSignal.timeout(600) }); stageBusy = (await r.text()).trim() === '1'; } catch { stageBusy = false; }
}
function checkGate() {
  const ok = gateOk();
  if (lastOk !== null && ok !== lastOk) { let why = stageBusy ? 'stage' : ''; if (!why && quiet && quiet.state) try { why = quiet.state().why || ''; } catch {} log('quiet gate', ok ? 'clear' : 'busy', why); }
  if (lastOk === false && ok && held) { const n = held; held = 0; setTimeout(() => broadcast({ type: 'catchup', count: n }), 6000); }
  if (ok !== lastOk) { broadcast({ type: 'quiet', clear: ok }); if (ok) { flushSay(); flushHeldSaid(); } }   // the page and parts follow the gate
  lastOk = ok;
}

// ---------- one say queue for every part that may speak (agents, mind) ----------
// POST <hub>/api/say, at most one line a minute, only while the gate is clear. Lines waiting merge into one;
// a line older than 5 minutes is dropped. Each part keeps its own switch (agents.speak, mind.spokenBrief), both off by default.
const HUB = (process.env.ANIMA_HUB_URL || 'http://127.0.0.1:8770').replace(/\/+$/, '');
const SAY_GAP = 60000, SAY_STALE = 5 * 60000;
let sayQ = [], sayLast = 0, sayTimer = null;
function say(text, by = 'animus') {
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!text) return Promise.resolve(false);
  sayQ.push({ text, by: String(by).slice(0, 24), at: Date.now() });
  if (sayQ.length > 6) sayQ = sayQ.slice(-6);
  flushSay();
  return Promise.resolve(true);                                 // taken; it is said when the gate and the minute allow
}
function flushSay() {
  clearTimeout(sayTimer); sayTimer = null;
  const now = Date.now();
  sayQ = sayQ.filter(q => now - q.at < SAY_STALE);
  if (!sayQ.length) return;
  const wait = SAY_GAP - (now - sayLast);
  if (!gateOk() || wait > 0) { sayTimer = setTimeout(flushSay, gateOk() ? wait : 15000); sayTimer.unref?.(); return; }
  const list = sayQ.splice(0), text = list.map(q => q.text).join(' ').slice(0, 400);
  sayLast = now;
  fetch(HUB + '/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, by: list[0].by }), signal: AbortSignal.timeout(1500) })
    .then(r => log('said', list.length, 'line(s) by', list[0].by, r.status)).catch(e => log('say failed', e.message));
}
pollStage().then(checkGate);
setInterval(() => { pollStage().then(checkGate); }, 2000);
setInterval(checkGate, 1000);

// ---------- finished results: Anima says what it is, together with its peek card ----------
// say.ps1 hands the line to the voice bridge (one voice at a time, she pops up while speaking).
// Held while the quiet gate is busy (game, focus assist); spoken as one line once it clears. Off: showcase.json speakResults:false
const SAY_PS1 = process.env.ANIMA_SAY_PS1 || path.join(os.homedir(), 'kotone', 'say.ps1');
let heldSaid = [];
function speakResult(it) {
  if (conf.speakResults === false || !it.said) return;
  if (!gateOk()) { heldSaid.push(it); if (heldSaid.length > 5) heldSaid.shift(); log('said held (busy)', it.title); return; }
  speakLine(it.said, it.from, it.link);
}
// She comes to the card on the middle monitor while she says it, then goes back to where she was.
// Uses the stage's /movetest seam (a drag that is not saved). If the owner drags her meanwhile she stays put.
// Off: showcase.json animaToCard:false. Offsets are the stage's own (primary monitor, right side, 0,0 = bottom right).
const STAGE_URL = (process.env.ANIMA_STAGE_URL || 'http://127.0.0.1:8768').replace(/\/+$/, '');
const AT_CARD = { x: -720, y: 0 };                                 // the left side of the middle monitor, beside the big card
let animaHome = null, animaAt = null, animaBackTimer = null;
async function stagePos() {
  const t = await (await fetch(STAGE_URL + '/dbg', { signal: AbortSignal.timeout(1500) })).text();
  const m = /pos=(-?\d+),(-?\d+) key=(\S+)/.exec(t);
  const d = /last=(.*?) saves=(\d+)/.exec(t);                    // the last hand drag: changes only on a hand drag
  return m && /^shown=True/.test(t) ? { x: +m[1], y: +m[2], key: m[3], drag: d ? d[1] + '#' + d[2] : '' } : null;
}
const near = (a, b, d = 60) => a && b && Math.abs(a.x - b.x) <= d && Math.abs(a.y - b.y) <= d;
async function animaToCard() {
  if (conf.animaToCard === false) return;
  try {
    if (!animaHome) {
      const p = await stagePos(); if (!p || p.key !== 'primary/right') return;
      if (near(p, AT_CARD)) return;                                    // she is already by the card
      await fetch(`${STAGE_URL}/movetest?x=${AT_CARD.x}&y=${AT_CARD.y}`, { signal: AbortSignal.timeout(1500) });
      await new Promise(r => setTimeout(r, 300));
      animaHome = { x: p.x, y: p.y }; animaAt = await stagePos();
      log('anima to the card from', p.x, p.y, 'now', animaAt && animaAt.x, animaAt && animaAt.y);
    }
    clearTimeout(animaBackTimer);
    animaBackTimer = setTimeout(animaBack, Number(conf.bigPeekSeconds ?? 25) * 1000 + 6000); animaBackTimer.unref?.();
  } catch (e) { log('anima move failed', e.message); }
}
async function animaBack() {
  const h = animaHome, at = animaAt; animaHome = animaAt = null; if (!h) return;
  try {
    const p = await stagePos();
    if (!p || (at && p.drag !== at.drag)) { log('anima was moved by hand, she stays'); return; }
    await fetch(`${STAGE_URL}/movetest?x=${h.x}&y=${h.y}`, { signal: AbortSignal.timeout(1500) });
    log('anima back to', h.x, h.y);
  } catch (e) { log('anima move back failed', e.message); }
}
async function speakLine(text, from, link) {
  if (!fs.existsSync(SAY_PS1)) { log('say.ps1 missing', SAY_PS1); return; }
  await animaToCard();
  const args = ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', SAY_PS1, '-Text', text];
  if (from) args.push('-From', String(from).replace(/"/g, "'").slice(0, 80));
  if (link) args.push('-Link', link);
  try {
    const c = spawn('powershell.exe', args, { windowsHide: true, stdio: 'ignore' });
    c.on('error', e => log('say failed', e.message));
    c.on('exit', code => log('said result', JSON.stringify(text.slice(0, 60)), 'exit', code));
  } catch (e) { log('say failed', e.message); }
}
function flushHeldSaid() {
  if (!heldSaid.length || !gateOk()) return;
  const list = heldSaid.splice(0), one = list.length === 1;
  const text = one ? list[0].said : `While you were busy, ${list.length} things finished. ` + list.slice(-2).map(i => i.said).join(' ');
  speakLine(text.slice(0, 400), one ? list[0].from : 'Animus', one ? list[0].link : '');
}

// ---------- live updates (server-sent events) ----------
const clients = new Set();
let pendingOpen = null;                                       // an open asked for before the window's page connected
let timeline = null;                                              // set further down; sees every message (timeline.mjs)
let hookMsg = null;                                               // set further down: the mind hooks (agents, commits, notes)
function broadcast(msg) {
  const s = `data: ${JSON.stringify(msg)}\n\n`; for (const c of clients) c.write(s);
  if (timeline) { try { timeline.observe(msg); } catch {} }
  if (hookMsg) { try { hookMsg(msg); } catch (e) { log('hook failed', msg && msg.type, e.message); } }
}
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 20000);

// ---------- inbox + optional folder watchers ----------
const pending = new Map();
function watchDir(dir, { move, onlyShowable }) {
  try {
    fs.watch(dir, (ev, name) => {
      if (!name || name.endsWith('.json') || /\.(tmp|crdownload|part|partial|download)$/i.test(name) || name.startsWith('~$') || name.startsWith('.')) return;
      const full = path.join(dir, name);
      clearTimeout(pending.get(full));
      pending.set(full, setTimeout(() => settle(full, { move, onlyShowable }), 1200));
    });
    log('watching', dir);
  } catch (e) { log('watch failed', dir, e.message); }
}
async function settle(full, { move, onlyShowable }, tries = 0) {
  pending.delete(full);
  let a; try { a = await fsp.stat(full); } catch { return; }
  if (!a.isFile()) return;
  await new Promise(r => setTimeout(r, 700));
  let b; try { b = await fsp.stat(full); } catch { return; }
  if (a.size !== b.size || b.size === 0) { if (tries < 40) setTimeout(() => settle(full, { move, onlyShowable }, tries + 1), 1000); return; }
  if (onlyShowable && !SHOWABLE.has(kindOf(full))) return;
  let meta = {};
  for (const side of [full + '.json', full.replace(/\.[^.]+$/, '') + '.json']) {
    try { meta = JSON.parse(await fsp.readFile(side, 'utf8')); if (move) fsp.unlink(side).catch(() => {}); break; } catch {}
  }
  try {
    const it = await addItem({ file: full, title: meta.title, from: meta.from || (move ? '' : 'Downloads'), note: meta.note, link: meta.link, say: meta.say, moved: move });
    if (move && it.path !== full && it.path.startsWith(MEDIA)) fsp.unlink(full).catch(() => {});
  } catch (e) { log('inbox add failed', full, e.message); }
}
for (const dir of [INBOX, ...(Array.isArray(conf[EXTRA]) ? conf[EXTRA] : [])]) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  watchDir(dir, { move: true });
  // sweep anything that landed while the server was off
  try { for (const n of fs.readdirSync(dir)) if (!n.endsWith('.json')) settle(path.join(dir, n), { move: true }); } catch {}
}
let dlWatching = false;
function syncDownloads() {
  if (conf.watchDownloads && !dlWatching) { dlWatching = true; watchDir(path.join(os.homedir(), 'Downloads'), { move: false, onlyShowable: true }); }
}
syncDownloads();

// ---------- open / reveal on the PC ----------
function launch(cmd, args, opts = {}) {
  try { const c = spawn(cmd, args, { detached: true, stdio: 'ignore', ...opts }); c.on('error', e => log('open failed', cmd, e.message)); c.unref(); }
  catch (e) { log('open failed', cmd, e.message); }
}
function shellOpen(target, reveal) {
  if (process.platform === 'win32') {
    const sys = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32');
    // a URL never goes through cmd.exe: "&" in a query string would be read as a second command
    if (/^https?:\/\//i.test(target)) launch(path.join(sys, 'rundll32.exe'), ['url.dll,FileProtocolHandler', target]);
    else if (reveal) launch('explorer.exe', ['/select,', target]);
    else launch('cmd.exe', ['/c', 'start', '""', target], { windowsVerbatimArguments: false });
  } else launch(process.platform === 'darwin' ? 'open' : 'xdg-open', reveal ? [path.dirname(target)] : [target]);
}
// an app link built by this server (Obsidian only). The page never sends one, and it never goes through cmd.exe.
function shellOpenUri(uri) {
  uri = String(uri || '');
  if (!/^obsidian:\/\/[^\s"]*$/i.test(uri)) { log('open uri refused'); return false; }
  if (process.env.SHOWCASE_NO_LAUNCH === '1') return true;        // tests
  if (process.platform === 'win32') {
    const sys = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32');
    launch(path.join(sys, 'rundll32.exe'), ['url.dll,FileProtocolHandler', uri]);
  } else launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [uri]);
  return true;
}

// ---------- a file dropped on the window: streamed into the inbox, where the watcher picks it up ----------
const DROP_MAX = 1024 ** 3;
function dropFile(req, res, name) {
  const base = path.basename(String(name || '')).replace(/[^\w.\- ]+/g, '_').replace(/^[.\s]+/, '').slice(0, 120);
  if (!base || !path.extname(base)) { req.resume(); return json(res, 400, { ok: false, error: 'name' }); }
  if (Number(req.headers['content-length']) > DROP_MAX) { req.resume(); return json(res, 413, { ok: false, error: 'too large' }); }
  const tmp = path.join(INBOX, '.drop-' + crypto.randomBytes(4).toString('hex') + '.tmp');     // the watcher ignores dot files and .tmp
  let n = 0, failed = false;
  const out = fs.createWriteStream(tmp);
  const fail = (code, msg) => { if (failed) return; failed = true; out.destroy(); fsp.unlink(tmp).catch(() => {}); if (!res.headersSent) json(res, code, { ok: false, error: msg }); };
  req.on('data', d => { n += d.length; if (n > DROP_MAX) { fail(413, 'too large'); req.destroy(); } });
  req.on('error', e => fail(400, e.message));
  out.on('error', e => { log('drop failed', e.message); fail(500, 'write'); });
  out.on('finish', async () => {
    if (failed) return;
    let dest = path.join(INBOX, base);
    for (let i = 2; fs.existsSync(dest) && i < 100; i++) dest = path.join(INBOX, base.replace(/(\.[^.]+)?$/, ` (${i})$1`));
    try { await fsp.rename(tmp, dest); log('dropped', base, n); json(res, 200, { ok: true, name: path.basename(dest), size: n }); }
    catch (e) { fail(500, e.message); }
  });
  req.pipe(out);
}

// ---------- http ----------
// JSON body, at most BODY_MAX bytes (else an error with status 413; the rest of the upload is drained, not parsed)
const tooBig = () => Object.assign(new Error('body too large'), { status: 413 });
const readBody = req => new Promise((res, rej) => {
  if (Number(req.headers['content-length']) > BODY_MAX) { req.resume(); return rej(tooBig()); }
  const parts = []; let n = 0, over = false;
  req.on('data', d => { if (over) { n += d.length; if (n > 64 * BODY_MAX) req.destroy(); return; } n += d.length; if (n > BODY_MAX) { over = true; parts.length = 0; rej(tooBig()); } else parts.push(d); });
  req.on('error', e => rej(e));
  req.on('end', () => { if (over) return; const s = Buffer.concat(parts).toString('utf8'); try { res(s ? JSON.parse(s) : {}); } catch (e) { rej(Object.assign(e, { status: 400 })); } });
});
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };

// one byte range ("bytes=a-b", "bytes=a-", "bytes=-n"); anything else is ignored and the whole file is sent
function parseRange(h, size) {
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(String(h || ''));
  if (!m || (!m[1] && !m[2])) return null;
  let s, e;
  if (!m[1]) { const n = +m[2]; if (!n) return 'bad'; s = Math.max(0, size - n); e = size - 1; }
  else { s = +m[1]; e = m[2] ? Math.min(+m[2], size - 1) : size - 1; }
  if (!Number.isSafeInteger(s) || !Number.isSafeInteger(e) || s >= size || s > e) return 'bad';
  return { s, e };
}
function sendFile(req, res, file, type) {
  fs.stat(file, (err, st) => {
    try {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('missing'); }
      const head = { 'content-type': type || MIME[extOf(file)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache' };
      const r = req.headers.range ? parseRange(req.headers.range, st.size) : null;
      if (r === 'bad') { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
      const stream = r ? fs.createReadStream(file, { start: r.s, end: r.e }) : fs.createReadStream(file);
      stream.on('error', e => { log('read failed', path.basename(file), e.message); res.destroy(); });
      res.writeHead(r ? 206 : 200, { ...head, 'content-length': r ? r.e - r.s + 1 : st.size, ...(r ? { 'content-range': `bytes ${r.s}-${r.e}/${st.size}` } : {}) });
      stream.pipe(res);
    } catch (e) { log('send failed', e.message); try { res.destroy(); } catch {} }
  });
}

// Changes (git version history) + the bridge to Anima
const ACCENTS = ['mint', 'icy'];
const SECTIONS = ['feed', 'saved', 'gallery', 'changes', 'studio', 'anima', 'usage', 'notes', 'agents', 'mind', 'board', 'history'];   // append only
const history = createHistory({ here: HERE, getConf: () => conf.history, log, broadcast });   // Feed > History + /preview/<version>/
const usage = createUsage({ dataDir: DATA, log, broadcast });   // Usage: what the Claude tokens are spent on (usage.mjs)
const changes = createChanges({ dataDir: DATA, getConf: () => conf.changes, log, broadcast, getItem: id => items.find(i => i.id === id) || null });
// Timeline: commits, worker events, talks with Anima, usage days and notes as one activity feed (timeline.mjs)
timeline = createTimeline({
  dataDir: DATA, getConf: () => conf.timeline, log, broadcast, clients: () => clients.size,
  tickMs: Number(process.env.SHOWCASE_TIMELINE_TICK_MS) || undefined,   // tests: collect more often than once a minute
  sources: {
    changes: { feed: qs => changes.feed(qs) },
    usage: { summary: days => usage.summary(days), refresh: () => usage.ready.then(() => usage.rescan()) },
    hubUrl: (process.env.ANIMA_HUB_URL || 'http://127.0.0.1:8770').replace(/\/+$/, ''),
  },
});
// Notes: the Obsidian vault and Animus's own notes (notes.mjs). The server runs without that file.
let notes = null;
try {
  const { createNotes } = await import('./notes.mjs');
  if (typeof createNotes === 'function') {
    notes = createNotes({ dataDir: DATA, getConf: () => conf.notes, setConf: p => setConf('notes', p), log, broadcast,
      activity: p => timeline.add(p), launch: uri => shellOpenUri(uri),
      reveal: abs => { if (process.env.SHOWCASE_NO_LAUNCH !== '1') shellOpen(abs, true); }, env: process.env });
  }
} catch (e) { if (e && e.code !== 'ERR_MODULE_NOT_FOUND') log('notes failed to load', e.message); }
// Agents (agents.mjs, agents-stream.mjs) and Mind (mind.mjs): optional parts; their routes answer 503 while absent
let agentsStream = null, agents = null, mind = null, calendar = null;
{
  const make = async (name, factories, opts) => {
    const f = await loadPart(name, factories); if (!f) return null;
    try { const o = f(opts); return o && typeof o.handle === 'function' ? o : (log('part', name, 'has no handle()'), null); } catch (e) { log('part', name, 'failed to start:', e.message); return null; }
  };
  const gate = { ok: () => gateOk(), state: () => gateState() };
  const base = { dataDir: DATA, log, broadcast, activity: p => timeline.add(p), quiet: gate, game: () => !gateOk(), env: process.env };
  agentsStream = await make('agents-stream', ['createAgentsStream', 'createStream'], { ...base, getConf: () => conf.agents });
  agents = await make('agents', ['createAgents'], { ...base, getConf: () => conf.agents, setConf: p => setConf('agents', p), stream: agentsStream,
    say: t => say(t, 'agents'), sources: { studioUrl: process.env.ANIMA_STUDIO_URL, cursorUrl: process.env.CLAUDE_CURSOR_URL, usage } });
  // Calendar (calendar.mjs): appointments from the Google Calendar connected to Claude become reminders; Mind shows them
  calendar = await make('calendar', ['createCalendar'], { ...base, getConf: () => conf.calendar, getMindConf: () => conf.mind, say: t => say(t, 'calendar') });
  mind = await make('mind', ['createMind'], { ...base, getConf: () => conf.mind, setConf: p => setConf('mind', p), notes, calendar, say: t => say(t, 'mind') });
}
// Mind hooks: the roster becomes loose ends, commits and note saves count as work on goals, and a commit landing,
// the app opening or an agent finishing is a breakpoint (Mind may show what it held while you were busy)
let bpTimer = null;
const breakpoint = () => {
  if (!mind || bpTimer) return;
  bpTimer = setTimeout(() => { bpTimer = null; try { mind.breakpoint(); } catch (e) { log('mind breakpoint failed', e.message); } }, 1500);
  bpTimer.unref?.();
};
const seenCommits = new Set();
if (mind) {
  hookMsg = msg => {
    if (!msg) return;
    if (msg.type === 'agents' && agents) {
      mind.syncAgents(agents.roster());
      if ((msg.changed || []).some(a => a && a.state === 'done')) breakpoint();
    } else if (msg.type === 'activity' && msg.post && msg.post.type === 'commit' && !seenCommits.has(msg.post.id)) {
      seenCommits.add(msg.post.id); if (seenCommits.size > 2000) seenCommits.delete(seenCommits.values().next().value);
      mind.touch({ repo: msg.post.from, at: msg.post.at });
      breakpoint();
    } else if (msg.type === 'note' && msg.op !== 'delete' && msg.note) {
      mind.touch({ tags: Array.isArray(msg.note.tags) ? msg.note.tags : [], path: msg.path || msg.note.path });
    }
  };
  if (agents && agents.ready) agents.ready.then(() => { try { mind.syncAgents(agents.roster()); } catch (e) { log('mind sync failed', e.message); } }).catch(() => {});
}

// Needs you, from every chat (needs.mjs), and the Anima settings shown in Animus (anima-settings.mjs)
const needs = createNeeds({
  agentNeeds: () => agents && typeof agents.brief === 'function' ? agents.brief().needs : [],
  hubUrl: (process.env.ANIMA_HUB_URL || 'http://127.0.0.1:8770').replace(/\/+$/, ''), getConf: () => conf.needs, log,
  card: () => { const f = (typeof conf.needs.card === 'string' && conf.needs.card) || [path.join(DATA, '..', 'scripts', 'bringup.ps1'), path.join(DATA, '..', 'bringup.ps1')].find(p => fs.existsSync(p)) || ''; return process.platform === 'win32' && fs.existsSync(f) ? f : ''; },
});
// AVATAR-UP: Anima's home (anima.json, avatar\) is the folder that holds her settings.json, unless showcase.json "anima.home" says otherwise
const avatarHome = () => process.env.ANIMA_HOME || (typeof conf.anima.home === 'string' && conf.anima.home) || path.dirname((typeof conf.anima.settings === 'string' && conf.anima.settings) || path.join(DATA, '..', 'settings.json'));
const avatarUpload = createAvatarUpload({ home: avatarHome, here: HERE, getAnima: () => conf.anima, setAnima: patch => setConf('anima', patch), changes, log, avatarUrl: process.env.ANIMA_AVATAR_RELOAD_URL || '' });
const animaSettings = createAnimaSettings({ file: () => (typeof conf.anima.settings === 'string' && conf.anima.settings) || path.join(DATA, '..', 'settings.json'), log });

// ---------- which version of the page is installed ----------
// One number over index.html and every file in ui/parts, so a change to any of them counts as a new version. The open page
// asks for it (GET /api/ping) and refreshes itself once it has settled (parts/fresh.js).
let stampAt = 0, stampNow = 0;
function uiStamp() {
  if (Date.now() - stampAt < 1500) return stampNow;
  const ui = path.join(HERE, 'ui'), files = ['index.html'];
  try { for (const n of fs.readdirSync(path.join(ui, 'parts')).sort()) if (/\.(js|css)$/.test(n)) files.push(path.join('parts', n)); } catch {}
  const h = crypto.createHash('sha1');
  for (const f of files) { try { const s = fs.statSync(path.join(ui, f)); h.update(`${f}|${s.size}|${Math.round(s.mtimeMs)}\n`); } catch {} }
  stampAt = Date.now(); return (stampNow = parseInt(h.digest('hex').slice(0, 12), 16));
}

// ---------- health: the PC's own doctor (kotone\doctor.ps1 -Json), cached a minute; Fix only when asked ----------
// GET /api/health -> { ok, available, at, report:{ok,game,locked,freeGB,services:[{service,state,copies,note}],...} }
// POST /api/health/fix -> runs doctor.ps1 -Fix once, then reports again. No doctor (or not Windows): available:false.
const DOCTOR = () => (conf.health && typeof conf.health.doctor === 'string' && conf.health.doctor) || [path.join(DATA, '..', 'self-repair', 'doctor.ps1'), path.join(DATA, '..', 'doctor.ps1')].find(p => fs.existsSync(p)) || path.join(DATA, '..', 'doctor.ps1');
let healthCache = null, healthRun = null;
function runDoctor(fix = false) {
  const file = DOCTOR();
  if (process.platform !== 'win32' || !fs.existsSync(file)) return Promise.resolve({ ok: true, available: false });
  return new Promise(resolve => {
    let out = '', done = false;
    const end = r => { if (!done) { done = true; resolve(r); } };
    let ch;
    try { ch = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, '-Json', ...(fix ? ['-Fix'] : [])], { windowsHide: true }); }
    catch (e) { end({ ok: false, available: true, error: e.message }); return; }
    const kill = setTimeout(() => { try { ch.kill(); } catch {} end({ ok: false, available: true, error: 'the health check took too long' }); }, fix ? 120000 : 30000);
    ch.stdout.on('data', d => { out += d; });
    ch.on('error', e => { clearTimeout(kill); end({ ok: false, available: true, error: e.message }); });
    ch.on('close', () => {
      clearTimeout(kill);
      const line = out.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('{')).pop();
      try { end({ ok: true, available: true, at: Date.now(), report: JSON.parse(line) }); }
      catch { end({ ok: false, available: true, error: 'the health check gave no report' }); }
    });
  });
}
// A plain read never waits on the doctor (it takes seconds): it gets the last report at once and an old one is
// refreshed in the background. force (?fresh=1, after a Fix) waits for a new report.
function refreshHealth() {
  if (!healthRun) healthRun = runDoctor().then(r => { healthCache = { ...r, at: r.at || Date.now() }; healthRun = null; return healthCache; });
  return healthRun;
}
function health(force = false) {
  if (force) return refreshHealth();
  if (!healthCache || Date.now() - healthCache.at >= 60000) refreshHealth();
  return Promise.resolve(healthCache || { ok: true, available: false, pending: true });
}

// ---------- who may call ----------
// Host: only the names this server is reached by on this PC (DNS rebinding sends a foreign name -> 403).
// Origin: a web page on another site must not drive or read /api/*. Browsers send Origin on cross-site posts and
// Sec-Fetch-Site on everything, so a foreign Origin or "cross-site" is refused, while local tools that send neither
// (start.ps1, show.ps1, the Claude Code hook, the host) keep working.
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const hostOk = req => { const h = String(req.headers.host || '').toLowerCase(); return !h || HOSTS.has(h); };
const OWN = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
const originOk = req => {
  const o = req.headers.origin;
  if (o && !OWN.has(o)) return false;
  return req.headers['sec-fetch-site'] !== 'cross-site';
};
// reads (GET) may also come from local pages named in showcase.json "allowOrigins", e.g. the avatar stage pulling a brief
const readOk = req => {
  if (originOk(req)) return true;
  const o = req.headers.origin, list = Array.isArray(conf.allowOrigins) ? conf.allowOrigins : [];
  return req.method === 'GET' && !!o && list.includes(o) && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o);
};
// a window open is the owner's own when it comes from the app page or a local tool that does not say otherwise
// (start.ps1). Anything that marks itself with ?by=<name> other than owner (agents, mind, the hub) is refused while busy.
const byOwner = u => { const by = u.searchParams.get('by'); return !by || by === 'owner' || by === 'user'; };

const server = http.createServer(async (req, res) => {
  let u; try { u = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
  const p = u.pathname;
  if (!hostOk(req)) { res.writeHead(403, { 'content-type': 'text/plain' }); return res.end('host'); }
  if (p.startsWith('/api/') && !readOk(req)) return json(res, 403, { ok: false, error: 'origin' });
  if (p !== '/api/drop' && p !== '/api/avatar/upload' && Number(req.headers['content-length']) > BODY_MAX) { req.resume(); return json(res, 413, { ok: false, error: 'body too large' }); }
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) { const old = await history.oldPage(); if (old) { res.writeHead(200, { 'content-type': MIME.html, 'cache-control': 'no-cache' }); return res.end(old); } }   // an older version is in use: it always carries the way back
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return sendFile(req, res, path.join(HERE, 'ui', 'index.html'));
    if (req.method === 'GET' && p.startsWith('/ui/')) {
      const f = path.join(HERE, 'ui', path.normalize(p.slice(4)).replace(/^(\.\.[\\/])+/, ''));
      if (!f.startsWith(path.join(HERE, 'ui') + path.sep)) { res.writeHead(403); return res.end(); }
      return sendFile(req, res, f);
    }
    if (req.method === 'GET' && p.startsWith('/media/')) {
      const it = items.find(i => i.id === p.slice(7));
      if (!it || !it.path) { res.writeHead(404); return res.end(); }
      return sendFile(req, res, it.path);
    }
    if (p === '/api/ping') return json(res, 200, { ok: true, app: 'anima-showcase', items: items.length, ui: uiStamp() });
    if (p === '/api/items') return json(res, 200, { items: items.map(pub), conf });
    if (p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('retry: 1500\n\n'); if (!clients.size) breakpoint(); clients.add(res); req.on('close', () => clients.delete(res));
      if (pendingOpen && Date.now() - pendingOpen.at < 30000) { const m = pendingOpen.msg; pendingOpen = null; setTimeout(() => broadcast(m), 400); } else pendingOpen = null;
      return;
    }
    if (req.method === 'POST' && p === '/api/show') {
      const b = await readBody(req);
      const it = await addItem({ file: b.path, url: b.url, text: b.text, title: b.title, from: b.from, note: b.note, link: b.link, say: b.say, quiet: !!b.quiet, copy: b.copy !== false });
      return json(res, 200, { ok: true, id: it.id });
    }
    if (req.method === 'POST' && p === '/api/drop') {             // ?name=<file>, body = the file: a file dragged in from the desktop
      if (!originOk(req)) { req.resume(); return json(res, 403, { ok: false, error: 'origin' }); }
      return dropFile(req, res, u.searchParams.get('name'));
    }
    if (req.method === 'POST' && p === '/api/item') {             // {id, pinned?, title?, remove?}
      const b = await readBody(req); const it = items.find(i => i.id === b.id);
      if (!it) return json(res, 404, { error: 'no such item' });
      if (b.remove) { items = items.filter(i => i !== it); if (it.path && it.path.startsWith(MEDIA)) fsp.unlink(it.path).catch(() => {}); saveItems(); broadcast({ type: 'remove', id: it.id }); return json(res, 200, { ok: true }); }
      if ('pinned' in b) it.pinned = !!b.pinned; if (b.title) it.title = String(b.title).slice(0, 200);
      saveItems(); broadcast({ type: 'update', item: pub(it) }); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/open') {             // {id, how:'open'|'reveal'|'link'}  or  {url, how:'link'}
      if (!originOk(req)) return json(res, 403, { ok: false, error: 'origin' });
      const b = await readBody(req);
      if (b.url && !b.id) {                                         // a chat link from the Changes view
        let href = ''; try { const t = new URL(String(b.url)); if (/^https?:$/.test(t.protocol)) href = t.href; } catch {}
        if (!href) return json(res, 400, { ok: false, error: 'url must be http(s)' });
        shellOpen(href); return json(res, 200, { ok: true });
      }
      const it = items.find(i => i.id === b.id);
      if (!it) return json(res, 404, { error: 'no such item' });
      if (b.how === 'link' && it.link) shellOpen(it.link);
      else if (it.url) shellOpen(it.url);
      else shellOpen(fs.existsSync(it.origin || '') && b.how === 'reveal' ? it.origin : it.path, b.how === 'reveal');
      return json(res, 200, { ok: true });
    }
    if (p === '/api/conf') {
      if (req.method === 'POST') { const b = await readBody(req); for (const k of Object.keys(DEFAULTS)) if (k in b) conf[k] = userConf[k] = typeof DEFAULTS[k] === 'number' ? Number(b[k]) : !!b[k];
        const accent = b.ui && typeof b.ui === 'object' ? b.ui.accent : b.accent;   // {"ui":{"accent":"mint"|"icy"}}
        if (ACCENTS.includes(accent)) setConf('ui', { accent });
        if (b.ui && typeof b.ui === 'object' && typeof b.ui.bells === 'boolean') setConf('ui', { bells: b.ui.bells });      // Winter bells (sound.js)
        if (b.ui && typeof b.ui === 'object' && (b.ui.theme === 'light' || b.ui.theme === 'dark')) setConf('ui', { theme: b.ui.theme });   // Light / Dark (parts/theme.js)
        if (b.agents && typeof b.agents === 'object' && typeof b.agents.speak === 'boolean') setConf('agents', { speak: b.agents.speak });   // spoken lines: off by default
        if (b.mind && typeof b.mind === 'object' && typeof b.mind.spokenBrief === 'boolean') setConf('mind', { spokenBrief: b.mind.spokenBrief });
        await saveConf(); syncDownloads(); broadcast({ type: 'conf', conf }); }
      return json(res, 200, conf);
    }
    if (p === '/api/ui') {                                          // ?do=open|hide|latest [&section=][&by=]  (Anima: "show me my outputs")
      const d = u.searchParams.get('do'), section = u.searchParams.get('section');
      const msg = { type: d === 'hide' ? 'ui-hide' : d === 'latest' ? 'peek-latest' : 'ui-open', id: u.searchParams.get('id') || null };
      if (msg.type === 'ui-open' && SECTIONS.includes(section)) msg.section = section;   // &section=changes opens that section
      if (msg.type !== 'ui-hide') {
        const owner = byOwner(u);
        if (!owner) msg.auto = true;                                // not the owner's own: the host shows it without taking focus
        if (!owner && !gateOk()) { log('open refused (busy) by', String(u.searchParams.get('by')).slice(0, 24)); return json(res, 409, { ok: false, error: 'busy' }); }
      }
      if (msg.type === 'ui-open' && clients.size === 0) { pendingOpen = { msg, at: Date.now() }; return json(res, 200, { ok: true, pending: true }); }   // window still loading: deliver on its first connect
      broadcast(msg);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/quiet') {                                       // POST: the host's report (quiet.mjs); GET: the gate as it stands
      if (req.method === 'POST') {
        const b = await readBody(req);
        if (!quiet) return json(res, 503, { ok: false, error: 'quiet-unavailable' });
        let took; try { took = quiet.report(b); } catch (e) { took = false; }
        if (took === false) return json(res, 400, { ok: false, error: 'report' });
        checkGate();
      }
      return json(res, 200, gateState());
    }
    if (p === '/api/test') {                                        // shows a sample card (used by the installer check)
      broadcast({ type: 'peek-latest' }); return json(res, 200, { ok: true });
    }
    if (p === '/api/changes' || p.startsWith('/api/changes/') || p.startsWith('/api/anima/')) {
      if (!originOk(req)) return json(res, 403, { ok: false, error: 'origin' });
      if (await changes.handle(req, res, u, readBody, json)) return;
    }
    if (p.startsWith('/api/usage')) { if (!originOk(req)) return json(res, 403, { ok: false, error: 'origin' }); if (await usage.handle(req, res, u, json)) return; }
    if (p === '/api/timeline' || p.startsWith('/api/timeline/')) {
      if (!originOk(req)) return json(res, 403, { ok: false, error: 'origin' });
      if (await timeline.handle(req, res, u, readBody, json)) return;
    }
    if (p === '/api/notes' || p.startsWith('/api/notes/')) {
      if (!originOk(req)) return json(res, 403, { ok: false, error: 'origin' });
      if (!notes) return json(res, 503, { ok: false, error: 'notes-unavailable' });
      if (await notes.handle(req, res, u, readBody, json)) return;
    }
    if (p === '/api/agents' || p.startsWith('/api/agents/')) {
      if (p === '/api/agents/stream' && !originOk(req)) return json(res, 403, { ok: false, error: 'origin' });   // same origin only, never allowOrigins
      if (p === '/api/agents/stream' && agentsStream && await agentsStream.handle(req, res, u, readBody, json)) return;
      if (!agents) return json(res, 503, { ok: false, error: 'agents-unavailable' });
      if (await agents.handle(req, res, u, readBody, json)) return;
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/preview/')) {     // an older version, to look at (history.mjs)
      if (!originOk(req)) { res.writeHead(403); return res.end(); }
      if (await history.servePreview(req, res, p)) return;
    }
    for (const [base, part] of [['/api/history', history], ['/api/needs', needs], ['/api/anima-settings', animaSettings], ['/api/avatar', avatarUpload]]) {
      if (p !== base && !p.startsWith(base + '/')) continue;
      if (!originOk(req)) { req.resume(); return json(res, 403, { ok: false, error: 'origin' }); }
      if (await part.handle(req, res, u, readBody, json)) return;
    }
    if (p === '/api/health' || p === '/api/health/fix') {
      if (!originOk(req)) return json(res, 403, { ok: false, error: 'origin' });
      if (p === '/api/health' && req.method === 'GET') return json(res, 200, await health(u.searchParams.get('fresh') === '1'));
      if (p === '/api/health/fix' && req.method === 'POST') {
        log('health: fix asked');
        const r = await runDoctor(true);
        healthCache = null; const after = await health(true);
        return json(res, 200, { ...after, fixed: r.report ? r.report.actions || [] : [] });
      }
    }
    if (p === '/api/calendar' || p.startsWith('/api/calendar/')) {
      if (!originOk(req)) return json(res, 403, { ok: false, error: 'origin' });
      if (!calendar) return json(res, 503, { ok: false, error: 'calendar-unavailable' });
      if (await calendar.handle(req, res, u, readBody, json)) return;
    }
    if (p === '/api/mind' || p.startsWith('/api/mind/')) {
      if (!mind) return json(res, 503, { ok: false, error: 'mind-unavailable' });
      if (await mind.handle(req, res, u, readBody, json)) return;
    }
    res.writeHead(404); res.end('not found');
  } catch (e) {
    const code = e && e.status === 413 ? 413 : 400;
    log('err', p, code, e && e.message);
    if (!res.headersSent) json(res, code, { ok: false, error: e && e.message }); else try { res.end(); } catch {}
  }
});
server.listen(PORT, '127.0.0.1', () => log('listening', PORT, 'data', DATA));
server.on('error', e => { log('listen failed', e.message); process.exit(1); });

// asked to stop: let the timeline and the notes index finish their writes first (never longer than a moment)
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, async () => {
  const stops = [flushItems(), ...[timeline, notes, agents, agentsStream, mind].map(m => { try { return m && typeof m.stop === 'function' ? m.stop() : null; } catch { return null; } })];
  try { await Promise.race([Promise.all(stops), new Promise(r => setTimeout(r, 800))]); } catch {}
  process.exit(0);
});
