// Test for uploading Anima's avatar from Animus (avatar-upload.mjs):  node showcase/tools/test-avatar.mjs
// Starts showcase.mjs on temp folders with a fake desktop avatar (nothing real is read, nothing speaks) and checks: a .vrm
// upload is checked, copied into <home>\avatar, set in anima.json and showcase.json, and the desktop avatar is told to
// reload; Animus's portrait serves the new file; Go back puts the earlier one back exactly; bad files, wrong names, empty
// and cross-site uploads are refused with a plain reason and change nothing; picking an earlier upload and the default work.
// Exit code 0 = all passed. Leaves nothing behind.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-avatar-test-'));
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// a minimal VRM: glTF binary header + JSON chunk with the VRM extension
function vrm(name, v1 = true) {
  const j = { asset: { version: '2.0' }, extensions: v1 ? { VRMC_vrm: { specVersion: '1.0', meta: { name } } } : { VRM: { meta: { title: name } } } };
  let js = Buffer.from(JSON.stringify(j)); const pad = (4 - js.length % 4) % 4; js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const h = Buffer.alloc(20); h.write('glTF', 0, 'ascii'); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + js.length, 8); h.writeUInt32LE(js.length, 12); h.writeUInt32LE(0x4E4F534A, 16);
  return Buffer.concat([h, js]);
}

const home = path.join(TMP, 'home'), data = path.join(home, 'showcase-data');
fs.mkdirSync(path.join(home, 'avatar'), { recursive: true }); fs.mkdirSync(data, { recursive: true });
const DEF = path.join(home, 'avatar', 'Kotone.vrm'); fs.writeFileSync(DEF, vrm('Default'));
fs.writeFileSync(path.join(home, 'anima.json'), JSON.stringify({ mode: 'live', port: 1, voiceOnly: true }, null, 2));
fs.writeFileSync(path.join(home, 'settings.json'), '{}');

// fake desktop avatar: counts /reload-model
let reloads = 0;
const fake = http.createServer((req, res) => { if (req.url === '/reload-model') reloads++; res.end('ok'); });
await new Promise(r => fake.listen(0, '127.0.0.1', r));

