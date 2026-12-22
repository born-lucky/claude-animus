// Test for the Agents report card:  node showcase/tools/test-agents-quality.mjs
// Writes synthetic transcripts to a temp folder, reads them with agents-stream.mjs (as agents.mjs will) and checks the
// card: checked or not (and the check's result), tool errors, permission denials, times it needed you, files edited,
// duration, how it ended; plus the check-command matcher and that the function is pure. Leaves nothing behind.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { reportCard, isCheck } from '../agents-quality.mjs';
import { readAll } from '../agents-stream.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-aquality-'));
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

let clock, n = 0;
const ts = (gap = 1000) => new Date(clock += gap).toISOString();
const A = (content, gap) => JSON.stringify({ type: 'assistant', isSidechain: false, uuid: 'a' + (++n), timestamp: ts(gap), message: { role: 'assistant', content } });
const U = (content, gap) => JSON.stringify({ type: 'user', isSidechain: false, uuid: 'u' + (++n), timestamp: ts(gap), message: { role: 'user', content } });
const say = t => A([{ type: 'text', text: t }]);
const use = (id, name, input) => A([{ type: 'tool_use', id, name, input }]);
const res = (id, text, err = false) => U([{ type: 'tool_result', tool_use_id: id, content: text, is_error: err }]);
const edit = (id, f) => use(id, 'Edit', { file_path: f, old_string: 'a', new_string: 'b' });
const bash = (id, command, description) => use(id, 'Bash', description ? { command, description } : { command });
async function card(name, lines, opts) {
  clock = Date.parse('2026-12-02T09:00:00Z');
  const f = path.join(TMP, name + '.jsonl');
  fs.writeFileSync(f, lines.map(l => typeof l === 'function' ? l() : l).join('\n') + '\n');
  return reportCard(await readAll(f), opts);
}
const pick = (c, keys) => keys.map(k => c[k]);

console.log('checked after editing');
{
  clock = Date.parse('2026-12-02T09:00:00Z');
  const c = await card('checked', [
    () => U('Fix the scroll bug'), () => say('Looking.'),
    () => edit('t1', '/w/ui/feed.js'), () => res('t1', 'ok'),
    () => use('t2', 'Write', { file_path: '/w/ui/feed.css', content: 'x' }), () => res('t2', 'ok'),
    () => edit('t3', '/w/ui/feed.js'), () => res('t3', 'ok'),
    () => bash('t4', 'node tools/test-feed.mjs', 'Run the feed tests'), () => res('t4', '12 passed'),
    () => say('Fixed and tested.'),
  ]);
  eq(pick(c, ['checked', 'checkedOk', 'errors', 'denials', 'neededYou', 'filesEdited', 'ended']), [true, true, 0, 0, 0, 2, 'replied'], 'edited, tested, replied');
  eq(c.files, ['/w/ui/feed.js', '/w/ui/feed.css'], 'files listed once each');
  eq(c.durationMs, 10000, 'duration from first to last step');
}

console.log('not checked');
{
  const c = await card('unchecked', [
    () => U('Change it'), () => bash('t1', 'npm test'), () => res('t1', 'Error: 2 failed', true),
    () => edit('t2', '/w/a.js'), () => res('t2', 'ok'), () => say('Changed.'),
  ]);
  eq(pick(c, ['checked', 'checkedOk', 'errors', 'ended']), [false, false, 1, 'replied'], 'test ran before the last edit -> not checked; that test failed');
  const d = await card('noedit', [() => U('What does this do?'), () => use('t1', 'Read', { file_path: '/w/a.js' }), () => res('t1', 'code'), () => say('It parses.')]);
  eq(pick(d, ['checked', 'checkedOk', 'filesEdited']), [null, null, 0], 'nothing edited -> nothing to check');
}

console.log('needed you, errors, denials');
{
  const c = await card('needs', [
    () => U('Deploy the site'),
    () => use('q1', 'AskUserQuestion', { questions: [{ question: 'Which branch?' }] }), () => res('q1', 'main'),
    () => bash('t1', 'rm -rf build'), () => res('t1', "The user doesn't want to proceed with this tool use. The tool use was rejected", true),
    () => use('t2', 'Read', { file_path: '/w/missing.txt' }), () => res('t2', 'File does not exist.', true),
    () => say('Shall I keep going?'), () => U('yes, go on', 60000),
    () => bash('t3', 'pytest -q'), () => res('t3', '3 passed'),
    () => say('Done.'),
  ]);
  eq(pick(c, ['errors', 'denials', 'neededYou', 'checked', 'checkedOk']), [1, 1, 3, null, true], 'one error, one denial, needed you 3 times (question, denial, follow-up)');
}

console.log('how it ended');
{
  const i = await card('interrupted', [() => U('Refactor'), () => edit('t1', '/w/a.js'), () => res('t1', 'ok'), () => U('[Request interrupted by user for tool use]')]);
  eq(pick(i, ['ended', 'neededYou', 'checked']), ['interrupted', 0, false], 'interrupted; an interruption is not "needed you"');
  const f = await card('failed', [() => U('Build it'), () => bash('t1', 'make build'), () => res('t1', 'make: *** [all] Error 2', true)]);
  eq(pick(f, ['ended', 'errors', 'checkedOk']), ['failed', 1, false], 'last action failed');
  const w = await card('working', [() => U('Go'), () => use('t1', 'Grep', { pattern: 'x' })]);
  eq(w.ended, 'working', 'mid-tool -> working');
  const w2 = await card('justasked', [() => U('Go'), () => say('ok'), () => U('and one more thing')]);
  eq([w2.ended, w2.neededYou], ['working', 1], 'owner wrote last -> working on it');
  eq((await card('stopped', [() => U('Go'), () => use('t1', 'Grep', { pattern: 'x' })], { state: 'stopped' })).ended, 'stopped', 'state stopped wins over working');
  eq((await card('failedstate', [() => U('Go'), () => say('hi')], { state: 'failed' })).ended, 'failed', 'state failed wins');
  eq(reportCard([]), { checked: null, checkedOk: null, errors: 0, denials: 0, neededYou: 0, filesEdited: 0, files: [], durationMs: 0, ended: 'empty' }, 'no steps -> empty card');
  eq(reportCard(null).ended, 'empty', 'null input is safe');
}

console.log('check matcher');
const T = (cmd, text = '') => isCheck({ kind: 'tool', tool: 'Bash', cmd, text });
for (const c of ['npm test', 'npm run test', 'node tools/test-agents.mjs', 'pytest -q', 'cargo test', 'go test ./...', 'npx tsc --noEmit', 'npx eslint .', 'dotnet build', 'node --test', 'npm run build && echo ok', 'node showcase/tools/check.mjs'])
  ok(T(c), 'counts as a check: ' + c);
for (const c of ['ls -la', 'git log --oneline', 'cat latest.txt', 'echo contest', 'npm install', 'git status'])
  ok(!T(c), 'not a check: ' + c);
ok(T('./run.sh', 'Run the unit tests'), 'description "Run the unit tests" counts');
ok(!isCheck({ kind: 'result', tool: 'Bash', cmd: 'npm test' }), 'only tool steps count');

console.log('pure');
{
  const steps = [{ at: 1, kind: 'user', text: 'x' }, { at: 2, kind: 'tool', tool: 'Edit', file: '/a', id: 'e' }, { at: 3, kind: 'result', id: 'e', ok: true }];
  const snap = JSON.stringify(steps);
  eq(reportCard(steps), reportCard(steps), 'same steps, same card');
  eq(JSON.stringify(steps), snap, 'input not changed');
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
