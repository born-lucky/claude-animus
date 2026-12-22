// Needs you, from every chat: GET /api/needs merges the Claude Code agents on this PC (agents.mjs) with the chats Anima's
// hub watches (cloud ones too), so the Feed's "Needs you" band is the whole list. POST /api/needs/bring {id} opens the
// question card for one of them, where it can be answered in place. Only the owner's own press calls it.
//   GET  /api/needs        -> { ok, needs: [{ id, source: 'agent'|'chat', title, project, ago, what }] }
//   POST /api/needs/bring  { id } -> { ok } | { ok:false, error }
// A hub that does not answer is skipped. Chats older than maxDays and ones that only stopped at a usage limit are left out:
// nothing in them is a question any more. Cached for 5 s. No model, no speech.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; };
// "3m" "2h" "6d" "2w" -> days; what cannot be read counts as new
export function daysOf(ago) {
  const m = /^(\d+(?:\.\d+)?)\s*(mo|[smhdwy])/.exec(String(ago || '').trim()); if (!m) return 0;
  return +m[1] * { s: 1 / 86400, m: 1 / 1440, h: 1 / 24, d: 1, w: 7, mo: 30, y: 365 }[m[2]];
}
const LIMIT = /\bhit your\b[^.]*\blimit\b/i;

export function mergeNeeds(agents, chats, { maxDays = 7 } = {}) {
  const out = [], seen = new Set();
  const add = o => { const k = o.title.toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push(o); };
  for (const a of agents || []) if (a && a.id) add({ id: String(a.id), source: 'agent', title: clip(a.title || 'An agent', 80), project: clip(a.project, 60), ago: clip(a.ago, 20), what: clip(a.waitingFor || a.needs || a.doing, 160) });
  for (const c of chats || []) {
    if (!c || !c.id || !c.title) continue;
    const what = clip(c.needs || c.preview, 160);
    if (LIMIT.test(what) || daysOf(c.ago) > maxDays) continue;
    add({ id: 'chat:' + c.id, source: 'chat', title: clip(c.title, 80), project: '', ago: clip(c.ago, 20), what });
  }
  return out;
}

// agentNeeds() -> [] of agents.mjs brief needs; card() -> path of the script that opens the question card, or ''
export function createNeeds({ agentNeeds, hubUrl, card = () => '', getConf = () => ({}), log = () => {}, get, run } = {}) {
  let cache = null, at = 0, running = null;
  const fetchJSON = get || (async url => { const r = await fetch(url, { signal: AbortSignal.timeout(2500) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  async function collect() {
    const [a, h] = await Promise.allSettled([Promise.resolve().then(agentNeeds), fetchJSON(hubUrl + '/api/brief')]);
    return mergeNeeds(a.status === 'fulfilled' ? a.value : [], h.status === 'fulfilled' && h.value ? h.value.needs : [], { maxDays: Number((getConf() || {}).maxDays) || 7 });
  }
  async function list() {
    if (cache && Date.now() - at < 5000) return cache;
    if (!running) running = collect().then(r => { cache = r; at = Date.now(); return r; }).finally(() => { running = null; });
    return running;
  }
  const start = run || ((file, title) => {
    const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file, '-Chat', title], { windowsHide: true, detached: true, stdio: 'ignore' });
    c.on('error', e => log('needs: card failed', e.message)); c.unref();
  });
  async function bring(id) {
    const it = (await list()).find(n => n.id === id); if (!it) return { ok: false, error: 'gone' };
    const file = card(); if (!file || (!run && (process.platform !== 'win32' || !fs.existsSync(file)))) return { ok: false, error: 'no-card' };
    // a chat title is somebody's text: never let it read as a switch of the script
    start(file, it.title.replace(/^[-/\u2013\u2014\u2015]+/, '').replace(/"/g, "'")); log('needs: card opened for one', it.source);
    return { ok: true };
  }
  async function handle(req, res, u, readBody, json) {
    if (u.pathname === '/api/needs' && req.method === 'GET') { json(res, 200, { ok: true, needs: await list(), card: !!card() }); return true; }
    if (u.pathname === '/api/needs/bring' && req.method === 'POST') { const b = await readBody(req); json(res, 200, await bring(String((b && b.id) || ''))); return true; }
    return false;
  }
  return { list, bring, handle };
}
