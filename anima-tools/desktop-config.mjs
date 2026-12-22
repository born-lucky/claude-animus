// Helper for install.ps1 / uninstall.ps1: adds or removes the anima-tools entry in the
// Claude desktop app config, keeping every other setting. Writes a timestamped backup first
// and saves UTF-8 without BOM.
//   node desktop-config.mjs add    <config.json> <path\to\anima-tools.mjs>
//   node desktop-config.mjs remove <config.json>
import fs from 'node:fs';
import path from 'node:path';

const [mode, configPath, scriptPath] = process.argv.slice(2);
if (!['add', 'remove'].includes(mode) || !configPath || (mode === 'add' && !scriptPath)) {
  console.error('usage: node desktop-config.mjs add <config.json> <anima-tools.mjs> | remove <config.json>');
  process.exit(2);
}

let config = {};
if (fs.existsSync(configPath)) {
  const raw = fs.readFileSync(configPath, 'utf8').replace(/^\ufeff/, '');
  try { config = raw.trim() ? JSON.parse(raw) : {}; } catch (e) {
    console.error(`config is not valid JSON, not touching it: ${e.message}`); process.exit(1);
  }
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const backup = `${configPath}.bak-${stamp}`;
  fs.copyFileSync(configPath, backup);
  console.log(`backup: ${backup}`);
} else if (mode === 'remove') {
  console.log('no desktop config; nothing to remove'); process.exit(0);
} else {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
}

if (typeof config !== 'object' || config === null || Array.isArray(config)) { console.error('config root is not an object'); process.exit(1); }
if (mode === 'add') {
  config.mcpServers = config.mcpServers && typeof config.mcpServers === 'object' ? config.mcpServers : {};
  const prev = config.mcpServers['anima-tools'];
  config.mcpServers['anima-tools'] = { command: process.execPath, args: [path.resolve(scriptPath)] };
  if (prev && prev.env) config.mcpServers['anima-tools'].env = prev.env; // keep per-user settings such as ANIMA_OWNER
} else if (config.mcpServers) {
  delete config.mcpServers['anima-tools'];
}

const out = JSON.stringify(config, null, 2) + '\n';
JSON.parse(out); // sanity
const tmp = `${configPath}.tmp-anima-tools`;
fs.writeFileSync(tmp, out, { encoding: 'utf8' });
fs.renameSync(tmp, configPath);
console.log(`${mode === 'add' ? 'added' : 'removed'} anima-tools in ${configPath}`);
