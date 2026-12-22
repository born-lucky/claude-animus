// Test for the quiet gate:  node showcase/tools/test-quiet.mjs
// Injected clock only; no server, no files. Exit code 0 = all passed.
import { createQuiet } from '../quiet.mjs';

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

let t = 1_000_000;
const clock = () => t;
const q = createQuiet({ clock });
const good = { quns: 5, fullscreen: false, fg: 'explorer' };

console.log('no report');
ok(!q.ok(), 'no report -> busy');
eq(q.state().why, 'no report', 'why: no report');
eq(q.state().report, null, 'state: report null');

console.log('fresh quiet report');
ok(q.report(good) === true, 'report accepted');
ok(q.ok(), 'quns 5, not fullscreen, fresh -> ok');
eq(q.state().why, 'quiet', 'why: quiet');
eq(q.state().report, { quns: 5, fullscreen: false, fg: 'explorer', at: t }, 'state carries the report');

console.log('staleness');
t += 5999; ok(q.ok(), '5999 ms old -> still ok');
t += 1; ok(!q.ok(), '6000 ms old -> busy'); eq(q.state().why, 'stale', 'why: stale');
q.report(good); ok(q.ok(), 'new report -> ok again');
t += 60_000; ok(!q.ok(), 'a minute later -> busy');

console.log('notification states');
for (const s of [0, 1, 3, 4, 6]) { q.report({ quns: s, fullscreen: false }); ok(!q.ok(), `quns ${s} -> busy`); }
eq(q.state().why, 'quns 6', 'why names the state');
for (const s of [2, 7]) {
  q.report({ quns: s, fullscreen: false, fg: 'explorer' }); ok(q.ok(), `quns ${s} from a topmost overlay, normal window in front -> ok`);
  q.report({ quns: s, fullscreen: true, fg: 'cs2' }); ok(!q.ok(), `quns ${s} with a full-screen window in front -> busy`);
  eq(q.state().why, 'fullscreen', `quns ${s} + fullscreen: why is fullscreen`);
}
q.report({ quns: 5 }); ok(q.ok(), 'quns 5 with fullscreen missing -> ok');

console.log('full screen');
q.report({ quns: 5, fullscreen: true, fg: 'cs2' }); ok(!q.ok(), 'fullscreen -> busy'); eq(q.state().why, 'fullscreen', 'why: fullscreen');
eq(q.state().report.fg, 'cs2', 'fg kept');
q.report({ quns: 5, fullscreen: 'true' }); ok(!q.ok(), 'fullscreen "true" -> busy');
q.report(good); ok(q.ok(), 'back to ok');

console.log('stage flag');
q.report({ stage: 1 }); ok(!q.ok(), 'stage 1 from the server -> busy'); eq(q.state().why, 'stage', 'why: stage');
ok(q.state().report.quns === 5, 'stage-only report leaves the host report alone');
q.report(good); ok(!q.ok(), 'a host report without stage keeps the flag');
q.report({ stage: 0 }); ok(q.ok(), 'stage 0 clears it');
q.report({ quns: 5, fullscreen: false, stage: 1 }); ok(!q.ok(), 'stage:1 inside a host report -> busy');
q.report({ quns: 5, fullscreen: false, stage: 0 }); ok(q.ok(), 'stage:0 inside a host report -> ok');
t += 7000; q.report({ stage: 0 }); ok(!q.ok(), 'a stage-only report does not refresh the host report');

console.log('bad input fails closed');
const q2 = createQuiet({ clock });
for (const b of [null, undefined, 5, 'x', {}, { quns: 5.5 }, { quns: -1 }, { quns: 8 }, { quns: 'five' }, { quns: null }]) {
  ok(q2.report(b) === false, 'rejected ' + JSON.stringify(b));
}
ok(!q2.ok(), 'still busy after bad reports');
q2.report(good); ok(q2.ok(), 'then a good one -> ok');
q2.report({ quns: 9 }); ok(q2.ok(), 'a bad report does not replace a good one');
q2.report({ quns: '5' }); ok(q2.ok(), 'quns "5" accepted as 5');

console.log('report time');
const q3 = createQuiet({ clock });
q3.report({ quns: 5, at: t - 7000 }); ok(!q3.ok(), 'at 7 s ago -> stale');
q3.report({ quns: 5, at: t - 1000 }); ok(q3.ok(), 'at 1 s ago -> ok');
q3.report({ quns: 5, at: t + 3_600_000 }); eq(q3.state().report.at, t, 'future at is clamped to now');
t += 6000; ok(!q3.ok(), '... and goes stale on our clock');
q3.report({ quns: 5, at: 'soon' }); eq(q3.state().report.at, t, 'junk at -> now');

console.log('options');
const q4 = createQuiet({ clock, staleMs: 1000 });
q4.report(good); t += 999; ok(q4.ok(), 'custom staleMs: 999 ms ok'); t += 1; ok(!q4.ok(), 'custom staleMs: 1000 ms busy');
const q5 = createQuiet(); q5.report(good); ok(q5.ok(), 'default clock works');
q.report({ quns: 5, fg: 'a"b<c>\\d'.repeat(20) }); ok(!/["<>\\]/.test(q.state().report.fg) && q.state().report.fg.length <= 64, 'fg cleaned and capped');
const st = q.state(); st.report.quns = 0; ok(q.state().report.quns === 5, 'state() returns a copy');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
