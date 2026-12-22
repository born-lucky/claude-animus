#!/usr/bin/env node
// Self-test for check-zip.mjs: builds small releases (one good, many broken on purpose) and checks each is judged right.
//   node selftest.mjs [--base <real release.zip>]   (--base also breaks copies of a real release)
// Everything is made in a new temp folder and deleted at the end. Exit 0 = the checker works.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { spawnSync } from 'node:child_process'
const HERE = import.meta.dirname, CHECK = path.join(HERE, 'check-zip.mjs')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'check-zip-selftest-'))
const bi = process.argv.indexOf('--base'), basePath = bi > 0 ? process.argv[bi + 1] : null

// ---- a tiny zip writer, able to write names no honest tool would
const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n })
const crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
function writeZip(file, list) {   // [[name, data, unixMode?], ...]
  const a = [], c = []; let off = 0
  for (const [name, d, mode] of list) {
    const n = Buffer.from(name), data = Buffer.from(d), z = zlib.deflateRawSync(data, { level: 1 }), h = Buffer.alloc(30), k = Buffer.alloc(46), s = crc(data)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(s, 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26)
    k.writeUInt32LE(0x02014b50, 0); k.writeUInt16LE(0x0314, 4); k.writeUInt16LE(20, 6); k.writeUInt16LE(8, 10); k.writeUInt32LE(s, 16); k.writeUInt32LE(z.length, 20); k.writeUInt32LE(data.length, 24); k.writeUInt16LE(n.length, 28); k.writeUInt32LE(((mode || 0o100644) << 16) >>> 0, 38); k.writeUInt32LE(off, 42)
    a.push(h, n, z); c.push(k, n); off += 30 + n.length + z.length
  }
  const cd = Buffer.concat(c), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(list.length, 8); e.writeUInt16LE(list.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16)
  fs.writeFileSync(file, Buffer.concat([...a, cd, e]))
}
function readZip(file) {   // only for honest zips (the base release)
  const b = fs.readFileSync(file), m = new Map(); let e = b.length - 22; while (b.readUInt32LE(e) !== 0x06054b50) e--
  let p = b.readUInt32LE(e + 16)
  for (let i = b.readUInt16LE(e + 10); i > 0; i--) { const n = b.readUInt16LE(p + 28), name = b.toString('utf8', p + 46, p + 46 + n), o = b.readUInt32LE(p + 42), s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28), d = b.subarray(s, s + b.readUInt32LE(p + 20)); if (!name.endsWith('/')) m.set(name.slice(name.indexOf('/') + 1), b.readUInt16LE(p + 10) ? zlib.inflateRawSync(d) : Buffer.from(d)); p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32) }
  return m
}
function vrm(change = () => {}) {
  const bones = {}; ['hips', 'spine', 'head', 'leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg'].forEach((b, i) => { bones[b] = { node: i } })
  const j = { asset: { version: '2.0' }, meshes: [{ primitives: [] }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 8 }], extensions: { VRMC_vrm: { meta: { name: 'Testgirl', authors: ['Testers'], licenseUrl: 'https://vrm.dev/licenses/1.0/', allowRedistribution: true, commercialUsage: 'personalNonProfit', creditNotation: 'required' }, humanoid: { humanBones: bones } } } }
  change(j); let t = JSON.stringify(j); while (Buffer.byteLength(t) % 4) t += ' '
  const js = Buffer.from(t), b = Buffer.alloc(20 + js.length + 16); b.write('glTF', 0); b.writeUInt32LE(2, 4); b.writeUInt32LE(b.length, 8); b.writeUInt32LE(js.length, 12); b.writeUInt32LE(0x4e4f534a, 16); js.copy(b, 20); b.writeUInt32LE(8, 20 + js.length); b.writeUInt32LE(0x4e4942, 24 + js.length); return b
}
const good = () => new Map(Object.entries({
  'Install Test.cmd': '@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -NoAiri %*\r\n',
  'install.ps1': [
    'param([string]$AiriPath, [switch]$InstallAiri, [switch]$NoAiri)', '$Root = $PSScriptRoot', 'Set-Location $Root   # no AIRI here',
    'function Find-Airi { return (Get-ChildItem "$env:LOCALAPPDATA\\Programs" -Filter \'airi.exe\') }',
    'if (-not $NoAiri) {', '  Write-Host "Looking for AIRI"', '  if (-not $AiriPath) { $AiriPath = Find-Airi }', '}',
    'if ($AiriPath) { Write-Host "AIRI: $AiriPath" }', '& npm install', 'Push-Location (Join-Path $Root \'avatar-app\')', '& npm install', 'Pop-Location',
    '\'{"mode":"live"}\' | Set-Content (Join-Path $Root \'anima.json\')', '$programs = [Environment]::GetFolderPath(\'Programs\')',
    'Link (Join-Path $programs \'Anima.lnk\') \'electron.exe\' \'.\'', 'if ($AiriPath) { Link (Join-Path $programs \'Kotone AIRI.lnk\') $AiriPath }',
    'Start-Process wscript.exe "`"$Root\\scripts\\start.vbs`""', 'New-Item "$Root\\logs" -ItemType Directory', ''].join('\r\n'),
  'uninstall.ps1': "Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) 'Anima.lnk')\r\n",
  'scripts/start.vbs': 'Set fso = CreateObject("Scripting.FileSystemObject")\r\nhere = fso.GetParentFolderName(WScript.ScriptFullName)\r\nCreateObject("WScript.Shell").Run "powershell -File """ & here & "\\watchdog.ps1""", 0, False\r\n',
  'scripts/watchdog.ps1': '$root = Split-Path -Parent $PSScriptRoot\r\nStart-Process node "`"$(Join-Path $root \'bridge.mjs\')`""\r\n',
  'bridge.mjs': "// talks to the avatar app, not to AIRI any more (see github.com/moeru-ai/airi)\nimport { WebSocketServer } from 'ws'\nimport { x } from './lib/x.mjs'\nconsole.log(WebSocketServer, x)\n",
  'lib/x.mjs': 'export const x = /[/]\\/\\//.test("// not a comment")\n',
  'package.json': '{ "name": "t", "version": "1.2.3", "type": "module", "dependencies": { "ws": "^8.0.0" } }\n',
  'avatar-app/package.json': '{ "name": "a", "main": "main.js" }\n',
  'avatar-app/main.js': "const has = f => process.argv.includes(f), c = {}\nconst mode = has('--live') ? 'live' : has('--test') ? 'test' : (c.mode === 'live' ? 'live' : 'test')\nconst ui = require('path').join(__dirname, 'ui', 'index.html'), who = 'C:\\\\Users\\\\me\\\\x', mail = 'a@example.com'\nconsole.log(mode, ui, who, mail)\n",
  'avatar-app/ui/index.html': '<script type="module" src="a.js"></script>\n', 'avatar-app/ui/a.js': "import './b.js'\nexport {}\n", 'avatar-app/ui/b.js': 'export const b = 1\n',
  'avatar/Test.vrm': vrm(), 'voice.py': '"""Voice."""\nprint("hi")\n',
  'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n## 1.2.3 (2026-01-01)\n\n- AIRI is gone.\n\n## 1.2.2\n', 'README.md': '# Test\n\n## What you need\n\n| Node.js | 20 |\n',
  'LICENSE': 'MIT License. '.repeat(20), 'THIRD_PARTY.md': '- avatar/Test.vrm: VRM Public License. '.repeat(8), '.gitignore': 'node_modules/\nlogs/\n*.log\nanima.json\n',
}))

