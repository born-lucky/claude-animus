// Animus side of instant commands. Idempotent. node patch-animus.mjs <showcaseDir> [--check]
//  - changes.mjs deliver(): passes the hub's instant answer ({instant, say}) back to the page
//  - ui/parts/talk.js: a typed command shows her short line at once (S.line = r.say)
//  - ui/parts/talkbtn.js (new) + one script tag in ui/index.html: "Talk to Anima" button in the header of every section
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = process.argv[2]; const check = process.argv.includes('--check')
if (!dir || !existsSync(join(dir, 'changes.mjs'))) { console.error('usage: node patch-animus.mjs <showcaseDir> [--check]'); process.exit(2) }
const here = dirname(fileURLToPath(import.meta.url)), MARK = 'INSTANT-1'
const F = { c: join(dir, 'changes.mjs'), t: join(dir, 'ui', 'parts', 'talk.js'), i: join(dir, 'ui', 'index.html') }
const txt = Object.fromEntries(Object.entries(F).map(([k, f]) => [k, readFileSync(f, 'utf8')]))
const has = Object.fromEntries(Object.entries(txt).map(([k, s]) => [k, s.includes(MARK)]))
if (check) { console.log(JSON.stringify(has)); process.exit(Object.values(has).every(Boolean) ? 0 : 1) }
const rep = (s, a, b, what) => { if (!s.includes(a)) { console.error('anchor not found: ' + what); process.exit(3) } return s.replace(a, b) }
const bak = f => copyFileSync(f, f.replace(/(\.\w+)$/, '.before-instant$1'))
if (!has.c) { bak(F.c); writeFileSync(F.c, rep(txt.c, "{ ok: true, to: 'anima', text } };", "{ ok: true, to: 'anima', text, ...(r.j && r.j.instant ? { instant: true, say: r.j.say || '' } : {}) } };   // " + MARK, 'deliver')) }
if (!has.t) { bak(F.t); writeFileSync(F.t, rep(txt.t, "S.heard = text; S.heardVia = 'typed'; S.line = '';", "S.heard = text; S.heardVia = 'typed'; S.line = r.say || '';   /* " + MARK + " instant command line */", 'talk write')) }
if (!has.i) { bak(F.i); writeFileSync(F.i, rep(txt.i, '<script defer src="/ui/parts/anima.js"></script>', '<script defer src="/ui/parts/anima.js"></script><script defer src="/ui/parts/talkbtn.js"></script><!-- ' + MARK + ' -->', 'index script')) }
// WITH-1: her section moves up right under Feed and gets its own name (ROOM, default 'Talk')
const ROOM = process.env.ANIMA_ROOM_NAME || 'Talk'
let ix = readFileSync(F.i, 'utf8')
if (!ix.includes('WITH-1')) {
  ix = rep(ix, "const NAV = [['feed', I.feed, 'Feed'], ", "const NAV = [['feed', I.feed, 'Feed'], ['anima', I.chat, " + JSON.stringify(ROOM) + "], /* WITH-1 */ ", 'NAV')
  ix = rep(ix, ", ['Anima'], ['anima', I.chat, 'Anima']];", "];", 'NAV tail')
  ix = rep(ix, "anima: 'Anima', notes: 'Notes' };", "anima: " + JSON.stringify(ROOM) + ", notes: 'Notes' };", 'TITLE')
  ix = rep(ix, "const ORDER = ['feed', 'saved', 'mind',", "const ORDER = ['feed', 'saved', 'anima', 'mind',", 'ORDER')
  ix = ix.replace("'changes', 'usage', 'anima'];", "'changes', 'usage'];")
  writeFileSync(F.i, ix)
}
copyFileSync(join(here, 'talkbtn.js'), join(dir, 'ui', 'parts', 'talkbtn.js'))
console.log(JSON.stringify({ ok: true, dir }))
