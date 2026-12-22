// Animus Notes: your Obsidian vault, read in place, plus Animus's own notes kept as plain files inside it.
//
//   GET  /api/notes/status                       which vault, the index state, today's daily note
//   POST /api/notes/vault   {id?|path?, folder?} choose the vault (and the folder Animus writes to); restarts the index
//   GET  /api/notes/home                         counts, Animus notes, recent notes, daily note, top tags (from memory)
//   GET  /api/notes/list    ?scope=animus|vault&tag=&folder=&before=<ISO>&n=60
//   GET  /api/notes/search  ?q=&n=40&deep=0|1    deep=1 also reads file text (1500 ms budget)
//   GET  /api/notes/note    ?path=               one note: markdown body, frontmatter, links, backlinks
//   GET  /api/notes/file    ?path=               an image inside the vault (png jpg jpeg gif webp avif)
//   GET  /api/notes/tasks   ?sinceDays=7&all=0&n=500  open `- [ ]` tasks with a due date or in a daily note of the last N days
//   GET  /api/notes/cards   ?n=500               `question::answer` lines in notes tagged #learn (read only)
//                                                both -> { ok, index, total, more, tasks|cards:[...] }; also notes.tasks() / notes.cards()
//   POST /api/notes/save    {path?, title, body, tags, links, baseMtime?}
//   POST /api/notes/delete  {path}               moves it to <folder>/.trash/
//   POST /api/notes/daily   {text, link?}        appends one line to today's daily note, only if that note exists
//   POST /api/notes/open    {path?, daily?, how} opens it in Obsidian (obsidian:// built here) or reveals it
//   POST /api/notes/rescan
//
// What is written, and where:
//   - notes are created, changed, renamed and trashed ONLY inside <vault>/<folder> (default "Animus");
//   - the one exception is /api/notes/daily, which appends a line to today's daily note when that file already exists;
//   - nothing else in the vault is ever written. Every path a client sends is checked: relative, no "..", no drive
//     letter, no dot-folders, and its real path (symlinks resolved) must stay inside the vault (or the folder, to write).
// The index (<data>/notes-index.json) holds titles and excerpts, so it stays in the data folder and nothing from it is
// ever logged. Symlinks inside the vault are not followed.
//
// No npm dependencies.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const INDEX_VERSION = 2;           // 2: open tasks (k) and `::` cards (c) per note; an older index is rebuilt
const TASKS_MAX = 100, CARDS_MAX = 200, ITEM_TEXT_MAX = 300;
const DEFAULTS = { vault: '', vaultPath: '', folder: 'Animus', ignore: ['attachments'], dailyFolder: '', dailyFormat: 'YYYY-MM-DD', maxFileKB: 512, rescanMinutes: 5 };
const READ_CONCURRENCY = 16;
const WALK_CONCURRENCY = 8;
const YIELD_EVERY = 200;
const PROGRESS_MS = 250;           // progress events: at most 4 per second
const SAVE_DEBOUNCE = 2000;
const WATCH_DEBOUNCE = 400;
const DEEP_BUDGET_MS = 1500;
const START_DELAY = 300;           // with a saved index: let the first requests through before the rescan starts
const MANY = 20;                   // more changed notes than this in one pass = one "many" post instead of one each
const EXCERPT_MAX = 160;
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };
const IMAGE_MAX = 40 * 1024 * 1024;
const CI = process.platform === 'win32' || process.platform === 'darwin';   // file names compare without case there
const WIN_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---------- small helpers ----------
const pad = n => String(n).padStart(2, '0');
const fold = s => (CI ? s.toLowerCase() : s);
const baseOf = p => { const parts = String(p).split(/[\\/]+/).filter(Boolean); return parts.length ? parts[parts.length - 1] : ''; };
const stem = rel => baseOf(rel).replace(/\.md$/i, '');
const dirOf = rel => { const i = rel.lastIndexOf('/'); return i < 0 ? '' : rel.slice(0, i); };
const extOf = p => path.extname(p).slice(1).toLowerCase();
const pct = c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0');
const tick = () => new Promise(r => setImmediate(r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
// true when child is parent or lies under it (path.relative ignores case on Windows)
function inside(parent, child, orSame = true) {
  const r = path.relative(parent, child);
  if (r === '') return orSame;
  return !r.startsWith('..') && !path.isAbsolute(r);
}
export function localIso(ms) {
  const d = new Date(ms), off = -d.getTimezoneOffset(), a = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${off < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
// the Moment.js tokens daily notes use: YYYY YY MMMM MMM MM M DD D dddd ddd and [literal text]
export function formatDate(fmt, d) {
  return String(fmt || 'YYYY-MM-DD').replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd/g, (t, lit) => {
    if (lit !== undefined) return lit;
    switch (t) {
      case 'YYYY': return String(d.getFullYear());
      case 'YY': return pad(d.getFullYear() % 100);
      case 'MMMM': return MONTHS[d.getMonth()];
      case 'MMM': return MONTHS[d.getMonth()].slice(0, 3);
      case 'MM': return pad(d.getMonth() + 1);
      case 'M': return String(d.getMonth() + 1);
      case 'DD': return pad(d.getDate());
      case 'D': return String(d.getDate());
      case 'dddd': return DAYS[d.getDay()];
      default: return DAYS[d.getDay()].slice(0, 3);
    }
  });
}
// a title as a file name: no \/:*?"<>|#^[] or control characters, 120 characters at most, never empty or reserved
export function fileNameFor(title) {
  let s = String(title || '').replace(/[\\/:*?"<>|#^[\]\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  s = Array.from(s).slice(0, 120).join('').replace(/[. ]+$/, '').replace(/^[. ]+/, '');
  if (!s) s = 'Untitled';
  if (WIN_RESERVED.test(s)) s = '_' + s;
  return s;
}
async function pool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } }));
}

