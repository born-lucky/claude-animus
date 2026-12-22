// owner: G1 "The gate". The one check command:  node tools/check.mjs
//   1. every tools/test-*.mjs (test-contract.mjs included), one at a time (several start servers)
//   2. tools/lint-ui.mjs against tools/ui-budget.json
//   3. the gate's own self-test: a temp copy with a planted raw colour, raw radius/font size, Ctrl bind, Shift bind,
//      empty catch, new globals and section mismatches must each make the lint or the contract test fail
// Exit 0 only when all of it passes.
//   --only <substr>   run only the tests whose file name contains <substr> (lint and self-test still run)
//   --no-selftest     skip step 3
//   --timeout <s>     per-test timeout, default 300
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const ARGS = process.argv.slice(2);
const argVal = k => { const i = ARGS.indexOf(k); return i >= 0 ? ARGS[i + 1] : undefined; };
const ONLY = argVal('--only'), TIMEOUT = (Number(argVal('--timeout')) || 300) * 1000;
const results = [];

function run(label, script, args = [], { quiet = false } = {}) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT, maxBuffer: 64 << 20 });
  const out = (r.stdout || '') + (r.stderr || '');
  const code = r.error ? (r.error.code === 'ETIMEDOUT' ? 'timeout' : r.error.message) : r.status;
  const last = out.trim().split('\n').filter(Boolean).pop() || '';
  if (!quiet) {
    console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${label.padEnd(22)} ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${last.slice(0, 90)}`);
    if (code !== 0) console.log(out.split('\n').filter(l => /FAIL|Error|error|not ok|✗|^\s+line \d+:/.test(l)).slice(0, 25).map(l => '       ' + l).join('\n') || out.slice(-2000));
    results.push({ label, ok: code === 0 });
  }
  return { code, out };
}

// 1 + 2
const tests = fs.readdirSync(HERE).filter(f => /^test-.*\.mjs$/.test(f)).sort().filter(f => !ONLY || f.includes(ONLY));
console.log(`check: ${tests.length} test files, lint, ${ARGS.includes('--no-selftest') ? 'no ' : ''}self-test`);
for (const f of tests) run(f, path.join(HERE, f));
run('lint-ui.mjs', path.join(HERE, 'lint-ui.mjs'));

// 3: the gate must still bite
if (!ARGS.includes('--no-selftest')) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'anima-gate-'));
  const copy = (from, to) => { fs.mkdirSync(path.dirname(path.join(tmp, to)), { recursive: true }); fs.copyFileSync(from, path.join(tmp, to)); };
  const fresh = () => {
    fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp);
    copy(path.join(ROOT, 'ui/index.html'), 'ui/index.html');
    for (const f of fs.readdirSync(path.join(ROOT, 'ui/parts'))) copy(path.join(ROOT, 'ui/parts', f), 'ui/parts/' + f);
    for (const f of ['showcase.mjs', 'start.ps1', 'host/AnimaShowcase.cs', 'tools/ui-budget.json']) copy(path.join(ROOT, f), f);
    copy(fs.existsSync(path.join(ROOT, 'DESIGN.md')) ? path.join(ROOT, 'DESIGN.md') : path.join(ROOT, '..', 'DESIGN.md'), 'DESIGN.md');
  };
  const edit = (rel, fn) => { const p = path.join(tmp, rel); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
  const append = (rel, text) => edit(rel, t => t + '\n' + text + '\n');
  const inScript = text => t => t.replace(/<\/script>/, '\n' + text + '\n</script>');
  const inStyle = text => t => t.replace(/<\/style>/, '\n' + text + '\n</style>');
  const tool = name => [path.join(HERE, name), ['--root', tmp]];
  const fails = (name) => { const [s, a] = tool(name); const r = run('', s, a, { quiet: true }); return { code: r.code, lines: new Set(r.out.split('\n').filter(l => /FAIL/.test(l))) }; };
  const cases = [
    ['raw hex colour in a part', 'lint-ui.mjs', () => append('ui/parts/feed.css', '.g1-plant{color:#2a6fdb}'), /feed\.css: colour/],
    ['raw rgba() in index.html', 'lint-ui.mjs', () => edit('ui/index.html', inStyle('.g1-plant{background:rgba(10,20,30,.5)}')), /index\.html: colour/],
    ['warm colour as a token', 'lint-ui.mjs', () => append('ui/parts/feed.css', ':root{--g1-plant:#d9822b}'), /feed\.css: warm/],
    ['raw radius', 'lint-ui.mjs', () => append('ui/parts/notes.css', '.g1-plant{border-radius:7px}'), /notes\.css: radius/],
    ['raw font size', 'lint-ui.mjs', () => append('ui/parts/notes.css', '.g1-plant{font-size:13px}'), /notes\.css: fontSize/],
    ['raw z-index', 'lint-ui.mjs', () => append('ui/parts/feed.css', '.g1-plant{z-index:99}'), /feed\.css: zIndex/],
    ['!important', 'lint-ui.mjs', () => append('ui/parts/feed.css', '.g1-plant{color:var(--ink)!important}'), /feed\.css: important/],
    ['Ctrl key bind', 'lint-ui.mjs', () => append('ui/parts/feed.js', "document.addEventListener('keydown', e => { if (e.ctrlKey && e.key === 's') e.preventDefault(); });"), /Ctrl\/Shift key bind/],
    ['Shift key bind', 'lint-ui.mjs', () => append('ui/parts/feed.js', "document.addEventListener('keydown', e => { const step = e.shiftKey ? 10 : 1; void step; });"), /Ctrl\/Shift key bind/],
    ['Control key name', 'lint-ui.mjs', () => edit('ui/index.html', inScript("addEventListener('keydown', e => { if (e.key === 'Control') void 0; });")), /Ctrl\/Shift key bind/],
    ['empty catch {}', 'lint-ui.mjs', () => append('ui/parts/notes.js', 'try { JSON.parse("x"); } catch {}'), /notes\.js: emptyCatch/],
    ['empty .catch(() => {})', 'lint-ui.mjs', () => append('ui/parts/anima.js', "fetch('/x').catch(() => {});"), /anima\.js: emptyCatch/],
    ['new window global', 'lint-ui.mjs', () => append('ui/parts/feed.js', 'window.g1Plant = 1;'), /new global "g1Plant"/],
    ['new top-level function', 'lint-ui.mjs', () => edit('ui/index.html', inScript('function g1PlantTop() {}')), /new global "g1PlantTop"/],
    ['new top-level const', 'lint-ui.mjs', () => edit('ui/index.html', inScript('const g1PlantConst = 1;')), /new global "g1PlantConst"/],
    ['global from a new part', 'lint-ui.mjs', () => { fs.writeFileSync(path.join(tmp, 'ui/parts/g1plant.js'), 'let g1PlantPart = 0;\n'); }, /g1plant\.js: new global "g1PlantPart"/],
    ['section only in showcase.mjs', 'test-contract.mjs', () => edit('showcase.mjs', t => t.replace(/(const\s+SECTIONS\s*=\s*\[[^\]]*?)(\s*\])/, "$1, 'g1plant'$2")), /"g1plant" is in showcase\.mjs/],
    ['section only in DESIGN.md', 'test-contract.mjs', () => edit('DESIGN.md', t => t.replace(/(`SECTIONS`\s*\(`[^`]*)`\)/, '$1 g1plant`)')), /"g1plant" is in DESIGN\.md/],
    ['section dropped from start.ps1', 'test-contract.mjs', () => edit('start.ps1', t => t.replace(/(\[ValidateSet\([^)]*?),\s*'gallery'/i, '$1')), /"gallery" is in .* but not in start\.ps1/],
    ['host list reordered', 'test-contract.mjs', () => edit('host/AnimaShowcase.cs', t => t.replace(/"saved", "gallery"/, '"gallery", "saved"')), /AnimaShowcase\.cs: append-only/],
    ['part loaded but missing', 'test-contract.mjs', () => edit('ui/index.html', t => t.replace(/<\/body>|$/, '<script defer src="/ui/parts/g1-missing.js"></script>$&')), /g1-missing\.js does not exist/],
  ];
  let bad = 0;
  fresh();
  const clean = { 'lint-ui.mjs': fails('lint-ui.mjs'), 'test-contract.mjs': fails('test-contract.mjs') };
  for (const [name, t, plant, expect] of cases) {
    fresh(); plant();
    const r = fails(t);
    const fresh_ = [...r.lines].filter(l => !clean[t].lines.has(l));
    const good = r.code !== 0 && fresh_.some(l => expect.test(l));
    if (!good) { bad++; console.log(`       self-test: planting "${name}" did not fail ${t} (exit ${r.code}; new lines: ${fresh_.join(' | ') || 'none'})`); }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${bad ? 'FAIL' : 'ok  '} ${'gate self-test'.padEnd(22)}        ${cases.length - bad}/${cases.length} plants caught`);
  results.push({ label: 'gate self-test', ok: !bad });
}

const failed = results.filter(r => !r.ok);
console.log(failed.length ? `check: FAILED: ${failed.map(r => r.label).join(', ')}` : `check: all ${results.length} passed`);
process.exit(failed.length ? 1 : 0);
