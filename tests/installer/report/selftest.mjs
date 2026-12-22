#!/usr/bin/env node
// Self-test for make-report.mjs. Builds sample runs in a temp folder and checks the answers.
// Usage: node selftest.mjs [--keep <folder>]   (--keep leaves the samples there so they can be opened)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tool = path.join(path.dirname(fileURLToPath(import.meta.url)), 'make-report.mjs');
const k = process.argv.indexOf('--keep');
const keep = k > 0 && process.argv[k + 1] ? path.resolve(process.argv[k + 1]) : null;
if (keep) fs.mkdirSync(keep, { recursive: true });
const base = fs.mkdtempSync(path.join(keep || os.tmpdir(), 'animus-report-'));
const ALL = 'static,bare,ready,update';
let bad = 0, n = 0;
const ok = (cond, what) => { n++; if (!cond) bad++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); };

function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }
function png(w, h, dark) { // a simple fake desktop with one window on it
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const win = x > w * 0.2 && x < w * 0.8 && y > h * 0.15 && y < h * 0.8, bar = win && y < h * 0.21;
    raw.set(bar ? [60, 90, 115] : win ? [246, 251, 254] : dark ? [28, 46, 62] : [150, 195, 220], y * (w * 3 + 1) + 1 + x * 3);
  }
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const R = (id, group, title, status, detail, evidence) => ({ id, group, title, status, detail, ...(evidence ? { evidence } : {}) });
const info = (scenario) => ({ version: '1.2.0', zip: 'C:\\kit\\candidates\\claude-animus-1.2.0.zip', sha256: 'AB12'.repeat(16), mode: 'auto', scenario, started: '2026-12-22T14:05:10+01:00', finished: '2026-12-22T14:11:40+01:00', windows: 'Windows 11 Enterprise 24H2 (26100.2605)' });
function good() {
  return {
    static: [R('zip-opens', 'Download', 'The download opens without errors', 'pass', 'The file opened and holds 214 files.')],
    bare: [
      R('no-node', 'Fresh PC', 'The installer explains itself on an empty PC', 'pass', 'It said which program is missing and offered to install it.', '01-installer-first-screen.png'),
      R('install-ends', 'Install', 'The installer reaches the end', 'pass', 'It finished in 3 minutes.', 'install.log')],
    ready: [
      R('avatar-up', 'Starts', 'Anima appears on the screen', 'pass', 'Her window opened after 6 seconds.', '02-anima-appears.png'),
      R('no-airi', 'No old version', 'The old avatar app is never mentioned or started', 'pass', 'No trace of it was found.')],
    update: [R('settings-kept', 'Update', 'Your settings are still there after an update', 'pass', 'The chosen voice was kept.')],
  };
}
function write(name, data, { flat = false, undone = [], raw = {}, runs = {} } = {}) {
  const dir = path.join(base, name); fs.mkdirSync(dir, { recursive: true });
  for (const [s, rows] of Object.entries(data)) {
    const d = flat ? dir : path.join(dir, s); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'results.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n' + (raw[s] || ''));
    fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ ...info(s), ...runs[s] }));
    if (!undone.includes(s)) fs.writeFileSync(path.join(d, 'done.json'), '{"finished":"2026-12-22T14:11:40+01:00"}');
    if (s === 'bare') { fs.writeFileSync(path.join(d, '01-installer-first-screen.png'), png(1280, 800, false)); fs.writeFileSync(path.join(d, 'install.log'), 'Step 1 of 4\r\nStep 2 of 4\r\nDone <b>ok</b>\r\n'); }
    if (s === 'ready') fs.writeFileSync(path.join(d, '02-anima-appears.png'), png(1280, 800, true));
  }
  return dir;
}
function run(dir, expect = ALL) {
  const p = spawnSync(process.execPath, [tool, dir, ...(expect ? ['--expect', ...[expect].flat()] : [])], { encoding: 'utf8' });
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
  const s = read('summary.json');
  return { code: p.status, out: p.stdout, err: p.stderr, lines: p.stdout.trim().split('\n').length, html: read('report.html'), sum: s ? JSON.parse(s) : null };
}
const h1 = (r) => r.html.match(/<h1>(.*?)<\/h1>/)?.[1];
const section = (r, id) => r.html.match(new RegExp(`<section id="${id}">[\\s\\S]*?</section>`))?.[0] || '';

