// Animus agent profiles: who each agent is. A picture, a name, a role, a few lines about it, its own colour and a note.
//
// Two layers, both kept in DATA (never in the repo):
//   1. Profile sets: a folder of people or characters your agents are named after or styled as. One member = <slug>.md
//      + a picture (<slug>.png|jpg|jpeg|webp). The .md has front matter {name, role, match: [other names]} and a body
//      (who they are). An agent whose name starts with a set prefix + a member's name ("Captain Nova (research)",
//      "Scout: tests") wears that member's profile by itself. Sets live in DATA/agent-profiles.json "sets":
//      {id, label, folder, prefixes: ["Captain", ...], lead: "Named after"}; lead is the words shown before the name.
//   2. Per-agent customization: DATA/agent-profiles.json "agents"[<agent id>] = {name, member: "<set>/<slug>", color,
//      note, picture}. It wins over the automatic match. Uploaded pictures go to DATA/agent-pictures/.
//
//   createProfiles({dataDir, log}) -> { forAgent(agent) -> Profile|null, handle(req,res,u,readBody,json,ctx), sets() }
//   Profile = { name, role, about, note, color, img, member: "<set>/<slug>"|'', set: label, lead, custom: bool, customName?, pinned? }
//
//   GET  /api/agents/profiles               {ok, sets:[{id,label,prefixes,members:[Member]}]}  Member = {slug,name,role,about,img}
//   GET  /api/agents/pic/<set>/<slug>       a member's picture
//   GET  /api/agents/upic/<file>            an uploaded agent picture
//   POST /api/agents/profile                {id, name?, member?, color?, note?, picture?: dataURL, clear?: true}
//   POST /api/agents/member                 {set, slug?, name, role?, about?, match?, picture?: dataURL}  add or edit a member
//   POST /api/agents/set                    {id, label, prefixes?: [..]}                             add or rename a set
//
// No dependencies. Node 18+.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const PIC_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const PIC_MAX = 1.5 * 1024 * 1024;
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;

