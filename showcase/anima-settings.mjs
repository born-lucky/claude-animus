// The few Anima settings people reach for, inside Animus's own Settings. They live in Anima's settings.json (next to this
// folder; showcase.json "anima": {"settings": "<file>"} points somewhere else). Only the keys below can be read or changed
// here, each checked, and everything else in that file is written back exactly as it was. No file: the rows are not shown.
//   GET  /api/anima-settings            -> { ok, available, rows: [{ key, label, hint, type, value, min?, max? }] }
//   POST /api/anima-settings {key,value} -> { ok, value } | 400
import fsp from 'node:fs/promises';

export const ROWS = [
  { key: 'updates.needsYou', label: 'Tell me when a chat needs me', hint: 'Anima says which chat and what it asks.', type: 'bool', def: true },
  { key: 'updates.finished', label: 'Tell me when a chat finishes', hint: 'One short line for each finished chat.', type: 'bool', def: true },
  { key: 'assistant.readEveryMessage', label: 'Read every message aloud', hint: 'Off: she only speaks when it is for you.', type: 'bool', def: false },
  { key: 'listen.wake', label: 'Listen for \u201cHey Anima\u201d', hint: 'Off: press her talk button instead.', type: 'bool', def: false },
  { key: 'listen.talkPauseSend', label: 'Send when I pause', hint: 'Off: she keeps listening until you press end.', type: 'bool', def: false },
  { key: 'listen.wakeChime', label: 'Chime when she hears me', hint: 'A soft glass note.', type: 'bool', def: true },
  { key: 'stage.autoHideSecs', label: 'She fades away after', hint: 'Quiet seconds. 0 = never.', type: 'int', def: 180, min: 0, max: 3600 },
];

export function createAnimaSettings({ file, log = () => {} }) {
  let queue = Promise.resolve();
  const read = async () => { const o = JSON.parse((await fsp.readFile(file(), 'utf8')).replace(/^\uFEFF/, '')); if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('not an object'); return o; };
  const valueOf = (o, r) => { const [s, k] = r.key.split('.'), v = o[s] && o[s][k]; return r.type === 'bool' ? (typeof v === 'boolean' ? v : r.def) : (Number.isFinite(v) ? v : r.def); };
  async function rows() {
    let o; try { o = await read(); } catch { return { ok: true, available: false, rows: [] }; }
    return { ok: true, available: true, rows: ROWS.map(({ def, ...r }) => ({ ...r, value: valueOf(o, { ...r, def }) })) };
  }
  function check(key, value) {
    const r = ROWS.find(x => x.key === key); if (!r) return null;
    if (r.type === 'bool') return typeof value === 'boolean' ? { r, v: value } : null;
    return typeof value === 'number' && Number.isFinite(value) ? { r, v: Math.round(Math.min(r.max, Math.max(r.min, value))) } : null;
  }
  // one change at a time; the file is read again right before it is written, and replaced whole (temp file + rename)
  function set(key, value) {
    const c = check(key, value); if (!c) return Promise.resolve({ ok: false, error: 'not a setting' });
    const job = queue.then(async () => {
      const o = await read(), [s, k] = key.split('.');
      if (!o[s] || typeof o[s] !== 'object') o[s] = {};
      if (o[s][k] !== c.v) {
        o[s][k] = c.v;
        const f = file(), tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
        try { await fsp.writeFile(tmp, JSON.stringify(o, null, 2) + '\n'); await fsp.rename(tmp, f); }
        catch (e) { await fsp.rm(tmp, { force: true }); throw e; }
        log('anima setting', key, String(c.v));
      }
      return { ok: true, value: c.v };
    });
    queue = job.catch(() => {});
    return job.catch(e => { log('anima setting failed', key, e.message); return { ok: false, error: 'could not save' }; });
  }
  async function handle(req, res, u, readBody, json) {
    if (u.pathname !== '/api/anima-settings') return false;
    if (req.method === 'GET') { json(res, 200, await rows()); return true; }
    if (req.method !== 'POST') return false;
    const b = (await readBody(req)) || {}, r = await set(String(b.key || ''), b.value);
    json(res, r.ok ? 200 : 400, r); return true;
  }
  return { rows, set, handle };
}
