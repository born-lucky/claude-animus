// Test for Mind habits (check-ins, answers, "remind me"):  node showcase/tools/test-habits.mjs
// Injected clock, fake quiet gate, temp data folders, fixture titles only. Nothing is spoken. Exit 0 = all passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMind, readAnswer, readRemind, askOf, youForm } from '../mind.mjs';

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const dirs = [];
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
function world(conf = {}) {
  const w = { t: at(2026, 12, 14, 7, 0), busy: false, sse: [], posts: [], said: [], conf };
  w.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'habit-test-')); dirs.push(w.dir);
  w.mind = createMind({ dataDir: w.dir, clock: () => w.t, timer: false, quiet: { ok: () => !w.busy }, getConf: () => w.conf,
    broadcast: m => w.sse.push(m), activity: p => w.posts.push(p), say: s => { w.said.push(s); }, env: {} });
  w.asks = () => w.sse.filter(m => m.type === 'nudge' && m.item.kind === 'habit');
  return w;
}

console.log('words');
eq(youForm('brush my teeth'), 'brush your teeth', 'my -> your');
eq(askOf('Brush my teeth'), 'Did you brush your teeth today?', 'the question');
eq(readAnswer('Yes, I brushed my teeth'), 'yes', 'yes');
eq(readAnswer("No, I didn't"), 'no', "didn't is a no");
eq(readAnswer('not yet'), 'no', 'not yet');
eq(readAnswer('ask me later'), 'later', 'later');
eq(readAnswer('banana'), '', 'unclear');

console.log('she owns a miss');
{
  const w = world(), m = w.mind;
  const h = m.add({ kind: 'habit', title: 'Brush your teeth', at: '08:00' });
  w.t = at(2026, 12, 14, 8, 1); m.tick();
  m.answer(null, null, 'not yet');
  w.t = at(2026, 12, 15, 7, 25); m.tick(); eq(w.asks().length, 1, 'not before 30 min early');
  w.t = at(2026, 12, 15, 7, 31); m.tick(); eq(w.asks().length, 2, 'after a miss: asked 30 min earlier');
  const line = w.asks()[1].item.ask;
  ok(/brush your teeth/i.test(line) && /(I should have|slipped past me|better at reminding)/.test(line) && !/you (forgot|failed|missed)/i.test(line), 'she owns it, never blames', line);
  for (let i = 0; i < 6; i++) { w.t += 61 * MIN; m.tick(); }
  eq(w.asks().length, 5, 'one extra try, a bit more often (4 asks)');
  m.answer(h.id, 'yes');
  w.t = at(2026, 12, 16, 7, 45); m.tick(); eq(w.asks().length, 5, 'kept yesterday: back to its normal time');
  w.t = at(2026, 12, 16, 8, 1); m.tick();
  eq(w.asks()[5].item.ask, 'Did you brush your teeth today?', 'kept yesterday: the plain question');
}
console.log('remind me');
const T0 = at(2026, 12, 14, 10, 0);
let r = readRemind('Hey Anima, remind me to brush my teeth every morning', T0);
eq([r.kind, r.title, r.at, r.days], ['habit', 'Brush your teeth', '08:30', 'daily'], 'every morning -> habit 08:30');
r = readRemind('remind me to read the gospel every day at 7am', T0);
eq([r.kind, r.title, r.at], ['habit', 'Read the gospel', '07:00'], 'every day at 7am');
r = readRemind('remind me to stretch on weekdays at 6:30 pm', T0);
eq([r.kind, r.at, r.days], ['habit', '18:30', 'weekdays'], 'weekdays at 6:30 pm');
r = readRemind('remind me to call the shop in 20 minutes', T0);
eq([r.kind, r.title, r.due], ['todo', 'Call the shop', T0 + 20 * MIN], 'in 20 minutes -> to-do');
r = readRemind('remind me to water the plants tomorrow', T0);
eq([r.kind, r.due], ['todo', at(2026, 12, 15, 9, 0)], 'tomorrow 9:00');
r = readRemind('remind me to stretch at 9am', T0);
eq(r.due, at(2026, 12, 15, 9, 0), 'a time already past today -> tomorrow');
eq(readRemind('remind me', T0), null, 'nothing to remind');

