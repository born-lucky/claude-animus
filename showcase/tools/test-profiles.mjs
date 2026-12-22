// Test for agent profiles:  node showcase/tools/test-profiles.mjs
// A temporary DATA folder only. Checks: front matter, name matching (prefixes, longest name wins, other names),
// per-agent customization (name, profile, colour, note, picture), refused input, sets and members made from the page,
// and that nothing is written outside DATA. Exit code 0 = all passed.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createProfiles, parseMember, matchMember, slugify } from '../agent-profiles.mjs';

let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (x ? '  -> ' + x : '')); } };
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'animus-profiles-'));
const set = path.join(DATA, 'crew'); fs.mkdirSync(set);
fs.writeFileSync(path.join(DATA, 'agent-profiles.json'), JSON.stringify({ sets: [{ id: 'crew', label: 'Crew', folder: 'crew', prefixes: ['Captain', 'Capt.', 'Dr', 'Agent'], lead: 'Named after' }] }));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201d2a0a9c80000000049454e44ae426082', 'hex');
const w = (f, t) => fs.writeFileSync(path.join(set, f), t);
w('nova.md', '---\nname: Captain Nova the Bright\nrole: Source cataloguer\n---\nShe reads every log.\n\nSecond paragraph.\n');
w('lee.md', '---\nname: Dr Lee, the Elder\nrole: New scripts\nmatch: [Lee and Park]\n---\nMade an alphabet.\n');
w('lee-of-boston.md', '---\nname: Dr Lee of Boston\nrole: Tutorials\n---\nTaught newcomers.\n');
w('ark.md', '---\nname: Agent Ark\nrole: Builder\n---\nBuilds to spec.\n');
w('vega.md', '---\nname: Captain Vega\nrole: Benchmarks\nmatch: [Wega]\n---\nTwo runs side by side.\n');
fs.writeFileSync(path.join(set, 'nova.png'), PNG);
fs.writeFileSync(path.join(set, 'orbit.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));

console.log('front matter');
const pm = parseMember('---\nname: X Y\nrole: R\nmatch: [A, "B C"]\n---\nOne.\n\nTwo.');
ok(pm.name === 'X Y' && pm.role === 'R' && pm.match.join('|') === 'A|B C' && pm.about === 'One.\n\nTwo.', 'name, role, match list, body');
ok(parseMember('# Old One\n\nOld.').name === 'Old One', 'a heading names a file with no front matter');
ok(slugify('Captain Nóva the Bright') === 'captain-nova-the-bright', 'slugify drops accents');

const P = createProfiles({ dataDir: DATA });
const who = n => { const p = P.forAgent({ id: 'a', name: n }); return p ? p.member : ''; };
console.log('matching');
ok(who('Captain Nova (sources)') === 'crew/nova', 'Prefix X (role)');
ok(who('Capt. Nova: books') === 'crew/nova', 'prefix with a dot');
ok(who('Captain Nova the Bright') === 'crew/nova', 'full name');
ok(who('Dr Lee of Boston: lessons') === 'crew/lee-of-boston', 'longest name wins');
ok(who('Dr Lee: a new format') === 'crew/lee', 'shorter name still matches');
ok(who('Agent Ark: build') === 'crew/ark', 'another prefix');
ok(who('Captain Wega bench') === 'crew/vega', 'other name (match)');
ok(who('Agent Orbit: build') === 'crew/orbit', 'a picture alone makes a member');
ok(who('Nova without a prefix') === '', 'no prefix, no match');
ok(who('Captain Novax') === '', 'a longer word is not the name');
ok(who('projects-61') === '', 'plain names stay plain');
const pr = P.forAgent({ id: 'a', name: 'Captain Nova (x)' });
ok(pr.img === '/api/agents/pic/crew/nova' && pr.role === 'Source cataloguer' && /every log/.test(pr.about) && pr.lead === 'Named after' && !pr.custom, 'profile has picture, role, about, lead');

// a tiny fake HTTP layer around handle()
const call = async (method, url, body, origin = true) => {
  const out = { code: 0, body: null, headers: null };
  const res = { writeHead(c, h) { out.code = c; out.headers = h; }, end(b) { out.body = b; } };
  const json = (r, c, o) => { out.code = c; out.body = o; };
  const handled = await P.handle({ method, headers: {} }, res, new URL('http://x' + url), async () => body, json, { ownOrigin: () => origin, changed: ids => { out.changed = ids; } });
  return { handled, ...out };
};
console.log('routes');
let r = await call('GET', '/api/agents/profiles');
ok(r.code === 200 && r.body.sets.length === 1 && r.body.sets[0].members.length === 6, 'GET profiles lists the set', JSON.stringify(r.body && r.body.sets && r.body.sets[0] && r.body.sets[0].members.length));
r = await call('GET', '/api/agents/pic/crew/nova');
ok(r.code === 200 && r.headers['content-type'] === 'image/png' && Buffer.isBuffer(r.body), 'picture served');
r = await call('GET', '/api/agents/pic/crew/..%2fx');
ok(r.code === 404 || !r.handled, 'no path tricks');
r = await call('GET', '/api/agents/agent');
ok(!r.handled, 'other agent routes pass through');

console.log('customize one agent');
r = await call('POST', '/api/agents/profile', { id: 's:1', name: 'My scout', member: 'crew/ark', color: '#2a86b8', note: 'Keeps the box tidy' });
ok(r.code === 200 && r.changed.join() === 's:1', 'saved and re-sent');
let p = P.forAgent({ id: 's:1', name: 'projects-61' });
ok(p.customName === 'My scout' && p.member === 'crew/ark' && p.pinned === 'crew/ark' && p.color === '#2a86b8' && p.note === 'Keeps the box tidy' && p.custom, 'custom name, chosen profile, colour, note');
r = await call('POST', '/api/agents/profile', { id: 's:1', color: 'url(javascript:x)' });
ok(r.code === 200 && P.forAgent({ id: 's:1', name: 'x' }).color === '', 'a colour that is not a colour is dropped');
r = await call('POST', '/api/agents/profile', { id: 's:1', member: 'crew/nobody' });
ok(r.code === 400, 'unknown profile refused');
r = await call('POST', '/api/agents/profile', { id: 's:1', picture: 'data:image/png;base64,' + PNG.toString('base64') });
p = P.forAgent({ id: 's:1', name: 'x' });
ok(r.code === 200 && /^\/api\/agents\/upic\/s-1-[a-z0-9]+\.png$/.test(p.img), 'uploaded picture used', p.img);
r = await call('GET', p.img);
ok(r.code === 200 && r.headers['content-type'] === 'image/png', 'uploaded picture served');
r = await call('POST', '/api/agents/profile', { id: 's:1', picture: 'data:image/png;base64,' + Buffer.from('<svg onload=x>').toString('base64') });
ok(r.code === 400, 'a file that is not really a picture is refused');
r = await call('POST', '/api/agents/profile', { id: 's:1', name: 'x' }, false);
ok(r.code === 403, 'foreign origin refused');
r = await call('POST', '/api/agents/profile', { id: 's:1', clear: true });
ok(r.code === 200 && P.forAgent({ id: 's:1', name: 'projects-61' }) === null, 'back to automatic');

console.log('sets and members from the page');
r = await call('POST', '/api/agents/set', { label: 'My team', prefixes: ['Team'] });
ok(r.code === 200 && r.body.id === 'my-team', 'set made');
r = await call('POST', '/api/agents/member', { set: 'my-team', name: 'Scout', role: 'Finds things', match: 'Finder, Seeker', about: 'Looks first.\n---\nx', picture: 'data:image/png;base64,' + PNG.toString('base64') });
ok(r.code === 200 && r.body.slug === 'scout', 'member made');
ok(who('Team Seeker: web') === 'my-team/scout', 'new member matches by its other names');
const md = fs.readFileSync(path.join(DATA, 'profiles-my-team', 'scout.md'), 'utf8');
ok(/^---\nname: Scout\nrole: Finds things\nmatch: \[Finder, Seeker\]\n---\n/.test(md) && !/\n---\nx/.test(md.split('---\n').slice(2).join('---\n')), 'member file is clean front matter');
r = await call('POST', '/api/agents/member', { set: 'crew', slug: 'nova', name: 'Captain Nova the Bright', role: 'Librarian', about: 'Edited.' });
ok(r.code === 200 && P.forAgent({ id: 'b', name: 'Captain Nova: x' }).role === 'Librarian', 'member edited, change shows at once');
r = await call('POST', '/api/agents/member', { set: 'nope', name: 'X' });
ok(r.code === 400, 'unknown set refused');

console.log('nothing outside DATA');
const files = fs.readdirSync(DATA).sort();
ok(files.join() === 'agent-pictures,agent-profiles.json,crew,profiles-my-team', 'DATA holds only profile files', files.join());
fs.rmSync(DATA, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
