// Makes a synthetic Obsidian vault for tests and screenshots. Nothing here comes from a real vault: every word is
// drawn from the list below with a seeded generator, so the same arguments always give the same files.
//
//   node showcase/tools/make-fixture-vault.mjs <dir> [--n 300] [--seed 7] [--today 2026-12-18]
//
// Writes:
//   <dir>/obsidian.json                 3 vaults (ids below), "Fixture Vault" is the open one
//   <dir>/Fixture Vault/                the main vault, exactly --n indexable notes:
//       notes/ (with topic subfolders)  projects/  people/  daily/ (30 days ending --today)  Animus/ (6 own notes)
//       attachments/  (2 png + 1 .md that must never be indexed)
//       .obsidian/ .archive/ .smart-env/ .tools/   (dot-folders with .md files that must never be indexed)
//       notes/Script Note.md  (raw <script> and <img onerror> in the body)   notes/Huge Note.md  (about 700 KB)
//   <dir>/Second Vault/  <dir>/Third Vault/   (3 notes each)
//
// No npm dependencies. Also usable as a module: makeFixtureVault(dir, { n, seed, today }) -> { vault, obsidianJson, ... }.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORDS = ('amber anchor april arc atlas aurora basin beacon birch bloom breeze bridge brook canvas cedar chalk cinder cloud ' +
  'cobalt comet coral cove crest crystal dawn delta drift dune echo ember fable fern field flint fjord forest frost garden glade ' +
  'glass glow granite grove harbor haze hollow horizon indigo iris island ivory jade juniper kelp lake lantern larch ledge lilac ' +
  'linen lumen maple marble meadow mesa mist moss nectar north oak ocean olive opal orbit orchard pearl pebble pine plume pond ' +
  'prairie prism quartz quill rain reed ridge river sage sand shadow shell shore silver sky slate snow spruce stone stream summit ' +
  'thistle tide timber trail tundra valley velvet violet wave willow winter wren zenith').split(' ');
const TAGS = ['idea', 'project', 'reading', 'meeting', 'todo', 'design', 'research', 'draft', 'reference', 'journal', 'animus', 'music', 'garden/plan', 'work/q4'];
const TOPICS = ['design', 'research', 'reading', 'systems', 'sketches', 'archive'];
const NAMES = ['Ada Fern', 'Bo Larch', 'Cy Marble', 'Di Quill', 'Eli Reed', 'Fay Slate', 'Gus Thistle', 'Hal Wren', 'Ivy Zenith', 'Jo Cinder'];

export const VAULT_IDS = { main: 'f1x7ure0a1b2c3d4', second: '5ec0nd00a1b2c3d4', third: '7h1rd000a1b2c3d4' };
// a valid 1x1 png
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const cap = s => s[0].toUpperCase() + s.slice(1);

