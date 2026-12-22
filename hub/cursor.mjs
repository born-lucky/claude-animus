// Anima's handle on the Claude Cursor: node cursor.mjs <action> key=value ...  (see cc.py)
// Runs as the cursor named after her (settings.json assistant.name, default "Anima"). Screenshots land in this folder as cursor-shot.png.
// Test seams: KOTONE_HOME (folder holding settings.json), KOTONE_CURSOR_DIR (folder holding cc.py), KOTONE_CURSOR_PY (interpreter).
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const home = process.env.KOTONE_HOME || join(import.meta.dirname, '..');
function agentName() {
  try { const n = JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')).assistant.name; if (typeof n === 'string' && /^[A-Za-z]{3,16}$/.test(n.trim())) return n.trim(); } catch {}
  return 'Anima';
}
const cc = process.env.KOTONE_CURSOR_DIR || (existsSync(join(home, 'claude-cursor', 'cc.py')) ? join(home, 'claude-cursor') : join(process.env.USERPROFILE, 'Apps', 'ClaudeCursor'));
const py = process.env.KOTONE_CURSOR_PY || join(cc, '.venv', 'Scripts', 'python.exe');
const args = process.argv.slice(2);
if (args[0] === 'shot' && !args.some(a => a.startsWith('out='))) args.push('out=' + join(import.meta.dirname, 'cursor-shot.png'));
const r = spawnSync(py, [join(cc, 'cc.py'), ...args],
  { encoding: 'utf8', env: { ...process.env, CLAUDE_CURSOR_AGENT: agentName() }, windowsHide: true });
process.stdout.write((r.stdout || '') + (r.stderr || ''));
process.exit(r.status ?? 1);