let n = 0, wrong = 0
const WORD = 'Zebrafisk'
fs.writeFileSync(path.join(work, 'words.txt'), '# my words\n' + WORD + '\n')
function judge(list, name = 'Test-1.2.3-windows.zip', raw = null) {
  const d = path.join(work, 't' + ++n), z = path.join(d, name); fs.mkdirSync(d); if (raw) fs.writeFileSync(z, raw); else writeZip(z, list)
  const p = spawnSync(process.execPath, [CHECK, z, '--out', path.join(d, 'out'), '--private-words', path.join(work, 'words.txt')], { encoding: 'utf8' })
  const f = path.join(d, 'out', 'results.jsonl'), rows = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []
  const all = p.stdout + p.stderr + (rows.length ? fs.readdirSync(path.join(d, 'out')).map(x => fs.readFileSync(path.join(d, 'out', x), 'utf8')).join('') : '')
  fs.rmSync(z, { force: true }); return { code: p.status, rows, all, by: Object.fromEntries(rows.map(r => [r.id, r])) }
}
const say = (ok, t, why = '') => { if (!ok) wrong++; console.log(`${ok ? 'ok   ' : 'WRONG'} ${t}${ok ? '' : '  -> ' + why}`) }
const pack = (m, top = 'app/') => [...m].map(([k, v]) => [top + k, v])
function expect(title, id, status, where, change, o = {}) {
  const m = o.base ? new Map(o.base) : good(); const extra = change(m) || []
  const r = judge(o.list ? o.list(m) : [...pack(m), ...extra], o.name), row = r.by[id]
  const text = row ? row.detail + (row.evidence ? '\n' + r.all : '') : ''
  const others = o.base ? [] : r.rows.filter(x => x.status === 'fail' && x.id !== id && !(o.also || []).includes(x.id)).map(x => x.id)
  const ok = row && row.status === status && (!where || text.includes(where)) && (status !== 'fail' || r.code === 1) && !others.length && !r.all.includes(WORD)
  say(ok, `${o.base ? 'real release: ' : ''}${title}`, row ? `${row.status}: ${row.detail} | exit ${r.code} | also failed: ${others}${r.all.includes(WORD) ? ' | PRINTED THE PRIVATE WORD' : ''}` : 'no result ' + r.all.slice(0, 300))
}
const put = (f, fn) => m => { m.set(f, typeof fn === 'function' ? fn(m.get(f).toString()) : fn) }
const GH = 'gh' + 'p_' + 'q7Rk2ZtW9xLm4Vb8NcY1sDf6HgJ3PaQe5uTi'

