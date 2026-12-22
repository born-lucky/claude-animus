// Test for the FSRS-6 scheduler:  node showcase/tools/test-fsrs.mjs
// Replays every sequence in tools/fsrs-vectors.json (generated with ts-fsrs 5.4.2, MIT, outside this repo) through
// showcase/fsrs.mjs and checks stability, difficulty, retrievability to 1e-4 and days/due/reps/lapses exactly.
// (days: ts-fsrs next_interval with only again < good kept; ts_scheduled_days in the file is ts-fsrs's 4-button value.)
// Pure: no network, no files written. Exit code 0 = all passed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from '../fsrs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const V = JSON.parse(fs.readFileSync(path.join(HERE, 'fsrs-vectors.json'), 'utf8'));
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + JSON.stringify(extra) : '')); } };
const near = (a, b, name) => ok(Math.abs(a - b) <= 1e-4, name, { got: a, want: b });
const DAY = 864e5, T0 = Date.UTC(2026, 11, 18, 9);

// the headline facts
const c0 = F.init(T0);
ok(c0.state === 'new' && c0.due === T0 && c0.reps === 0, 'init(now) is a new card due now', c0);
ok(F.retrievability(c0, T0 + 5 * DAY) === 0, 'a new card has retrievability 0');
const g1 = F.next(c0, 'good', T0);
ok(g1.scheduled_days === 2 && g1.due === T0 + 2 * DAY, 'first Good = 2 days', g1);
near(g1.stability, 2.3065, 'first Good stability = w2');
ok(F.retrievability(g1, T0) === 1 && F.retrievability(g1, T0 + 2 * DAY) < 1 && F.retrievability(g1, T0 + 2 * DAY) > F.retrievability(g1, T0 + 9 * DAY), 'R is 1 at review time and falls with time');
near(F.retrievability({ state: 'review', stability: 10, last: T0 }, T0 + 10 * DAY), 0.9, 'R(t = S) = 0.9');
ok(JSON.stringify(c0) === JSON.stringify(F.init(T0)), 'next() does not mutate its input');
const a1 = F.next(c0, 'again', T0);
ok(a1.scheduled_days === 1 && a1.lapses === 0, 'first Again = 1 day, no lapse', a1);
ok(F.next(g1, 'again', g1.due).lapses === 1, 'Again on a review card counts a lapse');
ok(F.next(c0, 3, T0).scheduled_days === 2 && F.next(c0, 1, T0).scheduled_days === 1, 'Rating numbers 1/3 accepted');
for (const bad of ['hard', 'easy', 2, 4, null, undefined]) { let threw = false; try { F.next(c0, bad, T0); } catch { threw = true; } ok(threw, 'rejects grade ' + String(bad)); }
let threw = false; try { F.next(g1, 'good', T0 - DAY); } catch { threw = true; } ok(threw, 'rejects a review before the last one');
ok(F.interval(0.0001) === 1 && F.interval(1e9) === 36500, 'interval clamps to 1..36500');
near(F.FACTOR, Math.pow(0.9, -1 / 0.1542) - 1, 'FACTOR');

// ts-fsrs vectors
for (const [i, w] of V.w.entries()) near(F.W[i], w, 'w' + i);
for (const { s, days } of V.intervals) ok(F.interval(s) === days, `interval(${s}) = ${days}`, { got: F.interval(s) });
let steps = 0;
for (const [k, seq] of V.sequences.entries()) {
  let card = F.init(seq.start);
  for (const [i, st] of seq.steps.entries()) {
    const n = `seq ${k} step ${i} (${st.grade})`;
    card = F.next(card, st.grade, st.at);
    near(card.stability, st.stability, n + ' stability');
    near(card.difficulty, st.difficulty, n + ' difficulty');
    ok(card.scheduled_days === st.scheduled_days, n + ' days', { got: card.scheduled_days, want: st.scheduled_days });
    ok(card.due === st.due, n + ' due', { got: card.due, want: st.due });
    ok(card.elapsed_days === st.elapsed_days && card.reps === st.reps && card.lapses === st.lapses, n + ' elapsed/reps/lapses',
       { got: [card.elapsed_days, card.reps, card.lapses], want: [st.elapsed_days, st.reps, st.lapses] });
    near(F.retrievability(card, st.probe), st.r_at_probe, n + ' retrievability');
    steps++;
  }
}
console.log(`fsrs: ${V.sequences.length} sequences, ${steps} reviews replayed`);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
