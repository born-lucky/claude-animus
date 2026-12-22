// owner: G1 "The gate" (board/DECISION.md wave 1, board/3-craft.md "The gate").
// Design-system lint for the showcase UI: ui/index.html and every ui/parts/*.css|js (new parts are picked up by themselves).
//
//   node tools/lint-ui.mjs                  lint against tools/ui-budget.json; exit 1 on any failure
//   node tools/lint-ui.mjs --root <dir>     lint another copy of the showcase folder (its ui/ and tools/ui-budget.json)
//   node tools/lint-ui.mjs --tighten        lower the budget to today's counts and drop globals that are gone (never raises)
//   node tools/lint-ui.mjs --accept         write today's counts and globals as the budget (the lead only, after review)
//   node tools/lint-ui.mjs --json           print the counts as JSON
//
// Ratchet (per file, may only go down; a file that is not in the budget has a budget of 0):
//   colour      raw #hex, rgb(), rgba(), hsl(), hsla() outside a custom-property declaration (`--x: ...` is a token;
//               rgba(var(--accent-rgb), .3) is a token tint and is fine)
//   warm        any colour (tokens included) with a warm hue: red/orange/brown/amber. "Nothing warm."
//   radius      border-*radius / borderRadius whose value has a raw number once var(...) is taken out
//   fontSize    font-size / font / fontSize with a raw number once var(...) is taken out
//   zIndex      z-index / zIndex with a raw number once var(...) is taken out
//   important   !important
//   emptyCatch  catch {} / catch (e) {} / .catch(() => {})
// Hard rules (no budget):
//   keybind     no Ctrl/Shift key binds. ctrlKey/shiftKey may only appear negated (!e.ctrlKey) or in an early-return
//               guard (`if (... e.ctrlKey ...) return;`). 'Control'/'Shift' key names and getModifierState are refused.
//   globals     every global a file creates (window.X =, globalThis.X =, top-level var/let/const/function/class of a
//               classic script) must be listed in the budget's "globals" for that file.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARGS = process.argv.slice(2);
const argVal = k => { const i = ARGS.indexOf(k); return i >= 0 ? ARGS[i + 1] : undefined; };
const ROOT = path.resolve(argVal('--root') || path.join(HERE, '..'));
const BUDGET_FILE = path.join(ROOT, 'tools', 'ui-budget.json');
const HINT = { colour: 'use a colour token from DESIGN.md', warm: 'nothing warm: icy/white only', radius: 'use --r, --r-card, --rs, --r-ctl, --r-xs or pill',
  fontSize: 'use the --fs-* type scale', zIndex: 'use the --z-* order', important: 'raise specificity instead', emptyCatch: 'handle or log the error; the count may only fall' };
const METRICS = ['colour', 'warm', 'radius', 'fontSize', 'zIndex', 'important', 'emptyCatch'];

// ---------- files ----------
export function uiFiles(root = ROOT) {
  const ui = path.join(root, 'ui'), out = [];
  if (fs.existsSync(path.join(ui, 'index.html'))) out.push('index.html');
  const parts = path.join(ui, 'parts');
  if (fs.existsSync(parts)) for (const f of fs.readdirSync(parts).sort()) if (/\.(css|js)$/.test(f)) out.push('parts/' + f);
  return out;
}

