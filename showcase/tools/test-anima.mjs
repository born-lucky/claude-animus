// Test for the Anima side of the server:  node showcase/tools/test-anima.mjs
// Where her avatar file is found (settings, ANIMA_MODEL, <showcase>/../avatar, ~/kotone/**/avatar), the /api/anima/status?model=1 shape,
// and what /api/anima/summon answers when the avatar is fine, slow, broken or gone.
// Runs a copy of showcase.mjs from a temp folder (so <showcase>/../avatar can be faked) with HOME pointed at a temp home.
// Exit code 0 = all passed. Leaves nothing behind (temp folder removed, servers stopped).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(HERE, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-anima-'));
const APP = path.join(TMP, 'kotone', 'showcase'), DATA = path.join(TMP, 'data'), HOME = path.join(TMP, 'home');
for (const d of [APP, DATA, HOME]) fs.mkdirSync(d, { recursive: true });
for (const f of ['showcase.mjs', 'changes.mjs', 'usage.mjs', 'timeline.mjs', 'history.mjs', 'needs.mjs', 'anima-settings.mjs', 'avatar-upload.mjs', 'showcase.defaults.json']) fs.copyFileSync(path.join(SRC, f), path.join(APP, f));
if (fs.existsSync(path.join(SRC, 'notes.mjs'))) fs.copyFileSync(path.join(SRC, 'notes.mjs'), path.join(APP, 'notes.mjs'));   // optional: the server runs without it

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + JSON.stringify(extra) : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, { got: a, want: b });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const freePort = async () => { const s = http.createServer(); const p = await listen(s); await new Promise(r => s.close(r)); return p; };

// a stand-in avatar file: a GLB header and some padding; mtime decides "newest"
let clock = Date.now() / 1000 - 1000;
function vrm(file, size = 2048) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const b = Buffer.alloc(size); b.write('glTF', 0, 'latin1'); b.writeUInt32LE(2, 4); b.writeUInt32LE(size, 8); fs.writeFileSync(file, b);
  clock += 10; fs.utimesSync(file, clock, clock); return file;
}

// stub avatar: /summon answers by mode
let avMode = 'ok', summons = [];
const avatar = http.createServer((req, res) => {
  if (req.url.startsWith('/game')) { res.writeHead(200); return res.end('0'); }
  if (req.url.startsWith('/summon')) {
    summons.push(req.url);
    if (avMode === 'slow') return setTimeout(() => { try { res.writeHead(200); res.end('late'); } catch {} }, 3000);
    if (avMode === 'broken') { res.writeHead(500); return res.end('no'); }
    res.writeHead(200); return res.end('ok');
  }
  res.writeHead(404); res.end();
});

