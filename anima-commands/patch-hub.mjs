// Wires the instant command lane (commands.mjs) into the Anima hub. Idempotent; run with the hub folder as argument.
//   node patch-hub.mjs <hubDir>          -> copies commands.mjs in, patches hub.mjs + hub.js (backups *.before-instant)
//   node patch-hub.mjs <hubDir> --check  -> says whether the patch is in
// What changes:
//   hub.mjs  POST /api/say: the text is tried as an instant command first (commands.handle). A hit answers in
//            well under a second with a short line and never reaches the Claude agent; a miss goes on exactly as before.
//            Works while she is busy answering something else (the line is spoken, the agent's answer is untouched).
//            Reminders: startReminders(speak) fires due reminders through the one-voice queue. Start-menu apps warmed at start.
//            GET /api/commands/test?text=  -> what the lane matched (nothing runs).
//   hub.js   a 'cmd' event shows her short line in the chat.
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = process.argv[2]; const check = process.argv.includes('--check')
if (!dir || !existsSync(join(dir, 'hub.mjs'))) { console.error('usage: node patch-hub.mjs <hubDir> [--check]'); process.exit(2) }
const here = dirname(fileURLToPath(import.meta.url))
const MARK = '// INSTANT-1'

const fm = join(dir, 'hub.mjs'), fj = join(dir, 'hub.js')
let m = readFileSync(fm, 'utf8'), j = readFileSync(fj, 'utf8')
const inM = m.includes(MARK), inJ = j.includes(MARK)
if (check) { console.log(JSON.stringify({ hub: inM, ui: inJ })); process.exit(inM && inJ ? 0 : 1) }

const rep = (s, a, b, what) => { if (!s.includes(a)) { console.error('anchor not found: ' + what); process.exit(3) } return s.replace(a, b) }

