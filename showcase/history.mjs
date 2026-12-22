// history.mjs - the History section: every change to Animus, sorted by area (UI, Sounds, Window ...), and a way to see
// any older version again.
//
// Where versions come from:
//   1. git: the repo that holds this folder (or showcase.json "history": {"repo": "<git folder>", "sub": "showcase"}).
//      Each commit that touched the app is a version. A commit belongs to every area whose files it touched. Commits that
//      are only on the remote count too; "fetch": true asks the remote for new ones, at most every 10 minutes.
//   2. live snapshots: the backup-* and ui-backups/* folders next to this file (what was live before each update),
//      when they hold ui/index.html.
//
// API (same-origin only, routed from showcase.mjs):
//   GET  /api/history[?area=ui]          {areas:[{id,name,desc,n}], list:[version], now:{id,title,at}|null}
//   POST /api/history/use   {id}         make that version's UI the live UI. The current UI is copied to ui-backups/<stamp> first.
//   POST /api/history/undo               put back the UI from before the last "use"
//   GET  /preview/<id>/                  that version's page, served read-only, for the preview frame. <id> = commit | snap:<name>
//   GET  /preview/<id>/ui/<path>         its files (icons, sounds, parts)
// A preview never talks to the window host and never changes anything (guardCode below). While an older version is in use,
// its page carries a "Put mine back" strip (oldPage).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const AREAS = [
  { id: 'all', name: 'Everything', desc: 'Every change to Animus' },
  { id: 'ui', name: 'UI', desc: 'Everything you see: layout, look, motion', test: f => f.startsWith('ui/') },
  { id: 'look', name: 'Look', desc: 'Colours, glass, light and dark', test: f => f === 'ui/index.html' || /^ui\/parts\/(theme|brand|window)\./.test(f) },
  { id: 'sounds', name: 'Sounds', desc: 'Chimes and button sounds', test: f => f.startsWith('ui/sounds/') || /^ui\/parts\/sound\./.test(f) },
  { id: 'icon', name: 'Icon', desc: 'The app icon', test: f => /(^|\/)(anima|animus)[^/]*\.(ico|png)$/.test(f) && !f.startsWith('ui/sounds/') },
  { id: 'window', name: 'Window', desc: 'The app window, taskbar, full screen', test: f => f.startsWith('host/') || f === 'start.ps1' },
  { id: 'feed', name: 'Feed', desc: 'The feed and finished results', test: f => /^ui\/parts\/feed\.|^(timeline|needs)\.mjs$/.test(f) },
  { id: 'mind', name: 'Mind', desc: 'Goals, to-dos, habits, calendar', test: f => /^ui\/parts\/mind\.|^(mind|fsrs|calendar)\.mjs$/.test(f) },
  { id: 'notes', name: 'Notes', desc: 'Obsidian notes', test: f => /^ui\/parts\/(notes|md)\.|^notes\.mjs$/.test(f) },
  { id: 'studio', name: 'Studio', desc: 'Agents, Changes and Usage', test: f => /^ui\/parts\/(agents|usage)\.|^(agents?[\w-]*|changes|usage)\.mjs$/.test(f) },
  { id: 'anima', name: 'Anima', desc: 'Anima\'s room and talking', test: f => /^ui\/parts\/(anima|talk|talkbtn|animaset)\.|^ui\/vendor\/|^anima-settings\.mjs$/.test(f) },
  { id: 'board', name: 'Board', desc: 'Board and panes', test: f => /^ui\/parts\/(board|panes|drag)\./.test(f) },
  { id: 'find', name: 'Find', desc: 'Find or do anything', test: f => /^ui\/parts\/find\./.test(f) },
  { id: 'history', name: 'History', desc: 'This page, and how Animus updates itself', test: f => /^ui\/parts\/(history|fresh)\.|^history\.mjs$/.test(f) },
  { id: 'server', name: 'Behind the scenes', desc: 'The server and tools', test: f => /^[\w.-]+\.mjs$/.test(f) || f.startsWith('tools/') },
];
const AREA_IDS = AREAS.map(a => a.id);
const SHA = /^[0-9a-f]{7,40}$/, SNAP = /^snap:[\w.-]{1,80}$/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.vrm': 'application/octet-stream' };
const TEXT = new Set(['.html', '.js', '.mjs', '.css']);

