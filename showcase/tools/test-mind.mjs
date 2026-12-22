// Test for Mind (store, API, planner):  node showcase/tools/test-mind.mjs
// Injected clock, fake quiet gate, temp data folders, fixture titles only. Nothing is spoken or played. Exit 0 = all passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createMind, dayOf } from '../mind.mjs';

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mind-test-'));
const dirs = [];
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

// a world: clock, gate, captured SSE and feed posts
function world(opts = {}) {
  const w = { t: opts.t ?? at(2026, 12, 14, 7, 0), busy: false, sse: [], posts: [], conf: { ...(opts.conf || {}) }, said: [] };
  w.dir = opts.dir || tmp(); dirs.push(w.dir);
  w.quiet = { ok: () => !w.busy, state: () => ({}) };
  w.make = () => (w.mind = createMind({ dataDir: w.dir, clock: () => w.t, timer: false, quiet: w.quiet, getConf: () => w.conf,
    broadcast: m => w.sse.push({ ...m, t: w.t }), activity: p => w.posts.push(p), say: async s => { w.said.push(s); }, env: {} }));
  w.make();
  w.nudges = () => w.sse.filter(m => m.type === 'nudge');
  return w;
}

// ---------------------------------------------------------------- four kinds
console.log('four kinds');
{
  const w = world(), m = w.mind;
  const g = m.add({ kind: 'goal', title: 'Fixture goal: ship the demo', match: { repos: ['demo-repo'], tags: ['demo'] } });
  const td = m.add({ kind: 'todo', title: 'Fixture todo', goal: g.id, due: w.t + HOUR });
  const rc = m.add({ kind: 'recall', title: 'Fixture recall', src: { type: 'note', ref: 'notes/a.md' } });
  const ln = m.add({ kind: 'learn', title: 'Fixture cue', answer: 'Fixture answer' });
  eq([g.kind, td.kind, rc.kind, ln.kind], ['goal', 'todo', 'recall', 'learn'], 'all four kinds stored');
  ok(/^m-/.test(g.id) && td.goal === g.id, 'ids and goal link');
  ok(ln.fsrs && ln.fsrs.state === 'new' && ln.cue === 'Fixture cue', 'learn has a new FSRS card');
  let threw = 0; try { m.add({ kind: 'wish', title: 'x' }); } catch (e) { threw = e.status; }
  eq(threw, 400, 'unknown kind refused');
  threw = 0; try { m.add({ kind: 'todo', title: '  ' }); } catch (e) { threw = e.status; }
  eq(threw, 400, 'empty title refused');
  ok(w.sse.filter(x => x.type === 'mind' && x.op === 'add').length === 4, 'SSE mind add for each');
  ok(w.posts.some(p => p.id === `a:mind:${td.id}:0` && p.type === 'mind' && p.ref.itemId === td.id && p.ref.kind === 'todo'), 'feed post a:mind:<id>:0');
  const k = m.today();
  eq(k.counts, { goals: 1, todo: 1, recall: 0, review: 1 }, 'today counts (recall too young)');
  eq(k.brief, '1 goal · 1 to do · 1 to review', 'brief template');
  eq(k.goals[0].todos.map(x => x.id), [td.id], 'goal carries its to-dos');
  m.act(td.id, 'done');
  eq(m.today().goals[0].progress, { done: 1, open: 0 }, 'goal progress after done');
  eq(m.touch({ repo: 'demo-repo' }), 1, 'touch on a goal repo counts as work');
  w.t += 8 * DAY; m.tick();
  ok(w.posts.some(p => p.ref && p.ref.itemId === g.id && p.ref.op === 'stale'), 'goal untouched 7 days brought up once');
  const before = w.posts.length; w.t += DAY; m.tick();
  ok(!w.posts.slice(before).some(p => p.ref && p.ref.op === 'stale'), 'and only once');
}

