// Change Anima's avatar from inside Animus: upload a .vrm (button or drag and drop), go back to the one before, or pick
// one uploaded earlier. One file decides for both of her homes:
//   - the desktop avatar app reads "model" in <home>\anima.json (avatar-app/importer.js copies the file into <home>\avatar)
//   - Animus's own portrait reads showcase.json "anima.model" (changes.mjs)
// Nothing here runs unless the owner presses Upload / Use / Go back. The avatar shown before an upload is kept in
// showcase.json "anima.previous", so one press puts it back exactly as it was.
//   GET  /api/avatar                          -> { ok, current:{name}, previous:{name}|null, avatars:[{file,name,current}], app }
//   POST /api/avatar/upload?name=<file.vrm>   body = the file -> { ok, name, version, app } | 400 { ok:false, error }
//   POST /api/avatar/use {file} | {previous:true} | {default:true}  -> { ok, name, app } | 400
// app = what the desktop avatar did: 'reloaded' (she changed right away), 'restart' (an older build: she changes next start),
// 'off' (not running: she uses it next time she starts).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

export const MAX_BYTES = 400 * 1024 * 1024;
const require = createRequire(import.meta.url);

// The importer the desktop avatar app ships (avatar-app/importer.js; anima-app on older installs). One importer, not two:
// only when no avatar app sits next to Animus does the small check below stand in for it.
function loadImporter(dirs) {
  for (const d of dirs) for (const app of ['avatar-app', 'anima-app']) {
    const f = path.join(d, app, 'importer.js');
    if (fs.existsSync(f)) { try { const m = require(f); if (m && m.importAvatar && m.checkVrm) return m; } catch {} }
  }
  return null;
}

// Plain words for what went wrong; the importer's reasons are already plain.
function checkVrmLite(buf) {
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') return { ok: false, reason: 'not a VRM file (no glTF header)' };
  const jsonLen = buf.readUInt32LE(12), type = buf.readUInt32LE(16);
  if (type !== 0x4E4F534A || 20 + jsonLen > buf.length) return { ok: false, reason: 'not a VRM file (bad glTF layout)' };
  let j; try { j = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen)); } catch { return { ok: false, reason: 'not a VRM file (unreadable glTF JSON)' }; }
  const ext = j.extensions || {}, v1 = ext.VRMC_vrm, v0 = ext.VRM;
  if (!v1 && !v0) return { ok: false, reason: 'this glTF has no VRM data; export it as .vrm (VRoid Studio, or the UniVRM / VRM add-on for Blender)' };
  const meta = (v1 ? v1.meta : v0.meta) || {};
  return { ok: true, version: v1 ? '1.0' : '0.x', name: meta.name || meta.title || '' };
}
const safeName = f => (path.basename(String(f || '')).replace(/\.[^.]+$/, '').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'avatar') + '.vrm';
const label = f => f ? path.basename(f).replace(/\.(vrm|glb)$/i, '') : '';
const same = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