const git = (repo, args, opts = {}) => new Promise((res, rej) => execFile('git', ['-C', repo, ...args],
  { maxBuffer: 64 << 20, timeout: 15000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, encoding: opts.buffer ? 'buffer' : 'utf8' }, (e, out) => e ? rej(e) : res(out)));

// "Animus: clear white glass redesign, ..." -> "Clear white glass redesign, ..."
export function cleanTitle(s) {
  let t = String(s || '').replace(/^\uFEFF/, '').trim().replace(/^(Animus( Showcase)?|Showcase|UI)\s*:\s*/i, '');
  return t ? t[0].toUpperCase() + t.slice(1) : 'A change';
}
// which areas a list of app-relative paths touches
export function areasOf(files) {
  const out = [];
  for (const a of AREAS) if (a.test && files.some(f => a.test(f))) out.push(a.id);
  return out;
}
// backup-20261217-182912 -> 2026-12-17T18:29:12 (local time)
export function snapTime(name) {
  const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(name);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString() : null;
}
// the guard put at the top of every previewed page. An older page runs for real inside the frame, so everything it could
// change is taken away first: no window host, no writes to the server, no live events, no sound, and its storage is a copy.
function guardCode(id) {
  const no = () => {};
  try { if (window.chrome && window.chrome.webview) Object.defineProperty(window.chrome, 'webview', { value: undefined, configurable: true }); } catch {}
  window.ANIMUS_PREVIEW = id;
  const real = window.fetch.bind(window);
  window.fetch = (u, o) => {
    const m = String((o && o.method) || (u && u.method) || 'GET').toUpperCase();
    return m === 'GET' || m === 'HEAD' ? real(u, o) : Promise.resolve(new Response('{"ok":false,"error":"preview"}', { status: 403, headers: { 'content-type': 'application/json' } }));
  };
  const xopen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, ...a) { if (!/^(get|head)$/i.test(m)) throw new Error('preview'); return xopen.call(this, m, ...a); };
  try { navigator.sendBeacon = () => false; } catch {}
  window.open = () => null;
  window.EventSource = class extends EventTarget { constructor() { super(); this.readyState = 1; setTimeout(() => { if (this.onopen) this.onopen({}); }, 0); } close() { this.readyState = 2; } };
  window.AudioContext = window.webkitAudioContext = undefined;
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  for (const k of ['localStorage', 'sessionStorage']) {
    const m = new Map(); try { const s = window[k]; for (let i = 0; i < s.length; i++) m.set(s.key(i), s.getItem(s.key(i))); } catch {}
    const copy = { getItem: n => m.has(String(n)) ? m.get(String(n)) : null, setItem: (n, v) => { m.set(String(n), String(v)); }, removeItem: n => { m.delete(String(n)); }, clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } };
    try { Object.defineProperty(window, k, { value: copy, configurable: true }); } catch {}
  }
  window.alert = no; window.confirm = () => false; window.prompt = () => null;
}
export const previewGuard = id => `<script>(${guardCode.toString()})(${JSON.stringify(id)});</script>`;
// the one strip an older version gets while it is in use, so the way back never depends on that version
const BACKBAR = `<div id="hxback" style="position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483000;display:flex;gap:12px;align-items:center;padding:9px 12px 9px 16px;border-radius:12px;background:#f8fafc;color:#18202b;border:1px solid rgba(24,32,43,.18);box-shadow:0 10px 30px rgba(24,32,43,.25);font:500 13px/1.3 'Segoe UI',system-ui,sans-serif">You are on an older version<button style="font:600 13px/1 'Segoe UI',system-ui,sans-serif;padding:9px 13px;border-radius:9px;border:1px solid rgba(24,32,43,.2);background:#dff1fb;color:#10405c;cursor:pointer">Put mine back</button></div>
<script>document.querySelector('#hxback button').onclick=function(){var b=this;b.textContent='One moment';fetch('/api/history/undo',{method:'POST'}).then(function(r){return r.json()}).then(function(r){if(!r.ok)throw 0;location.replace('/?v='+Date.now()+'#open=feed')}).catch(function(){b.textContent='Try again'})};</script>`;
// rewrite the page's own absolute /ui/ paths into the preview's
export function rewriteUi(text, id) {
  const base = `/preview/${encodeURIComponent(id)}/ui/`;
  return text.replace(/(["'`(])\/ui\//g, `$1${base}`);
}

export function createHistory({ here, getConf, log = () => {}, broadcast = () => {} }) {
  let cache = null, cacheAt = 0, pending = null;
  const fileCache = new Map();                     // preview files: key -> {buf, type}, small LRU
  const conf = () => (getConf && getConf()) || {};

  async function source() {
    const c = conf();
    if (c.repo) return { repo: c.repo, sub: String(c.sub || '').replace(/\\/g, '/').replace(/^\/|\/$/g, '') };
    try {
      const top = (await git(here, ['rev-parse', '--show-toplevel'])).trim();
      const sub = path.relative(top, here).replace(/\\/g, '/');
      return { repo: top, sub };
    } catch { return null; }
  }

  // the branch here plus what its remote already has, so a version pushed from somewhere else is listed too
  let fetchAt = 0;
  async function refs(src) {
    if (conf().fetch === true && Date.now() - fetchAt > 600000) { fetchAt = Date.now(); git(src.repo, ['fetch', '-q', '--no-tags']).then(() => { cacheAt = 0; }, e => log('history: fetch failed', String(e.message).split('\n')[0])); }
    try { return ['HEAD', (await git(src.repo, ['rev-parse', '--symbolic-full-name', '@{upstream}'])).trim()]; } catch { return ['HEAD']; }
  }

  async function commits(src) {
    if (!src) return [];
    const RS = '\x1e', US = '\x1f';
    const args = ['log', ...await refs(src), '--name-only', `--format=${RS}%H${US}%aI${US}%s${US}%(trailers:key=Claude-Session,valueonly,separator=%x20)`, '--', src.sub || '.'];
    let out; try { out = await git(src.repo, args); } catch (e) { log('history: git log failed', e.message); return []; }
    const pre = src.sub ? src.sub + '/' : '';
    const list = [];
    for (const rec of out.split(RS)) {
      if (!rec.trim()) continue;
      const [head, ...rest] = rec.split('\n');
      const [hash, at, subject, sess] = head.split(US);
      const files = rest.map(s => s.trim()).filter(Boolean).filter(f => f.startsWith(pre)).map(f => f.slice(pre.length));
      if (!hash || !files.length) continue;
      list.push({ id: hash.slice(0, 12), hash, kind: 'commit', at, title: cleanTitle(subject), files, areas: areasOf(files),
        session: (sess || '').trim().split(/\s+/)[0] || '', ui: files.some(f => f.startsWith('ui/')) });
    }
    return list;
  }

  async function snapshots() {
    const dirs = [];
    for (const [base, prefix] of [[here, 'backup-'], [path.join(here, 'ui-backups'), '']]) {
      let names = []; try { names = await fsp.readdir(base); } catch { continue; }
      for (const n of names) {
        if (prefix && !n.startsWith(prefix)) continue;
        const ui = path.join(base, n, 'ui', 'index.html');
        if (!fs.existsSync(ui)) continue;
        const at = snapTime(n) || (await fsp.stat(ui)).mtime.toISOString();
        dirs.push({ id: 'snap:' + (prefix ? n : 'ui-' + n), dir: path.join(base, n), kind: 'snapshot', at,
          title: prefix ? 'How it was live just before an update' : 'How it was live before a version was picked here',
          files: ['ui/index.html'], areas: ['ui', 'look'], ui: true });
      }
    }
    return dirs;
  }

  async function all(fresh) {
    if (!fresh && cache && Date.now() - cacheAt < 20000) return cache;
    if (pending) return pending;
    pending = (async () => {
      const src = await source();
      const [cs, ss] = await Promise.all([commits(src), snapshots()]);
      const list = [...cs, ...ss].sort((a, b) => String(b.at).localeCompare(String(a.at)));
      // version numbers per area, oldest = 1
      const n = {};
      for (const v of [...list].reverse()) {
        v.v = {};
        for (const a of ['all', ...v.areas]) { n[a] = (n[a] || 0) + 1; v.v[a] = n[a]; }
      }
      cache = { src, list, n }; cacheAt = Date.now(); pending = null;
      return cache;
    })().catch(e => { pending = null; throw e; });
    return pending;
  }

  const pub = v => ({ id: v.id, kind: v.kind, at: v.at, title: v.title, areas: v.areas, v: v.v, files: v.files.slice(0, 40), nfiles: v.files.length, ui: v.ui, session: v.session || '' });

  async function find(id) {
    const h = await all();
    return h.list.find(v => v.id === id || (v.hash && SHA.test(id) && v.hash.startsWith(id))) || null;
  }

  // one file of a version, as bytes
  async function versionFile(v, rel) {
    rel = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    if (rel.split('/').some(s => s === '..' || s === '')) return null;
    if (v.kind === 'snapshot') {
      const f = path.join(v.dir, ...rel.split('/'));
      if (!f.startsWith(v.dir + path.sep)) return null;
      try { return await fsp.readFile(f); } catch { return null; }
    }
    const h = await all();
    const spec = `${v.hash}:${h.src.sub ? h.src.sub + '/' : ''}${rel}`;
    try { return await git(h.src.repo, ['show', spec], { buffer: true }); } catch { return null; }
  }

  async function servePreview(req, res, p) {
    // /preview/<id>/  or  /preview/<id>/ui/<path>
    const m = /^\/preview\/([^/]+)(\/.*)?$/.exec(p);
    if (!m) return false;
    const id = decodeURIComponent(m[1]), rest = m[2] || '/';
    if (!SHA.test(id) && !SNAP.test(id)) { res.writeHead(400); res.end('bad id'); return true; }
    if (rest === '/' || rest === '') {
      if (!rest) { res.writeHead(302, { location: `/preview/${encodeURIComponent(id)}/` }); res.end(); return true; }
    }
    const v = await find(id);
    if (!v) { res.writeHead(404); res.end('no such version'); return true; }
    const rel = rest === '/' || rest === '/index.html' ? 'ui/index.html' : rest.slice(1);
    if (!rel.startsWith('ui/')) { res.writeHead(404); res.end(); return true; }
    const key = v.id + '|' + rel;
    let hit = fileCache.get(key);
    if (!hit) {
      let buf = await versionFile(v, rel);
      if (!buf) { res.writeHead(404); res.end('not in this version'); return true; }
      const ext = path.extname(rel).toLowerCase();
      if (TEXT.has(ext)) {
        let t = rewriteUi(buf.toString('utf8'), v.id);
        if (rel === 'ui/index.html') t = t.replace(/<head([^>]*)>/i, m0 => m0 + previewGuard(v.id));
        buf = Buffer.from(t, 'utf8');
      }
      hit = { buf, type: TYPES[ext] || 'application/octet-stream' };
      fileCache.set(key, hit);
      if (fileCache.size > 400) fileCache.delete(fileCache.keys().next().value);
    }
    // frame-src none: the rooms inside an older page (Anima's chat, Studio) are live pages of other servers, so they stay empty
    res.writeHead(200, { 'content-type': hit.type, 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "frame-src 'none'; object-src 'none'; form-action 'none'" });
    res.end(req.method === 'HEAD' ? undefined : hit.buf);
    return true;
  }

  // copy a version's ui/ over the live ui/ (after a copy of the live one); used only by the owner's own click
  async function useVersion(v) {
    const uiDir = path.join(here, 'ui'), was = await lastUsed();
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const backup = path.join(here, 'ui-backups', stamp);
    await fsp.mkdir(path.dirname(backup), { recursive: true });
    await fsp.cp(uiDir, path.join(backup, 'ui'), { recursive: true });
    let files = [];
    if (v.kind === 'snapshot') {
      const walk = async (d, pre) => { for (const e of await fsp.readdir(d, { withFileTypes: true })) { const r = pre + e.name; if (e.isDirectory()) await walk(path.join(d, e.name), r + '/'); else files.push(r); } };
      await walk(path.join(v.dir, 'ui'), 'ui/');
    } else {
      const h = await all();
      const pre = h.src.sub ? h.src.sub + '/' : '';
      const out = await git(h.src.repo, ['ls-tree', '-r', '--name-only', v.hash, '--', pre + 'ui']);
      files = out.split('\n').map(s => s.trim()).filter(Boolean).map(f => f.slice(pre.length));
    }
    // read all of it first, then write: a version that cannot be read changes nothing
    const got = []; for (const rel of files) { const buf = await versionFile(v, rel); if (buf) got.push([rel, buf]); }
    if (!got.some(([rel]) => rel === 'ui/index.html')) throw new Error('that version could not be read');
    let n = 0;
    for (const [rel, buf] of got) {
      const f = path.join(here, ...rel.split('/'));
      await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, buf); n++;
    }
    await fsp.writeFile(path.join(here, 'ui-backups', 'last.json'), JSON.stringify({ backup: was ? was.backup : stamp, used: v.id, title: v.title, at: new Date().toISOString() }));
    log('history: used', v.id, n, 'files; backup', stamp);
    cache = null;
    return { backup: stamp, files: n };
  }
  // the version picked here, while it is still in use. Picking a second one keeps the first backup: that one is "mine".
  async function lastUsed() { try { const l = JSON.parse(await fsp.readFile(path.join(here, 'ui-backups', 'last.json'), 'utf8')); return l && /^[\w-]{1,40}$/.test(l.backup) ? l : null; } catch { return null; } }
  async function oldPage() {
    if (!await lastUsed()) return null;
    try { const t = await fsp.readFile(path.join(here, 'ui', 'index.html'), 'utf8'), i = t.lastIndexOf('</body>'); return i < 0 ? t + BACKBAR : t.slice(0, i) + BACKBAR + t.slice(i); } catch { return null; }
  }
  async function undo() {
    const last = await lastUsed(); if (!last) return null;
    const src = path.join(here, 'ui-backups', last.backup, 'ui');
    if (!fs.existsSync(src)) return null;
    await fsp.cp(src, path.join(here, 'ui'), { recursive: true, force: true });
    await fsp.rm(path.join(here, 'ui-backups', 'last.json'), { force: true });
    log('history: undo to', last.backup); cache = null;
    return last;
  }

  async function handle(req, res, u, readBody, json) {
    const p = u.pathname;
    if (p === '/api/history' && req.method === 'GET') {
      const area = AREA_IDS.includes(u.searchParams.get('area')) ? u.searchParams.get('area') : 'all';
      const h = await all(u.searchParams.get('fresh') === '1');
      const list = h.list.filter(v => area === 'all' || v.areas.includes(area)).map(pub);
      const areas = AREAS.map(a => ({ id: a.id, name: a.name, desc: a.desc, n: h.n[a.id] || 0 })).filter(a => a.id === 'all' || a.n);
      const used = await lastUsed();
      json(res, 200, { ok: true, area, areas, list, repo: !!h.src, used });
      return true;
    }
    if (p === '/api/history/use' && req.method === 'POST') {
      const b = await readBody(req); const v = await find(String(b.id || ''));
      if (!v) { json(res, 404, { ok: false, error: 'no such version' }); return true; }
      if (!v.ui) { json(res, 400, { ok: false, error: 'that version has no UI' }); return true; }
      const r = await useVersion(v);
      broadcast({ type: 'history-used', id: v.id });
      json(res, 200, { ok: true, ...r }); return true;
    }
    if (p === '/api/history/undo' && req.method === 'POST') {
      const r = await undo();
      if (!r) { json(res, 404, { ok: false, error: 'nothing to undo' }); return true; }
      broadcast({ type: 'history-used', id: null });
      json(res, 200, { ok: true, ...r }); return true;
    }
    return false;
  }

  return { handle, servePreview, oldPage, all, find };
}
