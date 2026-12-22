// Calendar: your appointments become Anima's reminders.
// Events come from the Google Calendar you already connected to Claude. `claude -p` (Haiku) calls that connector's
// list_events and hands back JSON, so there is no API key, OAuth app or token to look after here. About a cent a sync.
//
// What it does:
//  - syncs the next `days` days every `every` minutes (and when you press Sync), keeps them in calendar.json
//  - `lead` minutes before a timed event Anima tells you (small card + spoken line when `voice`), through the quiet gate:
//    while a game or full screen holds the gate the reminder waits, and is still given until 15 minutes after the start
//  - once a morning (after `morning`), if today has appointments, she says what today holds
//  - Snooze (10 min by default) asks again later; OK closes it
// Private events (and everything while mind.hideText is on) are never read out by name.
//
// GET  /api/calendar            -> { ok, enabled, syncedAt, error, syncing, upcoming:[event + state] }
// POST /api/calendar/sync       -> starts a sync now
// POST /api/calendar/act {id, do:'ok'|'snooze', min?}
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const MIN = 60000, HOUR = 60 * MIN;
export const CAL_DEFAULTS = {
  enabled: false,   // off until you turn it on: each sync runs Claude (uses your Claude usage)
  every: 120,          // minutes between syncs
  days: 7,             // how far ahead to look
  lead: 30,            // minutes before an event that she tells you
  snooze: 10,          // minutes a snooze waits
  voice: true,         // say the reminder out loud (through the quiet gate)
  morning: '08:00',    // the "today you have..." line, once a day after this time
  claude: 'claude',    // the Claude Code command (it carries your Google Calendar connection)
  model: 'haiku',
};
const TOOLS = 'mcp__claude_ai_Google_Calendar__list_events,mcp__claude_ai_Google_Calendar__list_calendars';

const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const pad = n => String(n).padStart(2, '0');
const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? Math.min(23, +m[1]) * 60 + Math.min(59, +m[2]) : 8 * 60; };
export const clock12 = t => { const d = new Date(t); const h = d.getHours(), m = d.getMinutes(); return `${h % 12 || 12}${m ? ':' + pad(m) : ''} ${h < 12 ? 'AM' : 'PM'}`; };

// one event from whatever the model returned; null if it can't be used
export function normEvent(o) {
  if (!o || typeof o !== 'object') return null;
  const title = String(o.title || o.summary || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const sRaw = String(o.start || ''), eRaw = String(o.end || '');
  const allDay = o.allDay === true || /^\d{4}-\d{2}-\d{2}$/.test(sRaw);
  const local = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : NaN; };
  const start = allDay ? local(sRaw.slice(0, 10)) : Date.parse(sRaw);
  if (!Number.isFinite(start)) return null;
  let end = allDay ? local(eRaw.slice(0, 10)) : Date.parse(eRaw);
  if (!Number.isFinite(end) || end < start) end = start + (allDay ? 24 * HOUR : HOUR);
  const link = /^https:\/\/(www\.)?(calendar\.)?google\.com\//.test(String(o.link || o.htmlLink || '')) ? String(o.link || o.htmlLink) : '';
  return {
    id: String(o.id || `${title}@${start}`).slice(0, 200), title: title || 'Busy', start, end, allDay,
    location: String(o.location || '').replace(/\s+/g, ' ').trim().slice(0, 200), calendar: String(o.calendar || '').slice(0, 100),
    link, private: o.private === true || /^(private|confidential)$/i.test(String(o.visibility || '')),
  };
}
// the JSON array inside a model reply (it may wrap it in prose or a code fence)
export function readEvents(text) {
  const s = String(text || ''); const a = s.indexOf('['), b = s.lastIndexOf(']');
  if (a < 0 || b < a) throw new Error('no event list in the reply');
  const arr = JSON.parse(s.slice(a, b + 1));
  if (!Array.isArray(arr)) throw new Error('not a list');
  const seen = new Set(), out = [];
  for (const o of arr) { const e = normEvent(o); if (e && !seen.has(e.id + e.start)) { seen.add(e.id + e.start); out.push(e); } }
  return out.sort((x, y) => x.start - y.start).slice(0, 400);
}

