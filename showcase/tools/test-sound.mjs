// owner: S2 "Sound table" (board/DECISION.md wave 2).  node showcase/tools/test-sound.mjs [--root <showcase dir>]
// Checks ui/parts/sound.js without a browser and without ever making a sound (no AudioContext exists in the sandbox):
//   1. every play() name used in ui/index.html and ui/parts/*.js (and in their local play-wrappers) is in the table
//   2. every file the table names (and each winter-bells twin) exists in ui/sounds/; every value is a file or 'none'
//   3. the names S1 added (CREDITS.md) are all keys
//   4. behaviour: 'none' is silent, bells swap arrive/save/done/nudge, Animus.soundBells() toggles and emits 'bells',
//      an unprompted sound is silent while GET /api/quiet says busy (or has not answered), the owner's own press is not gated.
// Exit 0 = all passed.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARGS = process.argv.slice(2);
const ri = ARGS.indexOf('--root');
const ROOT = path.resolve(ri >= 0 ? ARGS[ri + 1] : path.join(HERE, '..'));
const UI = path.join(ROOT, 'ui');

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };

// ---------- a tiny browser for sound.js (no audio, injected clock, fake /api/quiet) ----------
function sandbox({ month = 11, day = 18, quiet = { clear: false }, mode = 'stage', conf = { sound: true } } = {}) {
  let now = 10_000;
  const listeners = {}, timers = [], events = [], fetched = [];
  const add = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
  const store = new Map();
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [2026, month, day, 12])); } }
  const hooks = {};
  const Animus = {
    state: () => ({ mode: sb.mode, view: 'feed', conf: sb.conf }),
    on: (ev, fn) => { (hooks[ev] = hooks[ev] || []).push(fn); return () => {}; },
    emit: (ev, d) => { events.push([ev, d]); (hooks[ev] || []).forEach(f => f(d)); },
    ui: { api: () => Promise.resolve({}) },
  };
  const doc = {
    readyState: 'loading', hidden: false,
    getElementById: () => null, querySelector: () => null,
    documentElement: {},
  };
  const win = {
    Animus, document: doc, location: { search: '' },
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    performance: { now: () => now },
    addEventListener: add, removeEventListener: () => {},
    setTimeout: (fn, ms) => { timers.push({ fn, at: now + (ms || 0) }); return timers.length; }, clearTimeout: () => {},
    queueMicrotask: fn => queueMicrotask(fn),
    fetch: url => { fetched.push(url); if (String(url) === '/api/quiet') return Promise.resolve({ ok: true, json: () => Promise.resolve(sb.quiet) }); return new Promise(() => {}); },
    MutationObserver: class { observe() {} },
    CSS: { escape: s => s },
    console: { debug() {}, info() {}, log() {}, warn: console.warn, error: console.error },
    Date: FakeDate, Promise, Math, Object, Array, Set, Map, String, Number, JSON, RegExp, Error,
  };
  win.window = win;
  const sb = { win, Animus, listeners, events, fetched, mode, conf, quiet, store,
    tick: async ms => { now += ms; const due = timers.filter(t => t.at <= now); for (const t of due) { timers.splice(timers.indexOf(t), 1); t.fn(); } await flush(); },
    fire: (ev, e = {}) => (listeners[ev] || []).forEach(f => f({ isTrusted: true, target: null, key: '', ...e })),
    log: () => Animus.soundLog,
  };
  vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(UI, 'parts', 'sound.js'), 'utf8'), win, { filename: 'sound.js' });
  return sb;
}
const flush = () => new Promise(r => setImmediate(r));

// ---------- 1. play() names used by the UI ----------
function strip(src) {   // comments out, strings kept
  return src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}
