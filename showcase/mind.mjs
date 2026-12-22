// Mind: Anima never forgets. One store of goals, to-dos, "remember that?" and learned things, a planner that brings
// them up in the feed and (rarely) as a nudge, and the /api/mind endpoints. Wave 2 task M1.
//
// Endpoints (showcase.mjs routes /api/mind* here after its Host/Origin checks). Times are ms since the epoch.
//   GET  /api/mind/today                 -> { ok, date, brief, counts, goals, todo, recall, review, budget, held, gate }
//   GET  /api/mind/list?kind=&state=&before=<ms|ISO>&n=100  -> { ok, items, more }   newest first by created
//   GET  /api/mind/next?n=10             -> { ok, items, due, new }   the learn cards to review now (most at risk first)
//   POST /api/mind/add   {kind, title, cue?, answer?, due?, repeat?, goal?, src?, private?, match?}  -> { ok, item }
//   POST /api/mind/grade {id, grade:'again'|'good'}  -> { ok, item, offer? }   learn: FSRS-6; recall: still with me / forgot
//   POST /api/mind/act   {id, do:'done'|'snooze'|'drop'|'learn'|'forget'|'reopen', until?:ms|'later'|'tomorrow'|'week'} -> { ok, item? }
//   POST /api/mind/brief {speak?}         -> { ok, text, spoken }   spoken only when settings spokenBrief is on and quiet.ok()
//   POST /api/mind/answer {id?, answer?:'yes'|'no'|'later', text?}  -> { ok, item, said, talk? }   a habit check-in answered
//        (no id = the habit she asked last; text = what was said, read as yes / no / later). talk:true = offer to talk it through
//   POST /api/mind/remind {text}          -> { ok, item, said }   "remind me to X [every day|morning|evening|night] [at 7pm]
//        [tomorrow|tonight|in 20 minutes]": a daily thing becomes a habit, the rest a to-do
// Habits (kind 'habit'): things the owner wants to do. At its time each day she asks "Did you <title> today?" (a pop-up,
// spoken when mind.habitVoice is on, both only while quiet.ok()). Yes: a kind word. No: no scolding, "you should" and an
// offer to talk it through, and she asks again later (at most `tries` times a day, `every` minutes apart).
// SSE: { type:'mind', op, item }  op: add|update|done|snooze|drop|learn|grade|reopen|pick|forget (forget sends { id } only)
//      { type:'nudge', item }     one pop-up; a catch-up is item { id:'catchup:<day>', kind:'catchup', count, ids, items }
// Feed: activity({ id:'a:mind:<itemId>:<n>', type:'mind', at, title, text, ref:{ kind, itemId, op } }); forget sends
//      activity({ id, type:'mind', removed:true }) for each post the item had (timeline.mjs turns that into remove(id)).
// Hooks for the wiring: addLoose(agent) / syncAgents(list) (an agent's needs-you open 10 min becomes a to-do),
//      touch({repo, tags, path}) (work on a goal; context for the recall picker), breakpoint() (run the planner now).
//
// Rules: quiet.ok() is the only gate for anything that pops or speaks. On top: pop-ups per day (2), 30 minutes apart,
// quiet hours 22:00-08:00, all from settings (conf.mind). Nudges held while busy become one catch-up when it clears.
// Spoken lines are off unless the owner switches spokenBrief on. Mind never calls a model.
// Files (DATA): mind.json (atomic: temp + rename) and mind-log.jsonl ({id, at, action, grade?, channel?}; ids only,
// never titles). Forget deletes the item, its log lines and its feed posts. No npm dependencies.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import * as fsrs from './fsrs.mjs';

export const KINDS = ['goal', 'todo', 'recall', 'learn', 'habit'];
export const STATES = ['active', 'snoozed', 'done', 'dropped'];
const SRC_TYPES = ['note', 'commit', 'chat', 'item', 'worker', 'repo', 'manual', 'post'];
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const DEFAULTS = Object.freeze({
  popups: 2,             // pop-ups (nudges + catch-ups) a day
  gapMinutes: 30,        // at least this long between two pop-ups
  quietStart: '22:00',   // no pop-ups from here...
  quietEnd: '08:00',     // ...to here (local time)
  settleSeconds: 60,     // after a busy spell, wait this long before the catch-up (a breakpoint)
  recallPerDay: 1,       // "Remember this?" picks a day (at most 3)
  recallMinDays: 30,     // a thing is offered back once it is this old
  newPerDay: 5,          // new learn cards a day
  sessionSize: 10,       // a review session
  looseMinutes: 10,      // an agent's needs-you open this long becomes a to-do
  goalStaleDays: 7,      // a goal untouched this long is brought up once
  spokenBrief: false,    // spoken lines start off
  habitVoice: true,      // she asks habit check-ins out loud (still only while the gate is clear)
  habitPopups: 8,        // habit check-ins a day (their own budget, so to-dos don't crowd them out)
  hideText: false,       // pop-ups without the title
  excludeTags: [], excludeFolders: [],
  recallWeights: { note: 1, item: 1, post: 1, manual: 1.2, chat: 0.8, commit: 0.6, repo: 0.6, worker: 0.4 },
});