export function promptFor(from, to) {
  return [
    'Use the Google Calendar connector. Call list_calendars, then call list_events (recurring events expanded into single instances)',
    'on the primary calendar and on every calendar the user owns, skipping holiday, birthday and other people\'s shared calendars,',
    `from ${new Date(from).toISOString()} to ${new Date(to).toISOString()}.`,
    'Reply with ONLY a JSON array, no prose, one object per event:',
    '{"id":"event id","title":"summary","start":"ISO 8601 with UTC offset, or YYYY-MM-DD if all-day","end":"same form","allDay":bool,',
    '"location":"","calendar":"calendar name","link":"the event htmlLink","private":true if its visibility is private or confidential}.',
    'If there are no events, reply [].',
  ].join(' ');
}

// runs `claude -p` with only the calendar tools allowed; resolves with the reply text
function viaClaude(c, from, to, env) {
  return new Promise((resolve, reject) => {
    const args = ['-p', '--model', c.model, '--output-format', 'json', '--allowedTools', TOOLS];
    // This server may have been started from inside a Claude session: without its labels the job counts as a background job, not as a chat.
    env = { ...env }; for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT']) delete env[k];
    let ch;
    try { ch = spawn(c.claude, args, { cwd: os.tmpdir(), env, windowsHide: true, shell: process.platform === 'win32' }); }
    catch (e) { reject(e); return; }
    let out = '', err = '';
    const kill = setTimeout(() => { try { ch.kill(); } catch {} reject(new Error('calendar sync timed out')); }, 240000);
    ch.stdout.on('data', d => { out += d; if (out.length > 4e6) ch.kill(); });
    ch.stderr.on('data', d => { err += d; });
    ch.on('error', e => { clearTimeout(kill); reject(e); });
    ch.on('close', code => {
      clearTimeout(kill);
      try {
        const j = JSON.parse(out);
        if (j.is_error) throw new Error(String(j.result || 'claude reported an error').slice(0, 200));
        resolve({ text: String(j.result || ''), cost: j.total_cost_usd });
      } catch (e) { reject(new Error(code ? `claude exited ${code}: ${err.slice(0, 200)}` : e.message)); }
    });
    ch.stdin.end(promptFor(from, to));
  });
}