export function createAvatarUpload({ home, here, getAnima, setAnima, changes, log = () => {}, avatarUrl = '' }) {
  const H = () => home();
  const avatarDir = () => path.join(H(), 'avatar');
  const cfgFile = () => path.join(H(), 'anima.json');
  const importer = () => loadImporter([H(), path.join(here, '..')]);
  const readCfg = () => { try { const o = JSON.parse(fs.readFileSync(cfgFile(), 'utf8').replace(/^\uFEFF/, '')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
  function setAppModel(file) {                                              // keeps every other key in anima.json
    const imp = importer(); if (imp && imp.setModel) return imp.setModel(H(), file || null);
    const c = readCfg(); if (file) c.model = file; else delete c.model;
    fs.mkdirSync(H(), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(c, null, 2));
  }
  // the bundled avatar, as both homes find it when nothing is chosen
  const defaultFile = () => [path.join(avatarDir(), 'Kotone.vrm'), path.join(here, '..', 'avatar', 'Kotone.vrm')].find(f => fs.existsSync(f)) || '';

  // tell the desktop avatar to load the file anima.json now names
  async function reloadApp() {
    let port = 8778; const c = readCfg(); if (Number.isInteger(c.port) && c.port > 0) port = c.port;
    const url = avatarUrl || `http://127.0.0.1:${port}/reload-model`;
    try {
      const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(4000) });
      return r.ok ? 'reloaded' : 'restart';
    } catch { return 'off'; }
  }

  // one change at a time
  let queue = Promise.resolve();
  const serial = fn => { const job = queue.then(fn); queue = job.catch(() => {}); return job; };

  // what she wears now, in both homes, so it can be put back
  async function snapshot() { return { animus: await changes.model().catch(() => ''), app: typeof readCfg().model === 'string' ? readCfg().model : '' }; }
  async function apply(to, keepPrevious = true) {                         // to = { animus, app }
    const before = await snapshot();
    setAppModel(to.app);
    const patch = { model: to.animus || '' };
    if (keepPrevious && !same(before.animus, to.animus)) patch.previous = before;
    await setAnima(patch);
    changes.resetModel();
    const app = await reloadApp();
    log('avatar now', label(to.animus || to.app) || 'default', 'desktop', app);
    return app;
  }

  async function list() {
    const a = getAnima() || {}, cur = await changes.model().catch(() => '');
    let names = []; try { names = await fsp.readdir(avatarDir()); } catch {}
    const avatars = [];
    for (const n of names.filter(n => /\.vrm$/i.test(n)).sort((x, y) => x.localeCompare(y))) {
      const f = path.join(avatarDir(), n); try { if (!(await fsp.stat(f)).isFile()) continue; } catch { continue; }
      avatars.push({ file: n, name: label(n), current: same(f, cur) });
    }
    const prev = a.previous && typeof a.previous === 'object' && (a.previous.animus || a.previous.app) ? a.previous : null;
    return { ok: true, current: { name: label(cur) }, previous: prev && !same(prev.animus, cur) ? { name: label(prev.animus || prev.app) || 'the default avatar' } : null, avatars, max: MAX_BYTES };
  }

  // the uploaded bytes go to a fresh temp folder under their own (cleaned) name, then through the importer
  async function upload(req, name) {
    if (!/\.vrm$/i.test(String(name || ''))) { req.resume(); return { code: 400, body: { ok: false, error: 'Only .vrm avatar files can be used. Export your model as .vrm (VRoid Studio does this).' } }; }
    if (Number(req.headers['content-length']) > MAX_BYTES) { req.resume(); return { code: 413, body: { ok: false, error: 'That file is larger than 400 MB.' } }; }
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'animus-avatar-'));
    const tmp = path.join(dir, safeName(name));
    try {
      let n = 0;
      const cap = new Transform({ transform(chunk, _e, cb) { n += chunk.length; if (n > MAX_BYTES) cb(Object.assign(new Error('big'), { big: true })); else cb(null, chunk); } });
      try { await pipeline(req, cap, fs.createWriteStream(tmp)); }
      catch (e) { if (e.big) { req.resume(); return { code: 413, body: { ok: false, error: 'That file is larger than 400 MB.' } }; } throw e; }
      if (!n) return { code: 400, body: { ok: false, error: 'That file is empty.' } };
      return await serial(async () => {
        const before = await snapshot(), imp = importer();
        let r;
        if (imp) r = imp.importAvatar(tmp, H());                             // checks it, copies it into <home>\avatar, sets anima.json
        else {
          const chk = checkVrmLite(await fsp.readFile(tmp)); if (!chk.ok) r = chk;
          else {
            await fsp.mkdir(avatarDir(), { recursive: true });
            let dest = path.join(avatarDir(), path.basename(tmp)); if (fs.existsSync(dest)) dest = dest.replace(/\.vrm$/, '-' + Date.now().toString(36) + '.vrm');
            await fsp.copyFile(tmp, dest); r = { ok: true, saved: dest, name: chk.name, version: chk.version };
          }
        }
        if (!r.ok) { log('avatar upload refused', name, r.reason); return { code: 400, body: { ok: false, error: 'That file could not be used: ' + r.reason + '.' } }; }
        setAppModel(before.app);                                             // apply() records what she wore, then sets both homes
        const app = await apply({ animus: r.saved, app: r.saved });
        log('avatar uploaded', path.basename(r.saved), r.version || '');
        return { code: 200, body: { ok: true, name: label(r.saved), model: r.name || '', file: path.basename(r.saved), version: r.version || '', app } };
      });
    } finally { fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }

  function use(b) {
    return serial(async () => {
      const a = getAnima() || {};
      if (b.previous) {
        const p = a.previous && typeof a.previous === 'object' ? a.previous : null;
        if (!p || !(p.animus || p.app)) return { code: 400, body: { ok: false, error: 'There is no earlier avatar to go back to.' } };
        const app = await apply({ animus: String(p.animus || ''), app: String(p.app || '') });
        return { code: 200, body: { ok: true, name: label(p.animus || p.app) || 'the default avatar', app } };
      }
      if (b.default) {
        const d = defaultFile();
        const app = await apply({ animus: d, app: '' });
        return { code: 200, body: { ok: true, name: label(d) || 'the default avatar', app } };
      }
      const file = path.basename(String(b.file || ''));
      const f = path.join(avatarDir(), file);
      if (!/\.vrm$/i.test(file) || !fs.existsSync(f)) return { code: 400, body: { ok: false, error: 'That avatar is no longer there.' } };
      const app = await apply({ animus: f, app: f });
      return { code: 200, body: { ok: true, name: label(f), app } };
    });
  }

  async function handle(req, res, u, readBody, json) {
    const p = u.pathname;
    if (p === '/api/avatar' && req.method === 'GET') { json(res, 200, await list()); return true; }
    if (p === '/api/avatar/upload' && req.method === 'POST') { const r = await upload(req, u.searchParams.get('name')); json(res, r.code, r.body); return true; }
    if (p === '/api/avatar/use' && req.method === 'POST') { const r = await use((await readBody(req)) || {}); json(res, r.code, r.body); return true; }
    return false;
  }
  return { handle, list, upload, use };
}