function firstArg(t, open) {      // text of the first argument of the call whose '(' is at open
  let d = 0, q = null;
  for (let i = open; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) { d--; if (d === 0) return t.slice(open + 1, i); }
    else if (c === ',' && d === 1) return t.slice(open + 1, i);
  }
  return '';
}
const used = new Map();       // name -> [where]
const dynamic = [];
function scan(rel, text) {
  const t = strip(text);
  // local wrappers: const chime = (n, el) => { ... play(n, el) ... }  /  function tap(n) { play(n) }
  const wrappers = new Set(['play', 'sound', 'soundPreview']);
  for (const m of t.matchAll(/(?:const|let|function)\s+([\w$]+)\s*=?\s*(?:async\s*)?\(\s*([\w$]+)[^)]*\)\s*(?:=>)?\s*\{?[^\n]*?\bplay\(\s*\2\b/g)) wrappers.add(m[1]);
  const re = new RegExp(`(?<![\\w$])(?:[\\w$]+\\.)*(${[...wrappers].join('|')})\\s*\\(`, 'g');
  for (const m of t.matchAll(re)) {
    const before = t.slice(Math.max(0, m.index - 12), m.index);
    if (/function\s+$/.test(before)) continue;                                 // a declaration, not a call
    const full = m[0];
    if (/\.play\s*\($/.test(full) && !/(ui|Animus)\.play\s*\($/.test(full)) continue;   // video.play(), audio.play()
    if (/\.sound\s*\($/.test(full) && !/(A|Animus)\.sound\s*\($/.test(full)) continue;
    const arg = firstArg(t, m.index + full.length - 1).trim();
    if (!arg) continue;
    const lits = [...arg.matchAll(/'([^'\\]*)'|"([^"\\]*)"/g)].map(x => x[1] ?? x[2]);
    const line = t.slice(0, m.index).split('\n').length;
    if (!lits.length) { dynamic.push(`${rel}:${line} ${full}${arg})`); continue; }
    for (const n of lits) { if (!used.has(n)) used.set(n, []); used.get(n).push(`${rel}:${line}`); }
  }
}
scan('index.html', fs.readFileSync(path.join(UI, 'index.html'), 'utf8'));
for (const f of fs.readdirSync(path.join(UI, 'parts')).filter(f => f.endsWith('.js')).sort()) if (f !== 'sound.js') scan('parts/' + f, fs.readFileSync(path.join(UI, 'parts', f), 'utf8'));

const sb = sandbox();
const A = sb.Animus;
ok(typeof A.sound === 'function' && typeof A.soundTable === 'function' && typeof A.soundFor === 'function' && typeof A.soundBells === 'function', 'sound.js sets Animus.sound, soundTable, soundFor, soundBells');
const TABLE = A.soundTable(), BELLS = A.soundBellsTable();

console.log(`play() names used by the UI (${used.size}):`);
for (const [n, where] of [...used].sort()) ok(n in TABLE, `"${n}" is in the table`, `used at ${where.slice(0, 3).join(', ')}`);
ok(used.size >= 10, 'the scan found the shell\'s play() calls', `found ${used.size}`);
for (const n of ['nav', 'chip', 'toggle-on', 'toggle-off', 'menu-open', 'menu-close', 'tap', 'side', 'back', 'forward', 'nudge'])
  ok(used.has(n), `the scan sees DESIGN.md's shell name "${n}"`);
if (dynamic.length) console.log('  (names passed through a variable, resolved at run time: ' + dynamic.length + ')');

// ---------- 2. the files ----------
console.log('files');
const files = fs.readdirSync(path.join(UI, 'sounds'));
const values = new Set(Object.values(TABLE));
for (const v of [...values].sort()) if (v !== 'none') ok(files.includes(`fx-${v}.wav`), `fx-${v}.wav exists`);
for (const [k, v] of Object.entries(BELLS)) { ok(values.has(k), `bells twin "${k}" is a file the table uses`); ok(files.includes(`fx-${v}.wav`), `fx-${v}.wav exists`); }
ok(Object.values(TABLE).every(v => typeof v === 'string' && v.length), 'every value is a file name or "none"');
ok(values.has('none'), 'the table has explicit "none" entries');
const unused = files.filter(f => /^fx-.*\.wav$/.test(f)).map(f => f.slice(3, -4)).filter(f => !values.has(f) && !Object.values(BELLS).includes(f));
ok(unused.length === 0, 'every fx-*.wav in ui/sounds is reachable from the table', unused.join(', '));

// ---------- 3. S1's names ----------
console.log('S1 voices');
for (const n of ['pick', 'place', 'return', 'back', 'forward', 'side', 'done', 'goal', 'remember', 'forgot', 'nudge', 'reveal', 'session-end', 'agent-needs', 'agent-done', 'talk-open', 'talk-close'])
  ok(TABLE[n] === n, `"${n}" -> fx-${n}.wav`);

// ---------- 4. behaviour (nothing can sound: there is no AudioContext here) ----------
console.log('behaviour');
ok(!('AudioContext' in sb.win) && !('webkitAudioContext' in sb.win), 'no AudioContext in the sandbox (no audio possible)');
const last = () => sb.log()[sb.log().length - 1] || {};
const ask = async (name, s = sb) => { s.Animus.sound(name); await flush(); return s.Animus.soundLog[s.Animus.soundLog.length - 1] || {}; };

ok(A.soundBells() === true, 'bells default on in December');
ok(A.soundFor('arrive') === 'arrive-bells' && A.soundFor('save') === 'save-bells' && A.soundFor('done') === 'done-bells' && A.soundFor('nudge') === 'nudge-bells', 'bells on: arrive/save/done/nudge use the -bells twins');
ok(A.soundFor('open') === 'open' && A.soundFor('drag-over') === 'none' && A.soundFor('no-such-name') === null, 'soundFor: plain file, none, unknown');
ok(A.soundBells(false) === false && A.soundBells() === false && sb.store.get('animus.bells') === '0', 'soundBells(false) turns them off and is remembered');
ok(sb.events.some(([e, d]) => e === 'bells' && d.on === false), "emits 'bells' {on:false}");
ok(A.soundFor('arrive') === 'arrive' && A.soundFor('nudge') === 'nudge', 'bells off: the plain twins');
A.soundBells(true);
ok(A.soundFor('done') === 'done-bells', 'soundBells(true) brings them back');
{ const jul = sandbox({ month: 6 }); ok(jul.Animus.soundBells() === false, 'default off outside the season'); }
{ const c = sandbox({ month: 6, conf: { sound: true, ui: { bells: true } } }); ok(c.Animus.soundBells() === true, 'conf.ui.bells is read when the server keeps it'); }

let r = await ask('drag-over');
ok(r.sound === 'none' && r.played === false, "'none' is silent", JSON.stringify(r));

// gate: no /api/quiet answer yet -> busy (fails closed)
r = await ask('agent-needs');
ok(r.played === false && /quiet gate busy/.test(r.why), 'unprompted, gate not answered yet -> silent', JSON.stringify(r));
await sb.tick(1);                                 // the first poll runs
ok(sb.fetched.includes('/api/quiet'), 'sound.js polls GET /api/quiet');
r = await ask('agent-needs');
ok(r.played === false && /quiet gate busy/.test(r.why), 'unprompted, /api/quiet {clear:false} -> silent', JSON.stringify(r));
r = await ask('arrive');
ok(r.played === false && /quiet gate busy/.test(r.why), 'an item arriving while busy -> silent');

sb.fire('pointerdown'); await sb.tick(200);
r = await ask('done');
ok(!/quiet gate|muted|app not open/.test(r.why || ''), "the owner's own press 200 ms ago is not gated", JSON.stringify(r));
ok(r.sound === 'done-bells', 'and it uses the bells twin', r.sound);
await sb.tick(1200);
r = await ask('nudge');
ok(r.played === false && /quiet gate busy/.test(r.why), 'over a second after the press -> gated again', JSON.stringify(r));

sb.quiet = { clear: true }; await sb.tick(2600);
r = await ask('agent-done');
ok(!/quiet gate/.test(r.why || ''), 'gate clear -> unprompted sounds pass the gate', JSON.stringify(r));
A.emit('sse', { type: 'quiet', clear: false });
r = await ask('agent-done'); ok(/quiet gate busy/.test(r.why || ''), "an SSE {type:'quiet', clear:false} closes it at once");
A.emit('sse', { type: 'quiet', clear: true });
sb.quiet = { nope: 1 }; await sb.tick(2600);
r = await ask('agent-done'); ok(/quiet gate busy/.test(r.why || ''), 'an answer without clear:true counts as busy');

sb.quiet = { clear: true }; await sb.tick(2600);
sb.conf = { sound: false };
r = await ask('agent-done'); ok(r.why === 'muted', 'conf.sound false mutes', JSON.stringify(r));
sb.conf = { sound: true }; sb.mode = 'hidden';
r = await ask('agent-done'); ok(/app not open/.test(r.why || ''), 'app closed: silent');
sb.mode = 'peek';
r = await ask('arrive'); ok(!/app not open|quiet gate/.test(r.why || ''), 'peek: arrive allowed when clear', JSON.stringify(r));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