console.log('check-ins');
{
  const w = world(), m = w.mind;
  const h = m.add({ kind: 'habit', title: 'Brush your teeth', at: '08:00' });
  eq([h.habit.ask, h.habit.tries, h.habit.every], ['Did you brush your teeth today?', 3, 90], 'habit stored with its question');
  m.tick(); eq(w.asks().length, 0, 'not before its time');
  w.t = at(2026, 12, 14, 8, 1); m.tick();
  eq(w.asks().length, 1, 'asked at its time');
  eq(w.asks()[0].item.ask, 'Did you brush your teeth today?', 'the pop-up carries the question');
  eq(w.said, ['Did you brush your teeth today?'], 'spoken (habitVoice on by default)');
  w.t += 10 * MIN; m.tick(); eq(w.asks().length, 1, 'not again within 90 minutes');
  let a = m.answer(null, null, "no I didn't");
  ok(a.answer === 'no' && a.talk === true && /should/.test(a.said) && !/why/i.test(a.said), 'no: gentle "you should", offers to talk', a.said);
  eq(m.today().habits[0].today, 'no', 'today: not yet');
  eq(m.today().counts.habits, 1, 'counted while open');
  w.t += 91 * MIN; m.tick();
  eq(w.asks().length, 2, 'asked again later');
  ok(/brush your teeth/i.test(w.asks()[1].item.ask) && w.asks()[1].item.ask !== 'Did you brush your teeth today?', 'the second ask is a reminder', w.asks()[1].item.ask);
  a = m.answer(h.id, 'yes');
  ok(a.answer === 'yes' && !a.talk && a.said.length > 0, 'yes: a kind word', a.said);
  eq(m.today().habits[0].today, 'yes', 'kept today');
  ok(w.posts.some(p => p.ref && p.ref.op === 'yes'), 'a feed post when kept');
  w.t += 3 * HOUR; m.tick(); eq(w.asks().length, 2, 'no more asks once kept');
  w.t = at(2026, 12, 15, 8, 5); m.tick();
  eq(w.asks().length, 3, 'asked again the next day');
  m.act(h.id, 'done');
  eq(m.get(h.id).habit.streak, 2, 'done = yes; two days in a row');
  eq(m.get(h.id).state, 'active', 'a habit stays active');
}
{
  const w = world(), m = w.mind;
  const h = m.add({ kind: 'habit', title: 'Fixture habit', at: '08:00', tries: 2 });
  w.busy = true; w.t = at(2026, 12, 14, 9, 0); m.tick();
  eq(w.asks().length, 0, 'busy (game): nothing asked');
  w.busy = false; m.tick(); eq(w.asks().length, 0, 'clear: waits for the settle time');
  w.t += 2 * MIN; m.tick(); eq(w.asks().length, 1, 'then asks');
  m.answer(h.id, 'later'); w.t += 91 * MIN; m.tick(); eq(w.asks().length, 2, 'later: asked again');
  w.t += 3 * HOUR; m.tick(); eq(w.asks().length, 2, 'at most `tries` a day');
  let threw = 0; try { m.answer(m.add({ kind: 'todo', title: 'x' }).id, 'yes'); } catch (e) { threw = e.status; } eq(threw, 400, 'only habits take an answer');
}
{
  const w = world({ habitVoice: false }), m = w.mind;
  m.add({ kind: 'habit', title: 'Fixture quiet habit', at: '08:00', private: true });
  w.t = at(2026, 12, 14, 8, 30); m.tick();
  eq(w.said.length, 0, 'voice off: nothing spoken');
  eq(w.asks()[0].item.ask, 'A check-in from Anima', 'a private habit is not named');
  const k = m.remind('remind me to drink water every day at 3pm');
  ok(k.item.kind === 'habit' && /3|15:00/.test(k.said), 'remind() makes a habit and says so', k.said);
  w.t = at(2026, 12, 13, 8, 30);     // a Sunday
  const wd = m.add({ kind: 'habit', title: 'Weekday fixture', at: '08:00', days: 'weekdays' });
  eq(m.today().habits.find(x => x.id === wd.id).today, 'off', 'weekdays habit is off on Sunday');
}

for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
