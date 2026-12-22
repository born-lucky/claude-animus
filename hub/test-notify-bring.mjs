// BRINGUP-1 unit test: notify.mjs calls d.bring once per fresh need, never on the baseline, never in a game, never when needsYou is off,
// once (hub) for a burst. Fake chats + fake clock, nothing outside is touched.  node hub\test-notify-bring.mjs
import assert from 'node:assert/strict'
import { createNotifier, GAP } from './notify.mjs'
let T = 1_000_000_000_000, rows = [], game = false, sayOk = true, settings = {}, brings = [], said = 0
const mk = () => createNotifier({ now: () => T, states: () => rows, settings: () => settings, game: async () => game, say: async () => { said++; return sayOk ? { ok: true } : { ok: false } }, load: () => null, store: () => {}, bring: c => brings.push(c) })
const chat = (id, state, extra = {}) => ({ id, title: 'Chat ' + id, state, key: state + id + (extra.k || ''), needs: 'Can I go ahead?', last: T, ...extra })
let n = mk()
rows = [chat('a', 'needs', { cloud: 'session_A' }), chat('b', 'active')]
n.tick(); await n.pump(); assert.equal(brings.length, 0, 'baseline never brings')
rows = [chat('a', 'needs', { cloud: 'session_A' }), chat('b', 'needs', { terminal: true, cli: 'sid-b' })]
n.tick(); T += GAP + 1; await n.pump()
assert.equal(brings.length, 1); assert.deepEqual(brings[0], { id: 'b', title: 'Chat b', cloud: '', cli: 'sid-b' }, 'terminal chat brought with its cli sid')
// retry after a failed say: no second bring
rows = [chat('a', 'needs', { cloud: 'session_A', k: '2' }), chat('b', 'needs', { terminal: true, cli: 'sid-b' })]
n.tick(); sayOk = false; T += GAP + 1; await n.pump(); T += GAP + 1; await n.pump()
assert.equal(brings.length, 2, 'one bring for the cloud chat, not one per retry'); assert.equal(brings[1].cloud, 'session_A')
sayOk = true; T += GAP + 1; await n.pump(); assert.equal(brings.length, 2)
// game: nothing
rows = [chat('a', 'needs', { cloud: 'session_A', k: '3' }), chat('b', 'needs', { terminal: true, cli: 'sid-b' })]
n.tick(); game = true; T += GAP + 1; await n.pump(); assert.equal(brings.length, 2, 'never in a game')
game = false; T += GAP + 1; await n.pump(); T += 13000; await n.pump(); assert.equal(brings.length, 3, 'after the game the catch-up line brings once')
// burst: the hub window once
rows = [chat('c', 'idle'), chat('d', 'idle'), chat('e', 'idle')]; n.tick()
rows = [chat('c', 'needs'), chat('d', 'needs'), chat('e', 'needs')]; n.tick(); T += GAP + 1; await n.pump()
assert.equal(brings.length, 4); assert.deepEqual(brings[3], { hub: true, count: 3 })
// needsYou off: nothing
settings = { needsYou: false }
rows = [chat('c', 'needs', { k: 'x' })]; n.tick(); T += GAP + 1; await n.pump(); assert.equal(brings.length, 4, 'needsYou off')
console.log('notify bring tests: ok', brings.length, 'brings,', said, 'says')