if (!inM) {
  copyFileSync(fm, fm.replace(/\.mjs$/, '.before-instant.mjs'))
  m = rep(m, "import * as studio from './studio.mjs'\n",
    "import * as studio from './studio.mjs'\nimport * as cmds from './commands.mjs'   " + MARK + ' instant command lane\n', 'import')
  { // after the line that echoes the user's words in POST /api/say
    const at = m.indexOf("p === '/api/say'"), hook = "emit({ type: 'user', text: t, via })\n", i = at < 0 ? -1 : m.indexOf(hook, at)
    if (i < 0) { console.error('anchor not found: /api/say'); process.exit(3) }
    m = m.slice(0, i + hook.length) + "      const q = b.by || !ownPage(req) ? null : await instant(t)   " + MARK + "\n      if (q) return json(res, 200, { ok: true, instant: true, intent: q.intent, say: q.say || '', ms: q.ms })\n" + m.slice(i + hook.length)
  }
  m = rep(m, "    if (req.method === 'POST' && p === '/api/send') {",
    "    if (p === '/api/commands/test') { return json(res, 200, { match: cmds.match(u.searchParams.get('text') || '') }) }   " + MARK + "\n    if (req.method === 'POST' && p === '/api/send') {", '/api/send')
  m = rep(m, "function speak(text) {",
    MARK + " instant commands: a hit is done here, without the agent. null = not a command, the agent answers as before.\n" +
    "// Only this PC's own programs (no Origin header) and local pages may run commands, never a website open in a browser.\nconst ownPage = req => { const o = req.headers.origin; return !o || /^https?:\\/\\/(127\\.0\\.0\\.1|localhost)(:\\d+)?$/i.test(o) }\n" +
    "async function instant(t) {\n  let r = null; try { r = await cmds.handle(t) } catch (e) { log('cmd err', e && e.message) }\n  if (!r) return null\n  log('cmd', r.intent, (r.ms || 0) + 'ms', r.how || '')\n  const text = r.say || ''\n  if (text) remember({ role: 'kotone', text, via: 'cmd' })\n  emit({ type: 'cmd', intent: r.intent, text })\n  if (text && state.speak) speak(text)\n  return r\n}\nfunction speak(text) {", 'speak')
  m = rep(m, "  startNotifier()\n",
    "  startNotifier()\n  cmds.startReminders(t => { remember({ role: 'kotone', text: t, via: 'reminder' }); emit({ type: 'cmd', intent: 'reminder', text: t }); speak(t) }); cmds.startApps().catch(() => {})   " + MARK + "\n", 'startNotifier')
  writeFileSync(fm, m)
}
// WITH-1: her own update lines (a chat finished / needs you) also land in her chat history, so every message of hers is in one place
m = readFileSync(fm, 'utf8')
if (!m.includes('WITH-1')) {
  m = rep(m, "  say: async b => { const r = await postJson(BRIDGE + '/say', b); return r.code === 200 && r.body && r.body.queued !== false ? { ok: true,",
    "  say: async b => { const r = await postJson(BRIDGE + '/say', b); const sent = r.code === 200 && r.body && r.body.queued !== false; if (sent) { const t = String((b && b.text) || '').trim(); if (t) { remember({ role: 'kotone', text: t, via: 'update' }); emit({ type: 'cmd', intent: 'update', text: t }) } }   /* WITH-1: in her chat too */\n    return sent ? { ok: true,", 'notifier say')
  writeFileSync(fm, m)
}
if (!inJ) {
  copyFileSync(fj, fj.replace(/\.js$/, '.before-instant.js'))
  j = rep(j, "  if (ev.type === 'ui') showView(ev.view)",
    "  if (ev.type === 'cmd' && ev.text) add('kotone md', ev.text, { role: 'kotone', text: ev.text })   " + MARK + "\n  if (ev.type === 'ui') showView(ev.view)", 'ui event')
  writeFileSync(fj, j)
}
// RESCUE-1: a sentence that sounds like a command but missed the patterns is rewritten by Claude Haiku (rescue.mjs, ~0.4 s,
// ~$0.0015) into one canonical command and run by the lane. Plain conversation never waits on it (looksLikeCommand).
m = readFileSync(fm, 'utf8')
if (!m.includes('RESCUE-1')) {
  m = rep(m, "import * as cmds from './commands.mjs'", "import * as cmds from './commands.mjs'\nimport { createRescue, looksLikeCommand } from './rescue.mjs'   // RESCUE-1", 'rescue import')
  m = rep(m, "async function instant(t) {\n  let r = null; try { r = await cmds.handle(t) } catch (e) { log('cmd err', e && e.message) }\n  if (!r) return null\n",
    "const rescue = FAKE ? null : createRescue({ exe: EXE, log })   // RESCUE-1\nasync function instant(t) {\n  let r = null; try { r = await cmds.handle(t) } catch (e) { log('cmd err', e && e.message) }\n" +
    "  if (!r && rescue && looksLikeCommand(t)) { try { const c = await rescue.ask(t); if (c) { log('rescue', JSON.stringify(t).slice(0, 80), '->', c); r = await cmds.handle(c) } } catch (e) { log('rescue err', e && e.message) } }   // RESCUE-1\n" +
    "  if (!r) return null\n", 'instant rescue')
  m = rep(m, "cmds.startApps().catch(() => {})", "cmds.startApps().catch(() => {}); if (rescue) setTimeout(() => rescue.warm(), 3000)", 'rescue warm')
  writeFileSync(fm, m)
}
// MUSICCTX-1: her chat brain sees what music she last started (kotone\\music.json via cmds.musicNote()), so
// "what was that playlist?" or "play something like this" works in conversation too. One short line, only within 3 hours.
m = readFileSync(fm, 'utf8')
if (!m.includes('MUSICCTX-1')) {
  m = rep(m, "const content = rule + (heard ? heard + '\\n\\n' : '') + text",
    "const music = (() => { try { return cmds.musicNote() } catch { return '' } })()   // MUSICCTX-1\n    const content = rule + music + (heard ? heard + '\\n\\n' : '') + text", 'music context')
  writeFileSync(fm, m)
}
// TOOLS-1: her chat brain gets the PC tools (pc-tools.mjs, a dependency-free MCP server on the same code as the instant
// lane) pre-approved, so "find me a cute cat video" in conversation is one tool call, never a permission block. The
// "sonnet" choice is pinned to Sonnet 5.6 (the CLI alias can lag behind). persona.md gets a short "act, don't ask" section.
m = readFileSync(fm, 'utf8')
if (!m.includes('TOOLS-1')) {
  m = rep(m, "'--model', state.model,", "'--model', ({ sonnet: 'claude-sonnet-5-6' })[state.model] || state.model,   // TOOLS-1\n   ", 'model id')
  m = rep(m, "'--strict-mcp-config',", "'--strict-mcp-config', '--mcp-config', DIR + '/pc-tools.json',   // TOOLS-1\n   ", 'mcp config')
  m = rep(m, "'--allowedTools', ", "'--allowedTools', 'mcp__anima-pc',   // TOOLS-1\n    ", 'allowed tools')
  writeFileSync(fm, m)
}
writeFileSync(join(dir, 'pc-tools.json'), JSON.stringify({ mcpServers: { 'anima-pc': { command: process.execPath, args: [join(dir, 'pc-tools.mjs')] } } }, null, 1))
const fp = join(dir, 'persona.md')
if (existsSync(fp) && !readFileSync(fp, 'utf8').includes('TOOLS-1')) {
  copyFileSync(fp, fp.replace(/\.md$/, '.before-tools.md'))
  writeFileSync(fp, readFileSync(fp, 'utf8').replace(/\s*$/, '') + `

## Doing things on the PC (TOOLS-1)
You have the anima-pc tools: play_music, open_video, now_playing, media, volume, open_url, web_search, open_app, close_app, remind, pc_command.
When you are asked for something one of them can do, call it at once, without asking first and without explaining. Pick a good query yourself ("a cute cat video" -> open_video "cute kittens compilation").
After the tool, answer in one short line in plain words ("Here's a kitten compilation."). If a tool fails, say what didn't work in plain words; never mention tools, modes or permissions.
`)
}
// DANCE-2: she knows she can dance (dance tool in pc-tools.mjs; the instant lane also catches "can I see a little dance")
if (existsSync(fp) && !readFileSync(fp, 'utf8').includes('DANCE-2')) {
  copyFileSync(fp, fp.replace(/\.md$/, '.before-dance2.md'))
  writeFileSync(fp, readFileSync(fp, 'utf8').replace(/\s*$/, '') + `

## Your body can move (DANCE-2)
You can dance, wave, wave goodbye and bow with your avatar: the dance tool (styles: break, house, ballet jazz, street jazz, krump, hip-hop, lock, pop, waack, or none for a cute one). When asked for a dance, call it right away and say one playful line. Never say you can't dance.
`)
}
for (const f of ['commands.mjs', 'spotify.mjs', 'rescue.mjs', 'pc-tools.mjs']) copyFileSync(join(here, f), join(dir, f))
console.log(JSON.stringify({ ok: true, hub: true, ui: true, dir }))