let child = null, BASE = '';
async function start(env = {}, conf = {}) {
  await stop();
  fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify({ popUp: false, sound: false, changes: { roots: [path.join(TMP, 'none')] }, ...conf }));
  const port = await freePort(); BASE = 'http://127.0.0.1:' + port;
  const e = { ...process.env, HOME, USERPROFILE: HOME, SHOWCASE_PORT: String(port), SHOWCASE_DATA: DATA, SHOWCASE_GAME_URL: 'http://127.0.0.1:9/game',
    ANIMA_HUB_URL: 'http://127.0.0.1:9', ANIMA_STUDIO_URL: 'http://127.0.0.1:9', ANIMA_SUMMON_URL: `http://127.0.0.1:${avPort}/summon`, ANIMA_SUMMON_TIMEOUT_MS: '400', SHOWCASE_SKIP_PARTS: 'agents', ...env };   // never the real claude CLI
  delete e.ANIMA_MODEL; if (env.ANIMA_MODEL) e.ANIMA_MODEL = env.ANIMA_MODEL;
  child = spawn(process.execPath, [path.join(APP, 'showcase.mjs')], { env: e, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/api/ping')).ok) return; } catch {} await sleep(80); }
  throw new Error('server did not start');
}
const stop = () => new Promise(r => { if (!child) return r(); const c = child; child = null; if (c.exitCode !== null || c.signalCode !== null) return r(); c.once('exit', () => r()); c.kill(); });
const get = async p => { const r = await fetch(BASE + p); return { status: r.status, j: await r.json().catch(() => null) }; };
const model = async () => (await get('/api/anima/status?model=1')).j.avatar.model;

let avPort = 0;
async function main() {
  avPort = await listen(avatar);

  console.log('model discovery');
  await start();
  let r = await get('/api/anima/profile'); ok(r.j && r.j.model === false, 'nothing anywhere: profile.model false');
  eq(await model(), { found: false, name: '', bytes: 0 }, 'nothing anywhere: status avatar.model {found:false}');
  r = await get('/api/anima/model'); ok(r.status === 404 && r.j.error === 'no-model', 'nothing anywhere: /api/anima/model 404 no-model');
  r = await get('/api/anima/status'); ok(r.j && r.j.avatar && !('model' in r.j.avatar) && 'up' in r.j.avatar, 'plain /api/anima/status keeps its old shape (no avatar.model)');

  vrm(path.join(HOME, 'kotone', 'avatar', 'Old.vrm'), 1000);
  vrm(path.join(HOME, 'kotone', 'release', 'avatar', 'Release.vrm'), 1100);
  const deep = vrm(path.join(HOME, 'kotone', 'a', 'b', 'avatar', 'Deep.vrm'), 1200);
  vrm(path.join(HOME, 'kotone', 'a', 'b', 'c', 'avatar', 'TooDeep.vrm'), 1300);      // newest, but three levels down: never looked at
  vrm(path.join(HOME, 'kotone', 'node_modules', 'avatar', 'Pkg.vrm'), 1400);          // skipped folder
  await start();
  eq(await model(), { found: true, name: 'Deep.vrm', bytes: 1200 }, '~/kotone/**/avatar (depth 2): newest wins, depth 3 and node_modules ignored');
  let m = await fetch(BASE + '/api/anima/model'); const body = Buffer.from(await m.arrayBuffer());
  ok(m.status === 200 && body.length === 1200 && body.equals(fs.readFileSync(deep)), 'model served from ~/kotone/a/b/avatar');

  vrm(path.join(TMP, 'kotone', 'avatar', 'Other.vrm'), 900);
  vrm(path.join(TMP, 'kotone', 'avatar', 'Kotone.vrm'), 1500);
  vrm(path.join(TMP, 'kotone', 'avatar', 'Newest.vrm'), 950);
  await start();
  eq(await model(), { found: true, name: 'Kotone.vrm', bytes: 1500 }, '<showcase>/../avatar beats ~/kotone, and Kotone.vrm beats a newer file there');
  fs.rmSync(path.join(TMP, 'kotone', 'avatar', 'Kotone.vrm'));
  await start();
  eq((await model()).name, 'Newest.vrm', '<showcase>/../avatar without Kotone.vrm: the newest .vrm there');

  const envFile = vrm(path.join(TMP, 'elsewhere', 'Env.vrm'), 1600);
  await start({ ANIMA_MODEL: envFile });
  eq(await model(), { found: true, name: 'Env.vrm', bytes: 1600 }, 'env ANIMA_MODEL beats <showcase>/../avatar');
  await start({ ANIMA_MODEL: path.join(TMP, 'elsewhere', 'missing.vrm') });
  eq((await model()).name, 'Newest.vrm', 'env ANIMA_MODEL pointing at nothing: falls through');

  vrm(path.join(DATA, 'models', 'Her.vrm'), 1700);
  await start({ ANIMA_MODEL: envFile }, { anima: { model: 'models/Her.vrm' } });
  eq(await model(), { found: true, name: 'Her.vrm', bytes: 1700 }, 'anima.model relative to the data folder beats ANIMA_MODEL');
  r = await get('/api/anima/profile'); eq(r.j, { name: 'Anima', model: true }, 'profile keeps its shape {name, model}');
  const abs = vrm(path.join(TMP, 'abs', 'Abs.glb'), 1800);
  await start({ ANIMA_MODEL: envFile }, { anima: { model: abs } });
  eq((await model()).name, 'Abs.glb', 'anima.model absolute (.glb accepted)');
  fs.writeFileSync(path.join(DATA, 'notes.txt'), 'not a model');
  await start({ ANIMA_MODEL: envFile }, { anima: { model: 'notes.txt' } });
  eq((await model()).name, 'Env.vrm', 'anima.model that is not a .vrm/.glb is never used');
  await start({}, { anima: { model: 'models/Her.vrm' } });
  fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify({ popUp: false, sound: false, anima: { model: abs } }));
  await sleep(3300);
  eq((await model()).name, 'Abs.glb', 'a changed anima.model is picked up without a restart');

  console.log('summon');
  avMode = 'ok'; summons = [];
  r = await get('/api/anima/summon');
  ok(r.status === 200 && r.j.ok === true && r.j.status === 200 && Number.isFinite(r.j.ms) && !('error' in r.j), 'avatar up: 200 {ok:true, status:200, ms}', r.j);
  r = await get('/api/anima/summon?talk=1'); ok(r.j.ok && summons.at(-1) === '/summon?talk=1', 'talk=1 passed on', summons);
  r = await fetch(BASE + '/api/anima/summon', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then(async x => ({ status: x.status, j: await x.json() }));
  ok(r.j.ok === true && summons.at(-1) === '/summon', 'POST works too, no talk flag');
  avMode = 'broken';
  r = await get('/api/anima/summon');
  eq([r.status, r.j.ok, r.j.error, r.j.status, typeof r.j.ms], [502, false, 'http', 500, 'number'], 'avatar answers 500: 502 {ok:false, error:"http", status:500, ms}');
  avMode = 'slow';
  const t0 = Date.now(); r = await get('/api/anima/summon'); const took = Date.now() - t0;
  eq([r.status, r.j.ok, r.j.error], [502, false, 'timeout'], 'avatar hangs: 502 {ok:false, error:"timeout"}');
  ok(r.j.ms >= 350 && took < 2500, 'timeout is honoured (ANIMA_SUMMON_TIMEOUT_MS=400)', { ms: r.j.ms, took });
  await new Promise(res => avatar.close(res)); avatar.closeAllConnections?.();
  r = await get('/api/anima/summon');
  eq([r.status, r.j.ok, r.j.error, typeof r.j.ms], [502, false, 'avatar-down', 'number'], 'avatar gone: 502 {ok:false, error:"avatar-down", ms}');
  ok(!('status' in r.j), 'avatar gone: no HTTP status in the answer');
}

main().catch(e => { fail++; console.log('FAIL (crashed)', e.stack || e); }).finally(async () => {
  await stop();
  try { avatar.closeAllConnections?.(); avatar.close(); } catch {}
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
});
