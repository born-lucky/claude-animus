#!/usr/bin/env node
// Command line: node import-avatar.js <file.vrm>   (or --default to go back to the bundled avatar)
// Copies the file into %USERPROFILE%\kotone\avatar, sets anima.json "model", and tells a running Anima to reload.
'use strict'
const path = require('path')
const { importAvatar, setModel } = require('./importer')
const HOME = process.env.KOTONE_HOME || path.join(process.env.USERPROFILE || process.env.HOME || '.', 'kotone')
const arg = process.argv[2]
if (!arg) { console.log('usage: node import-avatar.js <file.vrm> | --default'); process.exit(2) }
let r
if (arg === '--default') { setModel(HOME, null); r = { ok: true, saved: 'default avatar' } }
else r = importAvatar(path.resolve(arg), HOME)
console.log(JSON.stringify(r))
if (!r.ok) process.exit(1)
let port = 8778
try { port = JSON.parse(require('fs').readFileSync(path.join(HOME, 'anima.json'), 'utf8').replace(/^\uFEFF/, '')).port || port } catch {}
fetch(`http://127.0.0.1:${port}/reload-model`, { method: 'POST' })
  .then(r => console.log(r.ok ? 'Anima reloaded with the new avatar.' : 'Anima is running an older build; restart her to see the new avatar.'))
  .catch(() => console.log('Anima is not running; she will use this avatar next time she starts.'))
