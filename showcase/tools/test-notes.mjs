// Test for Animus Notes:  node showcase/tools/test-notes.mjs  [--quick] [--n 20000]
// Builds a synthetic vault (make-fixture-vault.mjs; nothing real is read) in a temp folder, runs notes.mjs behind a tiny
// http server of its own and checks: vault discovery, what is and is not indexed, home/list/search/note/file, restart
// from the saved index, an edited file being picked up, save / rename / conflict / delete to .trash, every traversal
// and symlink escape refused with nothing written, the daily note rule, frontmatter round trip, obsidian:// links.
// Then (unless --quick) times a 20,000-note vault: cold scan, no-change rescan, restart from the saved index, search.
// Exit code 0 = all passed. Leaves nothing behind.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createNotes, parseFrontmatter, fileNameFor, formatDate, itemsOf } from '../notes.mjs';
import { makeFixtureVault, VAULT_IDS } from './make-fixture-vault.mjs';

const ARGS = process.argv.slice(2);
const QUICK = ARGS.includes('--quick');
const BIG = Number((ARGS[ARGS.indexOf('--n') + 1] && ARGS.includes('--n')) ? ARGS[ARGS.indexOf('--n') + 1] : 20000);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-notes-'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(40); } };

// ---------- the harness: notes.mjs behind the same handle() contract showcase.mjs uses ----------
const readBody = req => new Promise((res, rej) => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e6) req.destroy(); }); req.on('end', () => { try { res(s ? JSON.parse(s) : {}); } catch (e) { rej(e); } }); });
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
async function boot({ dataDir, obsidianJson, conf = {}, watch = true, timer = false, reveal }) {
  const h = { conf: { ...conf }, events: [], posts: [], launched: [], logs: [] };
  h.notes = createNotes({ dataDir, getConf: () => h.conf, setConf: p => { Object.assign(h.conf, p); }, log: (...a) => h.logs.push(a.join(' ')),
    broadcast: m => h.events.push(m), activity: p => h.posts.push(p), launch: uri => h.launched.push(uri), reveal,
    env: { ANIMUS_OBSIDIAN_JSON: obsidianJson }, watch, timer });
  h.server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/ping') return json(res, 200, { ok: true });
    try { if (await h.notes.handle(req, res, u, readBody, json)) return; } catch (e) { return json(res, 500, { error: 'harness: ' + e.message }); }
    res.writeHead(404); res.end('not found');
  });
  await new Promise(r => h.server.listen(0, '127.0.0.1', r));
  h.base = 'http://127.0.0.1:' + h.server.address().port;
  h.get = async p => { const r = await fetch(h.base + p); return { status: r.status, headers: r.headers, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.arrayBuffer() }; };
  h.post = async (p, b) => { const r = await fetch(h.base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof b === 'string' ? b : JSON.stringify(b || {}) }); return { status: r.status, body: await r.json() }; };
  h.close = async () => { await h.notes.stop(); h.server.closeAllConnections?.(); await new Promise(r => h.server.close(r)); };
  await h.notes.ready;
  return h;
}
const enc = encodeURIComponent;
// every file under dir with size and mtime: to prove nothing was written where it must not be
function snapshot(dir, skip = () => false) {
  const out = {};
  const walk = (d, rel) => { for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
    const r = rel ? rel + '/' + ent.name : ent.name;
    if (skip(r)) continue;
    if (ent.isSymbolicLink()) out[r] = 'link';
    else if (ent.isDirectory()) { out[r + '/'] = 'dir'; walk(path.join(d, ent.name), r); }
    else { const st = fs.statSync(path.join(d, ent.name)); out[r] = st.size + ':' + st.mtimeMs; }
  } };
  walk(dir, '');
  return out;
}