// ---------- text helpers ----------
// comments become spaces (newlines kept, so line numbers hold). JS is scanned token-aware: strings, templates and
// regex literals are skipped, so 'audio/*' or 'http://x' never start a comment.
function stripJs(src) {
  const out = src.split(''); let i = 0, prev = '';                     // prev: last significant char, to tell regex from divide
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  const tmpl = [];                                                     // brace depth stack for ${ } inside templates
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? src.length : e; blank(i, end); i = end; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; blank(i, end); i = end; continue; }
    if (c === '"' || c === "'") { i++; while (i < src.length && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1; i++; prev = 'a'; continue; }
    if (c === '`' || (c === '}' && tmpl.length && tmpl[tmpl.length - 1] === 0)) {
      if (c === '}') tmpl.pop();
      i++;
      while (i < src.length && src[i] !== '`') { if (src[i] === '\\') { i += 2; continue; } if (src[i] === '$' && src[i + 1] === '{') { tmpl.push(0); i += 2; break; } i++; }
      if (src[i] === '`') { i++; prev = 'a'; }
      continue;
    }
    if (c === '{' && tmpl.length) tmpl[tmpl.length - 1]++;
    if (c === '}' && tmpl.length) tmpl[tmpl.length - 1]--;
    if (c === '/') {
      const word = (src.slice(Math.max(0, i - 12), i).match(/([A-Za-z_$][\w$]*)\s*$/) || [])[1];
      const regexOk = !prev || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /^(return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/.test(word || '');
      if (regexOk) { i++; let cls = false; while (i < src.length && src[i] !== '\n') { const ch = src[i]; if (ch === '\\') { i += 2; continue; } if (ch === '[') cls = true; else if (ch === ']') cls = false; else if (ch === '/' && !cls) break; i++; } i++; while (/[a-z]/i.test(src[i] || '')) i++; prev = 'a'; continue; }
    }
    if (!/\s/.test(c)) prev = /[\w$)\]]/.test(c) ? 'a' : c;
    i++;
  }
  return out.join('');
}
const stripCss = t => t.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
function stripComments(text, kind) {
  if (kind === 'js') return stripJs(text);
  if (kind === 'css') return stripCss(text);
  // html: inline <script> bodies as JS, <style> bodies as CSS, markup comments out
  return text.replace(/(<script(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi, (m, a, b, c) => a + stripJs(b) + c)
             .replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, a, b, c) => a + stripCss(b) + c)
             .replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
}
const lineOf = (text, i) => text.slice(0, i).split('\n').length;
function withoutVars(v) { let s = v, prev; do { prev = s; s = s.replace(/var\([^()]*\)/g, ''); } while (s !== prev); return s; }
// spans of custom-property declarations (`--name: value` up to ; } or a quote/newline in JS strings)
function tokenSpans(t) {
  const spans = []; const re = /(^|[^\w-])--[\w-]+\s*:[^;{}\n]*/g; let m;
  while ((m = re.exec(t))) spans.push([m.index, m.index + m[0].length]);
  return spans;
}
const inSpans = (spans, i) => spans.some(([a, b]) => i >= a && i < b);

