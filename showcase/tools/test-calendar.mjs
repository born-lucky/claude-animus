// Test for the calendar part (sync, reminders, snooze, privacy, morning line, Mind's Coming up):
//   node showcase/tools/test-calendar.mjs
// Injected clock and event source, fake quiet gate, temp data folders, fixture titles only. Nothing runs claude and
// nothing is spoken. Exit 0 = all passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCalendar, readEvents, normEvent, promptFor, clock12 } from '../calendar.mjs';
import { createMind } from '../mind.mjs';

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const MIN = 60000, HOUR = 60 * MIN;
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const iso = t => new Date(t).toISOString();
const dirs = [];
function world(events, conf = {}, mindConf = {}) {
  const w = { t: at(2026, 12, 14, 7, 0), busy: false, sse: [], posts: [], said: [], conf, mindConf, events, fetches: 0 };
  w.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-test-')); dirs.push(w.dir);
  w.cal = createCalendar({ dataDir: w.dir, clock: () => w.t, timer: false, quiet: { ok: () => !w.busy }, getConf: () => w.conf, getMindConf: () => w.mindConf,
    broadcast: m => w.sse.push(m), activity: p => w.posts.push(p), say: s => { w.said.push(s); },
    fetchEvents: async () => { w.fetches++; if (w.fail) throw new Error('offline'); return w.events; } });
  w.nudges = () => w.sse.filter(m => m.type === 'nudge' && m.item.kind === 'event');
  return w;
}

console.log('reading replies');
{
  const r = readEvents('Here you go:\n```json\n[{"id":"a","title":"Fixture dentist","start":"2026-12-14T15:00:00-08:00","end":"2026-12-14T16:00:00-08:00"},{"id":"b","title":"Fixture holiday","start":"2026-12-15","end":"2026-12-16","allDay":true},{"title":"broken","start":"soon"}]\n```');
  ok(r.length === 2, 'two usable events, the broken one dropped', JSON.stringify(r));
  ok(r[0].start === Date.parse('2026-12-14T15:00:00-08:00') && !r[0].allDay, 'timed event keeps its instant');
  ok(r[1].allDay && new Date(r[1].start).getHours() === 0, 'all-day starts at local midnight');
  ok(readEvents('[]').length === 0, 'empty list');
  let threw = false; try { readEvents('I could not reach your calendar.'); } catch { threw = true; }
  ok(threw, 'prose without a list is an error');
  ok(normEvent({ title: 'x', start: '2026-12-14T10:00:00Z', link: 'javascript:alert(1)' }).link === '', 'only Google links are kept');
  ok(normEvent({ title: 'x', start: '2026-12-14T10:00:00Z', visibility: 'private' }).private === true, 'private visibility is private');
  ok(/list_events/.test(promptFor(0, HOUR)) && /ONLY a JSON array/.test(promptFor(0, HOUR)), 'prompt asks for the tool and JSON only');
  ok(clock12(at(2026, 12, 14, 15, 0)) === '3 PM' && clock12(at(2026, 12, 14, 9, 5)) === '9:05 AM', 'spoken times');
}

console.log('sync');
const T0 = at(2026, 12, 14, 7, 0);
const dentist = { id: 'd1', title: 'Fixture dentist', start: iso(at(2026, 12, 14, 15, 0)), end: iso(at(2026, 12, 14, 16, 0)), location: 'Fixture St 1' };
{
  const w = world([dentist]);
  const r = await w.cal.sync('test');
  ok(r.ok && r.count === 1, 'sync stores the events');
  ok(w.sse.some(m => m.type === 'calendar' && m.op === 'sync'), 'sync is broadcast');
  const s = w.cal.status();
  ok(s.upcoming.length === 1 && s.upcoming[0].title === 'Fixture dentist' && s.upcoming[0].key, 'status lists what is coming');
  await w.cal.flush(); ok(fs.existsSync(path.join(w.dir, 'calendar.json')), 'kept in calendar.json');
  w.fail = true; w.t += 3 * HOUR; const r2 = await w.cal.sync('test');
  ok(!r2.ok && /offline/.test(w.cal.status().error), 'a failed sync keeps the old events and says why');
  ok(w.cal.status().upcoming.length === 1, 'old events still there');
  // a fresh part reads the file back
  await w.cal.flush();
  const again = createCalendar({ dataDir: w.dir, clock: () => w.t, timer: false, quiet: { ok: () => true }, fetchEvents: async () => [] });
  ok(again.status().upcoming.length === 1, 'reloaded from disk');
}
{
  const w = world([dentist]); w.t = T0;
  w.cal.tick(); await new Promise(r => setTimeout(r, 10));
  ok(w.fetches === 1, 'the first tick syncs');
  w.cal.tick(); await new Promise(r => setTimeout(r, 10));
  ok(w.fetches === 1, 'not again until `every` passes');
  w.t += 121 * MIN; w.cal.tick(); await new Promise(r => setTimeout(r, 10));
  ok(w.fetches === 2, 'again after two hours');
}

