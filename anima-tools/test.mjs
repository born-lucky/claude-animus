// Self-test for anima-tools. Runs against a TEMP Anima folder and a fake stage server,
// so it never touches the real scripts, speaks, or moves windows.
//   node test.mjs
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let failures = 0;
const ok = (cond, name, detail = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? `  -> ${detail}` : ''}`);
};

// temp Anima home with a fake file and a stub doctor.ps1
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'anima-tools-test-'));
const target = path.join(home, 'app', 'config.txt');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, 'v1');
fs.writeFileSync(path.join(home, 'doctor.ps1'), "Write-Output 'doctor: checking'\r\nWrite-Output '{\"ok\":true}'\r\n");

// fake stage: /game answers the current value
let gameValue = '0';
const stage = http.createServer((req, res) => { res.end(req.url === '/game' ? gameValue : 'nope'); });
await new Promise((r) => stage.listen(0, '127.0.0.1', r));
const stageUrl = `http://127.0.0.1:${stage.address().port}`;

const server = spawn(process.execPath, [path.join(here, 'anima-tools.mjs')], {
  env: { ...process.env, ANIMA_HOME: home, STAGE_URL: stageUrl, ANIMUS_URL: 'http://127.0.0.1:9' },
  stdio: ['pipe', 'pipe', 'pipe'],
});
let stderr = '';
server.stderr.on('data', (d) => { stderr += d; });
const pending = new Map(); let nextId = 1; let buf = ''; let badStdout = false;
server.stdout.setEncoding('utf8');
server.stdout.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    let m; try { m = JSON.parse(line); } catch { badStdout = true; continue; }
    if (m.jsonrpc !== '2.0') badStdout = true;
    pending.get(m.id)?.(m); pending.delete(m.id);
  }
});
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++;
  const t = setTimeout(() => reject(new Error(`timeout: ${method}`)), 120000);
  pending.set(id, (m) => { clearTimeout(t); resolve(m); });
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
});
const call = async (name, args = {}) => {
  const m = await rpc('tools/call', { name, arguments: args });
  const text = m.result?.content?.[0]?.text ?? '';
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { isError: !!m.result?.isError, text, data };
};

try {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  ok(init.result?.protocolVersion === '2025-06-18', 'initialize echoes protocolVersion');
  ok(!!init.result?.capabilities?.tools && typeof init.result?.instructions === 'string', 'initialize has tools capability and instructions');
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  ok((await rpc('ping', {})).result !== undefined, 'ping');

  const list = await rpc('tools/list', {});
  const tools = list.result?.tools || [];
  ok(tools.length === 10, 'tools/list returns 10 tools', `got ${tools.length}`);
  ok(tools.every((t) => t.description.startsWith('Use when')), 'every description starts with "Use when"');

  let g = await call('game_check');
  ok(!g.isError && g.data.game === 0, 'game_check = 0 (fake stage)', g.text);
  gameValue = '1';
  g = await call('game_check');
  ok(g.data.game === 1, 'game_check = 1 (fake stage)', g.text);
  const say = await call('anima_say', { text: 'test' });
  ok(say.isError && /game/i.test(say.text), 'anima_say refused during a game', say.text);
  const begin0 = await call('deploy_begin', { files: [target] });
  ok(begin0.isError && /game/i.test(begin0.text), 'deploy_begin refused during a game', begin0.text);
  gameValue = '0';

  const outside = await call('deploy_begin', { files: [path.join(os.tmpdir(), 'elsewhere.txt')] });
  ok(outside.isError, 'deploy_begin refuses paths outside ANIMA_HOME', outside.text);

  const begin = await call('deploy_begin', { files: [target], restart: ["Write-Output 'restarted'"] });
  ok(!begin.isError && begin.data.backup && begin.data.rollback, 'deploy_begin returns backup and rollback', begin.text);
  const backedUp = path.join(begin.data.backup || '', 'app', 'config.txt');
  ok(fs.existsSync(backedUp) && fs.readFileSync(backedUp, 'utf8') === 'v1', 'backup keeps relative path and content');
  ok(fs.existsSync(path.join(home, 'deploy.lock')), 'deploy.lock created');
  ok(fs.existsSync(begin.data.rollback || '') && /restarted/.test(fs.readFileSync(begin.data.rollback, 'utf8')), 'rollback.ps1 written with restart lines');
  const again = await call('deploy_begin', { files: [target] });
  ok(again.isError && /lock|progress/i.test(again.text), 'second deploy_begin refused while locked', again.text);

  fs.writeFileSync(target, 'v2-broken');
  const finish = await call('deploy_finish', { rollback: begin.data.rollback });
  ok(!finish.isError && finish.data.doctor?.ok === true, 'deploy_finish runs doctor -> {"ok":true}', finish.text);
  ok(!fs.existsSync(path.join(home, 'deploy.lock')), 'deploy.lock removed');
  const last = fs.existsSync(path.join(home, 'deploy.last')) ? fs.readFileSync(path.join(home, 'deploy.last'), 'utf8').trim() : '';
  ok(last === begin.data.rollback, 'deploy.last holds the rollback path', last);

  const rb = await call('deploy_rollback');
  ok(!rb.isError && rb.data.doctor?.ok === true, 'deploy_rollback (default from deploy.last) runs and doctor ok', rb.text);
  ok(fs.readFileSync(target, 'utf8') === 'v1', 'rollback restored the file');

  const pd = await call('pc_doctor');
  ok(!pd.isError && pd.data.ok === true, 'pc_doctor returns the JSON line', pd.text);
  const show = await call('animus_show', { title: 'x', text: 'y' });
  ok(show.isError && /not reachable/i.test(show.text), 'animus_show reports an unreachable server as a tool error', show.text);
  const unknown = await call('no_such_tool');
  ok(unknown.isError, 'unknown tool is a tool error');
  const missing = await call('anima_say', {});
  ok(missing.isError && /required/.test(missing.text), 'missing required argument is a tool error', missing.text);
  ok(!badStdout, 'stdout carried only JSON-RPC');
} catch (e) {
  ok(false, 'test run', e.message);
} finally {
  server.stdin.end();
  stage.close();
  setTimeout(() => {
    try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* ignore */ }
    if (stderr.trim()) console.log(`server stderr: ${stderr.trim().slice(0, 500)}`);
    console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
    process.exit(failures ? 1 : 0);
  }, 300);
}
