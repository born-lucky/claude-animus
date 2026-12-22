// Test for History (history.mjs), Needs you (needs.mjs), Anima's settings (anima-settings.mjs) and the page stamp:
//   node showcase/tools/test-ideas.mjs
// Runs a copy of the app inside a small git repo of its own, on a spare port with temp data. Exit code 0 = all passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeNeeds, daysOf, createNeeds } from '../needs.mjs';
import { areasOf, cleanTitle } from '../history.mjs';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-ideas-')), REPO = path.join(TMP, 'repo'), APP = path.join(REPO, 'app'), DATA = path.join(TMP, 'home', 'showcase');
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra !== '' ? '  -> ' + String(extra).slice(0, 300) : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

console.log('1. needs.mjs');
ok(daysOf('3m') < 1 && daysOf('6d') === 6 && daysOf('2w') === 14 && daysOf('2mo') === 60 && daysOf('') === 0, 'ages are read');
{
  const l = mergeNeeds([{ id: 'a1', title: 'Fix it', waitingFor: 'Allow Bash' }], [
    { id: 'c1', title: 'fix it', needs: 'same chat', ago: '1m' }, { id: 'c2', title: 'Pick a name', needs: 'Which one?', ago: '2d' },
    { id: 'c3', title: 'Old', needs: 'Hm?', ago: '9d' }, { id: 'c4', title: 'Stopped', needs: "Stopped: You've hit your model limit \u00b7 resets 9am", ago: '1h' }]);
  ok(l.length === 2 && l[0].source === 'agent' && l[0].what === 'Allow Bash' && l[1].id === 'chat:c2', 'one list: no doubles, nothing old, no usage limits', JSON.stringify(l));
  const runs = [];
  const n = createNeeds({ agentNeeds: () => { throw new Error('x'); }, hubUrl: 'http://x', get: async () => ({ needs: [{ id: 'q', title: '-Plan "x"', needs: 'ok?', ago: '1m' }] }), card: () => 'card.ps1', run: (f, t) => runs.push([f, t]) });
  ok((await n.list()).length === 1, 'one source failing keeps the other');
  ok((await n.bring('chat:q')).ok && runs[0][1] === "Plan 'x'", 'the card opens for that chat; a title is never a switch', JSON.stringify(runs));
  ok((await n.bring('nope')).error === 'gone' && runs.length === 1, 'an unknown id opens nothing');
}
console.log('2. history.mjs helpers');
ok(areasOf(['ui/parts/sound.js']).join() === 'ui,sounds' && areasOf(['needs.mjs']).includes('feed'), 'files map to areas');
ok(cleanTitle('Animus: new look') === 'New look', 'titles lose the prefix');

const git = (...a) => execFileSync('git', ['-C', REPO, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
const free = () => new Promise(r => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(REPO, { recursive: true });
fs.cpSync(SRC, APP, { recursive: true, filter: f => !/[\\/](media|inbox|goldens|vendor|sounds)([\\/]|$)/.test(path.relative(SRC, f)) });
git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'Animus: first look');
const INDEX = path.join(APP, 'ui', 'index.html'), PART = path.join(APP, 'ui', 'parts', 'brand.css');
fs.writeFileSync(INDEX, fs.readFileSync(INDEX, 'utf8').replace('</title>', ' TWO</title>')); git('add', '-A'); git('commit', '-qm', 'Animus: second look');
fs.writeFileSync(path.join(TMP, 'home', 'settings.json'), '\uFEFF' + JSON.stringify({ assistant: { name: 'X' }, listen: { gpu: true, wake: true }, mystery: { keep: [1, 2] } }));
fs.writeFileSync(path.join(DATA, 'showcase.json'), JSON.stringify({ calendar: { enabled: false } }));
const hub = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ needs: [{ id: 'h1', title: 'Cloud chat', needs: 'Blue or green?', ago: '4m' }] })); });
await new Promise(r => hub.listen(0, '127.0.0.1', r));
const PORT = await free(), B = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['showcase.mjs'], { cwd: APP, stdio: 'ignore', env: { ...process.env, SHOWCASE_PORT: String(PORT), SHOWCASE_DATA: DATA, SHOWCASE_NO_LAUNCH: '1', SHOWCASE_SKIP_PARTS: 'mind,calendar',
  ANIMA_HUB_URL: `http://127.0.0.1:${hub.address().port}`, HOME: path.join(TMP, 'home'), USERPROFILE: path.join(TMP, 'home') } });
