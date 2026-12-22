#!/usr/bin/env node
// Turns one test run folder into report.html + summary.json.
// Usage: node make-report.mjs <runDir> [--expect static,bare,ready,update]
// Exit: 0 pass, 1 fail, 2 incomplete, 3 the report itself could not be made.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const KNOWN = ['static', 'bare', 'ready', 'update', 'over', 'last'];
const NAMES = {
  static: 'The download file',
  bare: 'Fresh PC, nothing installed',
  ready: 'PC with the needed programs already there',
  update: 'Updating from 1.2.0, new folder',
  over: 'Updating from 1.2.0, unzipped over the same folder',
  last: 'Updating from the version that is public now',
  try: 'Tried by hand',
};
const GROUPS = ['Download', 'Fresh PC', 'Install', 'Starts', 'Works', 'No old version', 'Update', 'Uninstall'];
const STATUSES = ['fail', 'warn', 'skip', 'pass'];
const WORD = { pass: 'Passed', fail: 'Must fix', warn: 'Look at this', skip: 'Not checked' };
const MARKERS = ['results.jsonl', 'run.json', 'done.json'];
const MAX_IMAGE = 12 * 1024 * 1024, MAX_IMAGES_TOTAL = 80 * 1024 * 1024;
const LOG_LINES = 200, LOG_BYTES = 256 * 1024;

// ---------- reading ----------
function decode(buf) { // PowerShell 5.1 may write UTF-16 or a byte order mark
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length > 3 && buf[1] === 0 && buf[3] === 0) return buf.toString('utf16le');
  const s = buf.toString('utf8');
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isFile = (p) => { try { return fs.lstatSync(p).isFile(); } catch { return false; } };
function readObj(p) { // {found, value}: value is null when missing or unreadable
  if (!isFile(p)) return { found: false, value: null };
  try { const v = JSON.parse(decode(fs.readFileSync(p))); return { found: true, value: isObj(v) ? v : null }; }
  catch { return { found: true, value: null }; }
}
function text(v) {
  if (v === null || v === undefined) return '';
  if (isObj(v) && 'value' in v) v = v.value; // PowerShell sometimes wraps values
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Drop colour codes, control characters and invisible text-direction tricks.
  return s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, (c) => (c === '\r' ? '\n' : '')).replace(/\n{2,}/g, '\n').trim();
}
const prose = (v) => text(v).replace(/\s*\u2014\s*/g, ', ').replace(/\s+/g, ' ');

function readResults(file) {
  const rows = []; let bad = 0;
  if (!isFile(file)) return { rows, bad, found: false };
  let raw;
  try { raw = decode(fs.readFileSync(file)); } catch { return { rows, bad: 1, found: true }; }
  for (const line of raw.split(/\r?\n/)) {
    const s = line.replace(/^\ufeff/, '').trim();
    if (!s) continue;
    let o;
    try { o = JSON.parse(s); } catch { bad++; continue; }
    const status = isObj(o) ? text(o.status).toLowerCase() : '';
    // A line whose result cannot be understood may have been a failure, so it is never dropped quietly.
    if (!STATUSES.includes(status)) { bad++; continue; }
    const given = prose(o.group);
    rows.push({
      id: text(o.id) || 'unnamed', status,
      group: GROUPS.find((g) => g.toLowerCase() === given.toLowerCase()) || given || 'Other checks',
      title: prose(o.title) || text(o.id) || 'A check with no name', detail: prose(o.detail), evidence: text(o.evidence),
    });
  }
  return { rows, bad, found: true };
}

function walk(root, skip, depth = 3) {
  const out = [];
  const go = (dir, d) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (d > 0 && !skip.has(p)) go(p, d - 1); }
      else if (e.isFile()) out.push(p); // links are ignored
    }
  };
  go(root, depth);
  return out.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function imageType(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47)
    return b.subarray(-64).includes('IEND') ? 'image/png' : null; // cut-off file
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.length > 54 && b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return null;
}
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i, LOG_EXT = /\.(log|txt)$/i;