// ---------- frontmatter (ours: scalars, [a, b] lists, "- x" block lists; anything else is kept as written) ----------
const FM_RE = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
function unquote(s) {
  s = s.trim();
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') { try { return String(JSON.parse(s)); } catch { return s.slice(1, -1); } }
  if (s.length >= 2 && s[0] === "'" && s[s.length - 1] === "'") return s.slice(1, -1).replace(/''/g, "'");
  return s;
}
function splitInline(s) {              // a, "b, c", d
  const out = []; let cur = '', q = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { cur += ch; if (ch === '\\' && q === '"' && i + 1 < s.length) cur += s[++i]; else if (ch === q) q = ''; }
    else if (ch === '"' || ch === "'") { q = ch; cur += ch; }
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(unquote).filter(x => x !== '');
}
// -> { has, entries:[{key|null, raw:[lines], value: string|array|undefined}], body, eol }
export function parseFrontmatter(text) {
  const m = text.charCodeAt(0) === 45 ? FM_RE.exec(text) : null;
  if (!m) return { has: false, entries: [], body: text, eol: text.includes('\r\n') ? '\r\n' : '\n' };
  const entries = [];
  let cur = null;
  for (const line of (m[1] || '').split(/\r?\n/)) {
    const k = /^([A-Za-z0-9_][^:#\s]*(?: [^:#\s]+)*)[ \t]*:(?:[ \t]+(.*))?$/.exec(line);
    if (k && !/^\s/.test(line)) { cur = { key: k[1], raw: [line], rest: (k[2] || '').trim() }; entries.push(cur); }
    else if (cur && cur.key && (/^\s/.test(line) || /^-(\s|$)/.test(line) || line === '')) cur.raw.push(line);
    else { cur = { key: null, raw: [line] }; entries.push(cur); }
  }
  for (const e of entries) {
    if (!e.key) continue;
    const more = e.raw.slice(1).filter(l => l.trim() !== '');
    if (e.rest && !more.length) {
      if (e.rest[0] === '[' && e.rest[e.rest.length - 1] === ']') e.value = splitInline(e.rest.slice(1, -1));
      else if (e.rest[0] === '{' || e.rest[0] === '|' || e.rest[0] === '>' || e.rest[0] === '&' || e.rest[0] === '*') e.value = e.rest;
      else e.value = unquote(/^["']/.test(e.rest) ? e.rest : e.rest.replace(/\s+#.*$/, ''));
    } else if (!e.rest && more.length && more.every(l => /^\s*-\s+\S/.test(l))) e.value = more.map(l => unquote(l.replace(/^\s*-\s+/, '')));
    else if (!e.rest && !more.length) e.value = '';
    else e.value = [e.rest, ...more.map(l => l.trim())].filter(Boolean).join('\n');     // nested or multi-line: shown as text, kept as written
    delete e.rest;
  }
  return { has: true, entries, body: text.slice(m[0].length), eol: m[0].includes('\r\n') ? '\r\n' : '\n' };
}
const fmGet = (fm, key) => { const e = fm.entries.find(x => x.key === key); return e ? e.value : undefined; };
const fmObject = fm => { const o = {}; for (const e of fm.entries) if (e.key) o[e.key] = e.value; return o; };
const yamlTag = s => (/^[\p{L}\p{N}_/-]+$/u.test(s) && !/^(true|false|null|yes|no|on|off)$/i.test(s) && !/^\d+$/.test(s) ? s : JSON.stringify(s));
function fmSet(fm, key, lines) {       // replace an entry in place, or add it at the end
  const e = fm.entries.find(x => x.key === key);
  if (e) e.raw = lines; else fm.entries.push({ key, raw: lines });
}
function fmDrop(fm, key) { fm.entries = fm.entries.filter(x => x.key !== key); }
const fmText = (fm, eol = '\n') => '---' + eol + fm.entries.flatMap(e => e.raw).join(eol) + eol + '---' + eol;

function cleanTags(list) {
  const out = [];
  for (let t of Array.isArray(list) ? list : typeof list === 'string' ? list.split(/[,\s]+/) : []) {
    if (typeof t !== 'string' && typeof t !== 'number') continue;
    t = String(t).trim().replace(/^#+/, '').replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_/-]/gu, '').slice(0, 64);
    if (t && !out.some(x => x.toLowerCase() === t.toLowerCase())) out.push(t);
    if (out.length >= 32) break;
  }
  return out;
}
const LINK_TYPES = new Set(['item', 'commit', 'chat']);
const oneLine = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
function cleanLinks(list) {
  const out = [];
  for (const l of Array.isArray(list) ? list : []) {
    if (!l || !LINK_TYPES.has(l.type)) continue;
    const ref = oneLine(l.ref, 500).replace(/ \| /g, ' ');
    if (!ref) continue;
    if (l.type === 'chat' && !/^https?:\/\//i.test(ref)) continue;
    if (!out.some(x => x.type === l.type && x.ref === ref)) out.push({ type: l.type, ref, title: oneLine(l.title, 200) });
    if (out.length >= 50) break;
  }
  return out;
}
function parseAnimusLinks(v) {
  const out = [];
  for (const s of Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : []) {
    const i = String(s).indexOf(':');
    if (i < 1) continue;
    const type = s.slice(0, i), rest = s.slice(i + 1), j = rest.indexOf(' | ');
    if (!LINK_TYPES.has(type)) continue;
    out.push({ type, ref: (j < 0 ? rest : rest.slice(0, j)).trim(), title: j < 0 ? '' : rest.slice(j + 3).trim() });
  }
  return out;
}

// ---------- reading a note's text ----------
const FENCE_RE = /^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm;
const WIKI_RE = /\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]*))?\]\]/g;
const TAG_RE = /(^|[\s(>])#([\p{L}\p{N}_/-]+)/gu;
function wikiTargets(body) {           // [{target (as written, no #heading or ^block), lower}]
  const out = [], seen = new Set();
  let m; WIKI_RE.lastIndex = 0;
  while ((m = WIKI_RE.exec(body))) {
    let t = m[1].split('#')[0].split('^')[0].trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!t) continue;
    const lower = t.replace(/\.md$/i, '').toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower); out.push({ target: t, lower, embed: m.index > 0 && body[m.index - 1] === '!' });
  }
  return out;
}
function excerptOf(body, title) {
  const out = [];
  let len = 0, first = true;
  for (let line of body.slice(0, 2400).split(/\r?\n/)) {
    line = line.trim();
    if (!line || /^(```|~~~|---+$|\*\*\*+$)/.test(line)) continue;
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) { if (first && h[1].trim() === title) { first = false; continue; } line = h[1]; }
    first = false;
    line = line.replace(/^(?:>\s*)+/, '').replace(/^\[![^\]]*\][+-]?\s*/, '').replace(/^(?:[-*+]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s+/, '')
      .replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[([^\[\]|]+)\|([^\[\]]*)\]\]/g, '$2').replace(/\[\[([^\[\]]+)\]\]/g, '$1')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~`]+/g, '').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    out.push(line); len += line.length + 1;
    if (len > EXCERPT_MAX + 20) break;
  }
  const s = out.join(' ');
  return s.length > EXCERPT_MAX ? s.slice(0, EXCERPT_MAX - 1).trimEnd() + '…' : s;
}
// the first "# Heading" when it is the first thing in the body
function leadingH1(body) { const m = /^\s*#[ \t]+([^\r\n]+?)[ \t]*#*[ \t]*(?:\r?\n|$)/.exec(body); return m ? { title: m[1].trim(), len: m[0].length } : null; }
function stripH1(body, title) {
  const h = leadingH1(body);
  return h && h.title === title ? body.slice(h.len).replace(/^(?:[ \t]*\r?\n)+/, '') : body;
}
// ---------- tasks and cards (read only: nothing is ever written back into a note) ----------
// open task: "- [ ] text" (also * + and "1."), indented or not. Due: Tasks-plugin 📅/🗓 date, Dataview due:: date, else ⏳ scheduled.
const TASK_RE = /^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+\[ \][ \t]+(\S.*)$/;
const ANY_TASK_RE = /^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+\[.\]/;
const DATE = '(\\d{4}-\\d{2}-\\d{2})';
const DUE_RE = new RegExp('(?:\u{1F4C5}|\u{1F5D3}\uFE0F?)\\s*' + DATE + '|[\\[(]?\\bdue::[ \\t]*' + DATE, 'u');
const SCHED_RE = new RegExp('\u23F3\\s*' + DATE, 'u');
const META_RE = /(?:\u{1F4C5}|\u{1F5D3}\uFE0F?|\u23F3|\u{1F6EB}|\u2705|\u2795|\u274C)\s*\d{4}-\d{2}-\d{2}|\[[\w-]+::[^\]]*\]|\([\w-]+::[^)]*\)|\bdue::[ \t]*\d{4}-\d{2}-\d{2}|(?:^|\s)\^[\w-]+$/gu;
const FENCE_LINE_RE = /^[ \t]{0,3}(```|~~~)/;
const validDay = d => { if (!d) return ''; const [y, m, dd] = d.split('-').map(Number); const t = new Date(y, m - 1, dd); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === dd ? d : ''; };
const itemText = s => s.replace(META_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, ITEM_TEXT_MAX);
// -> { k:[[line, text, due]], c:[[line, cue, answer]] }; line counts from 1 in the whole file (frontmatter included)
export function itemsOf(text, bodyStart = 0, learn = false) {
  const k = [], c = [];
  const wantK = text.includes('[ ]'), wantC = learn && text.includes('::');
  if (!wantK && !wantC) return { k, c };
  let line = 1;
  for (let i = 0; i < bodyStart; i++) if (text.charCodeAt(i) === 10) line++;
  let fence = '';
  for (const raw of text.slice(bodyStart).split('\n')) {
    const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const f = FENCE_LINE_RE.exec(l);
    if (f) { if (!fence) fence = f[1]; else if (f[1] === fence) fence = ''; }
    else if (!fence) {
      let m;
      if (wantK && k.length < TASKS_MAX && (m = TASK_RE.exec(l))) {
        const d = DUE_RE.exec(m[1]) || SCHED_RE.exec(m[1]);
        const x = itemText(m[1]);
        if (x) k.push([line, x, d ? validDay(d[1] || d[2]) : '']);
      } else if (wantC && c.length < CARDS_MAX && l.includes('::') && !ANY_TASK_RE.test(l) && !/^\s*(?:#|\||>)/.test(l)) {
        const triple = l.indexOf(':::'), i = triple >= 0 ? triple : l.indexOf('::');
        const cue = l.slice(0, i).replace(/^\s*(?:[-*+]|\d{1,3}[.)])\s+/, '').replace(/\s+/g, ' ').trim();
        const ans = l.slice(i + (triple >= 0 ? 3 : 2)).replace(/\s+/g, ' ').trim();
        if (cue && ans && !/^\[[\w-]+$|^\([\w-]+$/.test(cue)) c.push([line, cue.slice(0, ITEM_TEXT_MAX), ans.slice(0, ITEM_TEXT_MAX)]);
      }
    }
    line++;
  }
  return { k, c };
}
const isLearnTag = t => { const l = t.toLowerCase(); return l === 'learn' || l.startsWith('learn/'); };

// index entry for one note: { m, s, t, x, tags, links, a, k?, c? }
function entryFor(rel, text, st, animus) {
  const e = { m: st.mtimeMs, s: st.size, t: stem(rel), x: '', tags: [], links: [], a: animus };
  if (text == null) return e;                          // too big: meta only
  const fm = parseFrontmatter(text);
  if (animus) { const h = leadingH1(fm.body); if (h) e.t = h.title.slice(0, 200); }
  e.x = excerptOf(fm.body, e.t);
  const tags = cleanTags([].concat(fmGet(fm, 'tags') || [], fmGet(fm, 'tag') || []).flatMap(v => (typeof v === 'string' ? v.split(/[,\s]+/) : [])));
  const plain = fm.body.includes('`') || fm.body.includes('~~~') ? fm.body.replace(FENCE_RE, '').replace(/`[^`\n]*`/g, '') : fm.body;
  if (plain.includes('#')) {
    let m; TAG_RE.lastIndex = 0;
    while ((m = TAG_RE.exec(plain))) { const t = m[2].replace(/\/+$/, ''); if (t && !/^\d+$/.test(t) && !tags.some(x => x.toLowerCase() === t.toLowerCase())) tags.push(t.slice(0, 64)); }
  }
  e.tags = tags.slice(0, 32);
  if (plain.includes('[[')) e.links = wikiTargets(plain).map(l => l.lower).slice(0, 200);
  const it = itemsOf(text, text.length - fm.body.length, tags.some(isLearnTag));
  if (it.k.length) e.k = it.k;
  if (it.c.length) e.c = it.c;
  return e;
}