const get = async (p, o) => { const r = await fetch(B + p, o); return { s: r.status, h: r.headers, t: await r.text() }; };
const j = async (p, body, headers = {}) => { const r = await get(p, body === undefined ? { headers } : { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { s: r.s, ...JSON.parse(r.t || '{}') }; };
try {
  for (let i = 0; i < 100; i++) { try { await get('/api/ping'); break; } catch { await sleep(100); } }
  console.log('3. page stamp');
  const a = (await j('/api/ping')).ui; await sleep(1600);
  ok(a > 0 && Number.isSafeInteger(a) && (await j('/api/ping')).ui === a, 'the stamp is a number and stays while nothing changes');
  fs.appendFileSync(PART, '\n/* x */\n'); await sleep(1600);
  ok((await j('/api/ping')).ui !== a, 'a change in ui/parts counts as a new version');
  console.log('4. needs over HTTP');
  const n = await j('/api/needs'); ok(n.ok && n.needs.length === 1 && n.needs[0].what === 'Blue or green?', 'the hub\'s chats are in the list', JSON.stringify(n));
  ok((await j('/api/needs/bring', { id: 'chat:h1' }, { origin: 'http://evil.example' })).s === 403, 'another site cannot open a card');
  console.log('5. Anima settings');
  const set = await j('/api/anima-settings'); ok(set.available && set.rows.find(r => r.key === 'listen.wake').value === true, 'the rows come with their values');
  ok((await j('/api/anima-settings', { key: 'assistant.readEveryMessage', value: true })).ok && (await j('/api/anima-settings', { key: 'stage.autoHideSecs', value: 99999 })).value === 3600, 'a change is saved, numbers are kept in range');
  const f = JSON.parse(fs.readFileSync(path.join(TMP, 'home', 'settings.json'), 'utf8'));
  ok(f.assistant.name === 'X' && f.assistant.readEveryMessage === true && f.listen.gpu === true && f.mystery.keep.length === 2 && f.stage.autoHideSecs === 3600, 'every other key in the file is kept', JSON.stringify(f));
  ok((await j('/api/anima-settings', { key: 'listen.gpu', value: false })).s === 400 && (await j('/api/anima-settings', { key: 'listen.wake', value: 'no' })).s === 400 && (await j('/api/anima-settings', { key: '__proto__.x', value: true })).s === 400, 'other keys and wrong types are refused');
  ok((await j('/api/anima-settings', { key: 'listen.wake', value: false }, { origin: 'http://evil.example' })).s === 403, 'another site cannot change them');
  console.log('6. history');
  const h = await j('/api/history?area=ui'); ok(h.ok && h.list.length === 2 && h.list[0].title === 'Second look' && h.list[0].v.ui === 2, 'both versions are listed, newest first', JSON.stringify(h).slice(0, 200));
  const first = h.list[1].id, pre = await get(`/preview/${first}/`);
  ok(pre.s === 200 && !/TWO<\/title>/.test(pre.t) && pre.t.includes(`/preview/${first}/ui/`) && pre.t.indexOf('guardCode') < pre.t.indexOf('</title>') && /frame-src 'none'/.test(pre.h.get('content-security-policy')), 'the older page is served, guarded, with its own files');
  ok((await get(`/preview/${first}/ui/parts/feed.js`)).s === 200 && (await get(`/preview/${first}/showcase.mjs`)).s === 404 && (await get('/preview/..%2f..%2fetc/')).s === 400 && (await get(`/preview/${first}/ui/..%2f..%2fshowcase.mjs`)).s === 404, 'only files of ui/ are served');
  const live = fs.readFileSync(INDEX, 'utf8'), css = fs.readFileSync(PART, 'utf8');
  ok((await j('/api/history/use', { id: first }, { origin: 'http://evil.example' })).s === 403 && fs.readFileSync(INDEX, 'utf8') === live, 'another site cannot switch versions');
  ok((await j('/api/history/use', { id: first })).ok && !fs.readFileSync(INDEX, 'utf8').includes('TWO</title>'), 'an older version goes live');
  ok((await get('/')).t.includes('Put mine back'), 'and always carries the way back');
  ok((await j('/api/history/use', { id: h.list[0].id })).ok, 'a second pick works');
  ok((await j('/api/history/undo', {})).ok && fs.readFileSync(INDEX, 'utf8') === live && fs.readFileSync(PART, 'utf8') === css, 'undo puts back exactly what was live before the first pick');
  ok(!(await get('/')).t.includes('Put mine back') && (await j('/api/history/undo', {})).s === 404, 'then there is nothing left to undo');
  const t0 = Date.now(); await j('/api/health'); ok(Date.now() - t0 < 500, 'the health line never waits');
} finally {
  srv.kill(); hub.close(); await sleep(300); fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