function readTail(file, maxLines) {
  try {
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(Math.min(4, size)); fs.readSync(fd, head, 0, head.length, 0);
      let start = Math.max(0, size - LOG_BYTES); start -= start % 2;
      const buf = Buffer.alloc(size - start); fs.readSync(fd, buf, 0, buf.length, start);
      const wide = (head[0] === 0xff && head[1] === 0xfe) || (head.length > 3 && head[1] === 0 && head[3] === 0);
      const s = (wide ? buf.toString('utf16le') : buf.toString('utf8')).replace(/^\ufeff/, '');
      const lines = s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/g, '').split(/\r\n|\r|\n/);
      while (lines.length && !lines.at(-1).trim()) lines.pop();
      const cut = start > 0 || lines.length > maxLines;
      return { body: lines.slice(-maxLines).join('\n'), cut };
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}

function loadRun(runDir, expect) {
  const dirs = fs.readdirSync(runDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  const isScenario = (d) => KNOWN.includes(d.toLowerCase()) || expect.includes(d.toLowerCase())
    || MARKERS.some((m) => isFile(path.join(runDir, d, m)));
  const subs = dirs.filter(isScenario);
  const skip = new Set(subs.map((d) => path.join(runDir, d)));
  const scenarios = [];
  const add = (key, dir) => {
    const run = readObj(path.join(dir, 'run.json')), done = readObj(path.join(dir, 'done.json'));
    const res = readResults(path.join(dir, 'results.jsonl'));
    const problems = [];
    if (!done.found) problems.push('It did not finish.');
    else if (!done.value) problems.push('It did not finish: its closing note is damaged.');
    else if (text(done.value.error)) problems.push(`It stopped early: ${prose(done.value.error)}`);
    else if (!('fails' in done.value) && ['ok', 'finished', 'complete', 'completed'].some((k) => done.value[k] === false)) problems.push('It did not finish.');
    if (!res.found) problems.push('No results were saved.');
    else if (!res.rows.some((r) => r.status !== 'skip') && !res.bad) problems.push('Nothing was actually checked.');
    if (res.bad) problems.push(`${plural(res.bad, 'result', 'results')} could not be read, so ${res.bad === 1 ? 'it is' : 'they are'} unknown.`);
    if (run.found && !run.value) problems.push('Its details file is damaged.');
    scenarios.push({ key, dir, name: NAMES[key] || (key === 'run' ? 'Test run' : `Test: ${prose(key)}`), run: run.value || {}, rows: res.rows, bad: res.bad,
      finished: !!done.value && !/did not finish|stopped early/i.test(problems.join(' ')), problems, files: walk(dir, dir === runDir ? skip : new Set()) });
  };
  for (const d of subs) add(d.toLowerCase(), path.join(runDir, d));
  const rootRun = readObj(path.join(runDir, 'run.json')).value || {};
  if (isFile(path.join(runDir, 'results.jsonl')) || (!subs.length && MARKERS.some((m) => isFile(path.join(runDir, m))))) {
    let key = text(rootRun.scenario).toLowerCase() || 'run';
    if (scenarios.some((s) => s.key === key)) key = 'run';
    add(key, runDir);
  }
  for (const e of expect) if (!scenarios.some((s) => s.key === e))
    scenarios.push({ key: e, dir: null, name: NAMES[e] || `Test: ${prose(e)}`, run: {}, rows: [], bad: 0, finished: false, problems: ['It never ran.'], files: [] });
  const rank = (k) => { const i = KNOWN.indexOf(k); return i < 0 ? 99 : i; };
  scenarios.sort((a, b) => rank(a.key) - rank(b.key));
  return { scenarios, rootRun };
}

// ---------- deciding ----------
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function judge({ scenarios, rootRun }) {
  const all = scenarios.flatMap((s) => s.rows.map((r) => ({ ...r, scenario: s })));
  const merge = (status) => { // the same problem seen in several tests is one thing to fix
    const m = new Map();
    for (const r of all) if (r.status === status) {
      const k = JSON.stringify([r.id, r.title]);
      if (!m.has(k)) m.set(k, { id: r.id, title: r.title, group: r.group, seen: [] });
      m.get(k).seen.push(r);
    }
    return [...m.values()];
  };
  const fails = merge('fail'), warns = merge('warn'), skips = merge('skip');
  const runs = [...scenarios.map((s) => s.run), rootRun];
  const uniq = (k) => [...new Set(runs.map((r) => text(r[k])).filter(Boolean).map((v) => (k === 'sha256' ? v.toLowerCase() : v)))];
  const shas = uniq('sha256');
  const blockers = [];
  if (!scenarios.length) blockers.push({ name: 'The whole test', text: 'No test results were found in this folder.' });
  for (const s of scenarios) if (s.problems.length) blockers.push({ name: s.name, text: s.problems.join(' ') });
  if (shas.length > 1) blockers.push({ name: 'Different builds were mixed', text: 'The tests did not all use the same download file, so they cannot vouch for one build.' });
  const verdict = fails.length ? 'fail' : blockers.length ? 'incomplete' : 'pass';
  const counts = { pass: 0, fail: 0, warn: 0, skip: 0, unreadable: 0, total: all.length };
  for (const r of all) counts[r.status]++;
  for (const s of scenarios) counts.unreadable += s.bad;
  let headline;
  if (verdict === 'pass') headline = 'This build is ready to release';
  else if (verdict === 'fail') headline = `Not ready: ${plural(fails.length, 'thing', 'things')} must be fixed`;
  else headline = 'Not ready: the test is not complete';
  return { all, fails, warns, skips, blockers, verdict, headline, counts, shas, versions: uniq('version'), windows: uniq('windows'), zips: uniq('zip'), modes: uniq('mode') };
}

// ---------- times ----------
function parseTime(v) {
  const s = text(v); if (!s) return null;
  const ms = s.match(/^\/Date\((-?\d+)/);
  const d = new Date(ms ? Number(ms[1]) : s);
  if (isNaN(d)) return { label: s, at: null };
  const wall = s.match(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)/); // keep the clock time as written
  const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  if (wall && M[wall[2] - 1]) return { label: `${+wall[3]} ${M[wall[2] - 1]} ${wall[1]}, ${wall[4]}:${wall[5]}${/Z$/.test(s) ? ' UTC' : ''}`, at: +d };
  return { label: `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${d.toISOString().slice(11, 16)} UTC`, at: +d };
}
function lasted(a, b) {
  if (!a?.at || !b?.at || b.at < a.at) return '';
  const s = Math.round((b.at - a.at) / 1000);
  return s < 60 ? plural(s, 'second', 'seconds') : plural(Math.round(s / 60), 'minute', 'minutes');
}

// ---------- page ----------
const esc = (v) => String(v ?? '').replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
const CSS = `
:root{--ink:#1f2933;--soft:#465564;--line:#b9d3e3;--ice:#1673a3;--pass:#0b625f;--fail:#86124f;--warn:#38449c;--skip:#465564}
*{box-sizing:border-box}
html{background:#e6f1f8;-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;color:var(--ink);font:16px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;
 background:linear-gradient(160deg,#f7fbfe 0%,#e3f0f8 45%,#d6e8f3 100%)}
main{max-width:960px;margin:0 auto;padding:36px 20px 64px}
section,header.v{background:rgba(255,255,255,.78);border:1px solid var(--line);border-radius:6px;padding:22px 24px;margin:0 0 18px;
 box-shadow:inset 0 1px 0 #fff,0 6px 20px rgba(44,98,130,.08)}
header.v{border-top:4px solid var(--c);padding:26px 24px}
.product{margin:0 0 6px;color:var(--soft);font-weight:600}
h1{margin:0;font-size:clamp(26px,5vw,38px);line-height:1.18;font-weight:650;color:var(--c);letter-spacing:-.01em}
header p.sub{margin:12px 0 0;max-width:65ch}
h2{margin:0 0 4px;font-size:21px;line-height:1.3}
h3{margin:0;font-size:17px;line-height:1.4;font-weight:600}
p{margin:6px 0;overflow-wrap:anywhere}h1,h3,dd,figcaption,summary{overflow-wrap:anywhere}
.note{color:var(--soft);margin:0 0 6px;max-width:70ch}
.items{list-style:none;margin:0;padding:0}
.items>li{border-top:1px solid var(--line);padding:14px 0 12px}
.items>li:last-child{padding-bottom:0}
.head{display:flex;gap:12px;align-items:flex-start;justify-content:space-between}
.st{flex:none;font-size:14px;font-weight:650;line-height:1.4;color:var(--c);border:1px solid var(--c);border-radius:3px;padding:2px 8px;background:#fff}
.fail{--c:var(--fail)}.warn{--c:var(--warn)}.skip{--c:var(--skip)}.pass{--c:var(--pass)}.incomplete{--c:var(--warn)}
.st.fail{background:var(--fail);color:#fff}
.where{color:var(--soft);font-size:15px}
a{color:var(--ice);text-underline-offset:3px}
:focus-visible{outline:3px solid var(--ice);outline-offset:2px}
details{border-top:1px solid var(--line)}
.items details{border:0;margin-top:4px}
summary{cursor:pointer;list-style:none;display:flex;flex-wrap:wrap;gap:4px 16px;align-items:baseline;padding:12px 0;font-weight:600}
.items summary{padding:4px 0;color:var(--ice);font-size:15px}
summary::-webkit-details-marker{display:none}
summary .tally{color:var(--soft);font-weight:400;margin-right:auto}
summary .tally b{font-weight:650;color:var(--c)}
summary::after{content:"Show";color:var(--ice);font-size:15px;font-weight:600}
details[open]>summary::after{content:"Hide"}
.items summary{justify-content:flex-start}
pre{margin:4px 0 10px;padding:12px;background:#f3f9fd;border:1px solid var(--line);border-radius:4px;font:13px/1.5 Consolas,"Cascadia Mono",Menlo,monospace;
 white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto}
.pics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin-top:14px}
figure{margin:0;scroll-margin-top:16px}
figure.big{grid-column:1/-1}
figure button{display:block;width:100%;padding:0;border:1px solid var(--line);border-radius:4px;background:#f3f9fd;cursor:zoom-in;overflow:hidden}
figure.big button{cursor:zoom-out}
figure img{display:block;width:100%;height:auto;max-height:340px;object-fit:contain}
figure.big img{max-height:none}
figcaption{margin-top:6px;font-weight:600;font-size:15px;line-height:1.4}
figcaption span{display:block;font-weight:400;color:var(--soft)}
dl{display:grid;grid-template-columns:minmax(120px,max-content) minmax(0,1fr);gap:8px 24px;margin:10px 0 0}
dt{color:var(--soft)}dd{margin:0}
dd.fp{font:14px/1.6 Consolas,"Cascadia Mono",Menlo,monospace;overflow-wrap:anywhere}
@media(max-width:640px){main{padding:14px 10px 40px}section,header.v{padding:18px 16px}.pics{grid-template-columns:1fr}
 dl{grid-template-columns:1fr;gap:0}dd{margin-bottom:10px}.head{flex-direction:column-reverse;gap:6px}}
@media print{html,body{background:#fff}section,header.v{box-shadow:none;break-inside:auto}figure,.items>li{break-inside:avoid}}
`;
const JS = `document.querySelectorAll('figure button').forEach(function(b){b.addEventListener('click',function(){
var on=b.parentNode.classList.toggle('big');b.setAttribute('aria-expanded',on);b.parentNode.scrollIntoView({block:'nearest'})})})`;

function caption(file) {
  const s = path.basename(file).replace(/\.[^.]+$/, '').replace(/^\d+[\s._-]+/, '').replace(/[-_.]+/g, ' ').trim();
  return s && /[a-z]/i.test(s) ? s[0].toUpperCase() + s.slice(1) : 'Picture of the screen';
}

function collectPictures(scenarios) {
  const pics = [], lost = []; let total = 0;
  for (const s of scenarios) for (const f of s.files) if (IMAGE_EXT.test(f)) {
    try {
      const size = fs.statSync(f).size;
      if (size > MAX_IMAGE || total + size > MAX_IMAGES_TOTAL) { lost.push(`${path.basename(f)} is too large to include here.`); continue; }
      const buf = fs.readFileSync(f), type = imageType(buf);
      if (!type) { lost.push(`${path.basename(f)} is damaged and cannot be shown.`); continue; }
      total += size;
      pics.push({ n: pics.length + 1, file: f, scenario: s, caption: caption(f), src: `data:${type};base64,${buf.toString('base64')}` });
    } catch { lost.push(`${path.basename(f)} could not be opened.`); }
  }
  return { pics, lost };
}

function evidenceHtml(r, pics) {
  if (!r.evidence) return '';
  const want = r.evidence.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^C:\/out\//i, '').toLowerCase();
  // Only files already found inside this test's own folder can match, so a path cannot reach outside it.
  const rel = (f) => path.relative(r.scenario.dir, f).replace(/\\/g, '/').toLowerCase();
  const last = /\s/.test(want) ? want : want.split('/').pop(); // full paths from inside the test PC
  const file = r.scenario.files.find((f) => rel(f) === want) || r.scenario.files.find((f) => path.basename(f).toLowerCase() === last);
  if (file) {
    const pic = pics.find((p) => p.file === file);
    if (pic) return `<p><a href="#pic${pic.n}">See picture ${pic.n}</a></p>`;
    if (LOG_EXT.test(file) || /\.(json|jsonl|xml|csv|md)$/i.test(file)) {
      const t = readTail(file, 60);
      if (t?.body) return `<details><summary>What the computer recorded</summary><pre>${esc(t.body)}</pre></details>`;
    }
    return `<p class="where">Saved in the run folder as ${esc(path.basename(file))}.</p>`;
  }
  if (/^[^\s<>"|?*]+\.[a-z0-9]{2,5}$/i.test(r.evidence)) return `<p class="where">The saved file ${esc(r.evidence)} was not found.</p>`;
  return `<details><summary>What the computer recorded</summary><pre>${esc(r.evidence.slice(0, 20000))}</pre></details>`;
}

function mergedItem(m, status, pics, many) {
  const byDetail = new Map(); // same sentence in several tests is written once
  for (const r of m.seen) { const k = r.detail; byDetail.has(k) ? byDetail.get(k).push(r) : byDetail.set(k, [r]); }
  const body = [...byDetail].map(([detail, rs]) => `<p>${detail ? esc(detail) : 'No further detail was recorded.'}</p>`
    + (many ? `<p class="where">Seen in: ${esc([...new Set(rs.map((r) => r.scenario.name))].join('; '))}</p>` : '')
    + [...new Set(rs.map((r) => evidenceHtml(r, pics)))].join('')).join('');
  return `<li><div class="head"><h3>${status === 'fail' ? 'Must be true: ' : ''}${esc(m.title)}</h3><span class="st ${status}">${WORD[status]}</span></div>${body}</li>`;
}

function render(run, j) {
  const { scenarios } = run, many = scenarios.length > 1;
  const { pics, lost } = collectPictures(scenarios);
  const h = [];
  const c = j.counts;
  let sub;
  if (j.verdict === 'pass') sub = `All ${plural(scenarios.length, 'test', 'tests')} finished and nothing that must be fixed was found. ${plural(c.pass, 'check', 'checks')} passed.`;
  else if (j.verdict === 'fail') sub = `Do not release this build yet. The list below says what went wrong.${j.blockers.length ? ' Parts of the test are also incomplete, so there may be more to find.' : ''}`;
  else sub = 'Nothing is known to be broken, but not everything was checked. Do not release this build until the missing parts have been run again.';
  if (j.verdict === 'pass' && (j.warns.length || j.skips.length)) sub += ` ${plural(j.warns.length + j.skips.length, 'thing is', 'things are')} worth a look first.`;
  h.push(`<header class="v ${j.verdict}"><p class="product">Claude Animus ${esc(j.versions.join(', '))} installer test</p><h1>${esc(j.headline)}</h1><p class="sub">${esc(sub)}</p></header>`);

  if (j.fails.length) h.push(`<section id="fix"><h2>What must be fixed</h2><p class="note">Each line says what should happen, then what happened instead.</p><ul class="items">${j.fails.map((m) => mergedItem(m, 'fail', pics, many)).join('')}</ul></section>`);
  if (j.blockers.length) h.push(`<section id="unfinished"><h2>What is missing from this test</h2><ul class="items">${j.blockers.map((b) => `<li><div class="head"><h3>${esc(b.name)}</h3><span class="st warn">Incomplete</span></div><p>${esc(b.text)}</p></li>`).join('')}</ul></section>`);
  const looks = [...j.warns.map((m) => mergedItem(m, 'warn', pics, many)), ...j.skips.map((m) => mergedItem(m, 'skip', pics, many))];
  if (!j.shas.length && scenarios.length) looks.push('<li><div class="head"><h3>The file fingerprint was not recorded</h3><span class="st warn">Look at this</span></div><p>This report cannot prove which download file was tested.</p></li>');
  h.push(`<section id="look"><h2>What to look at</h2>${looks.length ? `<p class="note">These do not block the release on their own.</p><ul class="items">${looks.join('')}</ul>` : '<p>Nothing needs a second look.</p>'}</section>`);

  h.push(`<section id="pictures"><h2>What a new user sees</h2>${pics.length ? `<p class="note">Pictures taken during the test, in order. Select one to make it larger.</p><div class="pics">${pics.map((p) =>
    `<figure id="pic${p.n}"><button type="button" aria-expanded="false" aria-label="Enlarge picture ${p.n}"><img src="${p.src}" alt="${esc(p.caption)}"></button><figcaption>Picture ${p.n}: ${esc(p.caption)}${many ? `<span>${esc(p.scenario.name)}</span>` : ''}</figcaption></figure>`).join('')}</div>` : '<p>No pictures were taken in this run.</p>'}${lost.map((l) => `<p class="where">${esc(l)}</p>`).join('')}</section>`);

  const groups = [...new Set(j.all.map((r) => r.group))].sort((a, b) => (GROUPS.indexOf(a) + 1 || 99) - (GROUPS.indexOf(b) + 1 || 99));
  h.push(`<section id="checks"><h2>Every check</h2>${groups.length ? '' : '<p>No checks were recorded.</p>'}${groups.map((g) => {
    const rows = j.all.filter((r) => r.group === g);
    const tally = STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]).filter((x) => x[1])
      .map(([s, n]) => `<b class="${s}">${n} ${{ pass: 'passed', fail: 'must be fixed', warn: 'to look at', skip: 'not checked' }[s]}</b>`).join(', ');
    return `<details><summary>${esc(g)}<span class="tally">${tally}</span></summary><ul class="items">${rows.map((r) =>
      `<li><div class="head"><h3>${esc(r.title)}</h3><span class="st ${r.status}">${WORD[r.status]}</span></div>${r.detail ? `<p>${esc(r.detail)}</p>` : ''}${many ? `<p class="where">${esc(r.scenario.name)}</p>` : ''}${evidenceHtml(r, pics)}</li>`).join('')}</ul></details>`;
  }).join('')}</section>`);

  const logs = scenarios.flatMap((s) => s.files.filter((f) => LOG_EXT.test(f)).map((f) => ({ s, f, t: readTail(f, LOG_LINES) }))).filter((l) => l.t?.body);
  if (logs.length) h.push(`<section id="logs"><h2>Recorded logs</h2><p class="note">For whoever fixes the problems. You can skip these.</p>${logs.map((l) =>
    `<details><summary>${esc(path.basename(l.f))}<span class="tally">${many ? esc(l.s.name) : ''}</span></summary>${l.t.cut ? '<p class="where">Only the end of this file is shown.</p>' : ''}<pre>${esc(l.t.body)}</pre></details>`).join('')}</section>`);

  const facts = [['Version', j.versions.join(', ')], ['File tested', j.zips.map((z) => z.split(/[\\/]/).pop()).join(', ')], ['File fingerprint', j.shas.join(', '), 'fp'], ['Windows version', j.windows.join(', ')]];
  for (const s of scenarios) {
    const a = parseTime(s.run.started), b = parseTime(s.run.finished), d = lasted(a, b);
    const bits = [];
    if (a) bits.push(`Started ${a.label}.`);
    if (b) bits.push(`Finished ${b.label}${d ? `, after ${d}` : ''}.`);
    if (!s.finished) bits.push(s.dir ? 'Did not finish.' : 'Never ran.');
    facts.push([s.name, bits.join(' ') || 'Finished. Times were not recorded.']);
  }
  h.push(`<section id="about"><h2>About this test</h2><dl>${facts.map(([k, v, cls]) => `<dt>${esc(k)}</dt><dd${cls && v ? ` class="${cls}"` : ''}>${esc(v || 'Not recorded')}</dd>`).join('')}</dl></section>`);

  const hash = crypto.createHash('sha256').update(JS).digest('base64');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(j.headline)}</title><style>${CSS}</style></head>
<body><main>${h.join('\n')}</main><script>${JS}</script></body></html>
`;
}

// ---------- main ----------
function main(argv) {
  let runDir = null, expect = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--expect' || a.startsWith('--expect=')) {
      // PowerShell can split a,b,c into separate words, so take every word that is a known test name.
      const words = [a.includes('=') ? a.slice(9) : argv[++i] ?? ''];
      while (argv[i + 1] && argv[i + 1].split(',').every((w) => KNOWN.includes(w.trim().toLowerCase()))) words.push(argv[++i]);
      expect = [...new Set(words.join(',').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean))];
      if (!expect.length) throw new Error('--expect needs a list such as static,bare,ready,update');
    } else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`);
    else if (runDir === null) runDir = a;
    else throw new Error(`Unexpected extra word ${a}`);
  }
  if (!runDir) throw new Error('Usage: node make-report.mjs <runDir> [--expect static,bare,ready,update]');
  runDir = path.resolve(runDir);
  if (!fs.existsSync(runDir) || !fs.statSync(runDir).isDirectory()) throw new Error(`Run folder not found: ${runDir}`);
  const html = path.join(runDir, 'report.html'), sum = path.join(runDir, 'summary.json');
  for (const f of [html, sum]) fs.rmSync(f, { force: true }); // an old "pass" must not survive a crash
  const run = loadRun(runDir, expect), j = judge(run);
  const short = (m) => ({ id: m.id, title: m.title, group: m.group, detail: m.seen[0].detail, scenarios: [...new Set(m.seen.map((r) => r.scenario.key))] });
  fs.writeFileSync(html, render(run, j));
  fs.writeFileSync(sum, JSON.stringify({
    verdict: j.verdict, version: j.versions.join(', ') || null, sha256: j.shas.length === 1 ? j.shas[0] : null,
    fails: j.fails.map(short), warns: j.warns.map(short), counts: j.counts,
    incomplete: j.blockers.map((b) => `${b.name}: ${b.text}`),
    scenarios: run.scenarios.map((s) => ({ name: s.key, finished: s.finished, checks: s.rows.length })),
  }, null, 2) + '\n');
  const clip = (s) => (s.length > 110 ? `${s.slice(0, 107)}...` : s);
  const c = j.counts, out = [`${j.headline}.`];
  out.push(`${c.pass} passed, ${c.fail} failed, ${c.warn} to look at, ${c.skip} not checked${c.unreadable ? `, ${c.unreadable} unreadable` : ''}.`);
  const list = [...j.fails.map((m) => `Fix: ${m.title}`), ...j.blockers.map((b) => `Incomplete: ${b.name}. ${b.text}`)];
  out.push(...list.slice(0, list.length > 5 ? 4 : 5).map(clip));
  if (list.length > 5) out.push(`And ${list.length - 4} more in the report.`);
  out.push(`Report: ${html}`);
  console.log(out.join('\n'));
  return { pass: 0, fail: 1, incomplete: 2 }[j.verdict];
}
try { process.exitCode = main(process.argv.slice(2)); }
catch (e) { console.error(`The report could not be made. ${e.message}`); process.exitCode = 3; }
