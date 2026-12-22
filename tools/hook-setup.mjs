// Adds / removes Kotone's Claude Code hooks in ~/.claude/settings.json without touching anything else.
//   node tools/hook-setup.mjs install      (backs up settings.json first, idempotent)
//   node tools/hook-setup.mjs uninstall
//   node tools/hook-setup.mjs status
// Hooks added:
//   claude-hook.mjs      on Stop, PostToolUse, PermissionRequest, UserPromptSubmit  (what Kotone says)
//   scripts/bringup.ps1  on PermissionRequest and Notification                     (brings the chat window up)
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const FILE = join(DIR, 'settings.json')
const sayCmd = `node "${join(ROOT, 'claude-hook.mjs')}"`
const upCmd = `powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${join(ROOT, 'scripts', 'bringup.ps1')}"`
const WANT = [
  { event: 'Stop', command: sayCmd, timeout: 10 },
  { event: 'PostToolUse', command: sayCmd, timeout: 10 },
  { event: 'UserPromptSubmit', command: sayCmd, timeout: 10 },
  { event: 'PermissionRequest', command: sayCmd, timeout: 10 },
  { event: 'PermissionRequest', command: upCmd, timeout: 15 },
  { event: 'Notification', matcher: 'permission_prompt|elicitation_dialog', command: upCmd, timeout: 15 },
]
const isOurs = h => typeof h?.command === 'string' && (h.command.includes('claude-hook.mjs') || h.command.includes('bringup.ps1')) && /kotone|vibe-coding-anime|claude-hook\.mjs|bringup\.ps1/i.test(h.command)

const mode = process.argv[2] || 'status'
let settings = {}
if (existsSync(FILE)) {
  const raw = readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '')
  try { settings = raw.trim() ? JSON.parse(raw) : {} } catch (e) {
    console.error(`Could not parse ${FILE} (${e.message}). Fix it or add the hooks by hand; nothing changed.`); process.exit(1)
  }
}
const hooks = settings.hooks ?? {}
const has = w => (hooks[w.event] ?? []).some(g => (g.hooks ?? []).some(h => h.command === w.command))
const count = WANT.filter(has).length

if (mode === 'status') { console.log(`Kotone hooks installed: ${count} of ${WANT.length} (${FILE})`); process.exit(0) }

function strip() {   // remove every Kotone hook (also older copies from a moved folder)
  for (const ev of Object.keys(hooks)) {
    const kept = (hooks[ev] ?? []).map(g => ({ ...g, hooks: (g.hooks ?? []).filter(h => !isOurs(h)) })).filter(g => g.hooks.length)
    if (kept.length) hooks[ev] = kept; else delete hooks[ev]
  }
}
function save() {
  if (Object.keys(hooks).length) settings.hooks = hooks; else delete settings.hooks
  mkdirSync(DIR, { recursive: true })
  if (existsSync(FILE)) {
    const bak = FILE + '.kotone-backup-' + new Date().toISOString().replace(/[:.]/g, '-')
    copyFileSync(FILE, bak); console.log('Backed up settings to', bak)
  }
  writeFileSync(FILE, JSON.stringify(settings, null, 2) + '\n')
}

if (mode === 'install') {
  if (count === WANT.length) { console.log('Kotone hooks already installed.'); process.exit(0) }
  strip()
  for (const w of WANT) {
    const g = { hooks: [{ type: 'command', command: w.command, timeout: w.timeout }] }
    if (w.matcher) g.matcher = w.matcher
    ;(hooks[w.event] ??= []).push(g)
  }
  save(); console.log(`Installed ${WANT.length} Kotone hooks. Restart open Claude Code chats so they load.`)
} else if (mode === 'uninstall') {
  const before = JSON.stringify(hooks); strip()
  if (JSON.stringify(hooks) === before) { console.log('No Kotone hooks present; nothing to do.'); process.exit(0) }
  save(); console.log('Removed Kotone hooks.')
} else { console.error('usage: node tools/hook-setup.mjs install|uninstall|status'); process.exit(2) }