const port = 19800 + Math.floor(Math.random() * 150), base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [path.join(APP, 'showcase.mjs')], {
  env: { ...process.env, HOME: home, USERPROFILE: home, SHOWCASE_PORT: String(port), SHOWCASE_DATA: data, SHOWCASE_NO_LAUNCH: '1',
    SHOWCASE_SKIP_PARTS: 'quiet,agents,agents-stream,mind,calendar', SHOWCASE_GAME_URL: 'http://127.0.0.1:9/game', ANIMA_HUB_URL: 'http://127.0.0.1:9',
    CLAUDE_CONFIG_DIR: path.join(TMP, 'no-claude'), ANIMA_HOME: home, ANIMA_AVATAR_RELOAD_URL: `http://127.0.0.1:${fake.address().port}/reload-model` },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const done = code => { try { child.kill(); } catch {} fake.close(); setTimeout(() => { fs.rmSync(TMP, { recursive: true, force: true }); process.exit(code); }, 300); };
try {
  for (let i = 0; ; i++) { try { if ((await fetch(base + '/api/ping')).ok) break; } catch {} if (i > 120) throw new Error('server did not start'); await sleep(80); }
  const up = (name, body, headers = {}) => fetch(base + '/api/avatar/upload?name=' + encodeURIComponent(name), { method: 'POST', headers: { 'content-type': 'application/octet-stream', ...headers }, body }).then(async r => ({ status: r.status, j: await r.json() }));
  const use = b => fetch(base + '/api/avatar/use', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async r => ({ status: r.status, j: await r.json() }));
  const info = () => fetch(base + '/api/avatar').then(r => r.json());
  const cfg = () => JSON.parse(fs.readFileSync(path.join(home, 'anima.json'), 'utf8'));
  const sc = () => { try { return JSON.parse(fs.readFileSync(path.join(data, 'showcase.json'), 'utf8')); } catch { return {}; } };
  const modelBytes = async () => { await sleep(50); return Buffer.from(await (await fetch(base + '/api/anima/model')).arrayBuffer()); };

  let i = await info();
  ok(i.ok && i.current.name === 'Kotone' && !i.previous, 'starts on the default avatar, nothing to go back to', JSON.stringify(i));

  // refused uploads change nothing
  let r = await up('notes.txt', 'hello');
  ok(r.status === 400 && /\.vrm/.test(r.j.error), 'a non-.vrm name is refused in plain words', JSON.stringify(r));
  r = await up('broken.vrm', Buffer.from('not a model at all, just text'));
  ok(r.status === 400 && /not a VRM file/.test(r.j.error), 'a broken .vrm is refused with the reason', JSON.stringify(r));
  r = await up('empty.vrm', Buffer.alloc(0));
  ok(r.status === 400, 'an empty file is refused', JSON.stringify(r));
  r = await up('evil.vrm', vrm('Evil'), { origin: 'http://evil.example' });
  ok(r.status === 403, 'a cross-site upload is refused', JSON.stringify(r));
  ok(!cfg().model && reloads === 0 && fs.readdirSync(path.join(home, 'avatar')).length === 1, 'refusals left anima.json, the avatar folder and the desktop avatar alone');

  // a good upload
  const mine = vrm('Mine');
  r = await up('My Girl.vrm', mine);
  ok(r.status === 200 && r.j.ok && r.j.app === 'reloaded' && r.j.version === '1.0', 'a .vrm upload is accepted and the desktop avatar reloads', JSON.stringify(r));
  const saved = path.join(home, 'avatar', 'My Girl.vrm');
  ok(fs.existsSync(saved) && cfg().model === saved && cfg().port === 1 && cfg().voiceOnly === true, 'copied into avatar\\ and set in anima.json, other keys kept', JSON.stringify(cfg()));
  ok(sc().anima && sc().anima.model === saved && sc().anima.previous && /Kotone\.vrm$/.test(sc().anima.previous.animus), 'Animus remembers the one before', JSON.stringify(sc().anima));
  ok((await modelBytes()).equals(mine), "Animus's portrait now serves the uploaded file");
  ok(reloads === 1, 'one reload sent to the desktop avatar', String(reloads));
  i = await info();
  ok(i.current.name === 'My Girl' && i.previous && i.previous.name === 'Kotone' && i.avatars.length === 2, 'Settings shows the new one and offers Go back to Kotone', JSON.stringify(i));

  // VRM 0.x, same name again: kept beside the first, not over it
  r = await up('My Girl.vrm', vrm('Old', false));
  ok(r.status === 200 && r.j.version === '0.x' && r.j.file !== 'My Girl.vrm' && fs.readFileSync(saved).equals(mine), 'a second file with the same name never overwrites the first', JSON.stringify(r));

  // go back, twice = forth
  r = await use({ previous: true });
  ok(r.status === 200 && sc().anima.model === saved && cfg().model === saved, 'Go back puts the earlier upload back', JSON.stringify(r));
  r = await use({ default: true });
  ok(r.status === 200 && !('model' in cfg()) && sc().anima.model === DEF && (await modelBytes()).equals(fs.readFileSync(DEF)), 'Use the default: anima.json has no model, Animus shows Kotone.vrm', JSON.stringify(cfg()));
  r = await use({ previous: true });
  ok(r.status === 200 && cfg().model === saved, 'Go back after the default returns to My Girl');
  r = await use({ file: 'Kotone.vrm' });
  ok(r.status === 200 && cfg().model === DEF, 'pick an earlier avatar by file name');
  r = await use({ file: '../anima.json' });
  ok(r.status === 400 && cfg().model === DEF, 'a path outside avatar\\ is refused', JSON.stringify(r));
  r = await use({ file: 'gone.vrm' });
  ok(r.status === 400 && /no longer there/.test(r.j.error), 'a missing file is refused in plain words');
  ok(child.exitCode === null, 'server still up');
} catch (e) { fail++; console.log('  FAIL ' + e.stack); }
console.log(`\n${pass} passed, ${fail} failed`);
done(fail ? 1 : 0);