// ---------- the store ----------
export function createNotes({ dataDir, getConf = () => ({}), setConf = () => {}, log = () => {}, broadcast = () => {}, activity = () => {},
  launch = () => {}, reveal = null, env = process.env, timer = true, watch = true } = {}) {
  const INDEX = path.join(dataDir || os.tmpdir(), 'notes-index.json');
  const conf = () => { const c = getConf() || {}; const o = { ...DEFAULTS }; for (const k of Object.keys(DEFAULTS)) if (c[k] !== undefined && c[k] !== null) o[k] = c[k]; return o; };

  let V = null;                     // { id, name, root (real path), folder ("Animus", "/" separated) }
  let files = new Map();            // rel ("/" separated) -> entry
  let images = new Map();           // lower-case file name -> rel, for ![[image.png]]
  let state = 'none', error = '', done = 0, total = 0, builtAt = '';
  let version = 0;                  // bumps on every change to files
  let gen = 0;                      // bumps when the vault changes; a running scan of an older one stops
  let scanning = null, again = false, stopped = false;
  let touched = null;               // paths written through the API or the watcher while a scan runs
  let saveTimer = null, rescanTimer = null, watcher = null, watchTimer = null, lastProgress = 0;
  const watchDue = new Map();
  let writeChain = Promise.resolve();
  let seq = 0;
  let cache = { v: -1 };            // derived views, rebuilt when version moves
  let lastScan = { ms: 0, read: 0, files: 0 };

  // ---- vault discovery ----
  function obsidianJsonPath() {
    if (env.ANIMUS_OBSIDIAN_JSON) return env.ANIMUS_OBSIDIAN_JSON;
    if (process.platform === 'win32') return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'obsidian', 'obsidian.json');
    if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'obsidian', 'obsidian.json');
    return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'obsidian', 'obsidian.json');
  }
  let vaultsMemo = { m: -1, list: [] };
  function vaults() {
    const f = obsidianJsonPath();
    let st = null; try { st = fs.statSync(f); } catch {}
    if (!st) return (vaultsMemo = { m: -1, list: [] }).list;
    if (st.mtimeMs === vaultsMemo.m) return vaultsMemo.list;
    const list = [];
    try {
      const o = JSON.parse(fs.readFileSync(f, 'utf8'));
      for (const [id, v] of Object.entries((o && o.vaults) || {})) {
        if (!v || typeof v.path !== 'string' || !v.path) continue;
        list.push({ id, name: baseOf(v.path), path: v.path, open: v.open === true, ts: Number(v.ts) || 0 });
      }
    } catch {}
    list.sort((a, b) => b.ts - a.ts);
    vaultsMemo = { m: st.mtimeMs, list };
    return list;
  }
  const pubVaults = () => vaults().map(({ id, name, path: p, open }) => ({ id, name, path: p, open }));
  function cleanFolder(f) {         // the folder Animus writes to: a plain relative folder, never a dot-folder
    const raw = String(f == null ? '' : f).replace(/\\/g, '/');
    if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) return '';
    const parts = raw.split('/').map(s => s.trim()).filter(Boolean);
    if (!parts.length || parts.length > 4) return '';
    for (const s of parts) if (s.startsWith('.') || s !== fileNameFor(s) || /[. ]$/.test(s)) return '';
    return parts.join('/');
  }
  function chooseVault() {
    const c = conf(), list = vaults();
    let pick = null;
    if (c.vaultPath) { const hit = list.find(v => fold(path.resolve(v.path)) === fold(path.resolve(c.vaultPath))); pick = { id: hit ? hit.id : '', name: baseOf(c.vaultPath), path: c.vaultPath }; }
    else if (c.vault) { const hit = list.find(v => v.id === c.vault); if (hit) pick = { id: hit.id, name: hit.name, path: hit.path }; }
    if (!pick && !c.vaultPath && !c.vault) { const hit = list.find(v => v.open); if (hit) pick = { id: hit.id, name: hit.name, path: hit.path }; }
    if (!pick) return null;
    let root; try { root = fs.realpathSync(pick.path); if (!fs.statSync(root).isDirectory()) return null; } catch { return null; }
    return { id: pick.id, name: pick.name, path: pick.path, root, folder: cleanFolder(c.folder) || DEFAULTS.folder };
  }

  // ---- paths ----
  const absOf = rel => path.join(V.root, ...rel.split('/'));
  const isAnimus = rel => fold(rel).startsWith(fold(V.folder) + '/');
  function ignoredName(name, relDir) {   // a folder the index skips: any dot-folder, and conf.ignore (by name anywhere, or by path)
    if (name.startsWith('.')) return true;
    const full = fold(relDir ? relDir + '/' + name : name), n = fold(name);
    for (const ig of ignoreList()) if (ig === n || ig === full) return true;
    return false;
  }
  let ignoreMemo = { src: null, list: [] };
  function ignoreList() {
    const src = conf().ignore;
    if (src !== ignoreMemo.src) ignoreMemo = { src, list: (Array.isArray(src) ? src : []).filter(x => typeof x === 'string').map(x => fold(x.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))).filter(Boolean) };
    return ignoreMemo.list;
  }
  // a path from a client -> "a/b/c.md" or null. Relative, no "..", no drive or leading slash, no dot-folders or dot-files.
  function cleanRel(p, exts) {
    if (typeof p !== 'string' || !p || p.length > 1000 || /[\u0000-\u001f]/.test(p)) return null;
    const s = p.replace(/\\/g, '/');
    if (s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.startsWith('~')) return null;
    const parts = s.split('/');
    for (const seg of parts) {
      if (!seg || seg === '.' || seg === '..' || seg.startsWith('.')) return null;
      if (process.platform === 'win32' && (/[:*?"<>|]/.test(seg) || /[. ]$/.test(seg) || WIN_RESERVED.test(seg))) return null;
    }
    if (!exts.includes(extOf(parts[parts.length - 1]))) return null;
    return parts.join('/');
  }
  // an existing file's real path, or null when it is missing or its real path leaves `root`
  async function realInside(abs, root) {
    try { const r = await fsp.realpath(abs); return inside(root, r, false) ? r : null; } catch { return null; }
  }
  const keyOf = rel => { if (files.has(rel)) return rel; if (!CI) return null; const l = rel.toLowerCase(); for (const k of files.keys()) if (k.toLowerCase() === l) return k; return null; };

  // ---- derived views ----
  function views() {
    if (cache.v === version) return cache;
    const c = { v: version };
    c.sorted = [...files.keys()].sort((a, b) => files.get(b).m - files.get(a).m);
    return (cache = c);
  }
  function linkMaps() {
    const c = views();
    if (c.byStem) return c;
    const byStem = new Map(), byPath = new Map();
    for (const rel of c.sorted) {      // newest first, so on a name clash the newest note wins... except an exact path
      const s = stem(rel).toLowerCase(); if (!byStem.has(s)) byStem.set(s, rel);
      byPath.set(rel.slice(0, -3).toLowerCase(), rel);
    }
    c.byStem = byStem; c.byPath = byPath;
    return c;
  }
  function resolveLink(lower) {
    const c = linkMaps();
    if (c.byPath.has(lower)) return c.byPath.get(lower);
    const i = lower.lastIndexOf('/');
    if (i < 0) return c.byStem.get(lower) || null;
    const tail = '/' + lower;        // a partial path: "folder/note"
    for (const [p, rel] of c.byPath) if (p.endsWith(tail)) return rel;
    return null;
  }
  function backlinksOf(rel) {
    const c = linkMaps();
    if (!c.back) {
      const back = new Map();
      for (const src of c.sorted) {
        for (const l of files.get(src).links) {
          const t = resolveLink(l);
          if (!t || t === src) continue;
          let a = back.get(t); if (!a) back.set(t, a = []);
          if (a[a.length - 1] !== src) a.push(src);
        }
      }
      c.back = back;
    }
    return c.back.get(rel) || [];
  }
  function tagCounts() {
    const c = views();
    if (!c.tags) {
      const m = new Map();
      for (const e of files.values()) for (const t of e.tags) { const k = t.toLowerCase(); const o = m.get(k); if (o) o.n++; else m.set(k, { tag: t, n: 1 }); }
      c.tags = [...m.values()].sort((a, b) => b.n - a.n || (a.tag < b.tag ? -1 : 1));
    }
    return c.tags;
  }
  function animusCount() { const c = views(); if (c.animus == null) { let n = 0; for (const rel of files.keys()) if (isAnimus(rel)) n++; c.animus = n; } return c.animus; }
  const meta = (rel, e = files.get(rel)) => ({ path: rel, title: e.t, excerpt: e.x, tags: e.tags, mtime: new Date(e.m).toISOString(), size: e.s, animus: isAnimus(rel), folder: dirOf(rel) });

  // ---- the index file ----
  function loadIndex() {
    try {
      const o = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
      if (!o || o.v !== INDEX_VERSION || o.vaultPath !== V.root || !o.files || typeof o.files !== 'object') return false;
      const m = new Map();
      for (const [rel, e] of Object.entries(o.files)) {
        if (!e || typeof e.m !== 'number' || typeof e.s !== 'number') continue;
        const n = { m: e.m, s: e.s, t: typeof e.t === 'string' ? e.t : stem(rel), x: typeof e.x === 'string' ? e.x : '', tags: Array.isArray(e.tags) ? e.tags : [], links: Array.isArray(e.links) ? e.links : [], a: isAnimus(rel) };
        const rows = (v, ok) => (Array.isArray(v) ? v.filter(r => Array.isArray(r) && r.length === 3 && Number.isInteger(r[0]) && ok(r)) : []);
        const k = rows(e.k, r => typeof r[1] === 'string' && typeof r[2] === 'string'), c = rows(e.c, r => typeof r[1] === 'string' && typeof r[2] === 'string');
        if (k.length) n.k = k;
        if (c.length) n.c = c;
        m.set(rel, n);
      }
      files = m; builtAt = typeof o.builtAt === 'string' ? o.builtAt : '';
      images = new Map(o.images && typeof o.images === 'object' ? Object.entries(o.images) : []);
      version++;
      return true;
    } catch { return false; }
  }
  async function writeIndex() {
    if (!V) return;
    const tmp = INDEX + '.' + process.pid + '.' + (++seq) + '.tmp';
    try {
      const data = JSON.stringify({ v: INDEX_VERSION, vaultPath: V.root, builtAt, files: Object.fromEntries(files), images: Object.fromEntries(images) });
      await fsp.mkdir(path.dirname(INDEX), { recursive: true });
      await fsp.writeFile(tmp, data);
      await fsp.rename(tmp, INDEX);
    } catch (e) { try { await fsp.unlink(tmp); } catch {} log('notes: index save failed', e.code || ''); }
  }
  let saving = Promise.resolve();
  function scheduleSave() { if (saveTimer || stopped) return; saveTimer = setTimeout(() => { saveTimer = null; saving = saving.then(writeIndex); }, SAVE_DEBOUNCE); if (saveTimer.unref) saveTimer.unref(); }
  const flush = () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saving = saving.then(writeIndex); } return saving; };

  // ---- telling the UI and the timeline ----
  const indexInfo = () => ({ state, done, total, files: files.size, builtAt, ...(error ? { error } : {}) });
  function progress(force) {
    const now = Date.now();
    if (!force && now - lastProgress < PROGRESS_MS) return;
    lastProgress = now;
    try { broadcast({ type: 'notes-index', state, done, total, files: files.size }); } catch {}
  }
  const slot = ms => { const d = new Date(ms); d.setUTCMinutes(d.getUTCMinutes() < 30 ? 0 : 30, 0, 0); return d.toISOString().slice(0, 16); };
  function post(rel, e, op, from) {
    try { activity({ id: `a:note:${rel}:${slot(e.m)}`, type: 'note', at: new Date(e.m).toISOString(), title: e.t, text: e.x, from, ref: { path: rel, animus: isAnimus(rel), op, tags: e.tags } }); } catch {}
  }
  // changes = [{op:'create'|'update'|'delete', rel, e?}] found by a scan or the watcher (not by the API, which reports its own)
  function report(changes) {
    if (!changes.length) return;
    const live = changes.filter(c => c.op !== 'delete');
    if (changes.length > MANY) {
      if (live.length) {
        const at = Math.max(...live.map(c => c.e.m));
        try { activity({ id: `a:note:many:${slot(at)}`, type: 'note', at: new Date(at).toISOString(), title: `${live.length} notes changed`, text: '', from: 'Obsidian', ref: { op: 'many', n: live.length } }); } catch {}
      }
    } else {
      for (const c of changes) {
        try { broadcast(c.op === 'delete' ? { type: 'note', op: 'delete', path: c.rel } : { type: 'note', op: c.op, path: c.rel, note: meta(c.rel, c.e) }); } catch {}
        if (c.op !== 'delete') post(c.rel, c.e, c.op === 'create' ? 'created' : 'edited', isAnimus(c.rel) ? 'Animus' : 'Obsidian');
      }
    }
    progress(true);
  }

  // ---- scanning ----
  async function readEntry(rel, st) {
    const big = st.size > Math.max(1, Number(conf().maxFileKB) || DEFAULTS.maxFileKB) * 1024;
    let text = null;
    if (!big) text = await fsp.readFile(absOf(rel), 'utf8');
    return entryFor(rel, text, st, isAnimus(rel));
  }
  async function scanOnce(first) {
    const my = gen, t0 = Date.now();
    const list = [], imgs = new Map();
    touched = new Set();
    state = 'scanning'; error = ''; done = 0; total = files.size;
    progress(true);
    // 1. walk: names only
    const queue = [{ rel: '', imagesOnly: false }];
    let active = 0, seenFiles = 0;
    await new Promise((resolve, reject) => {
      const next = () => {
        if (my !== gen || stopped) { if (!active) resolve(); return; }
        while (active < WALK_CONCURRENCY && queue.length) {
          const d = queue.pop(); active++;
          fsp.readdir(d.rel ? absOf(d.rel) : V.root, { withFileTypes: true }).then(ents => {
            for (const ent of ents) {
              const name = ent.name;
              if (name.startsWith('.') || ent.isSymbolicLink()) continue;
              const rel = d.rel ? d.rel + '/' + name : name;
              if (ent.isDirectory()) queue.push({ rel, imagesOnly: d.imagesOnly || ignoredName(name, d.rel) });
              else if (ent.isFile()) {
                const ext = extOf(name);
                if (ext === 'md') { if (!d.imagesOnly) list.push(rel); }
                else if (IMAGE_MIME[ext]) { const k = name.toLowerCase(); if (!imgs.has(k)) imgs.set(k, rel); }
              }
            }
          }, e => { if (!d.rel) throw e; }).then(() => { active--; next(); }, reject);
        }
        if (!active && !queue.length) resolve();
      };
      next();
    });
    if (my !== gen || stopped) return;
    total = list.length;
    progress(true);
    // 2. stat every note; read only the ones whose mtime or size moved
    const changes = [], seen = new Set();
    let read = 0;
    await pool(list, READ_CONCURRENCY, async rel => {
      if (my !== gen || stopped) return;
      try {
        const st = await fsp.stat(absOf(rel));
        if (!st.isFile()) return;
        seen.add(rel);
        const old = files.get(rel);
        if (!old || old.m !== st.mtimeMs || old.s !== st.size) {
          const e = await readEntry(rel, st);
          if (my !== gen) return;
          read++;
          const cur = files.get(rel);
          if (!cur || cur.m !== e.m || cur.s !== e.s) { files.set(rel, e); version++; changes.push({ op: old ? 'update' : 'create', rel, e }); }
        }
      } catch {}
      done++;
      if (++seenFiles % YIELD_EVERY === 0) { progress(false); await tick(); }
    });
    if (my !== gen || stopped) return;
    // 3. notes that are gone
    for (const rel of [...files.keys()]) if (!seen.has(rel) && !touched.has(rel)) { files.delete(rel); version++; changes.push({ op: 'delete', rel }); }
    touched = null;
    images = imgs;
    builtAt = new Date().toISOString();
    state = 'ready'; done = total = files.size;
    lastScan = { ms: Date.now() - t0, read, files: files.size };
    log('notes: scan', files.size, 'notes,', read, 'read,', lastScan.ms, 'ms');
    if (first) progress(true); else if (changes.length) report(changes); else progress(true);
    if (changes.length || first) scheduleSave();
  }
  function scan(first = false) {
    if (!V || stopped) return Promise.resolve();
    if (scanning) { again = true; return scanning; }
    const my = gen;
    scanning = (async () => {
      let f = first;
      do {
        again = false;
        try { await scanOnce(f); }
        catch (e) { if (my === gen) { state = 'error'; error = e.code || 'scan-failed'; touched = null; log('notes: scan failed', e.code || ''); progress(true); } }
        f = false;
      } while (again && my === gen && !stopped);
    })().finally(() => { scanning = null; });
    return scanning;
  }

  // ---- watching ----
  function startWatch() {
    stopWatch();
    if (!V || !watch) return;
    try {
      watcher = fs.watch(V.root, { recursive: true }, (ev, name) => {
        if (!name) { queueRescan(); return; }
        const rel = String(name).replace(/\\/g, '/');
        const parts = rel.split('/');
        let dir = '';
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].startsWith('.')) return;
          if (i < parts.length - 1) { if (ignoredName(parts[i], dir)) return; dir = dir ? dir + '/' + parts[i] : parts[i]; }
        }
        if (extOf(rel) === 'md') { watchDue.set(rel, Date.now() + WATCH_DEBOUNCE); armWatch(WATCH_DEBOUNCE); }
        else if (!path.extname(rel)) queueRescan();          // a folder was added, renamed or removed
      });
      watcher.on('error', () => { stopWatch(); });
    } catch (e) { watcher = null; log('notes: watch unavailable', e.code || ''); }
  }
  function stopWatch() { if (watcher) { try { watcher.close(); } catch {} watcher = null; } clearTimeout(watchTimer); watchTimer = null; clearTimeout(folderTimer); folderTimer = null; watchDue.clear(); }
  let folderTimer = null;
  function queueRescan() { clearTimeout(folderTimer); folderTimer = setTimeout(() => { folderTimer = null; scan(); }, 1500); if (folderTimer.unref) folderTimer.unref(); }
  function armWatch(ms) { if (watchTimer) return; watchTimer = setTimeout(flushWatch, ms); if (watchTimer.unref) watchTimer.unref(); }
  async function flushWatch() {
    watchTimer = null;
    if (!V || stopped) return;
    const my = gen, now = Date.now(), due = [];
    let soonest = Infinity;
    for (const [rel, t] of watchDue) { if (t <= now) { due.push(rel); watchDue.delete(rel); } else soonest = Math.min(soonest, t); }
    const changes = [];
    await pool(due, READ_CONCURRENCY, async rel => { const c = await refreshOne(rel, my); if (c) changes.push(c); });
    if (my !== gen) return;
    if (changes.length) { report(changes); scheduleSave(); }
    if (watchDue.size) armWatch(Math.max(20, soonest - Date.now()));
  }
  // one path changed on disk: bring its entry up to date. -> a change, or null when nothing moved
  async function refreshOne(rel, my = gen) {
    let st = null;
    try { st = await fsp.lstat(absOf(rel)); } catch {}
    if (my !== gen) return null;
    if (touched) touched.add(rel);
    const key = keyOf(rel);
    if (!st || !st.isFile()) {
      if (key) { files.delete(key); version++; return { op: 'delete', rel: key }; }
      return null;
    }
    if (key && key !== rel) { files.delete(key); version++; }
    const old = key === rel ? files.get(rel) : null;
    if (old && old.m === st.mtimeMs && old.s === st.size) return null;
    let e; try { e = await readEntry(rel, st); } catch { return null; }
    if (my !== gen) return null;
    files.set(rel, e); version++;
    return { op: old ? 'update' : 'create', rel, e };
  }

  // ---- start / restart ----
  function start() {
    gen++;
    stopWatch();
    clearInterval(rescanTimer); rescanTimer = null;
    files = new Map(); images = new Map(); version++; builtAt = ''; error = ''; done = total = 0; touched = null;
    V = chooseVault();
    if (!V) { state = 'none'; progress(true); return; }
    const cached = loadIndex();
    state = 'scanning'; done = 0; total = files.size;
    const wait = scanning || Promise.resolve();        // a scan of the previous vault winds down first
    const my = gen;
    if (cached) {                                      // the saved index answers first; the check against the disk follows
      views(); tagCounts(); animusCount();
      const t = setTimeout(() => wait.then(() => { if (my === gen) scan(false); }), START_DELAY);
      if (t.unref) t.unref();
    } else wait.then(() => { if (my === gen) scan(true); });
    startWatch();
    if (timer) {
      const mins = Math.max(0.05, Number(conf().rescanMinutes) || DEFAULTS.rescanMinutes);
      rescanTimer = setInterval(() => { scan(); }, mins * 60000);
      if (rescanTimer.unref) rescanTimer.unref();
    }
  }

  // ---- daily note ----
  function dailyRule() {               // { folder, format } of the vault's daily notes (Obsidian's own setting unless conf says otherwise)
    const c = conf();
    let folder = '', format = '';
    if (c.dailyFolder) { folder = c.dailyFolder; format = c.dailyFormat; }
    else {
      let o = null;
      try { o = JSON.parse(fs.readFileSync(path.join(V.root, '.obsidian', 'daily-notes.json'), 'utf8')); } catch {}
      if (o && typeof o === 'object') { folder = typeof o.folder === 'string' ? o.folder : ''; format = typeof o.format === 'string' && o.format ? o.format : c.dailyFormat; }
      else { folder = 'daily'; format = c.dailyFormat; }
    }
    return { folder, format: format || 'YYYY-MM-DD' };
  }
  const dailyRel = (d, rule = dailyRule()) => cleanRel([rule.folder, formatDate(rule.format, d) + '.md'].join('/').replace(/\\/g, '/').split('/').filter(Boolean).join('/'), ['md']);
  function dailyInfo(now = new Date()) {
    if (!V) return { path: '', date: formatDate('YYYY-MM-DD', now), exists: false };
    const safe = dailyRel(now);
    let exists = false;
    if (safe) { try { exists = fs.statSync(absOf(safe)).isFile(); } catch {} }
    return { path: safe || '', date: formatDate('YYYY-MM-DD', now), exists };
  }

  // ---- writing (always a temp file next to the target, then a rename) ----
  async function atomicWrite(abs, data) {
    const tmp = path.join(path.dirname(abs), `.animus-${process.pid}-${Date.now().toString(36)}-${++seq}.tmp`);
    try {
      await fsp.writeFile(tmp, data, { flag: 'wx' });
      for (let i = 0; ; i++) {
        try { await fsp.rename(tmp, abs); break; }
        catch (e) { if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await sleep(40 * (i + 1)); }   // Windows: the file is open elsewhere for a moment
      }
    } catch (e) { try { await fsp.unlink(tmp); } catch {} throw e; }
  }
  const locked = fn => { const p = writeChain.then(fn, fn); writeChain = p.catch(() => {}); return p; };
  class Refuse extends Error { constructor(code, error, extra) { super(error); this.code = code; this.error = error; this.extra = extra; } }
  // the folder Animus writes to, made if missing; its real path must be inside the vault (a link out is refused)
  async function writableFolder() {
    const abs = absOf(V.folder);
    let cur = V.root;
    for (const seg of V.folder.split('/')) {            // never create through a link
      cur = path.join(cur, seg);
      let st = null; try { st = await fsp.lstat(cur); } catch {}
      if (!st) { await fsp.mkdir(cur); continue; }
      if (st.isSymbolicLink() || !st.isDirectory()) throw new Refuse(400, 'outside-folder');
    }
    const real = await fsp.realpath(abs);
    if (!inside(V.root, real, false)) throw new Refuse(400, 'outside-folder');
    return real;
  }
  // an existing note inside the folder -> { rel, abs, st } or a refusal
  async function ownNote(p, folderReal) {
    const rel = cleanRel(p, ['md']);
    if (!rel) throw new Refuse(400, 'bad-path');
    if (!isAnimus(rel)) throw new Refuse(400, 'outside-folder');
    const abs = absOf(rel);
    let st = null; try { st = await fsp.lstat(abs); } catch {}
    if (!st) throw new Refuse(404, 'not-found');
    if (st.isSymbolicLink() || !st.isFile()) throw new Refuse(400, 'outside-folder');
    const realDir = await fsp.realpath(path.dirname(abs)).catch(() => '');
    if (!realDir || !inside(folderReal, realDir, true)) throw new Refuse(400, 'outside-folder');
    return { rel, abs, st };
  }
  async function freeName(dirAbs, base, keep = '') {    // "Title.md", "Title 2.md", ...
    for (let i = 1; i < 10000; i++) {
      const name = (i === 1 ? base : `${base} ${i}`) + '.md';
      if (keep && fold(name) === fold(keep)) return name;
      try { await fsp.lstat(path.join(dirAbs, name)); } catch { return name; }
    }
    throw new Refuse(400, 'bad-path');
  }
  const mtimeKey = ms => Math.floor(ms);
  async function adopt(rel) {        // after our own write: index it now, so the watcher finds nothing new
    const st = await fsp.stat(absOf(rel));
    const e = await readEntry(rel, st);
    files.set(rel, e); version++;
    if (touched) touched.add(rel);
    scheduleSave();
    return e;
  }

  async function save(b) {
    if (!V) throw new Refuse(400, 'no-vault');
    if (b == null || typeof b !== 'object' || typeof (b.body == null ? '' : b.body) !== 'string') throw new Refuse(400, 'bad-request');
    const title = oneLine(b.title, 200) || 'Untitled';
    const tags = cleanTags(b.tags), links = cleanLinks(b.links);
    return locked(async () => {
      const folderReal = await writableFolder();
      const now = Date.now();
      let rel, abs, created = false, fm, from = '';
      if (b.path != null && b.path !== '') {
        const own = await ownNote(b.path, folderReal);
        if (b.baseMtime != null && b.baseMtime !== '') {
          const base = typeof b.baseMtime === 'number' ? Math.floor(b.baseMtime) : Date.parse(String(b.baseMtime));
          if (!(base === mtimeKey(own.st.mtimeMs))) { const cur = await adopt(own.rel); throw new Refuse(409, 'conflict', { note: meta(own.rel, cur) }); }
        }
        rel = own.rel; abs = own.abs;
        const text = own.st.size > 4 * 1024 * 1024 ? '' : await fsp.readFile(abs, 'utf8');
        fm = parseFrontmatter(text);
        const want = fileNameFor(title);
        const oldTitle = files.has(rel) ? files.get(rel).t : (leadingH1(fm.body) || { title: stem(rel) }).title;
        if (title !== oldTitle && fold(want) !== fold(stem(rel))) {     // renamed: the file follows the title
          const dirAbs = path.dirname(abs);
          const name = await freeName(dirAbs, want, baseOf(rel));
          if (name !== baseOf(rel)) { from = rel; rel = (dirOf(rel) ? dirOf(rel) + '/' : '') + name; }
        }
      } else {
        const name = await freeName(folderReal, fileNameFor(title));
        rel = V.folder + '/' + name; abs = absOf(rel); created = true;
        fm = { has: true, entries: [], body: '', eol: '\n' };
      }
      const eol = fm.eol || '\n';
      if (!fm.entries.some(e => e.key === 'created')) fm.entries.unshift({ key: 'created', raw: ['created: ' + localIso(now)] });
      fmSet(fm, 'updated', ['updated: ' + localIso(now)]);
      fmSet(fm, 'tags', ['tags: [' + tags.map(yamlTag).join(', ') + ']']);
      fmDrop(fm, 'tag');
      if (!fm.entries.some(e => e.key === 'animus-id')) fm.entries.push({ key: 'animus-id', raw: ['animus-id: n-' + now.toString(36) + crypto.randomBytes(2).toString('hex')] });
      if (links.length) fmSet(fm, 'animus-links', ['animus-links:', ...links.map(l => '  - ' + JSON.stringify(`${l.type}:${l.ref}${l.title ? ' | ' + l.title : ''}`))]);
      else fmDrop(fm, 'animus-links');
      let body = stripH1(String(b.body || '').replace(/\r\n/g, '\n'), title).replace(/\s+$/, '');
      if (eol !== '\n') body = body.replace(/\n/g, eol);
      const out = fmText(fm, eol) + '# ' + title + eol + (body ? eol + body + eol : '');
      if (from) {                                        // write under the old name, then move: never two copies, never none
        await atomicWrite(abs, out);
        const to = absOf(rel);
        await fsp.rename(abs, to);
        abs = to;
        const k = keyOf(from); if (k) { files.delete(k); version++; }
        if (touched) touched.add(from);
      } else await atomicWrite(abs, out);
      const e = await adopt(rel);
      const note = meta(rel, e);
      try { if (from) broadcast({ type: 'note', op: 'delete', path: from }); broadcast({ type: 'note', op: created || from ? 'create' : 'update', path: rel, note }); } catch {}
      post(rel, e, created ? 'created' : 'edited', 'Animus');
      return { ok: true, note, created, ...(from ? { renamedFrom: from } : {}) };
    });
  }

  async function remove(b) {
    if (!V) throw new Refuse(400, 'no-vault');
    return locked(async () => {
      const folderReal = await writableFolder();
      const own = await ownNote(b && b.path, folderReal);
      const trash = path.join(folderReal, '.trash');
      let st = null; try { st = await fsp.lstat(trash); } catch {}
      if (!st) await fsp.mkdir(trash);
      else if (st.isSymbolicLink() || !st.isDirectory()) throw new Refuse(400, 'outside-folder');
      let name = baseOf(own.rel);
      try { await fsp.lstat(path.join(trash, name)); name = stem(name) + ' ' + new Date().toISOString().replace(/[:.]/g, '-') + '.md'; } catch {}
      await fsp.rename(own.abs, path.join(trash, name));
      const k = keyOf(own.rel); if (k) { files.delete(k); version++; }
      if (touched) touched.add(own.rel);
      scheduleSave();
      try { broadcast({ type: 'note', op: 'delete', path: own.rel }); } catch {}
      return { ok: true, trashed: V.folder + '/.trash/' + name };
    });
  }

  async function dailyAppend(b) {
    if (!V) throw new Refuse(400, 'no-vault');
    const text = oneLine(b && b.text, 2000);
    if (!text) throw new Refuse(400, 'bad-request');
    let extra = '';
    const l = b.link;
    const isUrl = x => typeof x === 'string' && x.length < 2000 && /^https?:\/\/\S/i.test(x) && !/[\u0000-\u001f]/.test(x);
    if (typeof l === 'string') { if (isUrl(l)) extra = ` ([link](${l.replace(/[()\s]/g, pct)}))`; }
    else if (l && typeof l === 'object') {
      const url = isUrl(l.url) ? l.url : isUrl(l.ref) ? l.ref : '';
      if (url) extra = ` ([${oneLine(l.title, 120).replace(/[[\]]/g, '') || 'link'}](${url.replace(/[()\s]/g, pct)}))`;
      else if (typeof l.path === 'string') { const rel = cleanRel(l.path, ['md']); const k = rel && keyOf(rel); if (k) extra = ` [[${k.slice(0, -3)}|${files.get(k).t.replace(/[[\]|]/g, ' ')}]]`; }
    }
    return locked(async () => {
      const now = new Date(), d = dailyInfo(now);
      if (!d.path || !d.exists) throw new Refuse(200, 'no-daily', { path: d.path });   // never creates the daily note
      const abs = absOf(d.path);
      const st0 = await fsp.lstat(abs).catch(() => null);
      if (!st0 || st0.isSymbolicLink() || !st0.isFile() || !(await realInside(abs, V.root))) throw new Refuse(200, 'no-daily', { path: d.path });
      const line = `- ${pad(now.getHours())}:${pad(now.getMinutes())} ${text}${extra}`;
      for (let attempt = 0; ; attempt++) {
        const before = await fsp.stat(abs);
        const src = await fsp.readFile(abs, 'utf8');
        const eol = src.includes('\r\n') ? '\r\n' : '\n';
        const lines = src.split(/\r?\n/);
        const h = lines.findIndex(x => /^##\s+Animus\s*$/.test(x));
        if (h >= 0) {
          let end = lines.length;
          for (let i = h + 1; i < lines.length; i++) if (/^#{1,2}\s/.test(lines[i])) { end = i; break; }
          let at = end; while (at > h + 1 && lines[at - 1].trim() === '') at--;
          lines.splice(at, 0, line);
          if (at === lines.length - 1) lines.push('');
        } else {
          while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
          if (lines.length) lines.push('');
          lines.push('## Animus', line, '');
        }
        const after = await fsp.stat(abs);
        if ((after.mtimeMs !== before.mtimeMs || after.size !== before.size) && attempt < 3) continue;   // edited under us: read again
        await atomicWrite(abs, lines.join(eol));
        break;
      }
      const old = files.get(d.path);
      const e = await adopt(d.path);
      try { broadcast({ type: 'note', op: old ? 'update' : 'create', path: d.path, note: meta(d.path, e) }); } catch {}
      return { ok: true, path: d.path };
    });
  }

  // ---- reading ----
  async function readNote(p) {
    if (!V) throw new Refuse(400, 'no-vault');
    const rel0 = cleanRel(p, ['md']);
    if (!rel0) throw new Refuse(400, 'bad-path');
    const rel = keyOf(rel0) || rel0;
    const abs = absOf(rel);
    if (!(await realInside(abs, V.root))) throw new Refuse(404, 'not-found');
    const st = await fsp.stat(abs).catch(() => null);
    if (!st || !st.isFile()) throw new Refuse(404, 'not-found');
    const max = Math.max(1, Number(conf().maxFileKB) || DEFAULTS.maxFileKB) * 1024;
    let text, truncated = false;
    if (st.size > max) {
      const fh = await fsp.open(abs, 'r');
      try { const buf = Buffer.alloc(max); const { bytesRead } = await fh.read(buf, 0, max, 0); text = buf.subarray(0, bytesRead).toString('utf8').replace(/\uFFFD+$/, ''); } finally { await fh.close(); }
      truncated = true;
    } else text = await fsp.readFile(abs, 'utf8');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    let e = files.get(rel);
    if (!e || e.m !== st.mtimeMs || e.s !== st.size) {   // changed since the index saw it (and it is a note the index holds)
      const fresh = entryFor(rel, truncated ? null : text, st, isAnimus(rel));
      if (e || indexable(rel)) { files.set(rel, fresh); version++; if (touched) touched.add(rel); scheduleSave(); }
      e = fresh;
    }
    const fm = parseFrontmatter(text);
    const animus = isAnimus(rel);
    const links = wikiTargets(fm.body.includes('`') ? fm.body.replace(FENCE_RE, '').replace(/`[^`\n]*`/g, '') : fm.body).filter(l => !l.embed || !IMAGE_MIME[extOf(l.target)]).slice(0, 200).map(l => {
      const t = resolveLink(l.lower);
      return { target: l.target, path: t, title: t ? files.get(t).t : stem(l.target) };
    });
    return { ok: true, note: { ...meta(rel, e), body: stripH1(fm.body, e.t), frontmatter: fmObject(fm), links, animusLinks: parseAnimusLinks(fmGet(fm, 'animus-links')),
      backlinks: backlinksOf(rel).slice(0, 50).map(r => meta(r)), editable: animus && !truncated, truncated } };
  }
  // ---- tasks and cards (for mind.mjs; read from the index, never written to a note) ----
  const itemKey = (...parts) => crypto.createHash('sha1').update(parts.join('\u0000')).digest('hex').slice(0, 16);
  function allItems() {
    const c = views();
    if (!c.items) {
      const tasks = [], cards = [];
      for (const [rel, e] of files) {
        if (e.k) for (const [line, text, due] of e.k) tasks.push({ key: itemKey('t', rel, text), text, due: due || '', path: rel, line, title: e.t, tags: e.tags });
        if (e.c) for (const [line, cue, answer] of e.c) cards.push({ key: itemKey('c', rel, cue), cue, answer, path: rel, line, title: e.t, tags: e.tags });
      }
      const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line);
      c.items = { tasks: tasks.sort(byPath), cards: cards.sort(byPath) };
    }
    return c.items;
  }
  // open tasks that carry a due date or sit in a daily note of the last `sinceDays` days (all: every open task).
  // -> [{ key, text, due ('' or YYYY-MM-DD), path, line, title, tags (the note's), daily ('' or YYYY-MM-DD) }], dated first by due, then newest daily
  function tasks({ sinceDays = 7, all = false, now = new Date() } = {}) {
    if (!V) return [];
    const days = Math.max(0, Math.min(366, Math.floor(Number(sinceDays)) || 0));
    const daily = new Map(), rule = dailyRule();
    for (let i = 0; i < days; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, 12);
      const rel = dailyRel(d, rule); if (rel) daily.set(fold(rel), formatDate('YYYY-MM-DD', d));
    }
    const out = [];
    for (const t of allItems().tasks) {
      const dd = daily.get(fold(t.path)) || '';
      if (t.due || dd || all) out.push({ ...t, daily: dd });
    }
    return out.sort((a, b) => (a.due && b.due ? (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) : a.due ? -1 : b.due ? 1 : 0)
      || (a.daily > b.daily ? -1 : a.daily < b.daily ? 1 : 0) || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
  }
  // `question::answer` (and `:::`) lines in notes tagged #learn -> [{ key, cue, answer, path, line, title, tags }]
  const cards = () => (V ? allItems().cards.map(x => ({ ...x })) : []);
  function itemsReply(list, q, field) {
    const n = Math.max(1, Math.min(5000, parseInt(q.get('n'), 10) || 500));
    return { ok: true, index: state, total: list.length, more: list.length > n, [field]: list.slice(0, n) };
  }

  function indexable(rel) {
    const parts = rel.split('/'); let dir = '';
    for (let i = 0; i < parts.length - 1; i++) { if (ignoredName(parts[i], dir)) return false; dir = dir ? dir + '/' + parts[i] : parts[i]; }
    return true;
  }

  function home() {
    const c = views(), d = dailyInfo();
    const animus = [], recent = [];
    for (const rel of c.sorted) {
      if (recent.length < 30) recent.push(meta(rel));
      if (animus.length < 50 && isAnimus(rel)) animus.push(meta(rel));
      if (recent.length >= 30 && (animus.length >= 50 || animus.length >= animusCount())) break;
    }
    const de = d.path ? files.get(d.path) : null;
    return { ok: true, index: indexInfo(), counts: { vault: files.size, animus: animusCount() }, animus, recent,
      daily: { ...d, excerpt: de ? de.x : '' }, tags: tagCounts().slice(0, 40) };
  }
  function list(q) {
    const scope = q.get('scope') === 'animus' ? 'animus' : 'vault';
    const tag = (q.get('tag') || '').replace(/^#/, '').toLowerCase();
    const folder = (q.get('folder') || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const before = q.get('before') ? Date.parse(q.get('before')) : NaN;
    const n = Math.max(1, Math.min(200, Number(q.get('n')) || 60));
    const out = [];
    let more = false;
    for (const rel of views().sorted) {
      const e = files.get(rel);
      if (!isNaN(before) && !(Math.floor(e.m) < before)) continue;
      if (scope === 'animus' && !isAnimus(rel)) continue;
      if (folder && !fold(rel).startsWith(fold(folder) + '/')) continue;
      if (tag && !e.tags.some(t => { const l = t.toLowerCase(); return l === tag || l.startsWith(tag + '/'); })) continue;
      if (out.length >= n) { more = true; break; }
      out.push(meta(rel, e));
    }
    return { ok: true, notes: out, more };
  }
  function snippetAround(text, i, len) {
    const a = Math.max(0, i - 60), b = Math.min(text.length, i + len + 100);
    return (a > 0 ? '…' : '') + text.slice(a, b).replace(/\s+/g, ' ').trim() + (b < text.length ? '…' : '');
  }
  async function search(q) {
    const t0 = Date.now();
    const raw = (q.get('q') || '').trim().slice(0, 200);
    const n = Math.max(1, Math.min(200, Number(q.get('n')) || 40));
    const deep = q.get('deep') === '1';
    const tagOnly = raw.startsWith('#');
    const toks = raw.toLowerCase().replace(/^#/, '').split(/\s+/).filter(Boolean).slice(0, 8);
    if (!toks.length || !V) return { ok: true, q: raw, hits: [], partial: false, ms: 0 };
    const rank = { title: 0, tag: 1, path: 2, text: 3 };
    const hits = [], hit = new Set();
    const sorted = views().sorted;
    for (const rel of sorted) {
      const e = files.get(rel);
      if (e.lt === undefined) Object.defineProperties(e, { lt: { value: e.t.toLowerCase(), writable: true, enumerable: false }, lg: { value: e.tags.join(' ').toLowerCase(), writable: true, enumerable: false }, lx: { value: e.x.toLowerCase(), writable: true, enumerable: false } });
      const lp = rel.toLowerCase();
      let where = '';
      if (tagOnly) { if (toks.every(t => e.lg.includes(t))) where = 'tag'; }
      else if (toks.every(t => e.lt.includes(t))) where = 'title';
      else if (e.lg && toks.every(t => e.tags.some(g => g.toLowerCase() === t))) where = 'tag';
      else if (toks.every(t => lp.includes(t))) where = 'path';
      else if (toks.every(t => e.lx.includes(t) || e.lt.includes(t) || e.lg.includes(t) || lp.includes(t))) where = toks.some(t => e.lx.includes(t)) ? 'text' : 'path';
      if (!where) continue;
      let score = rank[where] * 10;
      if (where === 'title') score += e.lt === toks.join(' ') ? 0 : e.lt.startsWith(toks[0]) ? 1 : 2;
      const i = where === 'text' ? e.lx.indexOf(toks.find(t => e.lx.includes(t))) : -1;
      hits.push({ score, m: e.m, hit: { ...meta(rel, e), where, snippet: i > 60 ? snippetAround(e.x, i, toks[0].length) : e.x } });
      hit.add(rel);
    }
    hits.sort((a, b) => a.score - b.score || b.m - a.m);
    let out = hits.slice(0, n).map(h => h.hit), partial = false;
    if (deep && !tagOnly && out.length < n) {
      const max = Math.max(1, Number(conf().maxFileKB) || DEFAULTS.maxFileKB) * 1024;
      const todo = sorted.filter(rel => !hit.has(rel) && files.get(rel).s <= max);
      const deadline = t0 + DEEP_BUDGET_MS, my = gen, found = [];
      const res = toks.map(t => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
      let stop = false, looked = 0;
      await pool(todo, READ_CONCURRENCY * 2, async (rel, k) => {
        if (stop) return;
        if (Date.now() > deadline || my !== gen) { stop = true; partial = true; return; }
        let text; try { text = await fsp.readFile(absOf(rel), 'utf8'); } catch { return; }
        looked++;
        if (!res.every(x => x.test(text))) return;
        const e = files.get(rel); if (!e) return;
        const body = parseFrontmatter(text).body, i = body.search(res[0]);   // the snippet comes from the body, never the frontmatter
        found.push({ k, hit: { ...meta(rel, e), where: 'text', snippet: i >= 0 ? snippetAround(body, i, toks[0].length) : e.x } });
        if (found.length + out.length >= n) { stop = true; if (k < todo.length - 1) partial = true; }
        if (looked % 64 === 0) await tick();
      });
      found.sort((a, b) => a.k - b.k);
      out = out.concat(found.slice(0, n - out.length).map(f => f.hit));
    }
    return { ok: true, q: raw, hits: out, partial, ms: Date.now() - t0 };
  }

  async function sendImage(req, res, p) {
    const deny = code => { res.writeHead(code, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(code === 404 ? 'missing' : 'refused'); return true; };
    if (!V) return deny(404);
    const exts = Object.keys(IMAGE_MIME);
    let rel = cleanRel(p, exts);
    if (!rel) return deny(400);
    let abs = absOf(rel), real = await realInside(abs, V.root);
    if (!real && !rel.includes('/')) { const alt = images.get(rel.toLowerCase()); if (alt) { rel = alt; abs = absOf(rel); real = await realInside(abs, V.root); } }
    if (!real || !IMAGE_MIME[extOf(real)]) return deny(404);
    const st = await fsp.stat(real).catch(() => null);
    if (!st || !st.isFile() || st.size > IMAGE_MAX) return deny(404);
    res.writeHead(200, { 'content-type': IMAGE_MIME[extOf(real)], 'content-length': st.size, 'content-disposition': 'inline', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=60' });
    if (req.method === 'HEAD') { res.end(); return true; }
    fs.createReadStream(real).on('error', () => res.destroy()).pipe(res);
    return true;
  }

  // ---- obsidian:// (built here; the client never sends a URI) ----
  const vaultParam = () => encodeURIComponent(V.id || V.name);
  async function open(b) {
    if (!V) throw new Refuse(400, 'no-vault');
    const how = b && b.how === 'reveal' ? 'reveal' : 'obsidian';
    let rel = '', exists = true;
    if (b && b.daily) { const d = dailyInfo(); if (!d.path) throw new Refuse(400, 'bad-path'); rel = d.path; exists = d.exists; }
    else if (b && b.path != null && b.path !== '') {
      rel = cleanRel(b.path, ['md']);
      if (!rel) throw new Refuse(400, 'bad-path');
      rel = keyOf(rel) || rel;
      if (!(await realInside(absOf(rel), V.root))) throw new Refuse(404, 'not-found');
    }
    if (how === 'reveal') {
      if (typeof reveal !== 'function') throw new Refuse(501, 'unsupported');
      if (rel && !exists) throw new Refuse(404, 'not-found');
      reveal(rel ? absOf(rel) : V.root);
      return { ok: true };
    }
    let uri = `obsidian://open?vault=${vaultParam()}`;
    if (rel) uri = exists ? `${uri}&file=${encodeURIComponent(rel)}` : `obsidian://new?vault=${vaultParam()}&file=${encodeURIComponent(rel.slice(0, -3))}`;
    launch(uri);
    return { ok: true };
  }

  function status() {
    return { ok: true, configured: !!V, vault: V ? { id: V.id, name: V.name, path: V.path } : null, vaults: pubVaults(), folder: V ? V.folder : (cleanFolder(conf().folder) || DEFAULTS.folder),
      index: indexInfo(), daily: dailyInfo() };
  }
  async function setVault(b) {
    const patch = {};
    if (b && typeof b.id === 'string' && b.id) {
      if (!vaults().some(v => v.id === b.id)) throw new Refuse(400, 'no-vault');
      patch.vault = b.id; patch.vaultPath = '';
    } else if (b && typeof b.path === 'string' && b.path) {
      if (!path.isAbsolute(b.path)) throw new Refuse(400, 'bad-path');
      let ok = false; try { ok = fs.statSync(b.path).isDirectory(); } catch {}
      if (!ok) throw new Refuse(400, 'no-vault');
      patch.vaultPath = path.resolve(b.path); patch.vault = '';
    }
    if (b && b.folder != null) { const f = cleanFolder(b.folder); if (!f) throw new Refuse(400, 'bad-path'); patch.folder = f; }
    if (Object.keys(patch).length) await setConf(patch);
    await flush();
    start();
    return status();
  }

  // ---- http ----
  async function handle(req, res, u, readBody, json) {
    const p = u.pathname;
    if (!p.startsWith('/api/notes/')) return false;
    const name = p.slice('/api/notes/'.length);
    const get = req.method === 'GET' || req.method === 'HEAD', postM = req.method === 'POST';
    const body = async () => { try { const b = await readBody(req); return b && typeof b === 'object' && !Array.isArray(b) ? b : {}; } catch { throw new Refuse(400, 'bad-json'); } };
    try {
      if (get) {
        const q = u.searchParams;
        if (name === 'status') return json(res, 200, status()), true;
        if (name === 'home') return json(res, 200, home()), true;
        if (name === 'list') return json(res, 200, list(q)), true;
        if (name === 'search') return json(res, 200, await search(q)), true;
        if (name === 'note') return json(res, 200, await readNote(q.get('path'))), true;
        if (name === 'file') return sendImage(req, res, q.get('path'));
        if (name === 'tasks') return json(res, 200, itemsReply(tasks({ sinceDays: q.has('sinceDays') ? q.get('sinceDays') : 7, all: q.get('all') === '1' }), q, 'tasks')), true;
        if (name === 'cards') return json(res, 200, itemsReply(cards(), q, 'cards')), true;
      } else if (postM) {
        if (name === 'vault') return json(res, 200, await setVault(await body())), true;
        if (name === 'save') return json(res, 200, await save(await body())), true;
        if (name === 'delete') return json(res, 200, await remove(await body())), true;
        if (name === 'daily') return json(res, 200, await dailyAppend(await body())), true;
        if (name === 'open') return json(res, 200, await open(await body())), true;
        if (name === 'rescan') { if (!V) throw new Refuse(400, 'no-vault'); scan(); return json(res, 200, { ok: true }), true; }
      }
      if (['status', 'home', 'list', 'search', 'note', 'file', 'tasks', 'cards', 'vault', 'save', 'delete', 'daily', 'open', 'rescan'].includes(name)) return json(res, 405, { ok: false, error: 'method' }), true;
      return false;
    } catch (e) {
      if (e instanceof Refuse) return json(res, e.code, { ok: false, error: e.error, ...(e.extra || {}) }), true;
      log('notes: error', name, e.code || e.name || '');             // never the message: it can hold a path
      return json(res, 500, { ok: false, error: 'failed' }), true;
    }
  }

  let ready;
  try { start(); ready = Promise.resolve(); } catch (e) { state = 'error'; error = 'start-failed'; ready = Promise.resolve(); }

  return {
    handle, ready, tasks, cards,
    async stop() {
      const whole = state === 'ready';                  // a half-built index is not worth keeping
      stopped = true; gen++; stopWatch(); clearInterval(rescanTimer); rescanTimer = null;
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      if (scanning) await scanning.catch(() => {});
      await writeChain;
      if (whole) saving = saving.then(writeIndex);
      await saving;
    },
    // for tests and the wiring: wait until no scan is running; rescan and wait; force the index to disk
    idle: async () => { while (scanning || (state === 'scanning' && V && !stopped)) { if (scanning) await scanning; else await sleep(20); } },
    rescan: () => scan(),
    flush,
    stats: () => ({ ...lastScan, state, files: files.size }),
  };
}