// ---------------------------------------------------------------- snooze, repeat, drop, reopen
console.log('snooze, repeat');
{
  const w = world(), m = w.mind;
  const a = m.add({ kind: 'todo', title: 'Fixture snooze', due: w.t });
  m.act(a.id, 'snooze', 'tomorrow');
  eq(m.get(a.id).state, 'snoozed', 'snoozed');
  eq(new Date(m.get(a.id).until).getHours(), 9, 'tomorrow = 09:00');
  w.t = m.get(a.id).until; m.tick();
  eq(m.get(a.id).state, 'active', 'wakes at its time');
  const r = m.add({ kind: 'todo', title: 'Fixture daily', due: at(2026, 12, 14, 9), repeat: 'daily' });
  w.t = at(2026, 12, 14, 10); m.act(r.id, 'done');
  eq([m.get(r.id).state, m.get(r.id).due], ['active', at(2026, 12, 15, 9)], 'daily repeat moves to tomorrow 09:00');
  const wd = m.add({ kind: 'todo', title: 'Fixture weekdays', due: at(2026, 12, 18, 9), repeat: 'weekdays' });   // a Friday
  w.t = at(2026, 12, 18, 10); m.act(wd.id, 'done');
  eq(new Date(m.get(wd.id).due).getDay(), 1, 'weekdays repeat skips to Monday');
  m.act(a.id, 'drop'); eq(m.get(a.id).state, 'dropped', 'drop');
  m.act(a.id, 'reopen'); eq(m.get(a.id).state, 'active', 'reopen');
  let threw = 0; try { m.act(a.id, 'explode'); } catch (e) { threw = e.status; } eq(threw, 400, 'unknown act refused');
  threw = 0; try { m.act('m-none', 'done'); } catch (e) { threw = e.status; } eq(threw, 404, 'unknown id 404');
}

// ---------------------------------------------------------------- learn (FSRS)
console.log('learn');
{
  const w = world(), m = w.mind;
  const cards = []; for (let i = 0; i < 8; i++) cards.push(m.add({ kind: 'learn', title: 'Fixture cue ' + i, answer: 'A' + i }));
  let n = m.next();
  eq([n.due, n.new, n.items.length], [0, 5, 5], '5 new cards a day at most');
  const r = m.grade(cards[0].id, 'good');
  eq(Math.round((r.item.due - w.t) / DAY), 2, 'first Good = 2 days');
  m.grade(cards[1].id, 'again');
  eq(m.next().new, 3, 'graded new cards use up the allowance');
  ok(!m.next().items.some(i => i.id === cards[1].id), 'no same-day re-ask after Again');
  w.t += 3 * DAY;
  n = m.next();
  eq(n.items.slice(0, 2).map(i => i.id).sort(), [cards[0].id, cards[1].id].sort(), 'due cards come first');
  ok(n.items[0].id === cards[1].id, 'most at risk first (the forgotten one)');
  let threw = 0; try { m.grade(cards[0].id, 'easy'); } catch (e) { threw = e.status; } eq(threw, 400, 'four-button grades refused');
}