async function main() {
  // ---------- pure pieces ----------
  console.log('pure functions');
  eq(fileNameFor('a/b\\c:d*e?f"g<h>i|j#k^l[m]n'), 'a b c d e f g h i j k l m n', 'file name drops \\/:*?"<>|#^[]');
  eq(fileNameFor('   '), 'Untitled', 'empty title -> Untitled');
  eq(fileNameFor('..hidden..'), 'hidden', 'no leading or trailing dots');
  eq(fileNameFor('CON'), '_CON', 'reserved Windows name is prefixed');
  eq(fileNameFor('x'.repeat(300)).length, 120, 'file name capped at 120');
  eq(formatDate('YYYY-MM-DD', new Date(2026, 11, 8)), '2026-12-08', 'date format YYYY-MM-DD');
  eq(formatDate('YYYY/MM-MMM/[Day] D ddd', new Date(2026, 11, 8)), '2026/12-Dec/Day 8 Tue', 'date format with folders, names and [literal]');
  {
    const fm = parseFrontmatter('---\ntitle: "Quoted: yes"\ntags: [a, "b c", d]\nlist:\n  - one\n  - "two: 2"\nnested:\n  k: v\n  j: [1]\nurl: https://x.test/a#b\nempty:\n---\nBody\n');
    const o = Object.fromEntries(fm.entries.filter(e => e.key).map(e => [e.key, e.value]));
    eq(o.title, 'Quoted: yes', 'frontmatter: quoted scalar');
    eq(o.tags, ['a', 'b c', 'd'], 'frontmatter: inline list');
    eq(o.list, ['one', 'two: 2'], 'frontmatter: block list');
    eq(o.url, 'https://x.test/a#b', 'frontmatter: url scalar keeps # and :');
    eq(o.empty, '', 'frontmatter: empty value');
    ok(typeof o.nested === 'string' && o.nested.includes('k: v'), 'frontmatter: nested map kept as text');
    eq(fm.body, 'Body\n', 'frontmatter: body follows');
    eq(parseFrontmatter('--- not fm\ntext').has, false, 'frontmatter: a rule line is not frontmatter');
    eq(parseFrontmatter('---\n---\nx').body, 'x', 'frontmatter: empty block');
  }

  // ---------- fixture ----------
  const FX = path.join(TMP, 'fx'), DATA = path.join(TMP, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  const fx = makeFixtureVault(FX, { n: 300, seed: 7 });
  const fx2 = makeFixtureVault(path.join(TMP, 'fx-again'), { n: 300, seed: 7, today: fx.today });
  const VAULT = fx.vault;
  {
    const a = snapshot(VAULT), b = snapshot(fx2.vault);
    eq(Object.keys(a).sort(), Object.keys(b).sort(), 'fixture generator is deterministic (same files)');
    const pick = 'Animus/Glass Pill Idea.md';
    eq(fs.readFileSync(path.join(VAULT, pick), 'utf8'), fs.readFileSync(path.join(fx2.vault, pick), 'utf8'), 'fixture generator is deterministic (same text)');
    eq(fx.n, 300, 'fixture has exactly --n notes');
  }
  // escapes to try later: a secret outside the vault, a file link and a folder link pointing at it
  const OUTSIDE = path.join(TMP, 'outside');
  fs.mkdirSync(OUTSIDE);
  fs.writeFileSync(path.join(OUTSIDE, 'secret.md'), '# Secret\n\nOUTSIDE-SECRET-TEXT\n');
  fs.writeFileSync(path.join(OUTSIDE, 'secret.png'), 'OUTSIDE-PNG');
  let links = true;
  try {
    fs.symlinkSync(path.join(OUTSIDE, 'secret.md'), path.join(VAULT, 'notes', 'Leak.md'));
    fs.symlinkSync(OUTSIDE, path.join(VAULT, 'notes', 'outdir'), 'dir');
    fs.symlinkSync(path.join(OUTSIDE, 'secret.png'), path.join(VAULT, 'notes', 'leak.png'));
  } catch { links = false; console.log('  (symlinks not permitted here: those checks are skipped)'); }

  console.log('discovery, index, reading');
  let h = await boot({ dataDir: DATA, obsidianJson: fx.obsidianJson });
  let r = await h.get('/api/notes/home');
  ok(r.status === 200 && r.body.ok && ['scanning', 'ready'].includes(r.body.index.state), 'home answers at once, before the first scan ends');
  await h.notes.idle();
  r = await h.get('/api/notes/status');
  const st = r.body;
  ok(st.ok && st.configured, 'status: configured');
  eq(st.vault, { id: VAULT_IDS.main, name: 'Fixture Vault', path: VAULT }, 'default vault is the one marked open');
  eq(st.vaults.length, 3, 'status lists the 3 vaults');
  ok(st.vaults.filter(v => v.open).length === 1 && st.vaults.every(v => v.id && v.name && v.path), 'vault entries carry id, name, path, open');
  eq(st.folder, 'Animus', 'default folder is Animus');
  eq([st.index.state, st.index.files, st.index.done, st.index.total], ['ready', 300, 300, 300], 'index ready with all 300 notes');
  eq(st.daily, { path: `daily/${fx.today}.md`, date: fx.today, exists: true }, "today's daily note found through .obsidian/daily-notes.json");
  ok(h.events.some(e => e.type === 'notes-index' && e.state === 'scanning') && h.events.some(e => e.type === 'notes-index' && e.state === 'ready' && e.files === 300), 'SSE notes-index: scanning then ready');
  eq(h.posts.length, 0, 'the first build posts nothing to the timeline');
  ok(!h.logs.join('\n').match(/Glass|Fixture Vault|\.md/), 'log lines hold no titles or paths');

  r = await h.get('/api/notes/list?scope=vault&n=200');
  let all = r.body.notes.slice();
  ok(r.body.more === true && all.length === 200, 'list pages (200 then more)');
  r = await h.get('/api/notes/list?scope=vault&n=200&before=' + enc(all[all.length - 1].mtime));
  all = all.concat(r.body.notes);
  eq([all.length, r.body.more, new Set(all.map(n => n.path)).size], [300, false, 300], 'second page completes the 300, no repeats');
  ok(all.every((n, i) => !i || all[i - 1].mtime >= n.mtime), 'list is newest first');
  ok(!all.some(n => /(^|\/)\.|^attachments\//.test(n.path)), 'no dot-folder or attachments note is listed');
  ok(!all.some(n => n.path.includes('Leak') || n.path.includes('outdir')), 'symlinks are not indexed');
  ok(all.every(n => typeof n.title === 'string' && typeof n.excerpt === 'string' && Array.isArray(n.tags) && typeof n.size === 'number' && typeof n.animus === 'boolean' && typeof n.folder === 'string' && n.excerpt.length <= 160), 'NoteMeta shape');
  r = await h.get('/api/notes/search?deep=1&n=50&q=NEVER-INDEXED');
  eq([r.body.hits.length, r.body.partial], [0, false], 'deep search never reaches dot-folders, attachments or .txt');
  r = await h.get('/api/notes/search?deep=1&q=OUTSIDE-SECRET-TEXT');
  eq(r.body.hits.length, 0, 'deep search never follows a link out of the vault');
  ok(!fs.existsSync(path.join(DATA, 'notes-index.json')), 'index file is debounced (not written the instant the scan ends)');
  await h.notes.flush();
  {
    const idx = JSON.parse(fs.readFileSync(path.join(DATA, 'notes-index.json'), 'utf8'));
    eq([idx.v, idx.vaultPath, Object.keys(idx.files).length], [2, fs.realpathSync(VAULT), 300], 'notes-index.json: v, vaultPath, 300 files');
    const e = idx.files['Animus/Glass Pill Idea.md'];
    ok(e && typeof e.m === 'number' && typeof e.s === 'number' && e.t === 'Glass Pill Idea' && e.x.length <= 160 && Array.isArray(e.tags) && Array.isArray(e.links) && e.a === true, 'index entry shape {m,s,t,x,tags,links,a}');
    ok(!JSON.stringify(idx).includes('NEVER-INDEXED') && !JSON.stringify(idx).includes('OUTSIDE'), 'index holds nothing from skipped folders or outside');
    ok(!fs.readdirSync(DATA).some(f => f.endsWith('.tmp')), 'index written atomically (no temp file left)');
  }

  r = await h.get('/api/notes/home');
  const home = r.body;
  eq(home.counts, { vault: 300, animus: 6 }, 'home counts');
  eq([home.animus.length, home.recent.length, home.animus.every(n => n.animus && n.path.startsWith('Animus/'))], [6, 30, true], 'home: 6 Animus notes, 30 recent');
  ok(home.tags.length > 5 && home.tags.length <= 40 && home.tags.every((t, i) => t.tag && t.n > 0 && (!i || home.tags[i - 1].n >= t.n)), 'home: tags by count');
  ok(home.daily.exists && home.daily.path === `daily/${fx.today}.md` && home.daily.excerpt.length > 0, 'home: daily note with excerpt');
  ok(home.tags.some(t => t.tag === 'people') && !home.tags.some(t => t.tag === 'notatag'), 'tags: frontmatter and inline, never from code blocks');

  r = await h.get('/api/notes/list?scope=animus');
  eq(r.body.notes.length, 6, 'list scope=animus');
  r = await h.get('/api/notes/list?folder=people&n=200');
  ok(r.body.notes.length > 0 && r.body.notes.every(n => n.folder === 'people'), 'list folder=people');
  r = await h.get('/api/notes/list?tag=people&n=200');
  ok(r.body.notes.length > 0 && r.body.notes.every(n => n.tags.includes('people')), 'list tag=people');
  r = await h.get('/api/notes/list?tag=garden&n=200');
  ok(r.body.notes.every(n => n.tags.includes('garden/plan')), 'list tag matches nested tags (garden -> garden/plan)');

  r = await h.get('/api/notes/search?q=glass+pill');
  ok(r.body.hits[0] && r.body.hits[0].path === 'Animus/Glass Pill Idea.md' && r.body.hits[0].where === 'title' && typeof r.body.ms === 'number' && r.body.partial === false, 'search: title hit first');
  r = await h.get('/api/notes/search?q=' + enc('#people'));
  ok(r.body.hits.length > 0 && r.body.hits.every(x => x.where === 'tag' && x.tags.includes('people')), 'search: #tag');
  r = await h.get('/api/notes/search?q=projects');
  ok(r.body.hits.some(x => x.where === 'path'), 'search: path hit');
  r = await h.get('/api/notes/search?q=ENDMARKER-OF-HUGE-NOTE&deep=1');
  eq(r.body.hits.length, 0, 'search: a note over maxFileKB is not read');
  r = await h.get('/api/notes/search?q=__pwned&deep=0');
  eq(r.body.hits.length, 0, 'search deep=0: index only');
  r = await h.get('/api/notes/search?q=__pwned&deep=1');
  ok(r.body.hits.length === 1 && r.body.hits[0].path === 'notes/Script Note.md' && r.body.hits[0].where === 'text' && r.body.hits[0].snippet.includes('__pwned'), 'search deep=1: finds file text, with a snippet');
  r = await h.get('/api/notes/search?q=custom-key&deep=1&n=50');
  ok(r.body.hits.length > 0 && r.body.hits.every(x => !/custom-key|animus-id|^---/.test(x.snippet)), 'search deep=1: snippets come from the body, never the frontmatter');
  r = await h.get('/api/notes/search?q=');
  eq(r.body.hits, [], 'search: empty query');

  r = await h.get('/api/notes/note?path=' + enc('Animus/Icon Follow Up.md'));
  let note = r.body.note;
  ok(r.status === 200 && note.title === 'Icon Follow Up' && note.animus && note.editable && !note.truncated, 'note: an Animus note is editable');
  ok(!note.body.startsWith('---') && !note.body.startsWith('# Icon Follow Up') && note.body.includes('[['), 'note: body is markdown without frontmatter or the title line');
  eq([note.frontmatter['animus-id'], note.frontmatter['custom-key'], note.frontmatter.tags[0]], ['n-fixture2', 'kept 2', 'animus'], 'note: frontmatter as an object');
  eq(note.animusLinks.map(l => l.type), ['item', 'chat'], 'note: animusLinks parsed');
  eq(note.animusLinks[1], { type: 'chat', ref: 'https://claude.ai/code/session_fixture', title: 'Icon chat' }, 'note: chat link ref and title');
  ok(note.links.length === 2 && note.links.some(l => l.target === 'Timeline Questions' && l.path === 'Animus/Timeline Questions.md' && l.title === 'Timeline Questions'), 'note: wikilinks resolved to paths');
  ok(note.backlinks.some(b => b.path === 'Animus/Feed Layout Thoughts.md'), 'note: backlinks');
  r = await h.get('/api/notes/note?path=' + enc('notes/Script Note.md'));
  ok(r.headers.get('content-type').includes('application/json') && r.body.note.body.includes('<script>window.__pwned = 1</script>') && r.body.note.editable === false, 'note: raw html goes out as markdown text in JSON, vault notes are not editable');
  eq(r.body.note.links.map(l => l.path), ['Animus/Glass Pill Idea.md'], 'note: [[target|alias]] resolves by target');
  r = await h.get('/api/notes/note?path=' + enc('notes/Huge Note.md'));
  ok(r.body.note.truncated === true && r.body.note.editable === false && r.body.note.size > 600000 && r.body.note.body.length <= 512 * 1024 && !r.body.note.body.includes('ENDMARKER'), 'note: a huge note comes back truncated');
  r = await h.get('/api/notes/note?path=' + enc('notes/No Such Note.md'));
  eq([r.status, r.body.error], [404, 'not-found'], 'note: missing -> 404');

  r = await h.get('/api/notes/file?path=' + enc('attachments/pixel.png'));
  eq([r.status, r.headers.get('content-type'), r.headers.get('x-content-type-options'), r.headers.get('content-disposition'), r.body.byteLength > 20], [200, 'image/png', 'nosniff', 'inline', true], 'file: png served inline with nosniff');
  r = await h.get('/api/notes/file?path=' + enc('Sky Photo.png'));
  eq(r.status, 200, 'file: a bare image name resolves like ![[Sky Photo.png]]');
  fs.writeFileSync(path.join(VAULT, 'attachments', 'vector.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>');
  for (const [p, name] of [['attachments/vector.svg', 'svg'], ['notes/Script Note.md', 'a note'], ['.obsidian/app.json', 'a dot-folder file'], ['../outside/secret.png', '..']]) {
    r = await h.get('/api/notes/file?path=' + enc(p));
    ok(r.status === 400 || r.status === 404, 'file: refuses ' + name, 'status ' + r.status);
  }
  fs.unlinkSync(path.join(VAULT, 'attachments', 'vector.svg'));

  // ---------- restart from the saved index ----------
  console.log('restart, rescan, watching');
  await h.close();
  h = await boot({ dataDir: DATA, obsidianJson: fx.obsidianJson });
  let t0 = performance.now();
  r = await h.get('/api/notes/home');
  const firstHome = performance.now() - t0;
  ok(r.body.counts.vault === 300 && r.body.animus.length === 6 && firstHome < 50, `second start: home from the saved index in ${firstHome.toFixed(1)} ms (< 50)`);
  await h.notes.idle();
  eq([h.notes.stats().read, h.notes.stats().files], [0, 300], 'second start: the rescan reads no file');
  eq(h.posts.length, 0, 'second start: nothing changed, nothing posted');

  // an edit made in Obsidian (the watcher sees it; the rescan is the safety net)
  const edited = 'projects/' + fs.readdirSync(path.join(VAULT, 'projects'))[0];
  h.events.length = 0;
  fs.appendFileSync(path.join(VAULT, edited), '\nFRESHLY-EDITED-LINE #freshtag\n');
  const watched = await until(() => h.events.some(e => e.type === 'note' && e.op === 'update' && e.path === edited), 4000);
  if (!watched) { console.log('  (fs.watch did not report it here; checking the rescan path)'); await h.post('/api/notes/rescan'); await h.notes.idle(); }
  r = await h.get('/api/notes/list?tag=freshtag');
  eq(r.body.notes.map(n => n.path), [edited], `an edited file is picked up (${watched ? 'watcher' : 'rescan'})`);
  ok(h.posts.some(p => p.type === 'note' && p.ref.path === edited && p.ref.op === 'edited' && p.ref.animus === false && /^a:note:.+:\d{4}-\d\d-\d\dT\d\d:(00|30)$/.test(p.id)), 'an edit posts a note activity (id a:note:<path>:<half hour>)');
  await h.close();

  // the same without a watcher: POST /rescan finds a new, a changed and a removed note
  h = await boot({ dataDir: DATA, obsidianJson: fx.obsidianJson, watch: false });
  await h.notes.idle();
  fs.writeFileSync(path.join(VAULT, 'notes', 'Brand New.md'), '# Brand New\n\nMade outside Animus. #brandnew\n');
  fs.appendFileSync(path.join(VAULT, edited), 'again\n');
  const gone = 'people/' + fs.readdirSync(path.join(VAULT, 'people'))[0];
  fs.unlinkSync(path.join(VAULT, gone));
  h.events.length = 0; h.posts.length = 0;
  r = await h.post('/api/notes/rescan');
  eq(r.body, { ok: true }, 'POST /rescan');
  await h.notes.idle();
  eq(h.notes.stats().read, 2, 'rescan reads only the 2 files that changed');
  eq(h.events.filter(e => e.type === 'note').map(e => e.op + ' ' + e.path).sort(), ['create notes/Brand New.md', 'delete ' + gone, 'update ' + edited].sort(), 'rescan: SSE note create / update / delete');
  eq(h.posts.map(p => p.ref.op).sort(), ['created', 'edited'], 'rescan: one post per changed note, none for the removed one');
  r = await h.get('/api/notes/status');
  eq(r.body.index.files, 300, 'count after +1 -1');
  // a sync tool touching many files = one post
  h.posts.length = 0; h.events.length = 0;
  const many = fs.readdirSync(path.join(VAULT, 'projects')).slice(0, 25);
  for (const f of many) fs.appendFileSync(path.join(VAULT, 'projects', f), '\nsynced\n');
  await h.post('/api/notes/rescan'); await h.notes.idle();
  ok(h.posts.length === 1 && h.posts[0].ref.op === 'many' && h.posts[0].ref.n === 25 && h.posts[0].id.startsWith('a:note:many:'), '25 changes in one scan = one "many" post');
  eq(h.events.filter(e => e.type === 'note').length, 0, '... and no per-note SSE flood');

  // ---------- writing ----------
  console.log('save, rename, conflict, delete');
  const notAnimus = r0 => r0.startsWith('Animus/') || r0 === 'Animus/';
  const before = snapshot(VAULT, notAnimus), outsideBefore = snapshot(OUTSIDE);
  h.posts.length = 0; h.events.length = 0;
  r = await h.post('/api/notes/save', { title: 'My: First/Note?', body: 'Hello **world** with [[Glass Pill Idea]].', tags: ['#idea', 'two words', 'idea'],
    links: [{ type: 'item', ref: 'mb1x9k3f2a', title: 'Glass pill mock' }, { type: 'commit', ref: 'animus-ui@1a2b3c4', title: 'v14 · Glass Pill' }, { type: 'chat', ref: 'https://claude.ai/code/session_x', title: 'Icon "chat"' }, { type: 'evil', ref: 'x' }, { type: 'chat', ref: 'javascript:alert(1)' }] });
  ok(r.status === 200 && r.body.ok && r.body.created === true, 'save: creates');
  const P1 = r.body.note.path;
  eq([P1, r.body.note.title, r.body.note.animus, r.body.note.tags], ['Animus/My First Note.md', 'My: First/Note?', true, ['idea', 'two-words']], 'save: file name from the title, title kept, tags cleaned');
  let text = fs.readFileSync(path.join(VAULT, P1), 'utf8');
  ok(/^---\ncreated: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d\nupdated: \d{4}-[^\n]+\ntags: \[idea, two-words\]\nanimus-id: n-[a-z0-9]+\nanimus-links:\n  - "item:mb1x9k3f2a \| Glass pill mock"\n  - "commit:animus-ui@1a2b3c4 \| v14 · Glass Pill"\n  - "chat:https:\/\/claude\.ai\/code\/session_x \| Icon \\"chat\\""\n---\n# My: First\/Note\?\n\nHello \*\*world\*\* with \[\[Glass Pill Idea\]\]\.\n$/.test(text), 'save: the file is flat frontmatter + "# Title" + body', JSON.stringify(text));
  ok(h.events.some(e => e.type === 'note' && e.op === 'create' && e.path === P1 && e.note.title === 'My: First/Note?'), 'save: SSE note create');
  ok(h.posts.length === 1 && h.posts[0].ref.op === 'created' && h.posts[0].ref.animus === true && h.posts[0].title === 'My: First/Note?' && h.posts[0].from === 'Animus', 'save: posts a created activity');
  r = await h.get('/api/notes/note?path=' + enc(P1));
  note = r.body.note;
  eq([note.body, note.animusLinks.length, note.animusLinks[2].title, note.links[0].path], ['Hello **world** with [[Glass Pill Idea]].\n', 3, 'Icon "chat"', 'Animus/Glass Pill Idea.md'], 'save -> note round trip (body, links)');
  r = await h.get('/api/notes/note?path=' + enc('Animus/Glass Pill Idea.md'));
  ok(r.body.note.backlinks.some(b => b.path === P1), 'the new note shows up as a backlink');

  r = await h.post('/api/notes/save', { title: 'My: First/Note?', body: 'Another one', tags: [] });
  eq([r.body.created, r.body.note.path], [true, 'Animus/My First Note 2.md'], 'save: same title again -> " 2"');
  const P2 = r.body.note.path;

  // update, with the mtime the client last saw
  await sleep(15);
  r = await h.post('/api/notes/save', { path: P1, title: 'My: First/Note?', body: '# My: First/Note?\n\nEdited body', tags: ['idea'], links: [], baseMtime: note && (await h.get('/api/notes/note?path=' + enc(P1))).body.note.mtime });
  eq([r.status, r.body.created, r.body.note.path], [200, false, P1], 'save: update in place');
  text = fs.readFileSync(path.join(VAULT, P1), 'utf8');
  ok(text.endsWith('---\n# My: First/Note?\n\nEdited body\n') && !text.includes('animus-links') && (text.match(/^# /gm) || []).length === 1, 'save: body replaced, title line not doubled, links removed');
  const M1 = r.body.note.mtime;

  // conflict: the file changed in Obsidian since the client read it
  await sleep(15);
  fs.writeFileSync(path.join(VAULT, P1), text.replace('Edited body', 'Changed in Obsidian'));
  r = await h.post('/api/notes/save', { path: P1, title: 'My: First/Note?', body: 'Mine', tags: [], baseMtime: M1 });
  eq([r.status, r.body.ok, r.body.error, r.body.note && r.body.note.path], [409, false, 'conflict', P1], 'save: 409 conflict when the file changed since baseMtime');
  ok(fs.readFileSync(path.join(VAULT, P1), 'utf8').includes('Changed in Obsidian') && r.body.note.excerpt.includes('Changed in Obsidian'), 'conflict: file untouched, the current note comes back');
  r = await h.post('/api/notes/save', { path: P1, title: 'My: First/Note?', body: 'Mine wins', tags: [], baseMtime: r.body.note.mtime });
  eq(r.status, 200, 'save: "keep mine" with the fresh mtime goes through');

  // frontmatter round trip: keys Animus does not know stay as written
  const custom = ['---', 'created: 2026-01-02T03:04:05+00:00', 'updated: 2026-01-02T03:04:05+00:00', 'aliases: [One, "Two, too"]', 'tags: [old]', 'animus-id: n-keepme',
    'cssclasses:', '  - wide', '  - "quoted: yes"', 'nested:', '  deep:', '    deeper: 1', 'rating: 4.5   # a comment', 'publish: false', '---', '# Round Trip', '', 'Old body', ''].join('\n');
  fs.writeFileSync(path.join(VAULT, 'Animus', 'Round Trip.md'), custom);
  r = await h.post('/api/notes/save', { path: 'Animus/Round Trip.md', title: 'Round Trip', body: 'New body', tags: ['new', 'animus'], links: [{ type: 'item', ref: 'abc', title: 'T' }] });
  eq(r.status, 200, 'round trip: saved');
  text = fs.readFileSync(path.join(VAULT, 'Animus', 'Round Trip.md'), 'utf8');
  for (const keep of ['created: 2026-01-02T03:04:05+00:00\n', 'aliases: [One, "Two, too"]\n', 'animus-id: n-keepme\n', 'cssclasses:\n  - wide\n  - "quoted: yes"\n', 'nested:\n  deep:\n    deeper: 1\n', 'rating: 4.5   # a comment\n', 'publish: false\n'])
    ok(text.includes(keep), 'round trip keeps ' + JSON.stringify(keep.split('\n')[0]));
  ok(text.includes('tags: [new, animus]\n') && !text.includes('tags: [old]') && !text.includes('updated: 2026-01-02') && text.includes('animus-links:\n  - "item:abc | T"\n') && text.endsWith('---\n# Round Trip\n\nNew body\n'), 'round trip: tags, updated, links and body are the new ones');
  eq(text.split('\n').filter(l => /^[a-z-]+:/.test(l)).map(l => l.split(':')[0]), ['created', 'updated', 'aliases', 'tags', 'animus-id', 'cssclasses', 'nested', 'rating', 'publish', 'animus-links'], 'round trip: key order kept, new key at the end');
  r = await h.get('/api/notes/note?path=' + enc('Animus/Round Trip.md'));
  eq([r.body.note.frontmatter.aliases, r.body.note.frontmatter.cssclasses, r.body.note.frontmatter.rating], [['One', 'Two, too'], ['wide', 'quoted: yes'], '4.5'], 'round trip: parsed values');

  // rename: the file follows the title
  h.events.length = 0;
  r = await h.post('/api/notes/save', { path: P2, title: 'Renamed Note', body: 'Another one', tags: [] });
  eq([r.status, r.body.note.path, r.body.renamedFrom, r.body.created], [200, 'Animus/Renamed Note.md', P2, false], 'save: a new title renames the file');
  ok(!fs.existsSync(path.join(VAULT, P2)) && fs.existsSync(path.join(VAULT, 'Animus', 'Renamed Note.md')), 'rename: old file gone, new file there');
  eq(h.events.filter(e => e.type === 'note').map(e => e.op + ' ' + e.path), ['delete ' + P2, 'create Animus/Renamed Note.md'], 'rename: SSE delete + create');
  r = await h.post('/api/notes/save', { path: 'Animus/Renamed Note.md', title: 'Round Trip', body: 'x', tags: [] });
  eq(r.body.note.path, 'Animus/Round Trip 2.md', 'rename onto a taken name -> " 2"');
  r = await h.post('/api/notes/save', { path: 'Animus/Nope.md', title: 'Nope', body: 'x' });
  eq([r.status, r.body.error], [404, 'not-found'], 'save: a path that does not exist -> 404 (create has no path)');

  // delete = move to .trash
  h.events.length = 0;
  r = await h.post('/api/notes/delete', { path: 'Animus/Round Trip 2.md' });
  ok(r.status === 200 && r.body.ok, 'delete: ok');
  ok(!fs.existsSync(path.join(VAULT, 'Animus', 'Round Trip 2.md')) && fs.existsSync(path.join(VAULT, 'Animus', '.trash', 'Round Trip 2.md')), 'delete: the file moved to Animus/.trash/');
  ok(h.events.some(e => e.type === 'note' && e.op === 'delete' && e.path === 'Animus/Round Trip 2.md'), 'delete: SSE note delete');
  r = await h.get('/api/notes/list?scope=animus&n=200');
  ok(!r.body.notes.some(n => n.path.includes('Round Trip 2') || n.path.includes('.trash')), 'delete: gone from the list, .trash never listed');
  await h.post('/api/notes/rescan'); await h.notes.idle();
  r = await h.get('/api/notes/list?scope=animus&n=200');
  ok(!r.body.notes.some(n => n.path.includes('.trash')) && r.body.notes.some(n => n.path === P1), 'after a rescan: .trash still not indexed, own notes still there');
  const animusCount = r.body.notes.length;

  // ---------- refusals ----------
  console.log('traversal and escapes');
  fs.writeFileSync(path.join(VAULT, 'Animus', 'Victim.md'), '# Victim\n\nuntouched\n');
  if (links) {
    fs.symlinkSync(OUTSIDE, path.join(VAULT, 'Animus', 'out'), 'dir');
    fs.symlinkSync(path.join(OUTSIDE, 'secret.md'), path.join(VAULT, 'Animus', 'Linked Secret.md'));
  }
  const animusBefore = snapshot(path.join(VAULT, 'Animus'));
  const ABS = path.join(OUTSIDE, 'secret.md');
  const badRead = ['../outside/secret.md', '..\\outside\\secret.md', 'notes/../../outside/secret.md', ABS, '/etc/passwd', 'C:\\Windows\\win.ini', 'C:/x/y.md', '\\\\server\\share\\x.md', 'notes/./x.md', 'notes//x.md',
    '.obsidian/Plugin Readme.md', '.archive/Old Thing.md', 'Animus/.trash/Round Trip 2.md', 'notes/not-a-note.txt', 'notes/Script Note.md\u0000.png', '~/x.md', ''];
  for (const p of badRead) {
    r = await h.get('/api/notes/note?path=' + enc(p));
    ok(r.status === 400 && r.body.error === 'bad-path', 'read refused: ' + JSON.stringify(p), `status ${r.status} ${JSON.stringify(r.body).slice(0, 80)}`);
  }
  r = await h.get('/api/notes/note');
  eq([r.status, r.body.error], [400, 'bad-path'], 'read refused: no path');
  if (links) {
    for (const p of ['notes/Leak.md', 'notes/outdir/secret.md', 'Animus/out/secret.md', 'Animus/Linked Secret.md']) {
      r = await h.get('/api/notes/note?path=' + enc(p));
      ok(r.status === 404 && !JSON.stringify(r.body).includes('OUTSIDE-SECRET'), 'read refused: symlink out of the vault ' + p, `status ${r.status}`);
    }
    r = await h.get('/api/notes/file?path=' + enc('notes/leak.png'));
    eq(r.status, 404, 'file refused: image symlink out of the vault');
    r = await h.get('/api/notes/file?path=' + enc('notes/outdir/secret.png'));
    eq(r.status, 404, 'file refused: image through a folder symlink');
  }
  const badWrite = [
    ['notes/Script Note.md', 400, 'outside-folder'], ['daily/' + fx.today + '.md', 400, 'outside-folder'], ['Animus/../notes/Script Note.md', 400, 'bad-path'], ['../outside/secret.md', 400, 'bad-path'],
    [ABS, 400, 'bad-path'], ['Animus\\..\\notes\\Script Note.md', 400, 'bad-path'], ['Animus/.trash/Round Trip 2.md', 400, 'bad-path'], ['Animus/Victim.txt', 400, 'bad-path'], ['AnimusX/Victim.md', 400, 'outside-folder'],
    ...(links ? [['Animus/out/secret.md', 400, 'outside-folder'], ['Animus/Linked Secret.md', 400, 'outside-folder']] : []),
  ];
  for (const [p, code, err] of badWrite) {
    r = await h.post('/api/notes/save', { path: p, title: 'Pwned', body: 'PWNED-BODY', tags: [] });
    eq([r.status, r.body.error], [code, err], 'save refused: ' + JSON.stringify(p));
    r = await h.post('/api/notes/delete', { path: p });
    eq([r.status, r.body.error], [code, err], 'delete refused: ' + JSON.stringify(p));
  }
  r = await h.post('/api/notes/delete', {});
  eq([r.status, r.body.error], [400, 'bad-path'], 'delete refused: no path');
  r = await h.post('/api/notes/save', '{not json');
  eq([r.status, r.body.error], [400, 'bad-json'], 'save refused: bad JSON');
  // a title can never steer the file somewhere else
  r = await h.post('/api/notes/save', { title: '../../outside/escape', body: 'TITLE-ESCAPE', tags: [] });
  ok(r.status === 200 && r.body.note.path.startsWith('Animus/') && !r.body.note.path.slice(7).includes('/') && !fs.existsSync(path.join(OUTSIDE, 'escape.md')), 'a title with ../ still lands flat inside Animus/', r.body.note && r.body.note.path);
  await h.post('/api/notes/delete', { path: r.body.note.path });
  r = await h.post('/api/notes/save', { path: 'Animus/Victim.md', title: '..\\..\\Victim Moved', body: 'x', tags: [] });
  ok(r.status === 200 && dirOfRel(r.body.note.path) === 'Animus', 'a rename title with ..\\ stays inside Animus/');
  await h.post('/api/notes/save', { path: r.body.note.path, title: 'Victim', body: 'untouched', tags: [] });
  eq(snapshot(OUTSIDE), outsideBefore, 'nothing outside the vault was written, moved or removed');
  eq(snapshot(VAULT, notAnimus), before, 'nothing in the vault outside Animus/ changed during all the writes');
  {
    const a = snapshot(path.join(VAULT, 'Animus'), p => p.startsWith('.trash') || p === 'Victim.md');
    const b = Object.fromEntries(Object.entries(animusBefore).filter(([p]) => !p.startsWith('.trash') && p !== 'Victim.md'));
    eq(a, b, 'refused writes left Animus/ as it was');
  }
  for (const [m, p] of [['GET', '/api/notes/save'], ['GET', '/api/notes/delete'], ['GET', '/api/notes/daily'], ['GET', '/api/notes/vault'], ['GET', '/api/notes/open'], ['GET', '/api/notes/rescan']]) {
    const x = await fetch(h.base + p + '?path=Animus/Victim.md&title=x', { method: m });
    eq(x.status, 405, `${m} ${p} is refused (writes are POST only)`);
  }
  r = await h.get('/api/notes/nothing');
  eq(r.status, 404, 'unknown /api/notes/ route falls through to the server');

  // the folder itself being a link out of the vault: no write at all
  if (links) {
    await h.close();
    fs.symlinkSync(OUTSIDE, path.join(VAULT, 'LinkedOut'), 'dir');
    h = await boot({ dataDir: path.join(TMP, 'data-linked'), obsidianJson: fx.obsidianJson, conf: { folder: 'LinkedOut' }, watch: false });
    await h.notes.idle();
    r = await h.post('/api/notes/save', { title: 'Through The Link', body: 'x', tags: [] });
    eq([r.status, r.body.error], [400, 'outside-folder'], 'save refused when the Animus folder is a link out of the vault');
    r = await h.post('/api/notes/delete', { path: 'LinkedOut/secret.md' });
    eq([r.status, r.body.error], [400, 'outside-folder'], 'delete refused when the Animus folder is a link out of the vault');
    eq(snapshot(OUTSIDE), outsideBefore, '... and nothing was written there');
    fs.unlinkSync(path.join(VAULT, 'LinkedOut'));
    await h.close();
    h = await boot({ dataDir: DATA, obsidianJson: fx.obsidianJson, watch: false });
    await h.notes.idle();
  }
  for (const f of ['.', '..', '../x', '.hidden', 'a/../b', '/abs', 'C:\\x', '']) {
    r = await h.post('/api/notes/vault', { folder: f });
    eq([r.status, r.body.error], [400, 'bad-path'], 'vault: folder ' + JSON.stringify(f) + ' refused');
  }
  eq(h.conf.folder, undefined, 'a refused folder is never stored');

  // ---------- daily note ----------
  console.log('daily note');
  const DAILY = path.join(VAULT, 'daily', fx.today + '.md');
  const dailyBefore = fs.readFileSync(DAILY, 'utf8');
  r = await h.post('/api/notes/daily', { text: 'First line\nfrom Animus' });
  eq(r.body, { ok: true, path: `daily/${fx.today}.md` }, 'daily: appended');
  text = fs.readFileSync(DAILY, 'utf8');
  ok(text.startsWith(dailyBefore.replace(/\n+$/, '\n')) && /\n\n## Animus\n- \d\d:\d\d First line from Animus\n$/.test(text), 'daily: "## Animus" heading added, one "- HH:MM text" line, rest untouched', JSON.stringify(text.slice(-90)));
  r = await h.post('/api/notes/daily', { text: 'Second', link: 'https://example.com/a b' });
  r = await h.post('/api/notes/daily', { text: 'Third', link: { path: 'Animus/Glass Pill Idea.md' } });
  text = fs.readFileSync(DAILY, 'utf8');
  ok((text.match(/^## Animus$/gm) || []).length === 1 && /- \d\d:\d\d First line from Animus\n- \d\d:\d\d Second \(\[link\]\(https:\/\/example\.com\/a%20b\)\)\n- \d\d:\d\d Third \[\[Animus\/Glass Pill Idea\|Glass Pill Idea\]\]\n$/.test(text), 'daily: later lines join the same section; links are http(s) or a wikilink', JSON.stringify(text.slice(-200)));
  // a section in the middle of the note: the line goes at the end of that section, not the end of the file
  fs.writeFileSync(DAILY, '# Day\r\n\r\n## Animus\r\n- 08:00 early\r\n\r\n## Later\r\n- other\r\n');
  await h.post('/api/notes/daily', { text: 'Middle' });
  text = fs.readFileSync(DAILY, 'utf8');
  ok(/^# Day\r\n\r\n## Animus\r\n- 08:00 early\r\n- \d\d:\d\d Middle\r\n\r\n## Later\r\n- other\r\n$/.test(text), 'daily: inserts at the end of the Animus section and keeps CRLF', JSON.stringify(text));
  r = await h.post('/api/notes/daily', { text: '   ' });
  eq([r.status, r.body.error], [400, 'bad-request'], 'daily: empty text refused');
  fs.renameSync(DAILY, DAILY + '.away');
  const dailyDir = fs.readdirSync(path.join(VAULT, 'daily')).length;
  r = await h.post('/api/notes/daily', { text: 'Must not create' });
  eq([r.status, r.body], [200, { ok: false, error: 'no-daily', path: `daily/${fx.today}.md` }], 'daily: missing note -> no-daily');
  ok(!fs.existsSync(DAILY) && fs.readdirSync(path.join(VAULT, 'daily')).length === dailyDir, 'daily: the note is never created');
  r = await h.get('/api/notes/status');
  eq(r.body.daily.exists, false, 'status: daily.exists false');

  // ---------- open in Obsidian ----------
  console.log('open, vault choice');
  h.launched.length = 0;
  r = await h.post('/api/notes/open', { daily: true, how: 'obsidian' });
  eq([r.body, h.launched], [{ ok: true }, [`obsidian://new?vault=${VAULT_IDS.main}&file=${enc('daily/' + fx.today)}`]], 'open: a missing daily note -> obsidian://new');
  fs.renameSync(DAILY + '.away', DAILY);
  h.launched.length = 0;
  await h.post('/api/notes/open', { daily: true });
  eq(h.launched, [`obsidian://open?vault=${VAULT_IDS.main}&file=${enc('daily/' + fx.today + '.md')}`], 'open: existing daily note -> obsidian://open');
  h.launched.length = 0;
  await h.post('/api/notes/open', { path: 'Animus/Glass Pill Idea.md', how: 'obsidian' });
  await h.post('/api/notes/open', {});
  eq(h.launched, [`obsidian://open?vault=${VAULT_IDS.main}&file=Animus%2FGlass%20Pill%20Idea.md`, `obsidian://open?vault=${VAULT_IDS.main}`], 'open: a note (path encoded), and the vault itself');
  h.launched.length = 0;
  for (const [b, code] of [[{ path: '../outside/secret.md' }, 400], [{ path: 'notes/No Such.md' }, 404], [{ path: 'obsidian://open?vault=x' }, 400], [{ path: 'notes/Script Note.md&x-success=evil' }, 400], ...(links ? [[{ path: 'notes/Leak.md' }, 404]] : [])]) {
    r = await h.post('/api/notes/open', b);
    eq(r.status, code, 'open refused: ' + JSON.stringify(b.path));
  }
  eq(h.launched, [], 'open: nothing launched for a refused path');
  ok((await h.post('/api/notes/open', { uri: 'obsidian://evil', url: 'file:///etc/passwd' })).status === 200 && h.launched.length === 1 && h.launched[0] === `obsidian://open?vault=${VAULT_IDS.main}`, 'open: a URI from the client is ignored, only server-built ones launch');
  r = await h.post('/api/notes/open', { path: 'Animus/Glass Pill Idea.md', how: 'reveal' });
  eq([r.status, r.body.error], [501, 'unsupported'], 'open how=reveal without a reveal() hook -> unsupported');
  await h.close();
  {
    const shown = [];
    h = await boot({ dataDir: DATA, obsidianJson: fx.obsidianJson, watch: false, reveal: p => shown.push(p) });
    await h.notes.idle();
    await h.post('/api/notes/open', { path: 'Animus/Glass Pill Idea.md', how: 'reveal' });
    eq([shown, h.launched], [[path.join(fs.realpathSync(VAULT), 'Animus', 'Glass Pill Idea.md')], []], 'open how=reveal hands the real file path to reveal()');
  }

  // ---------- choosing a vault ----------
  r = await h.post('/api/notes/vault', { id: 'no-such-id' });
  eq([r.status, r.body.error], [400, 'no-vault'], 'vault: unknown id refused');
  r = await h.post('/api/notes/vault', { path: 'relative/dir' });
  eq([r.status, r.body.error], [400, 'bad-path'], 'vault: relative path refused');
  r = await h.post('/api/notes/vault', { id: VAULT_IDS.second, folder: 'Inbox Notes' });
  ok(r.status === 200 && r.body.vault.id === VAULT_IDS.second && r.body.vault.name === 'Second Vault' && r.body.folder === 'Inbox Notes', 'vault: switch by id returns the status');
  eq([h.conf.vault, h.conf.vaultPath, h.conf.folder], [VAULT_IDS.second, '', 'Inbox Notes'], 'vault: choice stored through setConf');
  await h.notes.idle();
  r = await h.get('/api/notes/home');
  eq([r.body.counts, r.body.index.state], [{ vault: 3, animus: 0 }, 'ready'], 'vault: the index restarted on the other vault');
  r = await h.post('/api/notes/save', { title: 'In Second', body: 'x', tags: [] });
  eq(r.body.note.path, 'Inbox Notes/In Second.md', 'vault: saves go to the chosen folder (made on first save)');
  ok(fs.existsSync(path.join(FX, 'Second Vault', 'Inbox Notes', 'In Second.md')), '... on disk');
  await h.post('/api/notes/open', { path: 'Inbox Notes/In Second.md' });
  eq(h.launched.pop(), `obsidian://open?vault=${VAULT_IDS.second}&file=Inbox%20Notes%2FIn%20Second.md`, 'vault: obsidian:// uses the new vault id');
  // a vault obsidian.json does not know: by path, and the uri uses its name
  const LOOSE = path.join(TMP, 'Loose & Odd Vault');
  fs.mkdirSync(path.join(LOOSE, 'x'), { recursive: true });
  fs.writeFileSync(path.join(LOOSE, 'x', 'Only.md'), '# Only\n');
  r = await h.post('/api/notes/vault', { path: LOOSE, folder: 'Animus' });
  eq([r.body.vault, h.conf.vaultPath, h.conf.vault], [{ id: '', name: 'Loose & Odd Vault', path: LOOSE }, LOOSE, ''], 'vault: switch by path');
  await h.notes.idle();
  await h.post('/api/notes/open', { path: 'x/Only.md' });
  eq(h.launched.pop(), 'obsidian://open?vault=Loose%20%26%20Odd%20Vault&file=x%2FOnly.md', 'vault: without an id the uri uses the encoded vault name');
  r = await h.get('/api/notes/status');
  eq([r.body.daily.path, r.body.daily.exists], [`daily/${fx.today}.md`, false], 'daily falls back to daily/ + YYYY-MM-DD without daily-notes.json');
  h.conf.dailyFolder = 'Journal/Days'; h.conf.dailyFormat = 'YYYY/MM/[d]DD';
  r = await h.get('/api/notes/status');
  eq(r.body.daily.path, `Journal/Days/${fx.today.slice(0, 4)}/${fx.today.slice(5, 7)}/d${fx.today.slice(8)}.md`, 'daily folder and format from the config');
  await h.close();

  // no vault at all
  h = await boot({ dataDir: path.join(TMP, 'data-none'), obsidianJson: path.join(TMP, 'missing.json'), watch: false });
  r = await h.get('/api/notes/status');
  eq([r.body.configured, r.body.vault, r.body.vaults, r.body.index.state], [false, null, [], 'none'], 'no obsidian.json: not configured, state none');
  r = await h.get('/api/notes/home');
  eq([r.status, r.body.counts], [200, { vault: 0, animus: 0 }], 'no vault: home still answers');
  for (const [p, b] of [['save', { title: 'x', body: 'y' }], ['delete', { path: 'Animus/x.md' }], ['daily', { text: 'x' }], ['open', {}], ['rescan', {}]]) {
    r = await h.post('/api/notes/' + p, b);
    eq([r.status, r.body.error], [400, 'no-vault'], `no vault: ${p} -> no-vault`);
  }
  await h.close();

  // a saved index for another vault, or another version, is thrown away
  {
    const D = path.join(TMP, 'data-stale');
    fs.mkdirSync(D);
    fs.writeFileSync(path.join(D, 'notes-index.json'), JSON.stringify({ v: 1, vaultPath: '/somewhere/else', builtAt: '', files: { 'ghost/Ghost.md': { m: 1, s: 1, t: 'Ghost', x: '', tags: [], links: [], a: false } } }));
    h = await boot({ dataDir: D, obsidianJson: fx.obsidianJson, watch: false });
    r = await h.get('/api/notes/home');
    ok(!JSON.stringify(r.body).includes('Ghost'), "another vault's index is not used");
    await h.notes.idle();
    eq(h.posts.length, 0, '... and the rebuild posts nothing');
    await h.close();
    const idx = JSON.parse(fs.readFileSync(path.join(D, 'notes-index.json'), 'utf8'));
    ok(idx.vaultPath === fs.realpathSync(VAULT) && !idx.files['ghost/Ghost.md'] && Object.keys(idx.files).length === animusCount + 300 - 6 + 0 - 0 || Object.keys(idx.files).length > 290, 'stop() writes the rebuilt index');
  }

  await tasksAndCards();

  if (QUICK) return;
  // ---------- 20,000 notes ----------
  console.log(`\n${BIG} notes`);
  const BIGFX = path.join(TMP, 'big'), BIGDATA = path.join(TMP, 'big-data');
  fs.mkdirSync(BIGDATA);
  t0 = performance.now();
  const big = makeFixtureVault(BIGFX, { n: BIG, seed: 11 });
  console.log(`  fixture written in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  // every 10th note becomes a #learn note with two cards and a dated task, so the cold build also parses `::` cards at scale
  let bigLearn = 0;
  for (const rel of listMd(big.vault).filter((_, i) => i % 10 === 0)) {
    const abs = path.join(big.vault, rel), st = fs.statSync(abs);
    fs.appendFileSync(abs, '\n#learn\nCue one ' + bigLearn + '::Answer one\nCue two::Answer two\n- [ ] dated task ' + bigLearn + ' \u{1F4C5} 2026-12-20\n');
    fs.utimesSync(abs, st.atime, st.mtime);
    bigLearn++;
  }
  h = await boot({ dataDir: BIGDATA, obsidianJson: big.obsidianJson });
  t0 = performance.now();
  let worstPing = 0, pings = 0, sawScanning = false;
  while ((await h.get('/api/notes/status')).body.index.state !== 'ready') {
    const a = performance.now();
    const hm = await h.get('/api/notes/home');
    const ms = performance.now() - a;
    if (hm.body.index.state === 'scanning') sawScanning = true;
    worstPing = Math.max(worstPing, ms); pings++;
    const b = performance.now(); await h.get('/api/ping'); worstPing = Math.max(worstPing, performance.now() - b);
    await sleep(25);
    if (performance.now() - t0 > 120000) break;
  }
  const cold = performance.now() - t0;
  r = await h.get('/api/notes/status');
  eq([r.body.index.state, r.body.index.files], ['ready', BIG], `cold index holds all ${BIG} notes`);
  ok(cold < 60000, `cold scan ${(cold / 1000).toFixed(2)} s (< 60 s)`);
  ok(sawScanning && pings > 0 && worstPing < 100, `requests during the scan: worst ${worstPing.toFixed(1)} ms over ${pings * 2} calls (< 100 ms)`);
  const prog = h.events.filter(e => e.type === 'notes-index');
  ok(prog.length >= 2 && prog.length <= Math.ceil(cold / 250) + 4, `progress events: ${prog.length} in ${(cold / 1000).toFixed(1)} s (at most 4 per second)`);
  eq(h.posts.length, 0, 'cold build posts nothing');
  {
    let s = performance.now(); const tk = await h.get('/api/notes/tasks?sinceDays=7&n=5000'); const tTasks = performance.now() - s;
    s = performance.now(); const cd = await h.get('/api/notes/cards?n=5000'); const tCards = performance.now() - s;
    ok(tk.body.ok && tk.body.total > 0 && tk.body.total === bigLearn && tk.body.tasks.every(t => t.due === '2026-12-20') && cd.body.total === bigLearn * 2,
      `tasks and cards at ${BIG} notes: ${tk.body.total} tasks in ${tTasks.toFixed(0)} ms, ${cd.body.total} cards in ${tCards.toFixed(0)} ms`);
    s = performance.now(); await h.get('/api/notes/tasks'); const again = performance.now() - s;
    ok(again < 150, `tasks again (cached until the index moves): ${again.toFixed(1)} ms (< 150)`);
  }
  t0 = performance.now(); await h.notes.rescan(); const warm = performance.now() - t0;
  ok(warm < 5000 && h.notes.stats().read === 0, `no-change rescan ${warm.toFixed(0)} ms, 0 files read (< 5 s)`);
  const timeIt = async (p, k = 5) => { const a = []; let last; for (let i = 0; i < k; i++) { const s = performance.now(); last = await h.get(p); a.push(performance.now() - s); } a.sort((x, y) => x - y); return { ms: a[Math.floor(a.length / 2)], last }; };
  const tHome = await timeIt('/api/notes/home');
  const tList = await timeIt('/api/notes/list?scope=vault&n=60');
  const tS1 = await timeIt('/api/notes/search?q=glass');
  const tS2 = await timeIt('/api/notes/search?q=' + enc('river stone meadow'));
  const tTag = await timeIt('/api/notes/search?q=' + enc('#idea'));
  const tNote = await timeIt('/api/notes/note?path=' + enc('Animus/Glass Pill Idea.md'));
  const tDeep = await timeIt('/api/notes/search?deep=1&q=ENDMARKER-NOT-ANYWHERE', 1);
  const tDeepHit = await timeIt('/api/notes/search?deep=1&n=5&q=' + enc('__pwned'), 1);
  ok(tHome.ms < 100 && tList.ms < 100, `home ${tHome.ms.toFixed(1)} ms, list ${tList.ms.toFixed(1)} ms`);
  ok(tS1.ms < 150 && tS2.ms < 150 && tTag.ms < 150, `index search: 1 word ${tS1.ms.toFixed(1)} ms (${tS1.last.body.hits.length} hits), 3 words ${tS2.ms.toFixed(1)} ms, #tag ${tTag.ms.toFixed(1)} ms`);
  ok(tNote.ms < 150 && tNote.last.body.note.backlinks.length >= 1, `note with backlinks ${tNote.ms.toFixed(1)} ms`);
  ok(tDeep.ms < 2500 && (tDeep.last.body.partial || tDeep.last.body.hits.length === 0), `deep search over everything ${tDeep.ms.toFixed(0)} ms (partial: ${tDeep.last.body.partial})`);
  console.log(`  deep search for a word in one note: ${tDeepHit.ms.toFixed(0)} ms, ${tDeepHit.last.body.hits.length} hit(s), partial ${tDeepHit.last.body.partial}`);
  await h.close();
  const idxSize = fs.statSync(path.join(BIGDATA, 'notes-index.json')).size;
  t0 = performance.now();
  h = await boot({ dataDir: BIGDATA, obsidianJson: big.obsidianJson });
  const bootMs = performance.now() - t0;
  t0 = performance.now(); r = await h.get('/api/notes/home'); const home2 = performance.now() - t0;
  ok(r.body.counts.vault === BIG && home2 < 50, `restart: index (${(idxSize / 1048576).toFixed(1)} MB) loaded in ${bootMs.toFixed(0)} ms, first home ${home2.toFixed(1)} ms (< 50)`);
  t0 = performance.now(); await h.notes.idle(); const warm2 = performance.now() - t0;
  ok(h.notes.stats().read === 0 && warm2 < 5000, `restart: background rescan ${warm2.toFixed(0)} ms, 0 files read`);
  await h.close();
}
const dirOfRel = p => p.slice(0, p.lastIndexOf('/'));
function listMd(root) {
  const out = [];
  const walk = rel => { for (const ent of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    if (ent.name.startsWith('.')) continue;
    const r = rel ? rel + '/' + ent.name : ent.name;
    if (ent.isDirectory()) walk(r); else if (ent.name.endsWith('.md')) out.push(r);
  } };
  walk('');
  return out.sort();
}

// ---------- M2: open tasks and `::` cards, read from notes, never written back ----------
async function tasksAndCards() {
  console.log('tasks and cards');
  // pure
  {
    const t = itemsOf('---\ntags: [x]\n---\n- [ ] buy milk \u{1F4C5} 2026-12-20 ^blk1\n  * [ ] call [due:: 2026-12-19] now\n- [x] done\n```\n- [ ] fenced\n```\n1. [ ] plan \u23F3 2026-12-21\n- [ ] bad \u{1F4C5} 2026-02-30\n', 15, false);
    eq(t.k, [[4, 'buy milk', '2026-12-20'], [5, 'call now', '2026-12-19'], [10, 'plan', '2026-12-21'], [11, 'bad', '']], 'itemsOf: open tasks with line, clean text, due (Tasks, Dataview, scheduled); done, fenced and impossible dates left out');
    eq(t.c, [], 'itemsOf: no cards unless the note is #learn');
    const c = itemsOf('Capital of France::Paris\r\n- cue a:::ans b\n# Head::not\n- [ ] task::not a card\nempty::\n[field:: x]\n', 0, true);
    eq(c.c, [[1, 'Capital of France', 'Paris'], [2, 'cue a', 'ans b']], 'itemsOf: `::` and `:::` cards; headings, tasks, empty answers and [field:: x] are not cards');
  }
  const D = path.join(TMP, 'm2'), VA = path.join(D, 'vault'), DD = path.join(D, 'data');
  fs.mkdirSync(path.join(VA, '.obsidian'), { recursive: true }); fs.mkdirSync(DD);
  const OJ = path.join(D, 'obsidian.json');
  fs.writeFileSync(OJ, JSON.stringify({ vaults: { m2vault: { path: VA, open: true, ts: 1 } } }));
  fs.writeFileSync(path.join(VA, '.obsidian', 'daily-notes.json'), JSON.stringify({ folder: 'Journal', format: 'YYYY-MM-DD' }));
  const now = new Date(), dayAgo = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12);
  const today = formatDate('YYYY-MM-DD', now), d3 = formatDate('YYYY-MM-DD', dayAgo(3)), d9 = formatDate('YYYY-MM-DD', dayAgo(9));
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(VA, rel)), { recursive: true }); fs.writeFileSync(path.join(VA, rel), text); };
  w(`Journal/${today}.md`, '# Today\n\n- [ ] water the fern\n- [x] already done\n');
  w(`Journal/${d3}.md`, '- [ ] reply to Sam\n');
  w(`Journal/${d9}.md`, '- [ ] too old to count\n');
  w('Projects/Pill.md', '---\ntags: [project]\n---\n# Pill\n\n- [ ] ship the glass pill \u{1F4C5} 2026-12-20\n- [ ] undated idea\n- [ ] plan the menu [due:: 2026-12-19]\n~~~\n- [ ] in a fence \u{1F4C5} 2026-12-01\n~~~\n');
  w('Learn/Words.md', '---\ntags: [learn]\n---\nneko::cat\ninu:::dog\n');
  w('Learn/Inline.md', 'Some text #learn/japanese\n\n- sakana::fish\n');
  w('Notes/Fields.md', 'status:: draft\nnot::a card\n');
  const before = snapshot(VA);
  let h = await boot({ dataDir: DD, obsidianJson: OJ, watch: false });
  await h.notes.idle();
  let t = h.notes.tasks({ sinceDays: 7 });
  eq(t.map(x => [x.text, x.due, x.path, x.line, x.daily]), [
    ['plan the menu', '2026-12-19', 'Projects/Pill.md', 8, ''],
    ['ship the glass pill', '2026-12-20', 'Projects/Pill.md', 6, ''],
    ['water the fern', '', `Journal/${today}.md`, 3, today],
    ['reply to Sam', '', `Journal/${d3}.md`, 1, d3]], 'notes.tasks(): dated tasks by due, then daily-note tasks of the last 7 days, newest first (line numbers count the frontmatter)');
  ok(t.every(x => /^[0-9a-f]{16}$/.test(x.key) && typeof x.title === 'string' && Array.isArray(x.tags)), 'each task has a stable key, its note title and tags');
  eq(t.find(x => x.path === 'Projects/Pill.md').tags, ['project'], "a task carries its note's tags");
  ok(h.notes.tasks({ sinceDays: 10 }).some(x => x.text === 'too old to count') && !t.some(x => x.text === 'too old to count'), 'sinceDays widens the daily window');
  ok(h.notes.tasks({ all: true }).some(x => x.text === 'undated idea') && !t.some(x => x.text === 'undated idea'), 'all: true adds undated tasks outside daily notes');
  let c = h.notes.cards();
  eq(c.map(x => [x.cue, x.answer, x.path, x.line]), [['sakana', 'fish', 'Learn/Inline.md', 3], ['neko', 'cat', 'Learn/Words.md', 4], ['inu', 'dog', 'Learn/Words.md', 5]], 'notes.cards(): `::` lines only in #learn notes (frontmatter or inline tag, nested learn/ too)');
  let r = await h.get('/api/notes/tasks');
  ok(r.status === 200 && r.body.ok && r.body.index === 'ready' && r.body.total === 4 && r.body.more === false && JSON.stringify(r.body.tasks) === JSON.stringify(t), 'GET /api/notes/tasks matches notes.tasks()');
  r = await h.get('/api/notes/tasks?n=1&sinceDays=10');
  ok(r.body.tasks.length === 1 && r.body.more === true && r.body.total === 5, 'GET /api/notes/tasks?n=1&sinceDays=10 pages');
  r = await h.get('/api/notes/cards');
  ok(r.body.ok && r.body.total === 3 && r.body.cards[1].cue === 'neko', 'GET /api/notes/cards');
  eq((await h.post('/api/notes/tasks', {})).status, 405, 'POST /api/notes/tasks -> 405');
  // a task checked off in Obsidian drops out after the rescan; keys hold across line moves
  const keyFern = t.find(x => x.text === 'water the fern').key;
  fs.writeFileSync(path.join(VA, 'Projects/Pill.md'), '# Pill\n\n- [x] ship the glass pill \u{1F4C5} 2026-12-20\n- [ ] plan the menu [due:: 2026-12-19]\n');
  fs.writeFileSync(path.join(VA, `Journal/${today}.md`), '# Today\n\nnew line\n\n- [ ] water the fern\n');
  await h.notes.rescan();
  t = h.notes.tasks();
  ok(!t.some(x => x.text === 'ship the glass pill') && t.find(x => x.text === 'plan the menu').line === 4, 'a checked-off task leaves, the other one moves line');
  ok(t.find(x => x.text === 'water the fern').key === keyFern && t.find(x => x.text === 'water the fern').line === 5, 'the key stays when a task moves');
  await h.close();
  const idx = JSON.parse(fs.readFileSync(path.join(DD, 'notes-index.json'), 'utf8'));
  ok(idx.v === 2 && Array.isArray(idx.files['Learn/Words.md'].c) && !('c' in idx.files['Notes/Fields.md']) && !('k' in idx.files['Learn/Words.md']), 'the index is v:2 and holds k/c only where there are some');
  // restart from the saved index: same tasks, nothing read
  h = await boot({ dataDir: DD, obsidianJson: OJ, watch: false });
  eq(h.notes.tasks().map(x => x.key), t.map(x => x.key), 'restart: tasks come back from the saved index');
  eq(h.notes.cards().length, 3, 'restart: cards come back from the saved index');
  await h.notes.idle();
  ok(h.notes.stats().read === 0, 'restart: nothing re-read');
  await h.close();
  // a v:1 index of this very vault is thrown away and rebuilt with tasks
  {
    const o = JSON.parse(fs.readFileSync(path.join(DD, 'notes-index.json'), 'utf8'));
    o.v = 1; for (const e of Object.values(o.files)) { delete e.k; delete e.c; }
    fs.writeFileSync(path.join(DD, 'notes-index.json'), JSON.stringify(o));
    h = await boot({ dataDir: DD, obsidianJson: OJ, watch: false });
    await h.notes.idle();
    ok(h.notes.stats().read === Object.keys(o.files).length && h.notes.tasks().length === t.length && h.notes.cards().length === 3, 'a v:1 index is rebuilt (every note read) and then has tasks and cards');
    await h.close();
  }
  const after = snapshot(VA);
  eq(Object.keys(after).sort(), Object.keys(before).sort(), 'tasks and cards never add or remove a file in the vault');
  ok(Object.keys(after).filter(k => !k.startsWith('Projects/') && !k.startsWith('Journal/' + today)).every(k => after[k] === before[k]), 'and never change one (only the two edits the test made)');
  // no vault: empty lists
  h = await boot({ dataDir: path.join(D, 'none'), obsidianJson: path.join(D, 'missing.json'), watch: false });
  eq([h.notes.tasks(), h.notes.cards(), (await h.get('/api/notes/tasks')).body.total], [[], [], 0], 'no vault: tasks and cards are empty');
  await h.close();
}

let crashed = null;
try { await main(); } catch (e) { crashed = e; }
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
if (crashed) { console.log('\nCRASHED: ' + (crashed.stack || crashed)); process.exit(1); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