export const slugify = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const safeColour = c => { const s = String(c || '').trim(); return /^#[0-9a-f]{3,8}$/i.test(s) ? s : ''; };

// front matter: only flat "key: value" and "key: [a, b]" lines
export function parseMember(text) {
  const t = String(text || '').replace(/^\uFEFF/, '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(t);
  const meta = {};
  if (m) for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line); if (!kv) continue;
    let v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    else v = v.replace(/^["']|["']$/g, '');
    meta[kv[1].toLowerCase()] = v;
  }
  const body = (m ? t.slice(m[0].length) : t).split(/\n\s*\n/).map(x => x.replace(/^#.*$/gm, '').trim()).filter(Boolean);
  const heading = /^#\s+(.+)$/m.exec(t);
  return { name: meta.name || (heading ? heading[1].trim() : ''), role: meta.role || '', match: Array.isArray(meta.match) ? meta.match : meta.match ? [meta.match] : [],
    about: body.join('\n\n').replace(/[ \t]+/g, ' ').slice(0, 1200) };
}

// "Captain Nova the Bright" with prefixes [Captain] -> "nova the bright"
const stripPrefix = (name, prefixes) => {
  const f = fold(name);
  for (const p of [...prefixes].map(fold).filter(Boolean).sort((a, b) => b.length - a.length)) if (f.startsWith(p + ' ')) return f.slice(p.length + 1);
  return null;
};

// the member an agent's name points at: after a set prefix, the longest member name (or match phrase) the rest starts with
export function matchMember(agentName, set) {
  const prefixes = Array.isArray(set.prefixes) ? set.prefixes : [];
  const rest = prefixes.length ? stripPrefix(agentName, prefixes) : fold(agentName);
  if (!rest) return null;
  let best = null, bestLen = 0;
  for (const mb of set.members) {
    const own = stripPrefix(mb.name, prefixes);
    for (const ph of [own || fold(mb.name), ...mb.match.map(x => stripPrefix(x, prefixes) || fold(x)), mb.slug.replace(/-/g, ' ')]) {
      if (!ph) continue;
      if ((rest === ph || rest.startsWith(ph + ' ')) && ph.length > bestLen) { best = mb; bestLen = ph.length; }
    }
  }
  return best;
}

export function createProfiles(opts = {}) {
  const { dataDir = os.tmpdir(), log = () => {} } = opts;
  const CONF = path.join(dataDir, 'agent-profiles.json');
  const UPICS = path.join(dataDir, 'agent-pictures');
  let conf = null, confAt = 0;
  const cache = new Map();   // set id -> {at, members}

  function loadConf() {
    if (conf && Date.now() - confAt < 5000) return conf;
    let c = {};
    try { c = JSON.parse(fs.readFileSync(CONF, 'utf8')) || {}; } catch {}
    if (!Array.isArray(c.sets)) c.sets = [];
    if (!c.agents || typeof c.agents !== 'object') c.agents = {};
    conf = c; confAt = Date.now(); return conf;
  }
  async function saveConf() {
    const tmp = CONF + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(conf, null, 2)); await fsp.rename(tmp, CONF); confAt = Date.now();
  }
  const setDir = s => path.join(dataDir, String(s.folder || s.id).replace(/[^A-Za-z0-9_-]/g, ''));

  function members(s) {
    const c = cache.get(s.id); if (c && Date.now() - c.at < 10000) return c.members;
    let files = []; try { files = fs.readdirSync(setDir(s)); } catch {}
    const lower = new Set(files.map(f => f.toLowerCase())), out = [];
    for (const f of files) {
      if (!/\.md$/i.test(f)) continue;
      const slug = f.slice(0, -3).toLowerCase(); if (!SLUG.test(slug)) continue;
      let m = { name: '', role: '', match: [], about: '' };
      try { m = parseMember(fs.readFileSync(path.join(setDir(s), f), 'utf8')); } catch {}
      const ext = PIC_EXT.find(e => lower.has(slug + e));
      out.push({ slug, name: clean(m.name, 80) || slug, role: clean(m.role, 80), match: m.match.map(x => clean(x, 60)).filter(Boolean), about: m.about,
        img: ext ? `/api/agents/pic/${s.id}/${slug}` : '' });
    }
    // a picture with no .md still makes a member
    for (const f of files) {
      const ext = path.extname(f).toLowerCase(), slug = f.slice(0, -ext.length).toLowerCase();
      if (PIC_EXT.includes(ext) && SLUG.test(slug) && !out.some(x => x.slug === slug)) out.push({ slug, name: slug.replace(/-/g, ' ').replace(/\b\w/g, x => x.toUpperCase()), role: '', match: [], about: '', img: `/api/agents/pic/${s.id}/${slug}` });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    cache.set(s.id, { at: Date.now(), members: out }); return out;
  }
  const sets = () => loadConf().sets.map(s => ({ id: s.id, label: s.label || s.id, lead: clean(s.lead, 30) || 'Profile', prefixes: Array.isArray(s.prefixes) ? s.prefixes : [], members: members(s) }));
  const memberRef = ref => { const [sid, slug] = String(ref || '').split('/'); const s = sets().find(x => x.id === sid); const m = s && s.members.find(x => x.slug === slug); return m ? { s, m } : null; };

  // a profile for one roster agent (same shape for every kind); null when nothing is known about it
  function forAgent(a) {
    if (!a) return null;
    const c = loadConf().agents[a.id] || null;
    let hit = c && c.member ? memberRef(c.member) : null;
    if (!hit) for (const s of sets()) { const m = matchMember(a.name, s); if (m) { hit = { s, m }; break; } }
    if (!hit && !c) return null;
    const p = { name: '', role: '', about: '', note: '', color: '', img: '', member: '', set: '', lead: '', custom: !!c };
    if (hit) Object.assign(p, { name: hit.m.name, role: hit.m.role, about: hit.m.about, img: hit.m.img, member: `${hit.s.id}/${hit.m.slug}`, set: hit.s.label, lead: hit.s.lead });
    if (c) {
      if (c.name) p.customName = clean(c.name, 80);
      if (c.member) p.pinned = c.member;
      if (c.color) p.color = safeColour(c.color);
      if (c.note) p.note = clean(c.note, 400);
      if (c.picture && /^[a-z0-9_-]{1,80}\.(png|jpg|webp)$/.test(c.picture)) p.img = `/api/agents/upic/${c.picture}`;
    }
    return p;
  }

  // a data: URL image -> {buf, ext}; only png, jpeg, webp, and only by their real first bytes
  function picOf(dataUrl) {
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '')); if (!m) return null;
    const buf = Buffer.from(m[2], 'base64'); if (!buf.length || buf.length > PIC_MAX) return null;
    const png = buf[0] === 0x89 && buf[1] === 0x50, jpg = buf[0] === 0xff && buf[1] === 0xd8, webp = buf.slice(8, 12).toString('latin1') === 'WEBP';
    const ext = png ? '.png' : jpg ? '.jpg' : webp ? '.webp' : ''; return ext ? { buf, ext } : null;
  }
  async function sendFile(res, file, json) {
    const ext = path.extname(file).toLowerCase();
    try {
      const buf = await fsp.readFile(file);
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      res.end(buf);
    } catch { json(res, 404, { ok: false, error: 'no picture' }); }
  }
  const picFile = (s, slug) => { let files = []; try { files = fs.readdirSync(setDir(s)); } catch {} const f = files.find(x => x.toLowerCase().startsWith(slug + '.') && PIC_EXT.includes(path.extname(x).toLowerCase()) && x.slice(0, -path.extname(x).length).toLowerCase() === slug); return f ? path.join(setDir(s), f) : null; };

  // ctx = { ownOrigin(req), changed(ids) }: changed re-sends those agents so every open view updates
  async function handle(req, res, u, readBody, json, ctx = {}) {
    const p = u.pathname, own = () => !ctx.ownOrigin || ctx.ownOrigin(req), changed = ctx.changed || (() => {});
    if (p === '/api/agents/profiles' && req.method === 'GET') {
      json(res, 200, { ok: true, sets: sets().map(s => ({ ...s, members: s.members.map(({ match, ...m }) => ({ ...m, match })) })) }); return true;
    }
    let m = /^\/api\/agents\/pic\/([A-Za-z0-9_-]{1,40})\/([a-z0-9-]{1,60})$/.exec(p);
    if (m && req.method === 'GET') {
      const s = loadConf().sets.find(x => x.id === m[1]), f = s && SLUG.test(m[2]) ? picFile(s, m[2]) : null;
      if (!f) { json(res, 404, { ok: false, error: 'no picture' }); return true; }
      await sendFile(res, f, json); return true;
    }
    m = /^\/api\/agents\/upic\/([a-z0-9_-]{1,80}\.(?:png|jpg|webp))$/.exec(p);
    if (m && req.method === 'GET') { await sendFile(res, path.join(UPICS, m[1]), json); return true; }

    if (p === '/api/agents/profile' && req.method === 'POST') {
      if (!own()) { json(res, 403, { ok: false, error: 'origin' }); return true; }
      const b = (await readBody(req)) || {}, id = clean(b.id, 200);
      if (!id) { json(res, 400, { ok: false, error: 'id' }); return true; }
      loadConf();
      if (b.clear) { delete conf.agents[id]; await saveConf(); changed([id]); json(res, 200, { ok: true }); return true; }
      const c = { ...(conf.agents[id] || {}) };
      if ('name' in b) c.name = clean(b.name, 80);
      if ('note' in b) c.note = clean(b.note, 400);
      if ('color' in b) c.color = safeColour(b.color);
      if ('member' in b) { if (b.member && !memberRef(b.member)) { json(res, 400, { ok: false, error: 'no such profile' }); return true; } c.member = b.member || ''; }
      if (b.picture === '') c.picture = '';
      else if (b.picture) {
        const pic = picOf(b.picture); if (!pic) { json(res, 400, { ok: false, error: 'picture must be a png, jpeg or webp under 1.5 MB' }); return true; }
        await fsp.mkdir(UPICS, { recursive: true });
        const name = slugify(id).slice(0, 60) + '-' + Date.now().toString(36) + pic.ext;
        await fsp.writeFile(path.join(UPICS, name), pic.buf); c.picture = name;
      }
      for (const k of Object.keys(c)) if (!c[k]) delete c[k];
      if (Object.keys(c).length) conf.agents[id] = { ...c, at: new Date().toISOString() }; else delete conf.agents[id];
      await saveConf(); changed([id]); json(res, 200, { ok: true }); return true;
    }
    if (p === '/api/agents/member' && req.method === 'POST') {
      if (!own()) { json(res, 403, { ok: false, error: 'origin' }); return true; }
      const b = (await readBody(req)) || {}, s = loadConf().sets.find(x => x.id === b.set);
      if (!s) { json(res, 400, { ok: false, error: 'no such set' }); return true; }
      const name = clean(b.name, 80), slug = b.slug ? String(b.slug) : slugify(name);
      if (!name || !SLUG.test(slug)) { json(res, 400, { ok: false, error: 'name' }); return true; }
      const dir = setDir(s); await fsp.mkdir(dir, { recursive: true });
      const match = (Array.isArray(b.match) ? b.match : String(b.match || '').split(',')).map(x => clean(x, 60).replace(/[\[\],]/g, '')).filter(Boolean).slice(0, 8);
      const about = String(b.about || '').replace(/\r/g, '').replace(/^---/gm, '- - -').slice(0, 1200).trim();
      const fm = `---\nname: ${name.replace(/\n/g, ' ')}\n` + (clean(b.role, 80) ? `role: ${clean(b.role, 80)}\n` : '') + (match.length ? `match: [${match.join(', ')}]\n` : '') + '---\n';
      await fsp.writeFile(path.join(dir, slug + '.md'), fm + about + '\n');
      if (b.picture) {
        const pic = picOf(b.picture); if (!pic) { json(res, 400, { ok: false, error: 'picture must be a png, jpeg or webp under 1.5 MB' }); return true; }
        for (const e of PIC_EXT) { try { await fsp.unlink(path.join(dir, slug + e)); } catch {} }
        await fsp.writeFile(path.join(dir, slug + pic.ext), pic.buf);
      }
      cache.delete(s.id); changed(null); json(res, 200, { ok: true, slug }); return true;
    }
    if (p === '/api/agents/set' && req.method === 'POST') {
      if (!own()) { json(res, 403, { ok: false, error: 'origin' }); return true; }
      const b = (await readBody(req)) || {}, label = clean(b.label, 40), id = b.id ? String(b.id) : slugify(label);
      if (!label || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) { json(res, 400, { ok: false, error: 'label' }); return true; }
      loadConf();
      const prefixes = Array.isArray(b.prefixes) ? b.prefixes.map(x => clean(x, 20)).filter(Boolean).slice(0, 12) : undefined;
      const s = conf.sets.find(x => x.id === id);
      if (s) { s.label = label; if (prefixes) s.prefixes = prefixes; }
      else conf.sets.push({ id, label, folder: 'profiles-' + id, prefixes: prefixes || [], lead: 'Profile' });
      await saveConf(); cache.delete(id); changed(null); json(res, 200, { ok: true, id }); return true;
    }
    return false;
  }

  return { forAgent, handle, sets };
}

export default createProfiles;