// ---------------------------------------------------------------- recall picker
console.log('recall picker');
{
  const w = world({ t: at(2026, 6, 1, 7) }), m = w.mind;
  const ids = [];
  for (let i = 0; i < 12; i++) ids.push(m.add({ kind: 'recall', title: 'Fixture memory ' + i, src: { type: i % 2 ? 'note' : 'item', ref: 'x/' + i }, tags: i === 5 ? ['focus'] : [] }).id);
  const priv = m.add({ kind: 'recall', title: 'Fixture private', private: true });
  const drop = m.add({ kind: 'recall', title: 'Fixture dropped' }); m.act(drop.id, 'drop');
  w.t = at(2026, 7, 1, 7); m.add({ kind: 'recall', title: 'Fixture too young' });
  await m.flush(); await m.stop();
  // fixed ids, so the seeded picks are the same on every run of this test
  {
    const f = path.join(w.dir, 'mind.json'), o = JSON.parse(fs.readFileSync(f, 'utf8')), map = {}, items = {};
    Object.values(o.items).sort((a, b) => a.created - b.created || (a.title < b.title ? -1 : 1)).forEach((it, i) => { map[it.id] = 'm-fix' + String(i).padStart(2, '0'); });
    for (const it of Object.values(o.items)) { it.id = map[it.id]; items[it.id] = it; }
    o.items = items; fs.writeFileSync(f, JSON.stringify(o));
    for (let i = 0; i < ids.length; i++) ids[i] = map[ids[i]];
    priv.id = map[priv.id]; drop.id = map[drop.id];
  }
  // the same store, copied twice: the same day picks the same thing
  const d2 = tmp(), d3 = tmp(); dirs.push(d2, d3);
  for (const d of [d2, d3]) fs.copyFileSync(path.join(w.dir, 'mind.json'), path.join(d, 'mind.json'));
  const T = at(2026, 8, 10, 9);
  const w2 = world({ dir: d2, t: T, conf: { recallPerDay: 3 } }), w3 = world({ dir: d3, t: T, conf: { recallPerDay: 3 } });
  const p2 = w2.mind.pickRecall(), p3 = w3.mind.pickRecall();
  eq(p2.length, 3, 'three picks when asked (max 3)');
  eq(p2, p3, 'picks repeat for the same seed (date)');
  eq(w2.mind.pickRecall(), p2, 'same day asked again: same picks');
  ok(!p2.includes(priv.id) && !p2.includes(drop.id), 'skips private and dropped');
  ok(p2.every(id => w2.mind.get(id).title !== 'Fixture too young'), 'skips things under 30 days old');
  const w4 = world({ dir: (() => { const d = tmp(); fs.copyFileSync(path.join(w.dir, 'mind.json'), path.join(d, 'mind.json')); return d; })(), t: at(2026, 8, 11, 9), conf: { recallPerDay: 3 } });
  ok(JSON.stringify(w4.mind.pickRecall()) !== JSON.stringify(p2), 'another date picks differently');
  const w5 = world({ dir: (() => { const d = tmp(); fs.copyFileSync(path.join(w.dir, 'mind.json'), path.join(d, 'mind.json')); return d; })(), t: T, conf: { recallPerDay: 9 } });
  eq(w5.mind.pickRecall().length, 3, 'recallPerDay is capped at 3');
  // context boost: something tagged like the last 48 hours wins far more often over many days
  const hitsWith = { true: 0, false: 0 };
  for (const touch of [false, true]) for (let i = 0; i < 150; i++) {
    const d = tmp(); dirs.push(d); fs.copyFileSync(path.join(w.dir, 'mind.json'), path.join(d, 'mind.json'));
    const wx = world({ dir: d, t: at(2026, 8, 1, 9) + i * DAY });
    if (touch) wx.mind.touch({ tags: ['focus'] });
    if (wx.mind.pickRecall()[0] === ids[5]) hitsWith[touch]++;
  }
  ok(hitsWith.true > 2 * hitsWith.false, 'context boost (x3) lifts a matching memory (' + JSON.stringify(hitsWith) + ' of 150 days)');
  const g = w2.mind.grade(p2[0], 'again');
  eq(g.offer, 'learn', 'had forgotten offers Keep learning');
  w2.mind.act(p2[0], 'learn');
  eq(w2.mind.get(p2[0]).kind, 'learn', 'Keep learning turns it into a learn card');
  ok(w2.posts.filter(p => p.ref && p.ref.op === 'pick').length === 3, 'each pick is one feed post');
}