let r = run(write('pass', good()));
ok(r.code === 0 && r.sum.verdict === 'pass', 'pass: exit 0 and verdict pass');
ok(h1(r) === 'This build is ready to release', 'pass: ready sentence');
ok(r.sum.version === '1.2.0' && r.sum.sha256 === 'ab12'.repeat(16) && r.sum.counts.pass === 6, 'pass: version, fingerprint and counts');
ok((r.html.match(/src="data:image\/png/g) || []).length === 2 && !/(src|href)="(?!data:|#)/.test(r.html), 'pass: pictures embedded, nothing loaded from outside');
ok(r.html.includes('Done &#60;b&#62;ok'), 'pass: log text shown and escaped');
ok(!r.html.includes('\u2014') && !/border-radius:(50%|9+px)|#(d97|ff[a-e])/i.test(r.html), 'pass: no long dashes, no round or warm styling');
ok(r.lines >= 3 && r.lines <= 8, 'pass: console summary is 3 to 8 lines');

let d = good();
d.bare[1] = R('install-ends', 'Install', 'The installer reaches the end', 'fail', 'It stopped at step 3 and closed its window without saying why.', 'install.log');
d.ready[0] = R('avatar-up', 'Starts', 'Anima appears on the screen', 'fail', 'No window had opened after 60 seconds.', '02-anima-appears.png');
d.ready[1] = R('no-airi', 'No old version', 'The old avatar app is never mentioned or started', 'fail', 'The setup guide still tells people to download AIRI.', 'Step 2: download AIRI from its website');
d.update.push({ ...d.ready[1] });
d.update.push(R('fast', 'Works', 'She starts speaking quickly', 'warn', 'The first words took 4 seconds. Two seconds would feel better.'));
d.ready.push(R('mic', 'Works', 'Talking back to her works', 'skip', 'The test PC has no microphone.'));
r = run(write('fail', d));
ok(r.code === 1 && r.sum.verdict === 'fail', 'fail: exit 1 and verdict fail');
ok(h1(r) === 'Not ready: 3 things must be fixed' && r.sum.fails.length === 3 && r.sum.counts.fail === 4, 'fail: same problem in two tests counts once');
ok(r.sum.fails.find((f) => f.id === 'no-airi').scenarios.join() === 'ready,update', 'fail: says which tests saw it');
ok(['fix', 'look', 'pictures', 'checks', 'about'].map((i) => r.html.indexOf(`<section id="${i}">`)).every((v, i, a) => v > 0 && (!i || v > a[i - 1])), 'fail: sections in the right order');
ok(section(r, 'fix').includes('href="#pic2"') && section(r, 'look').includes('no microphone'), 'fail: links the picture, lists what was not checked');
ok(!/<details open/.test(r.html), 'fail: check groups start closed');
ok(r.lines <= 8, 'fail: console summary is short');

r = run(write('unfinished', good(), { undone: ['ready'] }));
ok(r.code === 2 && r.sum.verdict === 'incomplete' && section(r, 'unfinished').includes('did not finish'), 'incomplete: no done.json is never a pass');
r = run(write('unfinished-noexpect', good(), { undone: ['ready'] }), null);
ok(r.code === 2, 'incomplete: also without --expect');
d = good(); delete d.update;
r = run(write('missing', d));
ok(r.code === 2 && r.sum.incomplete[0].includes('never ran'), 'incomplete: an expected test is missing');
r = run(write('split-words', good()), ALL.split(','));
ok(r.code === 0, 'expect list split into words still works');
d = good(); d.bare[1].status = 'fail';
r = run(write('fail-unfinished', d, { undone: ['ready'] }));
ok(r.code === 1 && h1(r) === 'Not ready: 1 thing must be fixed' && section(r, 'unfinished') !== '', 'fail plus unfinished: fail, and both are shown');

r = run(write('corrupt', good(), { raw: { bare: '{"id":"half","status":"fa' } }));
ok(r.code === 2 && r.sum.counts.unreadable === 1 && r.sum.counts.pass === 6, 'corrupt line: others kept, not a pass');
r = run(write('odd-status', good(), { raw: { bare: '{"id":"x","title":"x","status":"passed-ish"}\nnull\n[]\n' } }));
ok(r.code === 2 && r.sum.counts.unreadable === 3, 'unknown result words are not a pass');
let dir = write('damaged', good()); fs.writeFileSync(path.join(dir, 'ready', 'done.json'), '{"fin'); fs.writeFileSync(path.join(dir, 'bare', 'run.json'), '{');
ok(run(dir).code === 2, 'damaged done.json and run.json: incomplete, no crash');
d = good(); d.update = []; ok(run(write('empty', d)).code === 2, 'a finished test with no checks is not a pass');
d = good(); d.update[0].status = 'skip'; ok(run(write('all-skip', d)).code === 2, 'a test that skipped everything is not a pass');
ok(run(write('mixed', good(), { runs: { ready: { sha256: 'f'.repeat(64) } } })).code === 2, 'different builds mixed: not a pass');

const evil = `</pre></p><script>alert(1)</script><img src=x onerror="alert(2)">'"&`;
d = good(); d.bare.push({ id: evil, group: evil, title: evil, status: 'fail', detail: evil, evidence: evil });
d.bare.push(R('escape', 'Works', 'Stays in the folder', 'warn', 'x', '../../secret.txt'));
dir = write('hostile', d, { runs: { bare: { version: evil, windows: evil, zip: evil, started: evil } } });
fs.writeFileSync(path.join(base, 'secret.txt'), 'TOPSECRET');
r = run(dir);
ok(r.code === 1 && !r.html.includes('<script>alert') && !/<img src=x/.test(r.html) && (r.html.match(/<script/g) || []).length === 1, 'hostile text: escaped everywhere');
ok(!r.html.includes('TOPSECRET'), 'evidence cannot reach outside its folder');

d = good(); r = run(write('flat', { bare: d.bare }, { flat: true }), 'bare');
ok(r.code === 0 && r.sum.scenarios[0].name === 'bare', 'flat folder accepted');
d = good(); d.ready[0].evidence = 'C:\\out\\ready\\02-anima-appears.png';
ok(section(run(write('fullpath', d)), 'checks').includes('href="#pic2"'), 'full Windows path in evidence finds the picture');
dir = write('encodings', good());
let f = path.join(dir, 'bare', 'results.jsonl'); fs.writeFileSync(f, '\ufeff' + fs.readFileSync(f, 'utf8'));
f = path.join(dir, 'ready', 'results.jsonl'); fs.writeFileSync(f, Buffer.from('\ufeff' + fs.readFileSync(f, 'utf8').replace(/\n/g, '\r\n'), 'utf16le'));
ok(run(dir).code === 0, 'PowerShell file encodings are read');
dir = write('cutpic', good()); f = path.join(dir, 'ready', '02-anima-appears.png'); fs.writeFileSync(f, fs.readFileSync(f).subarray(0, 300));
r = run(dir); ok(r.code === 0 && r.html.includes('is damaged and cannot be shown'), 'damaged picture is named, not shown broken');
dir = path.join(base, 'nothing'); fs.mkdirSync(dir); ok(run(dir, null).code === 2, 'empty folder: incomplete');
r = run(path.join(base, 'not-there')); ok(r.code === 3 && !r.sum, 'missing folder: exit 3 with a message');

console.log(`\n${n - bad} of ${n} checks passed.`);
if (keep) console.log(`Samples kept in ${base}`); else fs.rmSync(base, { recursive: true, force: true });
process.exitCode = bad ? 1 : 0;