export function createCalendar({ dataDir, log = () => {}, broadcast = () => {}, activity = () => {}, quiet = null, game = null,
  say = null, getConf = () => ({}), getMindConf = () => ({}), env = process.env, clock = Date.now, timer = true, tickMs = MIN,
  fetchEvents = null } = {}) {
  if (!dataDir) throw new Error('calendar: dataDir is required');
  const FILE = path.join(dataDir, 'calendar.json');
  const now = () => Number(clock());
  // A test copy (its own data folder, or run from a work folder) never asks the real calendar.
  const testCopy = !fetchEvents && (!!env.SHOWCASE_DATA || /[\\/]swarm[\\/]/i.test(import.meta.url));
  const conf = () => {
    const u = (getConf && getConf()) || {}, c = { ...CAL_DEFAULTS, ...u };
    c.every = clampInt(c.every, 15, 24 * 60, CAL_DEFAULTS.every); c.days = clampInt(c.days, 1, 31, CAL_DEFAULTS.days);
    c.lead = clampInt(c.lead, 1, 240, CAL_DEFAULTS.lead); c.snooze = clampInt(c.snooze, 1, 120, CAL_DEFAULTS.snooze);
    c.enabled = c.enabled !== false && !testCopy; c.voice = c.voice !== false;
    if (typeof c.claude !== 'string' || !c.claude.trim()) c.claude = 'claude';
    if (!/^[\w.-]{1,40}$/.test(String(c.model))) c.model = 'haiku';
    return c;
  };
  const gateOk = () => {
    if (!quiet || typeof quiet.ok !== 'function') return false;               // no gate means busy (fails closed)
    try { if (!quiet.ok()) return false; } catch { return false; }
    try { if (typeof game === 'function' && game()) return false; } catch { return false; }
    return true;
  };
  let st = { events: [], syncedAt: 0, error: '', marks: {}, morningDay: '' };
  try { const o = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (o && Array.isArray(o.events)) st = { ...st, ...o }; } catch {}
  let writing = Promise.resolve(), seq = 0;
  const save = () => (writing = writing.then(async () => {
    const tmp = `${FILE}.${process.pid}.${++seq}.tmp`;
    try { await fsp.writeFile(tmp, JSON.stringify(st)); await fsp.rename(tmp, FILE); } catch (e) { log('calendar: save failed', e.message); try { await fsp.unlink(tmp); } catch {} }
  }));
  const key = e => `${e.id}@${e.start}`;
  const hidden = e => e.private || !!(getMindConf() || {}).hideText;
  const pub = (e, t = now()) => {
    const m = st.marks[key(e)] || null;
    return { key: key(e), title: hidden(e) ? 'Appointment' : e.title, private: hidden(e), start: e.start, end: e.end, allDay: e.allDay,
      location: hidden(e) ? '' : e.location, calendar: e.calendar, link: e.link, now: !e.allDay && e.start <= t && t < e.end,
      state: m ? m.state : null };
  };

  // ---------- sync ----------
  let syncing = null;
  function sync(why = 'timer') {
    if (syncing) return syncing;
    const c = conf(), t = now();
    if (!c.enabled) return Promise.resolve({ ok: false, error: 'calendar is off' });
    const from = t - HOUR, to = t + c.days * 24 * HOUR;
    syncing = (async () => {
      try {
        const r = fetchEvents ? await fetchEvents({ from, to, conf: c }) : await viaClaude(c, from, to, env);
        const events = (Array.isArray(r) ? r.map(normEvent).filter(Boolean) : readEvents(r.text)).sort((a, b) => a.start - b.start);
        st.events = events; st.syncedAt = now(); st.error = '';
        const live = new Set(events.map(key)); for (const k of Object.keys(st.marks)) if (!live.has(k) && st.marks[k].at < now() - 2 * 24 * HOUR) delete st.marks[k];
        log('calendar: synced', events.length, 'event(s)', why, r && r.cost != null ? '$' + Number(r.cost).toFixed(3) : '');
        save(); broadcast({ type: 'calendar', op: 'sync', count: events.length });
        return { ok: true, count: events.length };
      } catch (e) {
        st.error = String(e.message || e).slice(0, 200); st.failedAt = now(); save();
        log('calendar: sync failed', st.error); broadcast({ type: 'calendar', op: 'error', error: st.error });
        return { ok: false, error: st.error };
      } finally { syncing = null; }
    })();
    return syncing;
  }

  // ---------- reminders ----------
  const minsTo = (e, t) => Math.max(0, Math.round((e.start - t) / MIN));
  function line(e, t) {
    const name = hidden(e) ? 'an appointment' : e.title;
    if (e.start <= t) return `${hidden(e) ? 'Your appointment' : e.title} started at ${clock12(e.start)}.`;
    const m = minsTo(e, t), when = m <= 1 ? 'in a minute' : m < 60 ? `in ${m} minutes` : `at ${clock12(e.start)}`;
    return `You have ${name} ${when}${m < 60 ? `, at ${clock12(e.start)}` : ''}${!hidden(e) && e.location ? `, at ${e.location}` : ''}.`;
  }
  function remind(e, t, c) {
    const k = key(e), said = line(e, t);
    st.marks[k] = { state: 'told', at: t, n: ((st.marks[k] && st.marks[k].n) || 0) + 1 };
    save();
    broadcast({ type: 'nudge', item: { id: 'cal:' + k, kind: 'event', key: k, ...pub(e, t), mins: minsTo(e, t), ask: said } });
    try { activity({ id: `a:cal:${k}:${st.marks[k].n}`, type: 'mind', at: new Date(t).toISOString(), title: said, text: '', from: 'calendar', ref: { kind: 'event', op: 'remind', key: k } }); } catch {}
    if (c.voice && typeof say === 'function') { try { say(said); } catch (e2) { log('calendar: say failed', e2.message); } }
    return said;
  }
  function tick() {
    const c = conf(), t = now();
    if (!c.enabled) return;
    const stale = !st.syncedAt || t - st.syncedAt >= c.every * MIN;
    if (stale && !syncing && (!st.failedAt || t - st.failedAt >= 15 * MIN)) sync('timer').catch(() => {});
    if (!gateOk()) return;                                     // a game or full screen: reminders wait (until 15 min after the start)
    let spoke = false;
    for (const e of st.events) {
      if (e.allDay || spoke) continue;
      const k = key(e), m = st.marks[k];
      if (t < e.start - c.lead * MIN || t > e.start + 15 * MIN) continue;
      if (m && (m.state === 'told' || m.state === 'ok')) continue;
      if (m && m.state === 'snoozed' && t < m.until) continue;
      remind(e, t, c); spoke = true;                          // one at a time; the next waits a minute
    }
    // the morning line: once a day, after `morning`, when today holds something
    const d = dayOf(t), mins = new Date(t).getHours() * 60 + new Date(t).getMinutes();
    if (!spoke && st.morningDay !== d && mins >= hm(c.morning) && st.syncedAt) {
      st.morningDay = d; save();
      const today = st.events.filter(e => dayOf(e.start) === d && (e.allDay || e.start > t));
      if (today.length) {
        const parts = today.slice(0, 4).map(e => hidden(e) ? (e.allDay ? 'something all day' : `an appointment at ${clock12(e.start)}`) : e.allDay ? e.title : `${e.title} at ${clock12(e.start)}`);
        const said = `Today you have ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]}${today.length > 4 ? `, and ${today.length - 4} more` : ''}.`;
        try { activity({ id: `a:cal:morning-${d}:0`, type: 'mind', at: new Date(t).toISOString(), title: said, text: '', from: 'calendar', ref: { kind: 'event', op: 'today' } }); } catch {}
        if (c.voice && typeof say === 'function') { try { say(said); } catch {} }
      }
    }
  }
  function act(k, what, min) {
    const e = st.events.find(x => key(x) === k);
    if (!e) { const err = new Error('no such event'); err.status = 404; throw err; }
    const t = now(), c = conf();
    if (what === 'snooze') st.marks[k] = { state: 'snoozed', at: t, until: t + clampInt(min, 1, 240, c.snooze) * MIN, n: (st.marks[k] && st.marks[k].n) || 0 };
    else if (what === 'ok') st.marks[k] = { state: 'ok', at: t, n: (st.marks[k] && st.marks[k].n) || 0 };
    else { const err = new Error("do must be 'ok' or 'snooze'"); err.status = 400; throw err; }
    save(); broadcast({ type: 'calendar', op: 'act', key: k, state: st.marks[k].state });
    return pub(e, t);
  }
  // what is coming (for Mind's Today and the Feed): timed events not yet over, and today's all-day ones
  function upcoming(hours = 36, t = now()) {
    const d = dayOf(t);
    return st.events.filter(e => e.allDay ? dayOf(e.start) <= d && e.end > t : e.end > t && e.start < t + hours * HOUR).map(e => pub(e, t));
  }
  function status() {
    const c = conf();
    return { ok: true, enabled: c.enabled, syncedAt: st.syncedAt || null, error: st.error || '', syncing: !!syncing, lead: c.lead, voice: c.voice, upcoming: upcoming(c.days * 24) };
  }

  let iv = null, first = null;
  if (timer) {
    iv = setInterval(() => { try { tick(); } catch (e) { log('calendar: tick failed', e.message); } }, tickMs); iv.unref?.();
    first = setTimeout(() => { try { tick(); } catch (e) { log('calendar: tick failed', e.message); } }, 5000); first.unref?.();
  }

  async function handle(req, res, u, readBody, json) {
    const p = u.pathname.replace(/\/+$/, '');
    try {
      if (req.method === 'GET' && p === '/api/calendar') return json(res, 200, status()), true;
      if (req.method !== 'POST') return false;
      if (p === '/api/calendar/sync') { const pr = sync('asked'); const r = await Promise.race([pr, new Promise(r2 => setTimeout(() => r2({ ok: true, started: true }), 1500))]); return json(res, 200, r), true; }
      if (p === '/api/calendar/act') {
        const b = (await readBody(req)) || {};
        return json(res, 200, { ok: true, event: act(String(b.id || b.key || ''), b.do, b.min) }), true;
      }
    } catch (e) { if (e && e.status) { json(res, e.status, { ok: false, error: e.message }); return true; } throw e; }
    return false;
  }

  return { handle, tick, sync, act, upcoming, status, line, flush: () => writing, async stop() { clearInterval(iv); clearTimeout(first); await writing; } };
}
export default createCalendar;
