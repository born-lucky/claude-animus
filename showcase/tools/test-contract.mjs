// owner: G1 "The gate". The section list is one contract written down in five places:
//   showcase.mjs SECTIONS · ui/index.html SECTIONS · host/AnimaShowcase.cs Sections · start.ps1 -Section ValidateSet ·
//   DESIGN.md "`SECTIONS` (`a b c`)"
// They must name the same sections (compared to each other, never to fixed names, so appending a section means
// appending it in all five). The lists the host and the server index into are append-only: each must still start
// with the list recorded in tools/ui-budget.json "sections.prefix". A known, owned gap can be parked in
// "sections.knownGaps" (file -> names it may lack); it is reported, and reported as stale once fixed.
// Also: every /ui/parts/* file that index.html loads exists, and the sidebar NAV only names real sections.
//   node tools/test-contract.mjs [--root <showcase dir>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARGS = process.argv.slice(2);
const argVal = k => { const i = ARGS.indexOf(k); return i >= 0 ? ARGS[i + 1] : undefined; };
const ROOT = path.resolve(argVal('--root') || path.join(HERE, '..'));
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  FAIL ' + msg); } return cond; };
const read = rel => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { return null; } };
const quoted = s => [...s.matchAll(/['"]([^'"]*)['"]/g)].map(m => m[1]).filter(Boolean);

// DESIGN.md lives beside the showcase folder in this tree (work/DESIGN.md); a copy inside the folder wins.
const designRel = fs.existsSync(path.join(ROOT, 'DESIGN.md')) ? 'DESIGN.md' : '../DESIGN.md';
const SOURCES = {
  'showcase.mjs': ['showcase.mjs', t => (t.match(/\bconst\s+SECTIONS\s*=\s*\[([^\]]*)\]/) || [])[1], quoted],
  'index.html': ['ui/index.html', t => (t.match(/\bconst\s+SECTIONS\s*=\s*\[([^\]]*)\]/) || [])[1], quoted],
  'AnimaShowcase.cs': ['host/AnimaShowcase.cs', t => (t.match(/\bstring\[\]\s+Sections\s*=\s*(?:new\s+string\[\]\s*)?\{([^}]*)\}/) || [])[1], quoted],
  'start.ps1': ['start.ps1', t => (t.match(/\[ValidateSet\(([^)]*)\)\]\s*\[string\]\s*\$Section\b/i) || [])[1], quoted],
  'DESIGN.md': [designRel, t => (t.match(/`SECTIONS`\s*\(`([^`]*)`\)/) || [])[1], s => s.split(/[\s,]+/).filter(Boolean)],
};

let budget = {};
try { budget = JSON.parse(read('tools/ui-budget.json') || '{}'); } catch (e) { ok(false, `tools/ui-budget.json does not parse: ${e.message}`); }
const S = budget.sections || {}, prefix = S.prefix || {}, gaps = S.knownGaps || {};

console.log('test-contract: section lists');
const lists = {};
for (const [name, [rel, find, split]] of Object.entries(SOURCES)) {
  const text = read(rel);
  if (!ok(text !== null, `${name}: ${rel} not found`)) continue;
  const body = find(text);
  if (!ok(body !== undefined, `${name}: section list not found in ${rel} (expected shape shown at the top of tools/test-contract.mjs)`)) continue;
  const list = split(body);
  ok(new Set(list).size === list.length, `${name}: duplicate section in [${list.join(' ')}]`);
  lists[name] = list;
  console.log(`  ${name.padEnd(17)} ${list.join(' ')}`);
}

const all = [...new Set(Object.values(lists).flat())];
for (const [name, list] of Object.entries(lists)) {
  const parked = new Set(gaps[name] || []);
  const missing = all.filter(s => !list.includes(s));
  for (const s of missing) {
    if (parked.has(s)) { console.log(`  known gap: ${name} lacks "${s}" (parked in ui-budget.json sections.knownGaps)`); pass++; continue; }
    const has = Object.entries(lists).filter(([, l]) => l.includes(s)).map(([n]) => n);
    ok(false, `section mismatch: "${s}" is in ${has.join(', ')} but not in ${name}`);
  }
  for (const s of parked) if (list.includes(s)) console.log(`  note: known gap "${s}" in ${name} is fixed; remove it from ui-budget.json sections.knownGaps`);
  const pre = prefix[name];
  if (pre) ok(pre.every((s, i) => list[i] === s), `${name}: append-only list changed; it must still start with [${pre.join(' ')}], has [${list.join(' ')}]`);
}

// the host's list is wParam-indexed between two processes: keep its leading "" (index 0 = plain open)
{
  const t = read('host/AnimaShowcase.cs');
  const body = t && (t.match(/\bstring\[\]\s+Sections\s*=\s*(?:new\s+string\[\]\s*)?\{([^}]*)\}/) || [])[1];
  if (body) ok(/^\s*""/.test(body), 'AnimaShowcase.cs: Sections must start with "" (index 0 = plain open)');
}

console.log('test-contract: parts and nav');
{
  const html = read('ui/index.html') || '';
  const refs = [...html.matchAll(/(?:src|href)=["']\/ui\/(parts\/[^"'?#]+)["']/g)].map(m => m[1]);
  for (const r of new Set(refs)) ok(fs.existsSync(path.join(ROOT, 'ui', r)), `index.html loads /ui/${r} but ui/${r} does not exist`);
  const nav = html.match(/\bconst\s+NAV\s*=\s*\[([\s\S]*?)\];/);
  if (nav && lists['index.html']) {
    const ids = [...nav[1].matchAll(/\[\s*['"]([a-z][\w-]*)['"]\s*,/g)].map(m => m[1]);
    for (const id of ids) ok(lists['index.html'].includes(id), `index.html NAV names "${id}", which is not in SECTIONS`);
  } else console.log('  note: no `const NAV = [...]` in index.html; NAV check skipped');
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