export function makeFixtureVault(dir, { n = 300, seed = 7, today = '' } = {}) {
  n = Math.max(60, Math.floor(n));
  const rnd = mulberry32(seed);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const words = k => Array.from({ length: k }, () => pick(WORDS)).join(' ');
  const sentence = () => cap(words(int(6, 14))) + '.';
  const para = () => Array.from({ length: int(2, 5) }, sentence).join(' ');

  const base = today ? new Date(today + 'T12:00:00') : new Date();
  base.setHours(12, 0, 0, 0);
  const vault = path.join(dir, 'Fixture Vault');
  fs.mkdirSync(vault, { recursive: true });
  const made = new Set();
  let count = 0;
  const titles = [];                                   // titles that exist, for wikilinks
  const write = (rel, text, minsAgo) => {
    const abs = path.join(vault, rel);
    const d = path.dirname(abs);
    if (!made.has(d)) { fs.mkdirSync(d, { recursive: true }); made.add(d); }
    fs.writeFileSync(abs, text);
    if (minsAgo != null) { const t = new Date(base.getTime() - minsAgo * 60000); fs.utimesSync(abs, t, t); }
  };
  const note = (rel, text, minsAgo) => { write(rel, text, minsAgo); count++; };
  const uniq = new Set();
  const title = () => { for (;;) { const t = cap(words(int(2, 3))); if (!uniq.has(t.toLowerCase())) { uniq.add(t.toLowerCase()); return t; } } };
  const body = (t, { tags = true, links = true } = {}) => {
    const out = [];
    if (tags && rnd() < 0.5) out.push('---', `tags: [${[pick(TAGS), pick(TAGS)].filter((x, i, a) => a.indexOf(x) === i).join(', ')}]`, `created: ${ymd(base)}`, '---');
    out.push('# ' + t, '', para(), '');
    if (links && titles.length) { const k = int(0, 3); for (let i = 0; i < k; i++) out.push(`See [[${pick(titles)}]] about ${words(3)}.`); if (k) out.push(''); }
    if (rnd() < 0.4) out.push('## ' + cap(words(2)), '', '- ' + sentence(), '- ' + sentence(), '- [ ] ' + sentence(), '');
    if (rnd() < 0.35) out.push(`${cap(words(4))} #${pick(TAGS)} ${words(3)}.`, '');
    if (rnd() < 0.15) out.push('```js', 'const x = 1; // #notatag [[Not A Link]]', '```', '');
    out.push(para(), '');
    return out.join('\n');
  };

  // ---- fixed notes (always present, counted in n) ----
  const SPECIAL = 8;                                   // 6 Animus + script + huge
  const nDaily = 30, nPeople = Math.max(5, Math.min(NAMES.length * 40, Math.round(n * 0.08)));
  const rest = n - SPECIAL - nDaily - nPeople;
  const nProjects = Math.round(rest * 0.25), nNotes = rest - nProjects;
  const span = Math.max(n * 7, 60 * 24 * 40);          // minutes: notes spread over the past

  for (let i = 0; i < nNotes; i++) {
    const t = title();
    const sub = rnd() < 0.6 ? pick(TOPICS) + '/' : '';
    const deep = sub && rnd() < 0.2 ? cap(pick(WORDS)) + '/' : '';
    note(`notes/${sub}${deep}${t}.md`, body(t), 30 + Math.floor(rnd() * span));
    titles.push(t);
  }
  for (let i = 0; i < nProjects; i++) {
    const t = 'Project ' + title();
    note(`projects/${t}.md`, body(t), 30 + Math.floor(rnd() * span));
    titles.push(t);
  }
  for (let i = 0; i < nPeople; i++) {
    const t = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (Math.floor(i / NAMES.length) + 1) : '');
    note(`people/${t}.md`, `---\ntags: [people]\nrole: ${pick(WORDS)} keeper\n---\n# ${t}\n\n${para()}\n\nWorks on [[${pick(titles)}]].\n`, 30 + Math.floor(rnd() * span));
    titles.push(t);
  }
  for (let i = 0; i < nDaily; i++) {
    const d = new Date(base.getTime() - i * 86400000);
    const lines = [`# ${ymd(d)}`, '', '- ' + sentence(), `- Looked at [[${pick(titles)}]]`, '- ' + sentence(), ''];
    if (i === 1) lines.push('## Animus', '- 09:10 ' + sentence(), '', '## Later', '- ' + sentence(), '');
    note(`daily/${ymd(d)}.md`, lines.join('\n'), i * 1440 + 20);
  }
  // Animus's own notes (the format notes.mjs writes)
  const iso = minsAgo => { const d = new Date(base.getTime() - minsAgo * 60000); const off = -d.getTimezoneOffset(), s = off < 0 ? '-' : '+', a = Math.abs(off);
    return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`; };
  const animusTitles = ['Glass Pill Idea', 'Feed Layout Thoughts', 'Icon Follow Up', 'Timeline Questions', 'Quiet Sounds', 'Reading List'];
  animusTitles.forEach((t, i) => {
    const m = 5 + i * 37;
    note(`Animus/${t}.md`, ['---', `created: ${iso(m + 60)}`, `updated: ${iso(m)}`, `tags: [animus, ${pick(TAGS.slice(0, 6))}]`, `animus-id: n-fixture${i}`,
      'animus-links:', `  - "item:fx${i}a1b2c3 | ${cap(words(3))}"`, ...(i % 2 ? [`  - "commit:animus-ui@${(0x1a2b3c4 + i).toString(16)} | v${10 + i} · ${cap(words(2))}"`] : []),
      ...(i === 2 ? ['  - "chat:https://claude.ai/code/session_fixture | Icon chat"'] : []),
      `custom-key: kept ${i}`, '---', '# ' + t, '', para(), '', `Links to [[${titles[i]}]] and [[${animusTitles[(i + 1) % animusTitles.length]}]].`, ''].join('\n'), m);
    titles.push(t);
  });
  note('notes/Script Note.md', ['# Script Note', '', 'Raw html below must show as text, never run.', '', '<script>window.__pwned = 1</script>', '',
    '<img src=x onerror="window.__pwned = 2">', '', '[bad](javascript:alert(1)) and [[Glass Pill Idea|<b>bold</b>]].', ''].join('\n'), 90);
  {
    const chunk = [];
    let size = 0;
    while (size < 700 * 1024) { const p = para(); chunk.push(p, ''); size += p.length + 2; }
    note('notes/Huge Note.md', '# Huge Note\n\n' + chunk.join('\n') + '\nENDMARKER-OF-HUGE-NOTE\n', 200);
  }

  // ---- things that must never be indexed ----
  write('attachments/pixel.png', PNG);
  write('attachments/Sky Photo.png', PNG);
  write('attachments/Attachment Text.md', '# Attachment Text\n\nNEVER-INDEXED attachments marker.\n');
  write('.obsidian/daily-notes.json', JSON.stringify({ folder: 'daily', format: 'YYYY-MM-DD' }));
  write('.obsidian/app.json', '{}');
  write('.obsidian/Plugin Readme.md', '# Plugin Readme\n\nNEVER-INDEXED obsidian marker.\n');
  write('.archive/Old Thing.md', '# Old Thing\n\nNEVER-INDEXED archive marker.\n');
  write('.smart-env/Embedding Cache.md', '# Embedding Cache\n\nNEVER-INDEXED smart-env marker.\n');
  write('.tools/Tool Notes.md', '# Tool Notes\n\nNEVER-INDEXED tools marker.\n');
  write('notes/not-a-note.txt', 'NEVER-INDEXED txt marker.\n');

  // ---- the two other vaults + obsidian.json ----
  const others = [['Second Vault', VAULT_IDS.second], ['Third Vault', VAULT_IDS.third]];
  for (const [name] of others) {
    const v = path.join(dir, name);
    fs.mkdirSync(path.join(v, 'notes'), { recursive: true });
    for (let i = 0; i < 3; i++) { const t = cap(words(2)); fs.writeFileSync(path.join(v, 'notes', t + '.md'), `# ${t}\n\n${para()}\n`); }
  }
  const obsidianJson = path.join(dir, 'obsidian.json');
  fs.writeFileSync(obsidianJson, JSON.stringify({ vaults: {
    [VAULT_IDS.second]: { path: path.join(dir, 'Second Vault'), ts: 1765000000000 },
    [VAULT_IDS.main]: { path: vault, ts: 1766000000000, open: true },
    [VAULT_IDS.third]: { path: path.join(dir, 'Third Vault'), ts: 1764000000000 },
  } }, null, 1));
  return { dir, vault, obsidianJson, n: count, ids: VAULT_IDS, today: ymd(base), animusTitles, sampleTitle: titles[0] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const dir = a.find((x, i) => !x.startsWith('--') && !(i > 0 && a[i - 1].startsWith('--')));
  if (!dir) { console.error('usage: node make-fixture-vault.mjs <dir> [--n 300] [--seed 7] [--today YYYY-MM-DD]'); process.exit(2); }
  const t0 = Date.now();
  const r = makeFixtureVault(path.resolve(dir), { n: Number(opt('n', 300)), seed: Number(opt('seed', 7)), today: opt('today', '') });
  console.log(`vault         ${r.vault}\nnotes         ${r.n}\nobsidian.json ${r.obsidianJson}   (set ANIMUS_OBSIDIAN_JSON to this)\ntook          ${Date.now() - t0} ms`);
}