// ---------------------------------------------------------------- a simulated week
console.log('a simulated week');
{
  const w = world({ t: at(2026, 12, 14, 0, 0) }), m = w.mind;   // Monday
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const busyWindows = [];
  for (let d = 0; d < 7; d++) {
    const base = at(2026, 12, 14 + d);
    // fixture to-dos: some in quiet hours, some close together, some random
    for (const [h, mi] of [[3, 0], [9, 0], [9, 10], [13, 0], [20, 30]]) m.add({ kind: 'todo', title: `Fixture day ${d} ${h}:${mi}`, due: base + h * HOUR + mi * MIN });
    for (let k = 0; k < 4; k++) m.add({ kind: 'todo', title: `Fixture random ${d}.${k}`, due: base + Math.floor(r() * 24 * 60) * MIN });
    // the owner plays every evening 19:00-21:00, and on Wednesday also 08:00-12:00
    busyWindows.push([base + 19 * HOUR, base + 21 * HOUR]);
    if (d === 2) busyWindows.push([base + 8 * HOUR, base + 12 * HOUR]);
  }
  m.add({ kind: 'todo', title: 'Fixture private', private: true, due: at(2026, 12, 14, 10) });
  // Saturday: nothing pops before a long busy spell, so a catch-up can be seen with budget left
  const end = at(2026, 12, 21);
  const isBusy = t => busyWindows.some(([a, b]) => t >= a && t < b);
  for (w.t = at(2026, 12, 14); w.t < end; w.t += MIN) { w.busy = isBusy(w.t); m.tick(); }
  const pops = w.nudges();
  const perDay = {};
  for (const p of pops) (perDay[dayOf(p.t)] ||= []).push(p);
  ok(Object.values(perDay).every(l => l.length <= 2), 'never more than 2 pop-ups a day', JSON.stringify(Object.fromEntries(Object.entries(perDay).map(([k, v]) => [k, v.length]))));
  ok(Object.keys(perDay).length === 7, 'pop-ups on every day of the week');
  ok(Object.values(perDay).every(l => l.length < 2 || l[1].t - l[0].t >= 30 * MIN), 'pop-ups at least 30 minutes apart');
  ok(pops.every(p => { const h = new Date(p.t).getHours(); return h >= 8 && h < 22; }), 'none in quiet hours 22-08');
  eq(pops.filter(p => isBusy(p.t)).length, 0, 'zero nudges while busy');
  ok(!pops.some(p => p.item.title === 'Fixture private' || (p.item.items || []).some(i => i.title === 'Fixture private')), 'private items never pop');
  const wed = perDay['2026-12-16'] || [];
  const cu = wed.filter(p => p.item.kind === 'catchup');
  eq(cu.length, 1, 'Wednesday: one catch-up after the morning busy spell');
  ok(cu[0] && cu[0].t >= at(2026, 12, 16, 12, 1) && cu[0].item.count >= 3, 'catch-up waits a breakpoint and carries the held ones', cu[0] && JSON.stringify({ t: new Date(cu[0].t).toTimeString().slice(0, 5), n: cu[0].item.count }));
  ok(pops.filter(p => p.item.kind === 'catchup').length === 1, 'exactly one catch-up in the week (other days used their budget)');
  // the brief card once a day, silent (spoken lines are off by default)
  eq(w.posts.filter(p => /^a:mind:brief-/.test(p.id)).length, 7, 'one brief card a day');
  eq(w.said.length, 0, 'nothing spoken with spokenBrief off');
  const lines = fs.readFileSync(path.join(w.dir, 'mind-log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  ok(lines.every(l => Object.keys(l).every(k => ['id', 'at', 'action', 'grade', 'channel'].includes(k))), 'log lines carry ids, actions and grades only');
  ok(!fs.readFileSync(path.join(w.dir, 'mind-log.jsonl'), 'utf8').includes('Fixture'), 'no titles in the log');
}

// ---------------------------------------------------------------- busy then clear (small)
console.log('held nudges become one catch-up');
{
  const w = world({ t: at(2026, 12, 15, 14, 0) }), m = w.mind;
  w.busy = true;
  for (let i = 0; i < 4; i++) m.add({ kind: 'todo', title: 'Fixture held ' + i, due: w.t + i * 5 * MIN });
  for (let i = 0; i < 40; i++) { m.tick(); w.t += MIN; }
  eq(w.nudges().length, 0, 'zero nudges while busy');
  eq(m.today().held, 4, 'four held');
  w.busy = false; m.tick();
  eq(w.nudges().length, 0, 'not at the instant it clears');
  w.t += MIN; m.tick(); w.t += MIN; m.tick();
  eq(w.nudges().length, 1, 'one catch-up after a minute clear');
  eq(w.nudges()[0].item.count, 4, 'carrying all four');
  for (let i = 0; i < 60; i++) { w.t += MIN; m.tick(); }
  eq(w.nudges().length, 1, 'held ones do not pop again');
  // no gate at all means busy
  const w2 = world(); w2.mind = createMind({ dataDir: w2.dir, clock: () => w2.t, timer: false, broadcast: x => w2.sse.push(x) });
  w2.mind.add({ kind: 'todo', title: 'Fixture', due: w2.t }); w2.mind.tick();
  eq(w2.sse.filter(x => x.type === 'nudge').length, 0, 'no quiet gate -> nothing pops');
  // hideText
  const w3 = world({ t: at(2026, 12, 15, 10), conf: { hideText: true } });
  w3.mind.add({ kind: 'todo', title: 'Fixture hidden', due: w3.t }); w3.mind.tick();
  ok(w3.nudges()[0] && w3.nudges()[0].item.title === '' && w3.nudges()[0].item.hidden, 'hideText pop-up has no title');
  // budget from settings
  const w4 = world({ t: at(2026, 12, 15, 10), conf: { popups: 1, quietStart: '23:00', quietEnd: '07:00' } });
  for (let i = 0; i < 3; i++) w4.mind.add({ kind: 'todo', title: 'Fixture b' + i, due: w4.t });
  for (let i = 0; i < 180; i++) { w4.mind.tick(); w4.t += MIN; }
  eq(w4.nudges().length, 1, 'popups:1 from settings');
  ok(w4.mind.inQuietHours(at(2026, 12, 15, 22, 30)) === false && w4.mind.inQuietHours(at(2026, 12, 15, 23, 30)), 'quiet hours from settings');
  // ignored three in a row halves the day
  const w5 = world({ t: at(2026, 12, 15, 8, 0), conf: { popups: 6, gapMinutes: 1 } });
  for (let i = 0; i < 6; i++) w5.mind.add({ kind: 'todo', title: 'Fixture ig' + i, due: w5.t });
  for (let i = 0; i < 30; i++) { w5.mind.tick(); w5.t += MIN; }
  eq(w5.nudges().length, 3, 'three ignored nudges halve the budget (6 -> 3)');
}

// ---------------------------------------------------------------- loose ends
console.log('loose ends');
{
  const w = world({ t: at(2026, 12, 15, 10) }), m = w.mind;
  m.addLoose({ id: 'u:s1:a1', state: 'needs-you', name: 'Fixture worker' });
  w.t += 9 * MIN; m.tick();
  eq(m.list().filter(i => i.src.type === 'worker').length, 0, 'not before 10 minutes');
  w.t += MIN; m.tick();
  const t1 = m.list().filter(i => i.src.type === 'worker');
  eq(t1.length, 1, 'needs-you open 10 minutes becomes a to-do');
  eq([t1[0].kind, t1[0].src.ref, t1[0].title], ['todo', 'u:s1:a1', 'Fixture worker needs you'], 'to-do points at the agent');
  eq(w.nudges().length, 0, 'it does not pop (the agents part already alerted)');
  w.t += 5 * MIN; m.tick();
  eq(m.list().filter(i => i.src.type === 'worker').length, 1, 'only one to-do per open needs-you');
  m.addLoose({ id: 'u:s1:a1', state: 'working' });
  eq(m.get(t1[0].id).state, 'done', 'done by itself when the agent moves on');
  m.addLoose({ id: 'u:s1:a2', state: 'needs-you' });
  w.t += 5 * MIN; m.syncAgents([{ id: 'u:s1:a3', state: 'working' }]);
  w.t += 10 * MIN; m.tick();
  eq(m.list().filter(i => i.src.type === 'worker').length, 1, 'answered within 10 minutes (gone from the roster): no to-do');
}

// ---------------------------------------------------------------- forget, restart, files
console.log('forget and restart');
{
  const w = world({ t: at(2026, 12, 15, 10) }), m = w.mind;
  const keep = m.add({ kind: 'todo', title: 'Fixture keep', due: w.t + DAY });
  const f = m.add({ kind: 'todo', title: 'Fixture SECRET forget-me', due: w.t });
  m.tick();                                         // nudge -> a second feed post
  m.act(f.id, 'snooze', 'later');
  await m.flush();
  ok(fs.readFileSync(path.join(w.dir, 'mind-log.jsonl'), 'utf8').includes(f.id), 'the log had its lines');
  const nPosts = w.posts.filter(p => p.ref && p.ref.itemId === f.id).length;
  m.act(f.id, 'forget');
  await m.flush();
  const json = fs.readFileSync(path.join(w.dir, 'mind.json'), 'utf8'), lg = fs.readFileSync(path.join(w.dir, 'mind-log.jsonl'), 'utf8');
  ok(!json.includes(f.id) && !json.includes('SECRET'), 'forget: gone from mind.json');
  ok(!lg.includes(f.id), 'forget: its log lines gone');
  ok(lg.includes(keep.id), 'other log lines kept');
  eq(w.posts.filter(p => p.removed && p.id.startsWith(`a:mind:${f.id}:`)).length, nPosts, 'forget: every feed post removed');
  ok(w.sse.some(x => x.type === 'mind' && x.op === 'forget' && x.item.id === f.id && !x.item.title), 'SSE forget carries the id only');
  ok(!fs.readdirSync(w.dir).some(n => n.endsWith('.tmp')), 'no temp files left');
  await m.stop();
  const m2 = createMind({ dataDir: w.dir, clock: () => w.t, timer: false, quiet: w.quiet });
  eq(m2.list().map(i => i.id), [keep.id], 'restart keeps state');
  await m2.stop();
  fs.writeFileSync(path.join(w.dir, 'mind.json'), '{broken');
  const m3 = createMind({ dataDir: w.dir, clock: () => w.t, timer: false });
  eq(m3.list().length, 0, 'a broken mind.json starts empty');
  ok(fs.readdirSync(w.dir).some(n => n.startsWith('mind.json.bad-')), '...and is kept aside, not overwritten');
  await m3.stop();
}

// ---------------------------------------------------------------- spoken brief
console.log('spoken brief');
{
  const w = world({ t: at(2026, 12, 15, 10) }), m = w.mind;
  m.add({ kind: 'todo', title: 'Fixture', due: w.t });
  let b = await m.brief({ speak: true });
  eq([b.spoken, w.said.length], [false, 0], 'spoken lines off by default');
  w.conf.spokenBrief = true; w.busy = true;
  b = await m.brief({ speak: true });
  eq(b.spoken, false, 'not while busy');
  w.busy = false;
  b = await m.brief({ speak: true });
  eq([b.spoken, w.said.length], [true, 1], 'spoken (to a stub) when switched on and quiet');
  ok(!w.said[0].includes('Fixture'), 'spoken line is a template, no titles');
}

// ---------------------------------------------------------------- notes (M2 contract, stubbed)
console.log('notes sync (stub)');
{
  const w = world({ t: at(2026, 12, 15, 10), conf: { excludeFolders: ['Private'] } });
  let tasks = [{ path: 'Daily/2026-12-15.md', line: 4, text: 'Fixture note task', due: '2026-12-16' }, { path: 'Private/x.md', line: 1, text: 'Fixture private task' }];
  const notes = { tasks: () => tasks, cards: () => [{ path: 'Learn/a.md', line: 2, cue: 'Fixture q', answer: 'Fixture a' }] };
  const m = createMind({ dataDir: w.dir, clock: () => w.t, timer: false, quiet: w.quiet, notes, getConf: () => w.conf });
  eq(await m.syncNotes(), 3, 'tasks and cards become items');
  eq(await m.syncNotes(), 0, 'a second sync adds nothing');
  const l = m.list();
  ok(l.find(i => i.title === 'Fixture private task').private, 'excluded folder -> private');
  eq(new Date(l.find(i => i.title === 'Fixture note task').due).getHours(), 9, 'dated task due 09:00 that day');
  tasks = [{ ...tasks[0], done: true }];
  await m.syncNotes();
  eq(m.list().find(i => i.title === 'Fixture note task').state, 'done', 'ticked in the note -> done');
  await m.stop();
}

// ---------------------------------------------------------------- http
console.log('http');
{
  const w = world({ t: at(2026, 12, 15, 10) });
  const readBody = req => new Promise((res, rej) => { const b = []; req.on('data', d => b.push(d)); req.on('end', () => { try { const s = Buffer.concat(b).toString(); res(s ? JSON.parse(s) : {}); } catch (e) { rej(Object.assign(e, { status: 400 })); } }); });
  const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const srv = http.createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); try { if (!(await w.mind.handle(req, res, u, readBody, json))) { res.writeHead(404); res.end(); } } catch (e) { json(res, 500, { error: e.message }); } });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, body) => { const r = await fetch(base + p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return { code: r.status, body: await r.json().catch(() => null) }; };
  let r = await call('/api/mind/add', { kind: 'todo', title: 'Fixture http', due: w.t + HOUR });
  ok(r.code === 200 && r.body.ok && r.body.item.id, 'POST add');
  const id = r.body.item.id;
  r = await call('/api/mind/add', { kind: 'learn', title: 'Fixture http cue', answer: 'x' }); const lid = r.body.item.id;
  r = await call('/api/mind/today'); ok(r.code === 200 && r.body.counts.todo === 1 && typeof r.body.brief === 'string', 'GET today');
  r = await call('/api/mind/list?kind=todo'); eq(r.body.items.map(i => i.id), [id], 'GET list?kind=todo');
  r = await call('/api/mind/list?n=1'); ok(r.body.items.length === 1 && r.body.more, 'GET list n and more');
  r = await call('/api/mind/next?n=10'); eq(r.body.items.map(i => i.id), [lid], 'GET next');
  r = await call('/api/mind/grade', { id: lid, grade: 'good' }); ok(r.code === 200 && r.body.item.fsrs.reps === 1, 'POST grade');
  r = await call('/api/mind/act', { id, do: 'snooze', until: 'week' }); ok(r.code === 200 && r.body.item.state === 'snoozed', 'POST act snooze');
  r = await call('/api/mind/act', { id, do: 'forget' }); ok(r.code === 200 && r.body.item === null, 'POST act forget');
  r = await call('/api/mind/brief', { speak: true }); ok(r.code === 200 && r.body.spoken === false, 'POST brief (not spoken by default)');
  r = await call('/api/mind/add', { kind: 'x', title: 'y' }); eq(r.code, 400, 'bad add -> 400');
  r = await call('/api/mind/act', { id: 'm-nope', do: 'done' }); eq(r.code, 404, 'unknown id -> 404');
  r = await call('/api/mind/nothing'); eq(r.code, 404, 'unknown route not handled');
  await new Promise(r2 => srv.close(r2));
}

for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