const str = (v, max) => (v == null ? '' : String(v)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
const oneLine = (v, max) => str(v, max * 2).replace(/\s+/g, ' ').trim().slice(0, max);
const clampInt = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const pad = n => String(n).padStart(2, '0');
export const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayStart = ms => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const atHour = (ms, h, m = 0, plusDays = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, h, m).getTime(); };
const toMs = v => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') { const n = /^\d+$/.test(v) ? Number(v) : Date.parse(v); return Number.isFinite(n) ? n : null; }
  if (v instanceof Date) return v.getTime();
  return null;
};
const hm = (v, d) => { const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(String(v ?? '')); if (!m) return d; const h = +m[1], mi = +(m[2] || 0); return h < 24 && mi < 60 ? h * 60 + mi : d; };
// a small seeded PRNG (mulberry32) and a string hash, so a day's recall picks are the same on every run
const hash = s => { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = seed => () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---------- habits: caring words (fixed templates, no model) ----------
// "brush my teeth" -> "brush your teeth"; spoken to the owner, so first person becomes second person
export const youForm = t => String(t || '').replace(/\bmyself\b/gi, 'yourself').replace(/\bmy\b/gi, 'your').replace(/\bmine\b/gi, 'yours').replace(/\bI am\b/g, 'you are').replace(/\bI'm\b/g, "you're").replace(/\bI\b/g, 'you').replace(/\bme\b/gi, 'you');
const lowerFirst = t => t ? t[0].toLowerCase() + t.slice(1) : t;
const upperFirst = t => t ? t[0].toUpperCase() + t.slice(1) : t;
export const askOf = title => `Did you ${lowerFirst(youForm(title)).replace(/[.!?]+$/, '')} today?`;
export const WORDS = {
  yes: ["Very good. I'm just making sure.", 'Good. Thank you for taking care of yourself.', "Very good, very good. That's all I wanted to hear.", 'Good. Keep it up.'],
  no: ["That's okay. You should still {t} when you can.", 'Okay. You told me you want to {t}, so you should do it today.', "That's alright. You should {t}. I'll ask again a little later."],
  later: ["Okay. I'll ask you again in a bit.", "Alright. I'll check back with you later."],
  again: ['{T}. You wanted to do this today. Did you get to it?', 'You should {t}. Did you do it yet?'],
  // If they missed what they really wanted, it was hers to remind better. She owns it, never blames, no self-pity.
  owned: ["Yesterday I should have reminded you better. Did you {t} today?", "That one slipped past me yesterday, so I'm asking earlier. Did you {t} today?", "I'll be better at reminding you. Did you {t} today?"],
};
// what was said, read as an answer: no before yes ("I didn't" holds "did")
export function readAnswer(text) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z' ]+/g, ' ') + ' ';
  if (/ (later|in a bit|in a minute|soon|not now|remind me later) /.test(t)) return 'later';
  if (/ (no|nope|nah|not yet|didn't|didnt|did not|haven't|havent|have not|forgot|i forgot|not today) /.test(t)) return 'no';
  if (/ (yes|yeah|yep|yup|sure|did|done|i did|i have|already|of course|finished) /.test(t)) return 'yes';
  return '';
}
// "remind me to X ..." -> { kind:'habit', title, at, days } | { kind:'todo', title, due } | null
export function readRemind(text, t) {
  let s = String(text || '').trim().replace(/^(hey\s+[\w-]+[,!.]?\s+)?(please\s+)?((can|could|would) you\s+)?(please\s+)?remind me\b\s*(to\s+|about\s+|that\s+|of\s+)?/i, '');
  s = s.replace(/[\s.!?]+$/, '').replace(/\s+please$/i, '');
  if (!s) return null;
  let at = null;
  const tm = /\s*\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i.exec(s);
  if (tm) {
    let h = +tm[1]; const mi = +(tm[2] || 0), ap = (tm[3] || '').replace(/\./g, '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    if (h < 24 && mi < 60) { at = h * 60 + mi; s = (s.slice(0, tm.index) + s.slice(tm.index + tm[0].length)).trim(); }
  }
  const rep = /\s*\b(every\s*day|everyday|daily|each day|every morning|each morning|in the morning every day|every evening|every night|each night|every weekday|on weekdays|weekdays)\b/i.exec(s);
  if (rep) {
    const w = rep[1].toLowerCase(); s = (s.slice(0, rep.index) + s.slice(rep.index + rep[0].length)).trim();
    const def = /morning/.test(w) ? 8 * 60 + 30 : /evening/.test(w) ? 19 * 60 : /night/.test(w) ? 21 * 60 : 9 * 60;
    const m = at ?? def;
    return { kind: 'habit', title: upperFirst(youForm(s)), at: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, days: /weekday/.test(w) ? 'weekdays' : 'daily' };
  }
  let due = null;
  const inm = /\s*\bin\s+(\d+|a|an|half an)\s*(minutes?|mins?|hours?|hrs?)\b/i.exec(s);
  if (inm) {
    const n = /^half/.test(inm[1]) ? 0.5 : /^an?$/.test(inm[1]) ? 1 : +inm[1];
    due = t + n * (/^h/i.test(inm[2]) ? HOUR : MIN); s = (s.slice(0, inm.index) + s.slice(inm.index + inm[0].length)).trim();
  } else {
    const tmw = /\s*\btomorrow( morning| evening| night)?\b/i.exec(s), ton = /\s*\b(tonight|this evening)\b/i.exec(s);
    if (tmw) { const w = tmw[1] || ''; const m = at ?? (/morning/.test(w) ? 8 * 60 + 30 : /evening/.test(w) ? 19 * 60 : /night/.test(w) ? 21 * 60 : 9 * 60); due = atHour(t, Math.floor(m / 60), m % 60, 1); s = (s.slice(0, tmw.index) + s.slice(tmw.index + tmw[0].length)).trim(); }
    else if (ton) { const m = at ?? 20 * 60; due = atHour(t, Math.floor(m / 60), m % 60); s = (s.slice(0, ton.index) + s.slice(ton.index + ton[0].length)).trim(); }
    else if (at != null) { due = atHour(t, Math.floor(at / 60), at % 60); if (due <= t) due = atHour(t, Math.floor(at / 60), at % 60, 1); }
  }
  s = s.replace(/[\s,.!?]+$/, '');
  return s ? { kind: 'todo', title: upperFirst(youForm(s)), due } : null;
}

export function createMind({ dataDir, log = () => {}, broadcast = () => {}, activity = () => {}, quiet = null, game = null, env = {},
  getConf = () => ({}), setConf = () => {}, notes = null, calendar = null, say = null, clock = Date.now, timer = true, tickMs = MIN } = {}) {
  if (!dataDir) throw new Error('mind: dataDir is required');
  const FILE = path.join(dataDir, 'mind.json'), LOGF = path.join(dataDir, 'mind-log.jsonl');
  const now = () => Number(clock());
  const gateOk = () => {
    if (!quiet || typeof quiet.ok !== 'function') return false;                 // no gate means busy (fails closed)
    try { if (!quiet.ok()) return false; } catch { return false; }
    try { if (typeof game === 'function' && game()) return false; } catch { return false; }
    return true;
  };
  const conf = () => {
    const c = { ...DEFAULTS, ...((getConf && getConf()) || {}) };
    return {
      popups: clampInt(c.popups, 0, 20, DEFAULTS.popups), gap: clampInt(c.gapMinutes, 0, 24 * 60, DEFAULTS.gapMinutes) * MIN,
      qs: hm(c.quietStart, 22 * 60), qe: hm(c.quietEnd, 8 * 60), settle: clampInt(c.settleSeconds, 0, 3600, 60) * 1000,
      recallPerDay: clampInt(c.recallPerDay, 0, 3, 1), recallMin: clampInt(c.recallMinDays, 0, 3650, 30) * DAY,
      newPerDay: clampInt(c.newPerDay, 0, 100, 5), sessionSize: clampInt(c.sessionSize, 1, 100, 10),
      loose: clampInt(c.looseMinutes, 1, 24 * 60, 10) * MIN, goalStale: clampInt(c.goalStaleDays, 1, 365, 7) * DAY,
      spokenBrief: c.spokenBrief === true, hideText: c.hideText === true,
      habitVoice: c.habitVoice !== false, habitPopups: clampInt(c.habitPopups, 0, 30, DEFAULTS.habitPopups),
      excludeTags: (Array.isArray(c.excludeTags) ? c.excludeTags : []).map(t => String(t).replace(/^#/, '').toLowerCase()),
      excludeFolders: (Array.isArray(c.excludeFolders) ? c.excludeFolders : []).map(f => String(f).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()).filter(Boolean),
      weights: { ...DEFAULTS.recallWeights, ...(c.recallWeights && typeof c.recallWeights === 'object' ? c.recallWeights : {}) },
    };
  };
  const inQuietHours = (ms, c = conf()) => {
    const d = new Date(ms), m = d.getHours() * 60 + d.getMinutes();
    if (c.qs === c.qe) return false;
    return c.qs > c.qe ? (m >= c.qs || m < c.qe) : (m >= c.qs && m < c.qe);
  };

  // ---------- store ----------
  const freshPlan = () => ({ day: null, lastPopAt: 0, held: [], busy: false, clearSince: 0, streak: 0, lastNudged: null, loose: {}, ctx: [], briefDay: '', spokeDay: '' });
  let store = { v: 1, items: {}, plan: freshPlan() };
  try {
    const o = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (o && typeof o === 'object' && o.items && typeof o.items === 'object') store = { v: 1, items: o.items, plan: { ...freshPlan(), ...(o.plan || {}) } };
  } catch (e) {
    if (e.code !== 'ENOENT') { log('mind: mind.json unreadable, kept aside'); try { fs.renameSync(FILE, FILE + '.bad-' + now()); } catch {} }
  }
  const items = store.items, plan = store.plan;
  let writeP = null, dirty = false, stopped = false, seq = 0;
  async function write() {
    while (dirty) {
      dirty = false;
      const tmp = FILE + '.' + process.pid + '.' + (++seq) + '.tmp';
      try { await fsp.writeFile(tmp, JSON.stringify(store)); await fsp.rename(tmp, FILE); }
      catch (e) { log('mind: write failed', e.code || e.message); try { await fsp.unlink(tmp); } catch {} }
    }
    writeP = null;
  }
  const save = () => { dirty = true; if (!writeP) writeP = Promise.resolve().then(write); };
  const flush = async () => { while (writeP) await writeP; };
  // the log: ids, actions and grades only (never a title)
  const logLine = (id, action, extra = {}) => {
    const o = { id, at: now(), action };
    if (extra.grade) o.grade = extra.grade;
    if (extra.channel) o.channel = extra.channel;
    try { fs.appendFileSync(LOGF, JSON.stringify(o) + '\n'); } catch (e) { log('mind: log failed', e.code || ''); }
  };
  function scrubLog(id) {
    let text = ''; try { text = fs.readFileSync(LOGF, 'utf8'); } catch { return; }
    const keep = text.split('\n').filter(l => { if (!l) return false; try { return JSON.parse(l).id !== id; } catch { return false; } });
    const tmp = LOGF + '.' + process.pid + '.tmp';
    try { fs.writeFileSync(tmp, keep.length ? keep.join('\n') + '\n' : ''); fs.renameSync(tmp, LOGF); } catch (e) { log('mind: log rewrite failed', e.code || ''); }
  }

  // ---------- items ----------
  const newId = () => 'm-' + now().toString(36) + Math.random().toString(36).slice(2, 7);
  const isPrivateSrc = (src, tags, c = conf()) => {
    const p = src && typeof src.ref === 'string' ? src.ref.replace(/\\/g, '/').toLowerCase() : '';
    if (p && c.excludeFolders.some(f => p === f || p.startsWith(f + '/'))) return true;
    return (tags || []).some(t => c.excludeTags.includes(String(t).replace(/^#/, '').toLowerCase()));
  };
  const pub = it => it && JSON.parse(JSON.stringify(it));
  const emit = (op, it) => broadcast({ type: 'mind', op, item: pub(it) });
  const post = (it, op) => {
    it.posts = (it.posts || 0) + 1;
    const n = it.posts - 1;
    try {
      activity({ id: `a:mind:${it.id}:${n}`, type: 'mind', at: new Date(now()).toISOString(), title: it.title,
        text: it.kind === 'learn' ? '' : str(it.note || '', 600), from: 'mind', ref: { kind: it.kind, itemId: it.id, op, state: it.state, private: !!it.private } });
    } catch (e) { log('mind: activity failed', e.message); }
  };

  function add(b = {}, channel = 'api') {
    const kind = String(b.kind || 'todo');
    if (!KINDS.includes(kind)) throw bad('kind must be one of ' + KINDS.join(', '));
    const title = oneLine(b.title ?? b.cue, 300);
    if (!title) throw bad('title is required');
    const t = now(), c = conf();
    const src = b.src && typeof b.src === 'object' ? { type: SRC_TYPES.includes(b.src.type) ? b.src.type : 'manual', ref: str(b.src.ref, 400), at: toMs(b.src.at) || undefined } : { type: 'manual', ref: '' };
    const tags = Array.isArray(b.tags) ? b.tags.map(x => oneLine(x, 60)).filter(Boolean).slice(0, 20) : [];
    const it = { id: newId(), kind, title, created: t, state: 'active', due: null, private: b.private === true || isPrivateSrc(src, tags, c), src };
    if (tags.length) it.tags = tags;
    if (b.goal && items[b.goal] && items[b.goal].kind === 'goal') it.goal = b.goal;
    if (b.note) it.note = str(b.note, 600);
    if (kind === 'todo') {
      it.due = toMs(b.due);
      it.todo = { at: it.due, nudged: false };
      if (['daily', 'weekdays', 'weekly'].includes(b.repeat)) it.todo.repeat = b.repeat;
    } else if (kind === 'goal') {
      const m = b.match && typeof b.match === 'object' ? b.match : {};
      it.match = { repos: (Array.isArray(m.repos) ? m.repos : []).map(x => oneLine(x, 200)).filter(Boolean).slice(0, 20), tags: (Array.isArray(m.tags) ? m.tags : []).map(x => oneLine(x, 60).replace(/^#/, '')).filter(Boolean).slice(0, 20) };
      it.goal_ = { touched: t, raised: false };
    } else if (kind === 'habit') {
      const at = hm(b.at, -1) >= 0 ? b.at : '09:00', mins = hm(at, 540);
      it.habit = { at: `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`, days: b.days === 'weekdays' ? 'weekdays' : 'daily',
        ask: oneLine(b.ask, 200) || askOf(title), tries: clampInt(b.tries, 1, 6, 3), every: clampInt(b.every, 15, 600, 90), log: {}, asked: null, streak: 0 };
    } else if (kind === 'recall') {
      it.recall = { shown: 0, last: null };
      if (b.repos) it.repos = (Array.isArray(b.repos) ? b.repos : []).map(x => oneLine(x, 200)).slice(0, 10);
    } else {
      it.cue = oneLine(b.cue ?? title, 300);
      it.answer = str(b.answer, 2000);
      it.fsrs = fsrs.init(t);
      it.due = it.fsrs.due;
    }
    items[it.id] = it; save();
    logLine(it.id, 'add', { channel });
    emit('add', it); post(it, 'add');
    noteContext({ tags, repo: it.repos && it.repos[0] }, t);
    return it;
  }
  const bad = msg => Object.assign(new Error(msg), { status: 400 });
  const need = id => { const it = items[String(id || '')]; if (!it) throw Object.assign(new Error('no such item'), { status: 404 }); return it; };

  function snoozeUntil(until, t) {
    if (until === 'later') return t + 3 * HOUR;
    if (until === 'tomorrow') return atHour(t, 9, 0, 1);
    if (until === 'week') return atHour(t, 9, 0, 7);
    const ms = toMs(until); if (!ms || ms <= t) throw bad('until must be later than now, or later|tomorrow|week');
    return ms;
  }
  function nextRepeat(it, t) {
    const step = it.todo.repeat === 'weekly' ? 7 * DAY : DAY;
    let d = it.due || t;
    do d = atHour(d, new Date(d).getHours(), new Date(d).getMinutes(), step / DAY);       // calendar days (DST safe)
    while (d <= t || (it.todo.repeat === 'weekdays' && [0, 6].includes(new Date(d).getDay())));
    return d;
  }
  function act(id, what, until, channel = 'api') {
    const it = need(id), t = now();
    plan.streak = 0;                                                    // the owner answered: not ignoring us
    const finish = (op, extra) => { save(); logLine(it.id, op, { channel, ...(extra || {}) }); emit(op, it); return it; };
    switch (what) {
      case 'done': {
        if (it.kind === 'habit') { answer(it.id, 'yes', null, channel); return it; }   // a habit is never finished, only kept today
        if (it.kind === 'todo' && it.todo && it.todo.repeat) {
          it.due = it.todo.at = nextRepeat(it, t); it.todo.nudged = false; it.state = 'active'; it.lastDone = t;
          post(it, 'done'); touchGoalOf(it, t); return finish('done');
        }
        it.state = 'done'; it.doneAt = t; post(it, 'done'); touchGoalOf(it, t); return finish('done');
      }
      case 'snooze': {
        const u = snoozeUntil(until ?? 'later', t);
        it.state = 'snoozed'; it.until = u;
        if (it.kind === 'todo') { it.due = u; it.todo.at = u; it.todo.nudged = false; }
        return finish('snooze');
      }
      case 'drop': it.state = 'dropped'; dropHeld(it.id); return finish('drop');
      case 'reopen': it.state = 'active'; delete it.until; delete it.doneAt; return finish('reopen');
      case 'learn': {
        if (it.kind === 'learn') return it;
        it.kind = 'learn'; it.cue = it.cue || it.title; it.answer = it.answer || ''; it.fsrs = fsrs.init(t); it.due = t; it.state = 'active';
        delete it.todo; delete it.recall;
        post(it, 'learn'); return finish('learn');
      }
      case 'forget': forget(it.id); return null;
      default: throw bad('do must be done, snooze, drop, learn, forget or reopen');
    }
  }
  // forget: no trace in the store, the log, the held list, today's picks, or the feed
  function forget(id) {
    const it = items[id]; if (!it) return false;
    const n = it.posts || 0;
    delete items[id];
    dropHeld(id);
    if (plan.day && Array.isArray(plan.day.picks)) plan.day.picks = plan.day.picks.filter(x => x !== id);
    for (const [k, v] of Object.entries(plan.loose)) if (v.todo === id) delete plan.loose[k];
    if (plan.lastNudged === id) plan.lastNudged = null;
    for (const o of Object.values(items)) if (o.goal === id) delete o.goal;
    save(); scrubLog(id);
    for (let i = 0; i < n; i++) { try { activity({ id: `a:mind:${id}:${i}`, type: 'mind', removed: true }); } catch {} }
    broadcast({ type: 'mind', op: 'forget', item: { id } });
    return true;
  }
  const dropHeld = id => { plan.held = plan.held.filter(x => x !== id); };

  function grade(id, g, channel = 'session') {
    const it = need(id), t = now();
    const gr = g === 'again' || g === 1 || g === 'forgot' ? 'again' : g === 'good' || g === 3 || g === 'still' ? 'good' : '';
    if (!gr) throw bad("grade must be 'again' or 'good'");
    plan.streak = 0;
    if (it.kind === 'learn') {
      const wasNew = !it.fsrs || it.fsrs.state === 'new';
      it.fsrs = fsrs.next(it.fsrs, gr, t); it.due = it.fsrs.due;
      if (wasNew) { dayPlan(t).newDone++; }
    } else if (it.kind === 'recall') {
      it.recall = { ...(it.recall || { shown: 0 }), last: t, answer: gr };
    } else throw bad('only learn and recall items are graded');
    save(); logLine(it.id, 'grade', { grade: gr, channel }); emit('grade', it);
    return { item: it, offer: it.kind === 'recall' && gr === 'again' ? 'learn' : undefined };
  }

  // ---------- goals and context ----------
  function noteContext({ repo, tags, path: p } = {}, t = now()) {
    const e = { at: t };
    if (repo) e.repo = String(repo).slice(0, 200);
    if (Array.isArray(tags) && tags.length) e.tags = tags.map(x => String(x).replace(/^#/, '').toLowerCase()).slice(0, 20);
    if (p) e.path = String(p).slice(0, 400);
    if (!e.repo && !e.tags && !e.path) return;
    plan.ctx = [...plan.ctx.filter(x => t - x.at < 2 * DAY), e].slice(-200);
  }
  function touchGoalOf(it, t) { if (it.goal && items[it.goal]) { items[it.goal].goal_ = { touched: t, raised: false }; } }
  // work happened (a commit in a repo, a note with tags): goals that match count it as progress
  function touch(w = {}) {
    const t = toMs(w.at) || now();
    noteContext(w, t);
    const tags = (w.tags || []).map(x => String(x).replace(/^#/, '').toLowerCase());
    let n = 0;
    for (const g of Object.values(items)) {
      if (g.kind !== 'goal' || g.state !== 'active' || !g.match) continue;
      const hit = (w.repo && g.match.repos.some(r => r.toLowerCase() === String(w.repo).toLowerCase())) || g.match.tags.some(x => tags.includes(x.toLowerCase()));
      if (hit) { g.goal_ = { touched: Math.max(t, g.goal_ ? g.goal_.touched : 0), raised: false }; n++; }
    }
    save();
    return n;
  }

  // ---------- loose ends (agents) ----------
  // addLoose(agent): the agents part reports an agent's state; a needs-you open looseMinutes becomes a to-do,
  // and the to-do is done by itself when the agent stops needing you. agent = { id, state, name?, project?, since? }
  function addLoose(a) {
    if (!a || !a.id) return null;
    const id = String(a.id).slice(0, 200), t = now(), cur = plan.loose[id];
    if (a.state === 'needs-you') {
      if (!cur) { plan.loose[id] = { since: toMs(a.since) || t, name: oneLine(a.name || a.project || '', 80) }; save(); }
      return plan.loose[id];
    }
    if (cur) {
      delete plan.loose[id];
      const it = cur.todo && items[cur.todo];
      if (it && it.state === 'active') act(it.id, 'done', null, 'agent');
      save();
    }
    return null;
  }
  // the whole roster at once: agents we were tracking that are missing from the list count as resolved
  function syncAgents(list = []) {
    const seen = new Set();
    for (const a of list || []) { if (a && a.id) { seen.add(String(a.id)); addLoose(a); } }
    for (const id of Object.keys(plan.loose)) if (!seen.has(id)) addLoose({ id, state: 'gone' });
  }
  function looseTick(t, c) {
    for (const [aid, l] of Object.entries(plan.loose)) {
      if (l.todo || t - l.since < c.loose) continue;
      const it = add({ kind: 'todo', title: `${l.name || 'An agent'} needs you`, due: l.since + c.loose, src: { type: 'worker', ref: aid } }, 'agent');
      it.todo.nudged = true;                 // the instant alert is the agents part's; this one lives in the feed and brief
      l.todo = it.id; save();
    }
  }

  // ---------- notes (M2): open dated tasks and `::` cards, read only ----------
  async function syncNotes() {
    if (!notes) return 0;
    let n = 0;
    const c = conf();
    const byRef = new Map(Object.values(items).filter(i => i.src && i.src.type === 'note').map(i => [i.kind + '|' + i.src.ref, i]));
    try {
      const tasks = typeof notes.tasks === 'function' ? await notes.tasks() : null;
      if (Array.isArray(tasks)) for (const k of tasks) {
        if (!k || !k.path || !k.text) continue;
        const ref = `${k.path}#${k.line ?? hash(String(k.text))}`;
        const old = byRef.get('todo|' + ref);
        if (old) { if (k.done && old.state === 'active') { act(old.id, 'done', null, 'note'); n++; } continue; }
        if (k.done) continue;
        add({ kind: 'todo', title: k.text, due: k.due ? atHour(toMs(k.due) ?? now(), 9) : null, src: { type: 'note', ref }, tags: k.tags, private: isPrivateSrc({ ref: k.path }, k.tags, c) }, 'note'); n++;
      }
      const cards = typeof notes.cards === 'function' ? await notes.cards() : null;
      if (Array.isArray(cards)) for (const k of cards) {
        if (!k || !k.path || !k.cue) continue;
        const ref = `${k.path}::${hash(String(k.cue))}`;
        if (byRef.has('learn|' + ref)) continue;
        add({ kind: 'learn', title: k.cue, cue: k.cue, answer: k.answer, src: { type: 'note', ref }, tags: k.tags, private: isPrivateSrc({ ref: k.path }, k.tags, c) }, 'note'); n++;
      }
    } catch (e) { log('mind: notes sync failed', e.message); }
    return n;
  }

  // ---------- the day ----------
  function dayPlan(t) {
    const d = dayOf(t);
    if (!plan.day || plan.day.date !== d) {
      plan.day = { date: d, used: 0, halved: false, picks: null, newDone: 0, pops: [] };
      plan.held = []; plan.clearSince = 0; plan.streak = 0; save();
    }
    return plan.day;
  }
  const budgetMax = (dp, c) => dp.halved ? Math.floor(c.popups / 2) : c.popups;
  const canPop = (t, c, dp) => !inQuietHours(t, c) && dp.used < budgetMax(dp, c) && (!plan.lastPopAt || t - plan.lastPopAt >= c.gap);

  // "Remember this?": weighted, seeded by the date, so a day picks the same things on every run
  function pickRecall(t = now()) {
    const dp = dayPlan(t), c = conf();
    if (Array.isArray(dp.picks)) return dp.picks.filter(id => items[id]);
    const ctx = plan.ctx.filter(x => t - x.at < 2 * DAY);
    const ctxTags = new Set(ctx.flatMap(x => x.tags || [])), ctxRepos = new Set(ctx.map(x => x.repo).filter(Boolean)), ctxPaths = new Set(ctx.map(x => x.path).filter(Boolean));
    const td = new Date(t);
    const pool = Object.values(items).filter(i => i.kind === 'recall' && i.state === 'active' && !i.private && t - ((i.src && i.src.at) || i.created) >= c.recallMin)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map(i => {
        const born = new Date((i.src && i.src.at) || i.created);
        const shares = (i.tags || []).some(x => ctxTags.has(String(x).toLowerCase())) || (i.repos || []).some(r => ctxRepos.has(r)) || (i.src && ctxPaths.has(i.src.ref));
        const onThisDay = born.getMonth() === td.getMonth() && born.getDate() === td.getDate();
        const w = (Number(c.weights[i.src && i.src.type]) || 1) * (shares ? 3 : 1) * Math.pow(0.25, (i.recall && i.recall.shown) || 0) * (onThisDay ? 2 : 1);
        return { i, w };
      }).filter(x => x.w > 0);
    const r = rng(hash('mind:' + dp.date)), picks = [];
    while (picks.length < c.recallPerDay && pool.length) {
      const total = pool.reduce((s, x) => s + x.w, 0);
      let x = r() * total, k = 0;
      while (k < pool.length - 1 && (x -= pool[k].w) > 0) k++;
      picks.push(pool.splice(k, 1)[0].i);
    }
    dp.picks = picks.map(i => i.id);
    for (const i of picks) { i.recall = { ...(i.recall || {}), shown: ((i.recall && i.recall.shown) || 0) + 1, last: t }; logLine(i.id, 'shown', { channel: 'feed' }); post(i, 'pick'); emit('pick', i); }
    save();
    return dp.picks;
  }

  // the learn cards to review now: due ones most at risk first, then today's allowance of new ones
  function next(n, t = now()) {
    const c = conf(), dp = dayPlan(t), size = clampInt(n, 1, 100, c.sessionSize);
    const learn = Object.values(items).filter(i => i.kind === 'learn' && i.state === 'active');
    const due = learn.filter(i => i.fsrs && i.fsrs.state !== 'new' && i.fsrs.due <= t)
      .map(i => ({ i, r: fsrs.retrievability(i.fsrs, t) })).sort((a, b) => a.r - b.r || a.i.fsrs.due - b.i.fsrs.due).map(x => x.i);
    const fresh = learn.filter(i => !i.fsrs || i.fsrs.state === 'new').sort((a, b) => a.created - b.created);
    const newLeft = Math.max(0, c.newPerDay - dp.newDone);
    const out = due.slice(0, size);
    out.push(...fresh.slice(0, Math.min(newLeft, size - out.length)));
    return { items: out, due: due.length, new: Math.min(newLeft, fresh.length) };
  }

  const endOfDay = t => atHour(t, 0, 0, 1) - 1;
  function today(t = now()) {
    const c = conf(), dp = dayPlan(t);
    const all = Object.values(items);
    const todos = all.filter(i => i.kind === 'todo' && i.state === 'active' && (i.due == null || i.due <= endOfDay(t)))
      .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.created - b.created);
    const goals = all.filter(i => i.kind === 'goal' && i.state === 'active').sort((a, b) => a.created - b.created).map(g => ({
      ...pub(g), stale: t - ((g.goal_ && g.goal_.touched) || g.created) >= c.goalStale,
      todos: all.filter(i => i.goal === g.id && i.kind === 'todo' && i.state === 'active').map(pub),
      progress: { done: all.filter(i => i.goal === g.id && i.state === 'done').length, open: all.filter(i => i.goal === g.id && i.state === 'active').length },
    }));
    const recall = pickRecall(t).map(id => items[id]).filter(i => i && i.state === 'active');
    const rv = next(c.sessionSize, t);
    const habits = all.filter(i => i.kind === 'habit' && i.state === 'active').sort((a, b) => hm(a.habit.at, 0) - hm(b.habit.at, 0))
      .map(i => ({ ...pub(i), today: habitState(i, t) }));
    const counts = { goals: goals.length, todo: todos.length, recall: recall.length, review: rv.due + rv.new };
    const openH = habits.filter(h => h.today === 'open' || h.today === 'no').length; if (openH) counts.habits = openH;
    let events = []; if (calendar && typeof calendar.upcoming === 'function') try { events = calendar.upcoming(36, t); } catch (e) { log('mind: calendar failed', e.message); }
    if (events.length) counts.events = events.length;
    return {
      ok: true, date: dp.date, brief: briefText(counts), counts, goals, todo: todos.map(pub), recall: recall.map(pub), habits, events,
      review: { due: rv.due, new: rv.new, minutes: Math.max(rv.due + rv.new ? 1 : 0, Math.round((rv.due + rv.new) * 8 / 60)) },
      later: all.filter(i => i.kind === 'todo' && (i.state === 'snoozed' || (i.state === 'active' && i.due > endOfDay(t)))).length,
      held: plan.held.length, gate: gateOk(),
      budget: { max: budgetMax(dp, c), used: dp.used, quietHours: inQuietHours(t, c), next: plan.lastPopAt ? plan.lastPopAt + c.gap : null },
    };
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function briefText(k) {
    const parts = [];
    if (k.goals) parts.push(plural(k.goals, 'goal', 'goals'));
    if (k.todo) parts.push(`${k.todo} to do`);
    if (k.habits) parts.push(`${k.habits} habit${k.habits === 1 ? '' : 's'} to check`);
    if (k.events) parts.push(`${k.events} coming up`);
    if (k.recall) parts.push(`${k.recall} to remember`);
    if (k.review) parts.push(`${k.review} to review`);
    return parts.length ? parts.join(' · ') : 'Nothing waiting. A clear day.';
  }
  // the spoken form is a fixed template too (no model); private items are only counted, never named
  async function brief({ speak = false } = {}) {
    const k = today(), c = conf();
    const said = (k.counts.todo || k.counts.review || k.counts.recall)
      ? `Today: ${[k.counts.todo && `${k.counts.todo} to do`, k.counts.recall && `${k.counts.recall} to remember`, k.counts.review && `${k.counts.review} cards to review`].filter(Boolean).join(', ')}.`
      : 'Nothing waiting today.';
    let spoken = false;
    if (speak && c.spokenBrief && gateOk()) {
      try {
        if (typeof say === 'function') { await say(said); spoken = true; }
        else if (env && env.ANIMA_HUB_URL) {
          const r = await fetch(String(env.ANIMA_HUB_URL).replace(/\/+$/, '') + '/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: said, by: 'mind' }), signal: AbortSignal.timeout(1500) });
          spoken = r.ok;
        }
      } catch (e) { log('mind: say failed', e.message); }
      if (spoken) { plan.spokeDay = k.date; save(); logLine('brief', 'spoken', { channel: 'voice' }); }
    }
    return { ok: true, text: k.brief, said, spoken };
  }

  // ---------- habits ----------
  const pickWord = (list, it, t) => list[hash(it.id + dayOf(t) + ((it.habit.asked && it.habit.asked.n) || 0)) % list.length]
    .replace('{t}', lowerFirst(youForm(it.title)).replace(/[.!?]+$/, '')).replace('{T}', upperFirst(youForm(it.title)).replace(/[.!?]+$/, ''));
  const isHabitDay = (it, t) => it.habit.days !== 'weekdays' || ![0, 6].includes(new Date(t).getDay());
  // today's state: 'yes' (done), 'no' (said not yet), 'open' (time has come, not answered), 'later' (before its time), 'off' (not today)
  // she missed it with them yesterday (a habit day not done): ask earlier, once more, a little more often
  function missedYesterday(it, t) {
    const y = atHour(t, 12, 0, -1);
    return isHabitDay(it, y) && it.habit.log[dayOf(y)] !== 'yes' && !!(it.habit.log[dayOf(y)] || it.habit.asked && it.habit.asked.date === dayOf(y));
  }
  function habitState(it, t) {
    const h = it.habit, d = dayOf(t);
    if (!isHabitDay(it, t)) return 'off';
    if (h.log[d] === 'yes') return 'yes';
    if (h.log[d] === 'no') return 'no';
    const m = new Date(t).getHours() * 60 + new Date(t).getMinutes();
    return m >= hm(h.at, 540) - (missedYesterday(it, t) ? 30 : 0) ? 'open' : 'later';
  }
  function habitDue(it, t) {
    if (it.kind !== 'habit' || it.state !== 'active') return false;
    const st = habitState(it, t); if (st !== 'open' && st !== 'no') return false;
    const h = it.habit, a = h.asked && h.asked.date === dayOf(t) ? h.asked : { n: 0, last: 0 };
    const owe = missedYesterday(it, t);
    return a.n < h.tries + (owe ? 1 : 0) && (!a.last || t - a.last >= (owe ? Math.max(30, Math.round(h.every * 2 / 3)) : h.every) * MIN);
  }
  function habitAsk(it, t, c, dp) {
    const h = it.habit, d = dayOf(t);
    const a = h.asked && h.asked.date === d ? h.asked : { date: d, n: 0, last: 0 };
    const line = a.n === 0 ? (missedYesterday(it, t) ? pickWord(WORDS.owned, it, t) : h.ask) : pickWord(WORDS.again, it, t);
    h.asked = { date: d, n: a.n + 1, last: t };
    dp.habits = (dp.habits || 0) + 1; plan.lastHabitAt = t; plan.lastAsk = it.id;
    logLine(it.id, 'ask', { channel: 'pop' }); save();
    const o = nudgeItem(it, c); o.kind = 'habit'; o.ask = it.private || c.hideText ? 'A check-in from Anima' : line;
    broadcast({ type: 'nudge', item: o });
    if (c.habitVoice && !it.private && typeof say === 'function') { try { say(line); } catch (e) { log('mind: say failed', e.message); } }
    return line;
  }
  function answer(id, ans, text, channel = 'api') {
    const it = need(id || plan.lastAsk);
    if (it.kind !== 'habit') throw bad('only habits take an answer');
    const a = ans === 'yes' || ans === 'no' || ans === 'later' ? ans : readAnswer(text);
    if (!a) throw bad("answer must be yes, no or later (or text that says so)");
    const t = now(), d = dayOf(t), h = it.habit;
    plan.streak = 0;
    let said;
    if (a === 'yes') {
      if (h.log[d] !== 'yes') {
        const y = dayOf(atHour(t, 12, 0, -1));
        h.streak = h.log[y] === 'yes' ? (h.streak || 0) + 1 : 1;
        h.log[d] = 'yes'; post(it, 'yes');
      }
      said = pickWord(WORDS.yes, it, t);
    } else if (a === 'no') {
      if (h.log[d] !== 'yes') h.log[d] = 'no';
      h.asked = { date: d, n: (h.asked && h.asked.date === d ? h.asked.n : 1), last: t };
      said = pickWord(WORDS.no, it, t);
    } else {
      h.asked = { date: d, n: (h.asked && h.asked.date === d ? h.asked.n : 1), last: t };
      said = pickWord(WORDS.later, it, t);
    }
    const keep = Object.keys(h.log).sort().slice(-120); h.log = Object.fromEntries(keep.map(k => [k, h.log[k]]));
    save(); logLine(it.id, 'answer-' + a, { channel }); emit('update', it);
    return { item: it, answer: a, said, talk: a === 'no' };
  }
  function remind(text, channel = 'voice') {
    const r = readRemind(text, now());
    if (!r) throw bad('say what to be reminded of, like "remind me to drink water every day"');
    const it = add(r, channel);
    let said;
    if (it.kind === 'habit') said = `Okay. Every ${it.habit.days === 'weekdays' ? 'weekday' : 'day'} at ${it.habit.at} I'll ask you: ${it.habit.ask}`;
    else if (it.due) said = `Okay. I'll remind you to ${lowerFirst(it.title)} ${dayOf(it.due) === dayOf(now()) ? 'at' : 'tomorrow at'} ${new Date(it.due).toTimeString().slice(0, 5)}.`;
    else said = `Okay. "${it.title}" is on your list for today.`;
    return { item: it, said };
  }

  // ---------- the planner (one tick a minute) ----------
  const nudgeItem = (it, c) => { const o = pub(it); if (c.hideText || it.private) { o.title = ''; o.hidden = true; } return o; };
  function pop(msg, t, dp) { dp.used++; dp.pops.push(t); plan.lastPopAt = t; broadcast(msg); }
  function tick() {
    if (stopped) return;
    const t = now(), c = conf(), dp = dayPlan(t);
    // wake snoozed items
    for (const it of Object.values(items)) if (it.state === 'snoozed' && it.until && it.until <= t) { it.state = 'active'; delete it.until; save(); emit('update', it); }
    looseTick(t, c);
    // a goal untouched for goalStaleDays is brought up once, in the feed
    for (const g of Object.values(items)) if (g.kind === 'goal' && g.state === 'active' && g.goal_ && !g.goal_.raised && t - g.goal_.touched >= c.goalStale) { g.goal_.raised = true; post(g, 'stale'); emit('update', g); save(); }
    // the brief card once a day, after quiet hours (silent; spoken only by the switch)
    if (plan.briefDay !== dp.date && !inQuietHours(t, c)) {
      plan.briefDay = dp.date; save();
      const k = today(t);
      try { activity({ id: `a:mind:brief-${dp.date}:0`, type: 'mind', at: new Date(t).toISOString(), title: k.brief, text: '', from: 'mind', ref: { kind: 'brief', itemId: 'brief-' + dp.date, op: 'brief', counts: k.counts } }); } catch {}
      if (c.spokenBrief && plan.spokeDay !== dp.date && gateOk()) brief({ speak: true }).catch(() => {});
    } else if (c.spokenBrief && plan.briefDay === dp.date && plan.spokeDay !== dp.date && gateOk() && !inQuietHours(t, c)) brief({ speak: true }).catch(() => {});

    const due = Object.values(items).filter(i => i.kind === 'todo' && i.state === 'active' && !i.private && i.due != null && i.due <= t && i.todo && !i.todo.nudged)
      .sort((a, b) => a.due - b.due);
    const ok = gateOk();
    if (!ok) {
      if (!plan.busy) { plan.busy = true; save(); }
      plan.clearSince = 0;
      for (const it of due) { it.todo.nudged = true; if (!plan.held.includes(it.id)) plan.held.push(it.id); logLine(it.id, 'held', { channel: 'pop' }); save(); }
      return;
    }
    if (plan.busy) { plan.busy = false; plan.clearSince = t; save(); }
    // habit check-ins: own budget, five minutes apart, after a busy spell settles; the owner's own time, so quiet hours don't apply
    if (!(plan.clearSince && t - plan.clearSince < c.settle) && (dp.habits || 0) < c.habitPopups && (!plan.lastHabitAt || t - plan.lastHabitAt >= 5 * MIN)) {
      const h = Object.values(items).filter(i => habitDue(i, t)).sort((a, b) => hm(a.habit.at, 0) - hm(b.habit.at, 0))[0];
      if (h) { habitAsk(h, t, c, dp); return; }
    }
    plan.held = plan.held.filter(id => items[id] && items[id].state === 'active');
    if (plan.held.length) {
      if (plan.clearSince && t - plan.clearSince < c.settle) return;              // wait for a breakpoint
      if (!canPop(t, c, dp)) return;
      for (const it of due) { it.todo.nudged = true; if (!plan.held.includes(it.id)) plan.held.push(it.id); }
      const list = plan.held.map(id => items[id]);
      plan.held = [];
      for (const it of list) logLine(it.id, 'nudge', { channel: 'catchup' });
      pop({ type: 'nudge', item: { id: 'catchup:' + dp.date + ':' + dp.used, kind: 'catchup', count: list.length, ids: list.map(i => i.id), items: list.map(i => nudgeItem(i, c)) } }, t, dp);
      save();
      return;
    }
    if (!due.length || !canPop(t, c, dp)) return;
    const it = due[0];
    // nagging guard: three nudges in a row with no answer halve the day's pop-ups
    if (plan.lastNudged && items[plan.lastNudged] && items[plan.lastNudged].state === 'active') { if (++plan.streak >= 3) dp.halved = true; }
    if (dp.used >= budgetMax(dp, c)) { save(); return; }
    it.todo.nudged = true; plan.lastNudged = it.id;
    logLine(it.id, 'nudge', { channel: 'pop' });
    pop({ type: 'nudge', item: nudgeItem(it, c) }, t, dp);
    post(it, 'nudge');
    save();
  }
  let notesTick = 0;
  const loop = () => { try { tick(); } catch (e) { log('mind: tick failed', e.message); } if (notes && ++notesTick % 5 === 1) syncNotes(); };
  let iv = null, first = null;
  if (timer) { iv = setInterval(loop, tickMs); if (iv.unref) iv.unref(); first = setTimeout(loop, 2000); if (first.unref) first.unref(); }

  // ---------- http ----------
  async function handle(req, res, u, readBody, json) {
    const p = u.pathname.replace(/\/+$/, '');
    const q = u.searchParams;
    const fail = (e) => json(res, e.status || 400, { ok: false, error: e.message });
    try {
      if (req.method === 'GET') {
        if (p === '/api/mind' || p === '/api/mind/today') return json(res, 200, today()), true;
        if (p === '/api/mind/list') {
          const kind = q.get('kind'), state = q.get('state'), before = toMs(q.get('before')), n = clampInt(q.get('n'), 1, 5000, 100);
          const all = Object.values(items).filter(i => (!kind || i.kind === kind) && (!state || i.state === state) && (!before || i.created < before))
            .sort((a, b) => b.created - a.created || (a.id < b.id ? 1 : -1));
          return json(res, 200, { ok: true, items: all.slice(0, n).map(pub), more: all.length > n }), true;
        }
        if (p === '/api/mind/next') { const r = next(q.get('n')); return json(res, 200, { ok: true, items: r.items.map(pub), due: r.due, new: r.new }), true; }
        if (p === '/api/mind/item') { const it = items[q.get('id') || '']; return json(res, it ? 200 : 404, it ? { ok: true, item: pub(it) } : { ok: false, error: 'no such item' }), true; }
        return false;
      }
      if (req.method !== 'POST') return false;
      if (!['/api/mind/add', '/api/mind/grade', '/api/mind/act', '/api/mind/brief', '/api/mind/answer', '/api/mind/remind'].includes(p)) return false;
      const b = (await readBody(req)) || {};
      if (typeof b !== 'object' || Array.isArray(b)) throw bad('body must be an object');
      if (p === '/api/mind/add') return json(res, 200, { ok: true, item: pub(add(b, b.channel === 'drop' ? 'drop' : 'api')) }), true;
      if (p === '/api/mind/grade') { const r = grade(b.id, b.grade); return json(res, 200, { ok: true, item: pub(r.item), offer: r.offer }), true; }
      if (p === '/api/mind/act') { const it = act(b.id, b.do, b.until); return json(res, 200, { ok: true, item: it ? pub(it) : null }), true; }
      if (p === '/api/mind/brief') return json(res, 200, await brief({ speak: b.speak === true })), true;
      if (p === '/api/mind/answer') { const r = answer(b.id, b.answer, b.text, b.by === 'voice' ? 'voice' : 'api'); return json(res, 200, { ok: true, item: pub(r.item), answer: r.answer, said: r.said, talk: r.talk }), true; }
      if (p === '/api/mind/remind') { const r = remind(b.text, b.by === 'voice' ? 'voice' : 'api'); return json(res, 200, { ok: true, item: pub(r.item), said: r.said }), true; }
    } catch (e) { if (e && e.status) { fail(e); return true; } throw e; }
    return false;
  }

  return {
    handle, tick, breakpoint: () => tick(), add, act, grade, forget, answer, remind, today, next, list: () => Object.values(items).map(pub),
    get: id => pub(items[id]), brief, pickRecall, addLoose, loose: addLoose, syncAgents, touch, syncNotes, flush,
    inQuietHours: t => inQuietHours(t ?? now()), state: () => ({ day: pub(plan.day), held: [...plan.held], lastPopAt: plan.lastPopAt, busy: plan.busy, loose: Object.keys(plan.loose).length, items: Object.keys(items).length }),
    async stop() { stopped = true; clearInterval(iv); clearTimeout(first); await flush(); },
  };
}
export default createMind;