try {
  { const r = judge(pack(good())), bad = r.rows.filter(x => !['pass', 'skip'].includes(x.status)); say(r.code === 0 && r.rows.length > 20 && !bad.length, 'a good release passes, with no false alarm', bad.map(x => x.id + ': ' + x.detail).join(' | ') || r.all.slice(0, 500))
    const need = ['id', 'group', 'title', 'status', 'detail'], G = ['Download', 'No old version', 'Uninstall']; say(r.rows.every(x => need.every(k => typeof x[k] === 'string') && G.includes(x.group) && !/\n/.test(x.detail)) && new Set(r.rows.map(x => x.id)).size === r.rows.length, 'every result line follows the contract') }
  { const r = judge(null, 'a-1.2.3.zip', Buffer.from('this is not a zip')); say(r.code === 1 && r.by['zip-opens']?.status === 'fail', 'not a zip', r.all.slice(0, 300)) }
  { writeZip(path.join(work, 'x.zip'), pack(good())); const b = fs.readFileSync(path.join(work, 'x.zip')); const r = judge(null, 'a-1.2.3.zip', b.subarray(0, b.length >> 1)); say(r.by['zip-opens']?.status === 'fail', 'half a download'); b[80] ^= 0xff; const q = judge(null, 'a-1.2.3.zip', b); say(q.by['zip-opens']?.status === 'fail', 'one damaged byte', q.all.slice(0, 300)) }

  // unsafe names: caught, and nothing is written outside
  const canary = 'selftest-canary-' + process.pid + '.mjs', spots = [path.join(os.tmpdir(), canary), path.join(work, canary), path.join(os.tmpdir(), '..', canary)]
  for (const [t, name, mode] of [['climbs out (..)', 'app/../../' + canary], ['climbs out with backslashes', 'app\\..\\..\\' + canary], ['absolute path', path.join(os.tmpdir(), canary).replace(/^[A-Za-z]:/, '')], ['drive letter', 'C:/Windows/' + canary], ['a link', 'app/link.mjs', 0o120777]]) expect('unsafe entry: ' + t, 'zip-safe-paths', 'fail', 'entry', () => [[name, 'x', mode]], {})
  say(!spots.some(f => fs.existsSync(f)), 'nothing was written outside the temp folder')
  expect('files loose at the top', 'zip-one-folder', 'fail', '', () => [['stray.txt', 'x']], { also: ['zip-installer-there', 'zip-licences', 'zip-version-name', 'zip-uninstall-shortcuts', 'zip-avatar', 'zip-avatar-app-speaks', 'zip-files-there'] })
  expect('file name says another version', 'zip-version-name', 'fail', '1.2.4', () => {}, { name: 'Test-1.2.4.zip' })
  expect('package.json says another version', 'zip-version-fields', 'warn', 'package.json:1', put('package.json', s => s.replace('1.2.3', '1.0.0')))

  // missing files, one per kind of reference
  for (const [t, f, at, also] of [['.cmd -> install.ps1', 'install.ps1', 'Install Test.cmd:2', ['zip-avatar-app-speaks', 'zip-uninstall-shortcuts']], ['install.ps1 -> .vbs', 'scripts/start.vbs', 'install.ps1:18'], ['.vbs -> watchdog', 'scripts/watchdog.ps1', 'scripts/start.vbs:3'], ['watchdog -> bridge', 'bridge.mjs', 'scripts/watchdog.ps1:2'], ['import', 'lib/x.mjs', 'bridge.mjs:3'], ['app -> page', 'avatar-app/ui/index.html', 'avatar-app/main.js:3'], ['page -> script', 'avatar-app/ui/a.js', 'avatar-app/ui/index.html:1'], ['browser import', 'avatar-app/ui/b.js', 'avatar-app/ui/a.js:1'], ['app start file', 'avatar-app/main.js', 'avatar-app/package.json:1', ['zip-avatar-app-speaks']]]) expect('missing file: ' + t, 'zip-files-there', 'fail', at, m => { m.delete(f) }, { also })
  expect('package used but not listed', 'zip-packages-listed', 'fail', 'bridge.mjs:2', put('package.json', '{ "version": "1.2.3", "type": "module" }'))

  // broken files
  expect('JavaScript mistake (.mjs)', 'zip-js-syntax', 'fail', 'lib/x.mjs:2', put('lib/x.mjs', 'export const x = 1\nconst = 2\n'))
  expect('JavaScript mistake (page .js)', 'zip-js-syntax', 'fail', 'avatar-app/ui/b.js', put('avatar-app/ui/b.js', 'export const b = (\n'))
  expect('JSON mistake', 'zip-json', 'fail', 'data.json', put('data.json', '{ "a": 1, }'))
  expect('PowerShell bracket not closed', 'zip-ps-syntax', 'fail', 'extra.ps1', put('extra.ps1', 'if ($true) {\r\n  "x"\r\n'))
  expect('PowerShell 7 only syntax', 'zip-ps-syntax', 'fail', 'extra.ps1:2', put('extra.ps1', '# a && b\r\n$a = $b ?? 1\r\n'))
  expect('PowerShell without the marker', 'zip-script-encoding', 'fail', 'extra.ps1:2', put('extra.ps1', '"a"\r\n"caf\u00e9"\r\n'))
  expect('PowerShell with the marker is fine', 'zip-script-encoding', 'pass', '', put('extra.ps1', '\ufeff"caf\u00e9"\r\n'))
  { const hasPy = [['python3'], ['python']].some(([x]) => spawnSync(x, ['-I', '-c', 'pass']).status === 0); if (hasPy) expect('Python mistake', 'zip-py-syntax', 'fail', 'voice.py:2', put('voice.py', 'x = 1\ndef (:\n')); else console.log('skip  Python mistake (no Python here)') }

  // avatar
  expect('no avatar', 'zip-avatar', 'fail', '', m => { m.delete('avatar/Test.vrm') })
  expect('avatar cut off', 'zip-avatar', 'fail', 'cut off', m => { m.set('avatar/Test.vrm', vrm().subarray(0, 400)) })
  expect('avatar may not be shared', 'zip-avatar', 'fail', 'not be passed on', m => { m.set('avatar/Test.vrm', vrm(j => { j.extensions.VRMC_vrm.meta.allowRedistribution = false })) })
  expect('plain 3D model, not an avatar', 'zip-avatar', 'fail', 'not a VRM', m => { m.set('avatar/Test.vrm', vrm(j => { delete j.extensions.VRMC_vrm })) })

  // private information
  expect('leaked Windows path', 'zip-private-info', 'fail', 'lib/note.md:2', put('lib/note.md', 'a\nC:\\Users\\Quentin\\secret\n'))
  expect('leaked path, written the code way', 'zip-private-info', 'fail', 'lib/n.json:1', put('lib/n.json', '{"p":"C:\\\\Users\\\\Quentin\\\\x"}'))
  expect('leaked email', 'zip-private-info', 'fail', 'lib/note.md:1', put('lib/note.md', 'mail quentin.q@' + 'gmail.com now\n'))
  expect('leaked key', 'zip-private-info', 'fail', 'lib/note.md:1', put('lib/note.md', 'token ' + GH + '\n'))
  expect('private word (never printed)', 'zip-private-info', 'fail', 'lib/note.md:3', put('lib/note.md', 'a\nb\nhello ' + WORD.toLowerCase() + '!\n'))
  expect('private word in a file name (never printed)', 'zip-private-info', 'fail', 'file number', put('lib/' + WORD + '.md', 'x'))
  { const m = good(); put('lib/note.md', 'C:\\Users\\Quentin\\x quentin.q@' + 'gmail.com ' + GH)(m); const r = judge(pack(m)); say(!/quentin/i.test(r.all) && !r.all.includes(GH), 'leaked values are not repeated in the report') }

  // strays, licences, uninstall
  expect('a log file', 'zip-no-stray', 'fail', 'logs/a.log', put('logs/a.log', 'x'))
  expect('node_modules', 'zip-no-stray', 'fail', 'node_modules', put('node_modules/a/index.js', '1'))
  expect('a backup file', 'zip-no-stray', 'fail', 'x.mjs.bak', put('lib/x.mjs.bak', '1'))
  expect('a huge file', 'zip-no-stray', 'fail', 'big.bin', m => { m.set('big.bin', Buffer.alloc(26 << 20)) })
  expect('no licence', 'zip-licences', 'fail', 'LICENSE', m => { m.delete('LICENSE') })
  expect('shortcut left behind', 'zip-uninstall-shortcuts', 'fail', 'Anima.lnk', put('uninstall.ps1', '"bye"'))
  expect('avatar app left in test mode', 'zip-avatar-app-speaks', 'fail', 'main.js:2', put('install.ps1', s => s.replace(/^.*anima\.json.*$/m, '')))

  // the old app
  const used = 'zip-old-app-not-used', told = 'zip-old-app-not-told'
  expect('.cmd forgets the switch', used, 'fail', 'install.ps1:4', put('Install Test.cmd', s => s.replace(' -NoAiri', '')), { also: [told, 'zip-uninstall-shortcuts'] })
  expect('search outside the switch', used, 'fail', 'install.ps1', put('install.ps1', s => s.replace('if (-not $NoAiri) {', 'if ($true) {')), { also: [told, 'zip-uninstall-shortcuts'] })
  expect('instructions at the end', told, 'fail', 'install.ps1:21', put('install.ps1', s => s + 'Write-Host @"\r\nOpen AIRI and set it up\r\n"@\r\n'))
  expect('bridge loads the old add-on', used, 'fail', 'bridge.mjs', put('bridge.mjs', s => s + "import { Client } from '@proj-airi/server-sdk'\n"), { also: ['zip-packages-listed'] })
  expect('package.json installs the old add-on', used, 'fail', 'package.json:1', put('package.json', s => s.replace('"ws"', '"@proj-airi/server-sdk": "1", "ws"')))
  expect('watchdog looks for the old app', used, 'fail', 'watchdog.ps1:3', put('scripts/watchdog.ps1', s => s + 'Get-Process airi\r\n'))
  expect('old code nobody reaches only warns', 'zip-old-app-leftovers', 'warn', 'old.mjs:1', put('lib/old.mjs', "const p = 'airi.exe'\n"))
  expect('opt-in switch instead of opt-out', used, 'pass', '', m => { put('Install Test.cmd', s => s.replace(' -NoAiri', ''))(m); put('install.ps1', s => s.replace('[switch]$NoAiri', '[switch]$WithAiri').replace('-not $NoAiri', '$WithAiri'))(m) })
  expect('guide lists the old app as needed', 'zip-old-app-docs', 'fail', 'README.md:6', put('README.md', s => s + '| [AIRI](https://x) | the app |\n'))
  expect('guide only mentions it', 'zip-old-app-docs', 'warn', '', put('README.md', s => s + '\n## Credits\n\nThanks to AIRI.\n'))

  if (basePath) {   // the same accidents on a real release
    const base = readZip(basePath), o = { base, name: 'R-9.9.9.zip' }, r0 = judge(pack(base), 'R-9.9.9.zip'); console.log('\nreal release as it is: ' + r0.rows.filter(x => x.status === 'fail').map(x => x.id).join(', '))
    for (const [t, f] of [['the watchdog', 'scripts/watchdog.ps1'], ['the voice server', 'voice_server.py'], ['the glass box source', 'native/KotoneStage.cs'], ['the chat brain', 'hub/hub.mjs'], ['the app server', 'showcase/showcase.mjs'], ['a dance player file', 'avatar-app/ui/motion.js'], ['requirements', 'requirements.txt']]) expect('missing ' + t, 'zip-files-there', 'fail', f, m => { if (!m.delete(f)) throw new Error('not in this release: ' + f) }, o)
    expect('JavaScript mistake', 'zip-js-syntax', 'fail', 'hub/hub.mjs', put('hub/hub.mjs', s => s + '\nconst = 1\n'), o)
    expect('PowerShell mistake', 'zip-ps-syntax', 'fail', 'install.ps1', put('install.ps1', s => '\ufeff' + s.replace(/^\ufeff/, '') + '\nif ($a) {\n'), o)
    expect('leaked path', 'zip-private-info', 'fail', 'bridge.mjs:1', put('bridge.mjs', s => '// C:\\Users\\Quentin\\kotone\n' + s), o)
    expect('unsafe entry', 'zip-safe-paths', 'fail', 'climbs out', () => [['app/../../' + canary, 'x']], o)
  }
} finally { fs.rmSync(work, { recursive: true, force: true }) }
console.log(wrong ? `\n${wrong} WRONG` : '\nAll good: the checker catches every planted fault.')
process.exitCode = wrong ? 1 : 0