console.log('reminders');
const LATE = { morning: '23:59' };   // keeps the morning line out of the reminder checks
{
  const w = world([dentist], LATE); await w.cal.sync('t');
  w.t = at(2026, 12, 14, 14, 20); w.cal.tick();
  ok(w.nudges().length === 0, 'nothing 40 minutes before');
  w.t = at(2026, 12, 14, 14, 30); w.busy = true; w.cal.tick();
  ok(w.nudges().length === 0 && w.said.length === 0, 'the gate is busy (a game): it waits');
  w.t = at(2026, 12, 14, 14, 34); w.busy = false; w.cal.tick();
  const n = w.nudges();
  ok(n.length === 1 && n[0].item.mins === 26, 'gate clear: she tells you', JSON.stringify(n.map(x => x.item.mins)));
  ok(/^You have Fixture dentist in 26 minutes, at 3 PM, at Fixture St 1\.$/.test(w.said[0] || ''), 'spoken line', w.said[0]);
  ok(w.posts.some(p => p.from === 'calendar' && p.ref.op === 'remind'), 'a feed post too');
  w.t += MIN; w.cal.tick();
  ok(w.nudges().length === 1, 'told once');
  const k = n[0].item.key;
  w.cal.act(k, 'snooze');
  ok(w.cal.status().upcoming[0].state === 'snoozed', 'snoozed');
  w.t += 5 * MIN; w.cal.tick(); ok(w.nudges().length === 1, 'not before the snooze ends');
  w.t += 6 * MIN; w.cal.tick(); ok(w.nudges().length === 2, 'asked again after the snooze');
  w.cal.act(k, 'ok'); w.t += 20 * MIN; w.cal.tick(); ok(w.nudges().length === 2, 'OK closes it');
  let bad = false; try { w.cal.act('nope', 'ok'); } catch (e) { bad = e.status === 404; } ok(bad, 'unknown event -> 404');
}
{
  const w = world([dentist], LATE); await w.cal.sync('t');
  w.t = at(2026, 12, 14, 14, 30); w.busy = true; w.cal.tick();
  w.t = at(2026, 12, 14, 15, 10); w.busy = false; w.cal.tick();
  ok(/started at 3 PM/.test(w.said[0] || ''), 'busy through the start: still told, as "started"', w.said[0]);
}
{
  const w = world([dentist], LATE); await w.cal.sync('t');
  w.t = at(2026, 12, 14, 14, 30); w.busy = true; w.cal.tick();
  w.t = at(2026, 12, 14, 15, 20); w.busy = false; w.cal.tick();
  ok(w.nudges().length === 0, 'more than 15 minutes late: not told');
}
{
  const w = world([{ ...dentist, private: true }], LATE); await w.cal.sync('t');
  w.t = at(2026, 12, 14, 14, 30); w.cal.tick();
  ok(w.said[0] && !/dentist|Fixture St/i.test(w.said[0]) && /an appointment/.test(w.said[0]), 'private: no title or place spoken', w.said[0]);
  ok(w.nudges()[0].item.title === 'Appointment', 'private: no title on the card');
}
{
  const w = world([dentist], LATE, { hideText: true }); await w.cal.sync('t');
  w.t = at(2026, 12, 14, 14, 30); w.cal.tick();
  ok(!/dentist/i.test(w.said[0] || ''), 'mind.hideText hides titles too');
}
{
  const w = world([dentist], { ...LATE, voice: false, lead: 10 }); await w.cal.sync('t');
  w.t = at(2026, 12, 14, 14, 45); w.cal.tick(); ok(w.nudges().length === 0, 'lead 10: not at 15 minutes');
  w.t = at(2026, 12, 14, 14, 50); w.cal.tick(); ok(w.nudges().length === 1 && w.said.length === 0, 'voice off: a card, no words');
}
{
  const w = world([dentist], { enabled: false }); w.cal.tick(); await new Promise(r => setTimeout(r, 10));
  ok(w.fetches === 0, 'off: no sync');
}

console.log('morning');
{
  const allday = { id: 'h', title: 'Fixture day off', start: '2026-12-14', end: '2026-12-15', allDay: true };
  const w = world([dentist, allday]); await w.cal.sync('t');
  w.t = at(2026, 12, 14, 7, 30); w.cal.tick(); ok(!w.said.length, 'not before 8');
  w.t = at(2026, 12, 14, 8, 1); w.cal.tick();
  ok(/^Today you have Fixture day off and Fixture dentist at 3 PM\.$/.test(w.said[0] || ''), 'the morning line', w.said[0]);
  w.t += 2 * MIN; w.cal.tick(); ok(w.said.length === 1, 'once a day');
}
{
  const w = world([]); await w.cal.sync('t'); w.t = at(2026, 12, 14, 8, 1); w.cal.tick();
  ok(!w.said.length, 'empty day: nothing said');
}

console.log('Mind: Coming up');
{
  const w = world([dentist]); await w.cal.sync('t'); w.t = at(2026, 12, 14, 9, 0);
  const md = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-mind-')); dirs.push(md);
  const mind = createMind({ dataDir: md, clock: () => w.t, timer: false, quiet: { ok: () => true }, calendar: w.cal, env: {} });
  const t = mind.today();
  ok(t.events.length === 1 && t.events[0].title === 'Fixture dentist', 'today() carries the events');
  ok(t.counts.events === 1 && /1 coming up/.test(t.brief), 'counted in the brief', t.brief);
  const mind2 = createMind({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cal-mind-')), clock: () => w.t, timer: false, quiet: { ok: () => true }, env: {} });
  ok(Array.isArray(mind2.today().events) && mind2.today().counts.events === undefined, 'without a calendar: no events, counts unchanged');
  await mind.stop(); await mind2.stop();
}

for (const d of dirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