// ---------- colours ----------
function hexRgb(h) {
  h = h.slice(1); if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function isWarm(rgb) {
  const [r, g, b] = rgb.map(x => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d < 0.08 || l < 0.08 || l > 0.97) return false;                       // greys, near-black, near-white
  const s = d / (1 - Math.abs(2 * l - 1)); if (s < 0.25) return false;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
  return h < 50 || h >= 335;                                                  // red, orange, amber, brown, warm pink
}
function findColours(t, ids) {
  const out = [];
  const re = /#([0-9a-fA-F]{3,8})(?![\w-])|\b(rgba?|hsla?)\(\s*([^()]*(?:\([^()]*\)[^()]*)*)\)/g; let m;
  while ((m = re.exec(t))) {
    if (m[1] !== undefined) {
      const n = m[1].length; if (![3, 4, 6, 8].includes(n)) continue;
      const before = t[m.index - 1] || '';
      if (/[\w&]/.test(before)) continue;                                   // &#123; entities, a#b
      if (ids.has(m[1])) continue;                                          // #add is an element id, not a colour
      out.push({ i: m.index, text: m[0], rgb: hexRgb(m[0]) });
    } else {
      const args = m[3];
      if (/^\s*var\(/.test(args)) continue;                                 // rgba(var(--accent-rgb), .3) is a token tint
      let rgb = null;
      if (m[2].startsWith('rgb')) { const n = args.split(/[\s,/]+/).filter(Boolean).map(Number); if (n.length >= 3 && n.slice(0, 3).every(x => Number.isFinite(x))) rgb = n.slice(0, 3); }
      out.push({ i: m.index, text: m[0], rgb });
    }
  }
  return out;
}

// ---------- property values ----------
function countRawProp(t, re, spans) {
  const hits = []; let m;
  while ((m = re.exec(t))) {
    if (inSpans(spans, m.index)) continue;
    const v = m[1];
    const s = withoutVars(v).replace(/\$\{[^}]*\}/g, '');                  // template values are computed, not raw
    if (/\d/.test(s)) hits.push({ i: m.index, text: m[0].trim().slice(0, 60) });
  }
  return hits;
}

// ---------- key binds ----------
function matchParen(t, open) { let d = 0; for (let i = open; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')' && --d === 0) return i; } return -1; }
function keybinds(t) {
  const bad = []; let m;
  const re = /\b(ctrlKey|shiftKey)\b/g;
  while ((m = re.exec(t))) {
    const i = m.index;
    if (/!\s*(?:[\w$]+\.)*$/.test(t.slice(Math.max(0, i - 40), i))) continue;          // !e.ctrlKey
    // nearest enclosing `if (` whose condition contains i and whose consequent is a bare return
    let ok = false;
    for (let j = t.lastIndexOf('if', i); j >= 0 && i - j < 600; j = t.lastIndexOf('if', j - 1)) {
      const mm = /^if\s*\(/.exec(t.slice(j, j + 40)); if (!mm || /[\w$]/.test(t[j - 1] || '')) continue;
      const open = j + mm[0].length - 1, close = matchParen(t, open);
      if (close < i) continue;
      ok = /^\s*\{?\s*return\s*(;|\}|\n|false\b|true\b|null\b|undefined\b)/.test(t.slice(close + 1, close + 40));
      break;
    }
    if (!ok) bad.push({ i, text: t.slice(Math.max(0, i - 30), i + 30).replace(/\s+/g, ' ') });
  }
  const re2 = /getModifierState\(\s*['"](Control|Shift)['"]|\b(key|code)\s*[!=]==?\s*['"](Control|Shift|ShiftLeft|ShiftRight|ControlLeft|ControlRight)['"]|['"](Control|Shift|ShiftLeft|ShiftRight|ControlLeft|ControlRight)['"]\s*[!=]==?\s*[\w$.]*\b(key|code)\b|['"](Ctrl|Control|Shift)\+/g;
  while ((m = re2.exec(t))) bad.push({ i: m.index, text: m[0] });
  return bad;
}

// ---------- globals ----------
const scriptsOf = (rel, raw) => rel.endsWith('.js') ? [raw]
  : [...raw.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m => !/type=["']?(module|application\/json|text\/template)/i.test(m[1])).map(m => m[2]);
function globalsOf(rel, raw) {
  const names = new Set(), scripts = scriptsOf(rel, raw);
  for (const src of scripts) for (const m of stripJs(src).matchAll(/\b(?:window|globalThis|self)\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*['"]([^'"]+)['"]\s*\])\s*=(?!=)/g)) names.add(m[1] || m[2]);
  if (!scripts.length) return names;
  // declarations of a classic script: compile it behind `throw` in a fresh context so nothing runs, then look.
  const ctx = vm.createContext({}); const base = new Set(vm.runInContext('Object.getOwnPropertyNames(globalThis)', ctx));
  for (const src of scripts) {
    try { new vm.Script('throw 0;\n' + src, { filename: rel }).runInContext(ctx); }
    catch (e) { if (e !== 0) throw new Error(`${rel}: cannot compile script: ${e.message}`); }
  }
  for (const n of vm.runInContext('Object.getOwnPropertyNames(globalThis)', ctx)) if (!base.has(n)) names.add(n);   // var + function
  const ids = new Set(scripts.join('\n').match(/[A-Za-z_$][\w$]*/g) || []);
  for (const n of ids) {                                                           // let / const / class: in TDZ, typeof throws
    if (names.has(n) || base.has(n)) continue;
    try { new vm.Script(`typeof ${n}`).runInContext(ctx); }
    catch (e) { if (e && e.name === 'ReferenceError') names.add(n); }
  }
  return names;
}

// ---------- one file ----------
// element ids (index.html and the file itself): '#feed' in a selector is not a colour
function idsOf(root, raw) {
  let html = ''; try { html = fs.readFileSync(path.join(root, 'ui', 'index.html'), 'utf8'); } catch {}
  return new Set([...(html + raw).matchAll(/\bid\s*=\s*["'`]([\w-]+)["'`]/g)].map(m => m[1]));
}
export function lintFile(root, rel) {
  const raw = fs.readFileSync(path.join(root, 'ui', rel), 'utf8');
  const kind = rel.endsWith('.css') ? 'css' : rel.endsWith('.js') ? 'js' : 'html';
  const t = stripComments(raw, kind);
  const spans = tokenSpans(t);
  const ids = idsOf(root, raw);
  const colours = findColours(t, ids);
  const hits = {
    colour: colours.filter(c => !inSpans(spans, c.i)),
    warm: colours.filter(c => c.rgb && isWarm(c.rgb)),
    radius: countRawProp(t, /(?<![\w-])(?:border(?:-[a-z]+)*-radius\s*:|border\w*Radius\s*[:=])\s*([^;}"'`\n]+)/g, spans),
    fontSize: countRawProp(t, /(?<![\w-])(?:font-size\s*:|font\s*:|fontSize\s*[:=])\s*([^;}"'`\n]+)/g, spans),
    zIndex: countRawProp(t, /(?<![\w-])(?:z-index\s*:|zIndex\s*[:=])\s*([^;}"'`\n]+)/g, spans),
    important: [...t.matchAll(/!\s*important\b/g)].map(m => ({ i: m.index, text: m[0] })),
    emptyCatch: kind === 'css' ? [] : [...t.matchAll(/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\.catch\(\s*(?:\(\s*[\w$]*\s*\)|[\w$]+)\s*=>\s*(?:\{\s*\}|undefined|null|0|void 0)\s*\)|\.catch\(\s*function\s*\([^)]*\)\s*\{\s*\}\s*\)/g)].map(m => ({ i: m.index, text: m[0] })),
  };
  const counts = Object.fromEntries(METRICS.map(k => [k, hits[k].length]));
  const binds = kind === 'css' ? [] : keybinds(t);
  const globals = kind === 'css' ? [] : [...globalsOf(rel, raw)].sort();
  const at = h => ({ line: lineOf(t, h.i), text: h.text });
  return { rel, counts, hits: Object.fromEntries(METRICS.map(k => [k, hits[k].map(at)])), binds: binds.map(at), globals };
}

// ---------- run ----------
export function lint(root = ROOT, budget) {
  const results = uiFiles(root).map(rel => lintFile(root, rel));
  const fails = [], notes = [];
  for (const r of results) {
    const b = (budget.files || {})[r.rel] || {};
    for (const k of METRICS) {
      const max = b[k] ?? 0, n = r.counts[k];
      if (n > max) {
        const show = r.hits[k].slice(-Math.min(5, n - max)).map(h => `      line ${h.line}: ${h.text}`).join('\n');
        fails.push(`${r.rel}: ${k} ${n} > budget ${max} (${HINT[k]}). Last ones in the file:\n${show}`);
      } else if (n < max) notes.push(`${r.rel}: ${k} ${n} < budget ${max} (run --tighten to lock it in)`);
    }
    for (const h of r.binds) fails.push(`${r.rel}:${h.line}: Ctrl/Shift key bind (no Ctrl/Shift binds): ${h.text}`);
    const allowed = new Set(((budget.globals || {})[r.rel]) || []);
    for (const g of r.globals) if (!allowed.has(g)) fails.push(`${r.rel}: new global "${g}" (hang it on window.Animus or keep it inside the part's closure)`);
  }
  return { results, fails, notes };
}

function writeBudget(budget) { fs.writeFileSync(BUDGET_FILE, JSON.stringify(budget, null, 2) + '\n'); }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let budget = {};
  try { budget = JSON.parse(fs.readFileSync(BUDGET_FILE, 'utf8')); }
  catch (e) { if (!ARGS.includes('--accept')) { console.error(`lint-ui: cannot read ${BUDGET_FILE}: ${e.message}`); process.exit(2); } }
  const { results, fails, notes } = lint(ROOT, budget);
  if (ARGS.includes('--json')) console.log(JSON.stringify(results.map(r => ({ file: r.rel, ...r.counts, globals: r.globals.length })), null, 1));
  if (ARGS.includes('--accept') || ARGS.includes('--tighten')) {
    const accept = ARGS.includes('--accept');
    budget.files = budget.files || {}; budget.globals = budget.globals || {};
    for (const r of results) {
      const old = budget.files[r.rel] || {};
      budget.files[r.rel] = Object.fromEntries(METRICS.map(k => [k, accept ? r.counts[k] : Math.min(old[k] ?? 0, r.counts[k])]));
      const had = new Set(budget.globals[r.rel] || []);
      budget.globals[r.rel] = accept ? r.globals : r.globals.filter(g => had.has(g));
    }
    for (const f of Object.keys(budget.files)) if (!results.some(r => r.rel === f)) { delete budget.files[f]; delete budget.globals[f]; }
    writeBudget(budget);
    console.log(`lint-ui: budget ${accept ? 'accepted' : 'tightened'} -> ${path.relative(process.cwd(), BUDGET_FILE)}`);
    process.exit(0);
  }
  const tot = Object.fromEntries(METRICS.map(k => [k, results.reduce((a, r) => a + r.counts[k], 0)]));
  console.log(`lint-ui: ${results.length} files; ` + METRICS.map(k => `${k} ${tot[k]}`).join(', '));
  for (const n of notes) console.log('  note: ' + n);
  for (const f of fails) console.log('  FAIL ' + f);
  console.log(fails.length ? `lint-ui: ${fails.length} failure(s)` : 'lint-ui: ok');
  process.exit(fails.length ? 1 : 0);
}
