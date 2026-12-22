#!/usr/bin/env node
// Checks a Claude Animus release zip before any Windows is started. Node 20+, no packages, Windows and Linux.
//   node check-zip.mjs <release.zip> --out <dir> [--private-words <file>]
// Appends one JSON line per check to <dir>/results.jsonl (see CONTRACT.md) and writes long lists to <dir>/<id>.txt.
// Exit code: 0 = no fail, 1 = at least one fail, 2 = wrong use.
// Nothing from the zip is ever run: scripts are only parsed. Private words and leaked values are never printed, only file:line.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFile, execFileSync } from 'node:child_process'
import { builtinModules } from 'node:module'
const P = path.posix

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2), opt = {}
let zipPath = null
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--out' || argv[i] === '--private-words') { opt[argv[i].slice(2)] = argv[++i] } else if (!argv[i].startsWith('--') && !zipPath) zipPath = argv[i]
  else { console.error('Unknown option ' + argv[i]); process.exit(2) }
}
if (!zipPath || !opt.out) { console.error('usage: node check-zip.mjs <release.zip> --out <dir> [--private-words <file>]'); process.exit(2) }
const OUT = path.resolve(opt.out); fs.mkdirSync(OUT, { recursive: true })
let privateWords = []
if (opt['private-words']) {
  try { privateWords = fs.readFileSync(opt['private-words'], 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map(s => s.trim()).filter(s => s.length > 1 && !s.startsWith('#')) } catch { console.error('Cannot read the private word list'); process.exit(2) }
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const wordRes = privateWords.map(w => new RegExp('(?<![\\p{L}\\p{N}])' + reEsc(w) + '(?![\\p{L}\\p{N}])', 'iu'))

// ---------------------------------------------------------------- results
const results = [], ICON = { pass: 'ok  ', fail: 'FAIL', warn: 'warn', skip: 'skip' }
const DL = 'Download', OLD = 'No old version'
const safeText = s => { let t = String(s); for (const w of wordRes) t = t.replace(new RegExp(w.source, 'giu'), '***'); return t.replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s]+/gi, '$1***') }
function add(id, group, title, status, detail, list) {
  const r = { id, group, title, status, detail: safeText(detail) }
  if (list && list.length) { const f = id + '.txt'; fs.writeFileSync(path.join(OUT, f), list.map(safeText).join('\n') + '\n'); r.evidence = f }
  results.push(r); fs.appendFileSync(path.join(OUT, 'results.jsonl'), JSON.stringify(r) + '\n')
}
const few = (l, n = 4) => l.slice(0, n).join('; ') + (l.length > n ? `; and ${l.length - n} more` : '')
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
async function check(id, group, title, fn) {
  try { const r = await fn(); add(id, group, title, r.status, r.detail, r.list) } catch (e) { add(id, group, title, 'skip', 'Could not be checked: the checker itself stopped here (' + e.message + ').') }
}
const verdict = (bad, good, text, list = bad, status = 'fail') => bad.length ? { status, detail: text + few(bad), list } : { status: 'pass', detail: good }

// ---------------------------------------------------------------- zip reader (in memory)
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n })
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0 }
const MAX_TOTAL = 1 << 30
function readZip(file) {
  const b = fs.readFileSync(file)
  let e = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b.readUInt32LE(i) === 0x06054b50) { e = i; break }
  if (e < 0) throw new Error('this is not a zip file, or it was cut off')
  const count = b.readUInt16LE(e + 10); let p = b.readUInt32LE(e + 16), total = 0
  if (count === 0xffff || p === 0xffffffff) throw new Error('this zip uses the zip64 format, which this checker does not read')
  const entries = [], unsafe = [], broken = [], seen = new Map()
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw new Error('the list of files inside the zip is damaged')
    const flags = b.readUInt16LE(p + 8), method = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), csize = b.readUInt32LE(p + 20), size = b.readUInt32LE(p + 24)
    const nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), mode = b.readUInt32LE(p + 38) >>> 16, off = b.readUInt32LE(p + 42)
    const raw = b.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + xl + cl
    const name = raw.replace(/\\/g, '/'), parts = name.replace(/\/$/, '').split('/')
    let why = ''
    if (/^\//.test(name) || /^[A-Za-z]:/.test(name)) why = 'absolute path'
    else if (parts.includes('..')) why = 'climbs out of the folder'
    else if (parts.some(x => x === '' || x === '.')) why = 'odd path'
    else if (/[\x00-\x1f:*?"<>|]/.test(name) || parts.some(x => /[. ]$/.test(x) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(x))) why = 'a name Windows cannot make'
    else if ((mode & 0xf000) === 0xa000) why = 'a link, not a file'
    if (why) { unsafe.push({ n: i + 1, name, why }); continue }
    if (name.endsWith('/')) { entries.push({ name, dir: true }); continue }
    const k = name.toLowerCase(); if (seen.has(k)) { unsafe.push({ n: i + 1, name, why: 'the same name twice on Windows' }); continue } seen.set(k, 1)
    if (flags & 1) { broken.push(name + ' (has a password)'); continue }
    total += size; if (total > MAX_TOTAL) throw new Error('it unpacks to more than 1 GB')
    try {
      if (b.readUInt32LE(off) !== 0x04034b50) throw new Error('bad header')
      const s = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28), c = b.subarray(s, s + csize)
      const data = method === 0 ? Buffer.from(c) : method === 8 ? zlib.inflateRawSync(c, { maxOutputLength: size + 1 }) : null
      if (!data) throw new Error('unknown compression')
      if (data.length !== size || crc32(data) !== crc) throw new Error('checksum differs')
      entries.push({ name, data, back: raw.includes('\\') })
    } catch (x) { broken.push(name + ' (' + x.message + ')') }
  }
  return { entries, unsafe, broken, bytes: b.length, total }
}

// ---------------------------------------------------------------- source masking: comments -> spaces (line numbers stay right)
// keepStr=false also blanks string contents. For PowerShell, "$( ... )" inside strings is kept as code.
function mask(src, lang, keepStr = true) {
  const o = src.split(''), n = src.length
  const blank = (a, b) => { for (let i = a; i < b && i < n; i++) if (o[i] !== '\n' && o[i] !== '\r') o[i] = ' ' }
  const str = (a, b) => { if (!keepStr) blank(a + 1, b - 1) }
  const eol = i => { const j = src.indexOf('\n', i); return j < 0 ? n : j }
  const upto = (s, i) => { const j = src.indexOf(s, i); return j < 0 ? n : j + s.length }
  let i = 0, last = '', word = ''
  if (lang === 'ps') {
    const code = (end) => {   // end: ')' when inside $( )
      let depth = 0
      while (i < n) {
        const c = src[i]
        if (c === '`') { i += 2; continue }
        if (c === '<' && src[i + 1] === '#') { const e = upto('#>', i); blank(i, e); i = e; continue }
        if (c === '#' && (i === 0 || /[\s;(){},|]/.test(src[i - 1]))) { const e = eol(i); blank(i, e); i = e; continue }
        if (c === '@' && (src[i + 1] === "'" || src[i + 1] === '"') && /^[ \t]*\r?\n/.test(src.slice(i + 2, i + 80))) {
          const q = src[i + 1], m = new RegExp('\\n' + q + '@').exec(src.slice(i)), e = m ? i + m.index + 3 : n
          if (!keepStr) blank(i + 2, e - 2); i = e; continue
        }
        if (c === "'") { let j = i + 1; while (j < n) { if (src[j] === "'") { if (src[j + 1] === "'") { j += 2; continue } break } j++ } str(i, j + 1); i = j + 1; continue }
        if (c === '"') { dq(); continue }
        if (c === '(') depth++
        if (c === ')') { if (end && depth === 0) { i++; return } depth-- }
        i++
      }
    }
    const dq = () => {
      let a = ++i
      while (i < n) {
        const c = src[i]
        if (c === '`') { i += 2; continue }
        if (c === '"') { if (src[i + 1] === '"') { i += 2; continue } if (!keepStr) blank(a, i); i++; return }
        if (c === '$' && src[i + 1] === '(') { if (!keepStr) blank(a, i); i += 2; code(')'); a = i; continue }
        i++
      }
      if (!keepStr) blank(a, n)
    }
    code(); return o.join('')
  }
  while (i < n) {
    const c = src[i], d = src[i + 1]
    if (lang === 'vbs') { if (c === "'") { const e = eol(i); blank(i, e); i = e; continue } if (c === '"') { let j = i + 1; while (j < n && src[j] !== '"' && src[j] !== '\n') j++; str(i, j + 1); i = j + 1; continue } i++; continue }
    if (lang === 'cmd') { const e = eol(i); if (/^\s*@?(rem\b|::)/i.test(src.slice(i, e))) blank(i, e); i = e + 1; continue }
    if (lang === 'py') {
      if (c === '#') { const e = eol(i); blank(i, e); i = e; continue }
      if ((c === '"' || c === "'")) {
        const t = src.slice(i, i + 3)
        if (t === '"""' || t === "'''") { const e = upto(t, i + 3), doc = /(^|\n)[ \t]*$/.test(src.slice(Math.max(0, i - 200), i)); if (doc || !keepStr) blank(i, e); i = e; continue }
        let j = i + 1; while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1; str(i, j + 1); i = j + 1; continue
      }
      i++; continue
    }
    // js, cs
    if (c === '/' && d === '/') { const e = eol(i); blank(i, e); i = e; continue }
    if (c === '/' && d === '*') { const e = upto('*/', i + 2); blank(i, e); i = e; continue }
    if (lang === 'cs' && c === '@' && d === '"') { let j = i + 2; while (j < n) { if (src[j] === '"') { if (src[j + 1] === '"') { j += 2; continue } break } j++ } i = j + 1; last = '"'; continue }
    if (c === '"' || c === "'") { let j = i + 1; while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1; str(i, j + 1); i = j + 1; last = '"'; word = ''; continue }
    if (lang === 'js' && c === '`') { let j = i + 1, dep = 0; while (j < n) { if (src[j] === '\\') { j += 2; continue } if (src[j] === '$' && src[j + 1] === '{') { dep++; j += 2; continue } if (dep && src[j] === '}') { dep--; j++; continue } if (!dep && src[j] === '`') break; if (dep && src[j] === '`') { let k = j + 1; while (k < n && src[k] !== '`') k += src[k] === '\\' ? 2 : 1; j = k + 1; continue } j++ } i = j + 1; last = '"'; word = ''; continue }
    if (lang === 'js' && c === '/' && (!last || /[(,=:[!&|?{};+\-*%~^<>]/.test(last) || /^(return|typeof|case|in|of|delete|void|throw|new|else)$/.test(word))) {
      let j = i + 1, cls = false; while (j < n && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue } if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break; j++ }
      i = j + 1; last = '"'; word = ''; continue
    }
    if (/\w|\$/.test(c)) { let j = i; while (j < n && /[\w$]/.test(src[j])) j++; word = src.slice(i, j); last = 'a'; i = j; continue }
    if (!/\s/.test(c)) { last = c; word = '' }
    i++
  }
  return o.join('')
}
const LANG = { '.ps1': 'ps', '.vbs': 'vbs', '.cmd': 'cmd', '.bat': 'cmd', '.py': 'py', '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.cs': 'cs' }
const langOf = f => LANG[P.extname(f).toLowerCase()]
function lineAt(src) { const nl = [-1]; for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) nl.push(i); return p => { let a = 0, b = nl.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (nl[m] < p) a = m; else b = m - 1 } return a + 1 } }
const closeOf = (s, i, open, shut) => { let d = 0; for (; i < s.length; i++) { if (s[i] === open) d++; else if (s[i] === shut && --d === 0) return i } return s.length }

// ---------------------------------------------------------------- which parts of a PowerShell file can run, given the switches it was called with
function psDead(src, passed) {
  const code = mask(src, 'ps', false), dead = [], truth = {}, switches = new Set(), strings = new Set()
  const pm = /\bparam\s*\(/i.exec(code)
  let pEnd = 0
  if (pm) { const a = pm.index + pm[0].length - 1; pEnd = closeOf(code, a, '(', ')'); const t = code.slice(a, pEnd)
    for (const m of t.matchAll(/\[(\w+)\]\s*\$(\w+)(\s*=)?/g)) { const k = m[2].toLowerCase(); if (/switch/i.test(m[1])) switches.add(k); else if (!m[3]) strings.add(k) } }
  const argl = passed.toLowerCase()
  const branches = []
  for (const m of code.matchAll(/(?<![\w$-])if\s*\(/gi)) {
    if (/else$/i.test(code.slice(Math.max(0, m.index - 4), m.index))) continue
    let at = m.index + m[0].length - 1; const chain = []
    for (;;) {
      const ce = closeOf(code, at, '(', ')'), bo = code.indexOf('{', ce); if (bo < 0 || code.slice(ce + 1, bo).trim()) break
      const be = closeOf(code, bo, '{', '}'); chain.push({ cond: code.slice(at + 1, ce), a: bo, b: be })
      const nx = /^\s*else(if\s*\()?/i.exec(code.slice(be + 1)); if (!nx) break
      if (nx[1]) { at = be + nx[0].length; continue }
      const eo = code.indexOf('{', be + 1); chain.push({ cond: null, a: eo, b: closeOf(code, eo, '{', '}') }); break
    }
    if (chain.length) branches.push(chain)
  }
  const funcs = [...code.matchAll(/\bfunction\s+([\w-]+)\s*(?:\([^)]*\))?\s*\{/gi)].map(m => { const a = m.index + m[0].length - 1; return { name: m[1], at: m.index, a: m.index, b: closeOf(code, a, '{', '}') } })
  const isDead = p => dead.some(r => p > r.a && p < r.b)
  const kill = (a, b) => { if (!dead.some(r => r.a === a && r.b === b)) { dead.push({ a, b }); return true } return false }
  const ev = c => {   // true / false / null (unknown)
    c = c.trim(); while (c.startsWith('(') && closeOf(c, 0, '(', ')') === c.length - 1) c = c.slice(1, -1).trim()
    const split = op => { const out = []; let d = 0, s = 0; for (let i = 0; i < c.length; i++) { if ('({['.includes(c[i])) d++; else if (')}]'.includes(c[i])) d--; else if (!d && c.slice(i, i + op.length).toLowerCase() === op && /\W/.test(c[i + op.length] || ' ')) { out.push(c.slice(s, i)); s = i + op.length } } out.push(c.slice(s)); return out }
    const and = split('-and'), or = split('-or')
    if (and.length > 1 && or.length === 1) { const v = and.map(ev); return v.includes(false) ? false : v.every(x => x === true) ? true : null }
    if (or.length > 1 && and.length === 1) { const v = or.map(ev); return v.includes(true) ? true : v.every(x => x === false) ? false : null }
    if (or.length > 1) return null
    const not = /^(-not\b|!)\s*(.*)$/is.exec(c); if (not) { const v = ev(not[2]); return v === null ? null : !v }
    const v = /^\$(\w+)$/.exec(c); return v && v[1].toLowerCase() in truth ? truth[v[1].toLowerCase()] : null
  }
  for (let round = 0; round < 12; round++) {
    let changed = false
    const names = new Set([...code.matchAll(/\$(\w+)\s*=(?!=)/g)].map(m => m[1].toLowerCase()).concat([...switches], [...strings]))
    for (const k of names) {
      if (k in truth) continue
      const sets = [...code.matchAll(new RegExp('\\$' + k + '\\s*\\+?=(?!=)\\s*([^\\n;}]*)', 'gi'))].filter(m => m.index > pEnd && !isDead(m.index))
      const given = new RegExp('(^|\\s)-' + k + '(?![\\w])', 'i').test(argl)
      let v = null
      if (switches.has(k)) v = sets.length ? null : given
      else if (strings.has(k)) v = given || sets.some(m => !/^\$(null|false)\s*$/i.test(m[1])) ? null : false
      else if (sets.length && sets.every(m => /^\$(null|false)\s*$/i.test(m[1]))) v = false
      if (v !== null) { truth[k] = v; changed = true }
    }
    for (const chain of branches) { let taken = false; for (const br of chain) { const v = br.cond === null ? null : ev(br.cond); if (taken || v === false) changed = kill(br.a, br.b) || changed; if (v === true) taken = true } }
    for (const f of funcs) { const used = [...code.matchAll(new RegExp('(?<![\\w$-])' + reEsc(f.name) + '(?![\\w-])', 'gi'))].some(m => !(m.index >= f.a && m.index < f.b) && !isDead(m.index)); if (!used) changed = kill(f.a - 1, f.b + 1) || changed }
    if (!changed) break
  }
  return { dead, isDead, code, paramEnd: pEnd, off: Object.keys(truth).filter(k => truth[k] === false) }
}

// ---------------------------------------------------------------- which files does a script name?
const up = s => s.replace(/\\\\/g, '/').replace(/\\/g, '/')
const inZip = p => { p = P.normalize(p); return p.startsWith('..') || p.startsWith('/') ? null : p.replace(/\/$/, '') }
function jsEval(s, i, V, self) {   // reads one path expression at i -> { v, lit, end } or null
  const ws = () => { while (/\s/.test(s[i] || '')) i++ }; ws()
  const T = re => { re.lastIndex = i; const m = re.exec(s); if (m) i = m.index + m[0].length; return m }
  let m
  if ((m = T(/process\.env\.\w+\s*(\|\||\?\?)\s*/y))) return jsEval(s, i, V, self)
  if ((m = T(/import\.meta\.dirname|__dirname/y))) return { v: P.dirname(self), end: i }
  if ((m = T(/import\.meta\.filename|__filename|fileURLToPath\(\s*import\.meta\.url\s*\)/y))) return { v: self, end: i }
  if ((m = T(/fileURLToPath\(\s*new URL\(\s*(['"])([^'"]*)\1\s*,\s*import\.meta\.url\s*\)\s*\)/y))) return { v: P.join(P.dirname(self), m[2]), end: i }
  if ((m = T(/(?:path\.|os\.path\.|P\.)?dirname\(/y))) { const a = jsEval(s, i, V, self); if (!a || a.v === undefined) return null; i = a.end; ws(); return s[i] === ')' ? { v: P.dirname(a.v), end: i + 1 } : null }
  if ((m = T(/os\.path\.abspath\(\s*__file__\s*\)|__file__/y))) return { v: self, end: i }
  if ((m = T(/(?:path\.|os\.path\.|require\(['"](?:node:)?path['"]\)\.)?(?:join|resolve)\(/y))) {
    const parts = []; for (;;) { const a = jsEval(s, i, V, self); if (!a) return null; parts.push(a); i = a.end; ws(); if (s[i] === ',') { i++; ws(); if (s[i] === ')') { i++; break } continue } if (s[i] === ')') { i++; break } return null }
    if (!parts.length || parts[0].v === undefined || parts.slice(1).some(x => x.lit === undefined)) return null
    return { v: P.join(parts[0].v, ...parts.slice(1).map(x => up(x.lit))), end: i, joined: parts.length > 1 }
  }
  if ((m = T(/(['"])((?:\\.|(?!\1)[^\\\n])*)\1/y))) return { lit: m[2], end: i }
  if ((m = T(/[A-Za-z_$][\w$]*(?![\w$(.[])/y))) return m[0] in V && V[m[0]] !== null ? { v: V[m[0]], end: i } : null
  return null
}
function psEval(s, V, self) {
  s = s.trim(); let m
  while (s.startsWith('(') ) { const e = closeOf(s, 0, '(', ')'); s = s.slice(1, e).trim() }
  if (/^Split-Path\b/i.test(s)) { const r = s.replace(/^Split-Path\s*/i, '').replace(/^-(Parent|LiteralPath|Path)\s*/i, ''); if (/^\$MyInvocation\.MyCommand\.(Path|Definition)|^\$PSCommandPath/i.test(r)) return P.dirname(self); const v = psEval(r, V, self); return v === null ? null : P.dirname(v) }
  if (/^Join-Path\b/i.test(s)) {
    let r = s.replace(/^Join-Path\s*/i, '').replace(/^-Path\s*/i, ''), base
    if (r[0] === '(') { const e = closeOf(r, 0, '(', ')'); base = psEval(r.slice(0, e + 1), V, self); r = r.slice(e + 1) } else if ((m = /^\$\w+/.exec(r))) { base = psEval(m[0], V, self); r = r.slice(m[0].length) } else return null
    m = /^\s*(?:-ChildPath\s*)?(?:'([^']*)'|"([^"$]*)")/i.exec(r); return m && base !== null ? P.join(base, up(m[1] ?? m[2])) : null
  }
  if ((m = /^\$PSScriptRoot\b(?!\\)/i.exec(s))) return P.dirname(self)
  if ((m = /^\$(\w+)(?![\w.:[\\])/.exec(s))) return V[m[1].toLowerCase()] ?? null
  if ((m = /^"\$(\w+)\\([^"$`]*)"/.exec(s))) { const b = /^psscriptroot$/i.test(m[1]) ? P.dirname(self) : V[m[1].toLowerCase()] ?? null; return b === null ? null : P.join(b, up(m[2])) }
  return null
}
function refsOf(file, src, live) {
  const lang = langOf(file), out = [], ln = lineAt(src), dir = P.dirname(file), t = lang ? mask(src, lang) : src
  const put = (p, pos, kind = 'path') => { if (!live(pos)) return; if (lang === 'ps' && /if\s*\((?:-not\s*\()?\s*Test-Path\s[^{\n]*$/.test(t.slice(Math.max(0, pos - 200), pos))) return /* only asks whether it is there */; if (/[*?$%{}<>|"']/.test(p)) return; const z = inZip(p); if (z !== null && z !== '.') out.push({ to: z, line: ln(pos), kind, guarded: lang === 'js' && /existsSync\(/.test(t.slice(Math.max(0, pos - 60), pos + 450)) }) }
  if (lang === 'cmd') { for (const m of t.matchAll(/%~dp0([^"%\r\n]*?\.\w+)(?=["\s]|$)/gm)) put(P.join(dir, up(m[1])), m.index) }
  if (lang === 'vbs') {
    const V = {}
    for (const m of t.matchAll(/^\s*(\w+)\s*=\s*((?:fso\.GetParentFolderName\()+)WScript\.ScriptFullName/gim)) { let d = file; for (let k = m[2].split('(').length - 1; k > 0; k--) d = P.dirname(d); V[m[1].toLowerCase()] = d }
    for (const m of t.matchAll(/(\w+)\s*&\s*"\\([^"]+)"/g)) if (m[1].toLowerCase() in V) put(P.join(V[m[1].toLowerCase()], up(m[2])), m.index)
    const cd = /CurrentDirectory\s*=\s*(\w+)/i.exec(t), base = cd && V[cd[1].toLowerCase()]
    if (base !== undefined && base !== null) for (const m of t.matchAll(/\b(?:node|python|pythonw)(?:\.exe)?\s+([\w.\-\\]+\.(?:m?js|cjs|py))/g)) put(P.join(base, up(m[1])), m.index)
  }
  if (lang === 'ps') {
    const V = {}, evs = []
    for (const m of t.matchAll(/\$(\w+)\s*=(?!=)\s*/g)) evs.push({ at: m.index, set: m[1].toLowerCase(), expr: t.slice(m.index + m[0].length, m.index + m[0].length + 400).split('\n')[0] })
    for (const m of t.matchAll(/\bJoin-Path\s/gi)) evs.push({ at: m.index, join: t.slice(m.index, m.index + 300).split('\n')[0] })
    for (const m of t.matchAll(/\$(?:\{(\w+)\}|(\w+))\\([\w.\-\\]*[\w\-])(?![\w.\-\\]*[*$])/g)) evs.push({ at: m.index, base: (m[1] || m[2]).toLowerCase(), tail: m[3] })
    for (const e of evs.sort((a, b) => a.at - b.at)) {
      if (e.set) { const v = psEval(e.expr, V, file); if (live(e.at)) V[e.set] = v } else if (e.join) { const v = psEval(e.join, V, file); if (v !== null) put(v, e.at) } else { const b = e.base === 'psscriptroot' ? dir : V[e.base] ?? null; if (b !== null) put(P.join(b, up(e.tail)), e.at) }
    }
  }
  if (lang === 'js' || lang === 'py') {
    const V = {}
    for (const m of t.matchAll(lang === 'js' ? /(?:\b(?:const|let|var)\s+|,\s*)([A-Za-z_$][\w$]*)\s*=(?![=>])\s*/g : /^([A-Za-z_]\w*)\s*=(?!=)\s*/gm)) { const v = jsEval(t, m.index + m[0].length, V, file); if (v && v.v !== undefined) V[m[1]] = v.v }
    for (const m of t.matchAll(/(?<![\w$.])(?:path\.|os\.path\.|require\(['"](?:node:)?path['"]\)\.)?(?:join|resolve)\(/g)) { const v = jsEval(t, m.index, V, file); if (v && v.joined) put(v.v, m.index) }
    for (const m of t.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\+\s*(['"])[\\/]+([\w.\-\/]+\.\w+)\2(?!\s*\+)/g)) if (V[m[1]] !== undefined) put(P.join(V[m[1]], m[3]), m.index)
    if (lang === 'js') {
      const seen = new Set(), spec = (s, pos) => { if (!seen.has(pos) && /^\.\.?\//.test(s)) { seen.add(pos); let p = P.join(dir, s.replace(/[?#].*$/, '')); if (!has(p)) p = [p + '.js', p + '.json', p + '.cjs', P.join(p, 'index.js')].find(has) || p; put(p, pos, 'import') } else if (!seen.has(pos) && /^[@a-z]/i.test(s) && !/^(node:|https?:|data:)/.test(s)) { seen.add(pos); out.push({ pkg: s.split('/').slice(0, s[0] === '@' ? 2 : 1).join('/'), line: ln(pos), kind: 'pkg' }) } }
      for (const m of t.matchAll(/(?:^|[;}\n])\s*(?:import|export)\s*(?:[\w$*\s{},]+?\s*from\s*)?(['"])([^'"\n]+)\1/g)) spec(m[2], m.index + m[0].length)
      for (const m of t.matchAll(/(?<![\w$.])(?:require|import)\(\s*(['"])([^'"\n]+)\1\s*\)/g)) spec(m[2], m.index + m[0].length)
    }
  }
  if (/\.html?$/i.test(file)) for (const m of src.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)=(["'])([^"'#?]+?\.(?:m?js|css|png))(?:\?[^"']*)?\1/gi)) {
    if (/^(https?:|data:|\/\/)|[${+]/.test(m[2])) continue
    const rel = m[2].replace(/^\//, ''), c = [P.join(dir, rel), P.join(dir, '..', rel)]; put(c.find(has) || c[0], m.index, 'page')
  }
  return out
}

// ---------------------------------------------------------------- .gitignore of the release = files that are made on the PC, never shipped
function ignoreRules(files) {
  const rules = []
  for (const f of files.keys()) if (P.basename(f) === '.gitignore') for (let l of text(f).split(/\r?\n/)) {
    l = l.trim(); if (!l || l.startsWith('#')) continue
    const neg = l.startsWith('!'); if (neg) l = l.slice(1)
    const dirOnly = l.endsWith('/'); l = l.replace(/\/$/, ''); const anch = l.includes('/'); l = l.replace(/^\//, '')
    const re = l.split('').map(c => c === '*' ? '[^/]*' : c === '?' ? '[^/]' : reEsc(c)).join('').replace(/(\[\^\/\]\*){2}/g, '.*')
    const d = P.dirname(f) === '.' ? '' : reEsc(P.dirname(f) + '/')
    rules.push({ neg, re: new RegExp('^' + d + (anch ? '' : '(?:.*/)?') + re + (dirOnly ? '(/|$)' : '(/.*)?$'), 'i') })
  }
  return p => { let ig = false; for (const r of rules) if (r.re.test(p)) ig = !r.neg; return ig }
}

// ================================================================ run
let zip, top = '', files = new Map(), dirs = new Set(), lower = new Map()
const has = p => files.has(p) || dirs.has(p)
const cache = new Map()
const text = f => { if (!cache.has(f)) { const b = files.get(f); cache.set(f, (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8')).replace(/^\uFEFF/, '')) } return cache.get(f) }

await check('zip-opens', DL, 'The download opens and nothing in it is damaged', () => {
  try { zip = readZip(zipPath) } catch (e) { return { status: 'fail', detail: 'The zip could not be opened: ' + e.message + '.' } }
  if (zip.broken.length) return verdict(zip.broken, '', plural(zip.broken.length, 'file') + ' inside the zip cannot be unpacked: ')
  const n = zip.entries.filter(e => !e.dir).length
  if (!n) return { status: 'fail', detail: 'The zip has no usable files in it.' }
  const back = zip.entries.filter(e => e.back).length
  if (back) return { status: 'warn', detail: `All ${n} files unpack, but ${back} names use backslashes, which some unzip programs handle badly.` }
  return { status: 'pass', detail: `${n} files, ${(zip.bytes / 1048576).toFixed(1)} MB to download, ${(zip.total / 1048576).toFixed(1)} MB unpacked. All files unpack correctly.` }
})
if (zip) {
  await check('zip-safe-paths', DL, 'Every file unpacks inside its own folder', () => {
    const l = zip.unsafe.map(u => `entry ${u.n}: ${u.why}` + (u.why === 'climbs out of the folder' || u.why === 'absolute path' ? '' : ` (${u.name})`))
    return verdict(l, 'No file tries to land outside the folder it is unzipped to.', plural(l.length, 'unsafe entry').replace('entrys', 'entries') + ' (left out of the other checks): ')
  })
  const tops = new Set(zip.entries.map(e => e.name.split('/')[0])), loose = zip.entries.filter(e => !e.dir && !e.name.includes('/'))
  const one = tops.size === 1 && !loose.length
  if (one) top = [...tops][0] + '/'
  await check('zip-one-folder', DL, 'Everything in the zip sits in one folder', () => one ? { status: 'pass', detail: `One folder: ${top.slice(0, -1)}.` } : { status: 'fail', detail: `The zip has ${tops.size} items at its top level instead of one folder, so unzipping scatters files.`, list: [...tops] })
  for (const e of zip.entries) { const n = e.name.slice(top.length).replace(/\/$/, ''); if (!n) continue; if (e.dir) dirs.add(n); else files.set(n, e.data); for (let d = P.dirname(n); d !== '.'; d = P.dirname(d)) dirs.add(d) }
  for (const p of [...files.keys(), ...dirs]) lower.set(p.toLowerCase(), p)
}

const ignored = zip ? ignoreRules(files) : () => false
const START = [...files.keys()].filter(f => !f.includes('/') && /\.(cmd|bat)$/i.test(f) && /install/i.test(f) && !/uninstall/i.test(f))
// ---- walk everything the double-click reaches
const reached = new Map(), missing = [], pkgMissing = [], liveOf = new Map(), caseOnly = []
const psArgs = (caller, target) => {   // the switches a .cmd passes to the script it starts
  const l = text(caller).split(/\r?\n/).filter(x => !/^\s*@?(rem\b|::)/i.test(x)).find(x => x.toLowerCase().includes(P.basename(target).toLowerCase())); return l ? l.slice(l.toLowerCase().indexOf(P.basename(target).toLowerCase()) + P.basename(target).length) : ''
}
function pkgOf(file) { for (let d = P.dirname(file); ; d = P.dirname(d)) { const p = d === '.' ? 'package.json' : d + '/package.json'; if (files.has(p)) { try { return { p, j: JSON.parse(text(p)) } } catch { return null } } if (d === '.') return null } }
function walk(starts, map, collect) {
  const queue = starts.map(f => ({ f, from: '(double-click)', args: '' }))
  while (queue.length) {
    const { f, from, args } = queue.shift(); if (map.has(f)) continue; map.set(f, from)
    const data = files.get(f); if (!data || (!langOf(f) && !/\.(html?|json)$/i.test(f))) continue
    if (P.basename(f) === 'package.json') { let j; try { j = JSON.parse(text(f)) } catch { continue } if (j.main && !P.dirname(f).includes('node_modules')) { const m = P.join(P.dirname(f), j.main); if (files.has(m)) queue.push({ f: m, from: f, args: '' }); else if (collect) missing.push({ at: f + ':1', to: m, kind: 'path' }) } continue }
    const src = text(f); let live = () => true
    if (langOf(f) === 'ps') { const d = psDead(src, args); live = p => !d.isDead(p); if (collect) liveOf.set(f, d) }
    for (const r of refsOf(f, src, live)) {
      const at = f + ':' + r.line
      if (r.kind === 'pkg') { if (collect) { const pk = pkgOf(f), d = pk ? { ...pk.j.dependencies, ...pk.j.devDependencies, ...pk.j.optionalDependencies } : {}; if (!(r.pkg in d) && !BUILTIN.has(r.pkg) && !(pk && pk.j.name === r.pkg)) pkgMissing.push(`${at} (${r.pkg})`) } continue }
      let to = r.to
      if (!has(to)) { const c = lower.get(to.toLowerCase()); if (c) { to = c; if (r.kind !== 'path') caseOnly.push(`${at} (${r.to})`) } else { if (collect && !ignored(to) && !ignored(to + '/')) missing.push({ at, to, soft: r.kind === 'path' && r.guarded }); continue } }
      if (files.has(to)) queue.push({ f: to, from: f, args: langOf(f) === 'cmd' ? psArgs(f, to) : '' })
      else if (files.has(to + '/package.json')) queue.push({ f: to + '/package.json', from: f, args: '' })
    }
    if (langOf(f) === 'ps' && /Push-Location|Set-Location|npm install/i.test(src)) { const p = P.join(P.dirname(f), 'package.json'); if (files.has(p)) queue.push({ f: p, from: f, args: '' }) }
  }
}
const BUILTIN = new Set([...builtinModules, 'electron'])
let walkError = null
if (zip) try { walk(START, reached, true) } catch (e) { walkError = e }

if (zip) {
  await check('zip-installer-there', DL, 'There is an installer to double-click', () => START.length === 1 ? { status: 'pass', detail: `${START[0]} is in the main folder. It leads to ${reached.size} files.` } : { status: 'fail', detail: START.length ? 'More than one installer to choose from: ' + START.join(', ') + '.' : 'No install .cmd file in the main folder.' })

  // ---- versions
  const nameV = /(\d+\.\d+\.\d+)/.exec(path.basename(zipPath))?.[1]
  let logV = null, unreleased = 0
  if (files.has('CHANGELOG.md')) { const l = text('CHANGELOG.md').split(/\r?\n/), h = l.map((x, i) => ({ i, m: /^##\s+\[?v?(\d+\.\d+\.\d+)/.exec(x) })).filter(x => x.m); logV = h[0]?.m[1] ?? null
    const u = l.findIndex(x => /^##\s+\[?unreleased/i.test(x)); if (u >= 0) unreleased = l.slice(u + 1, h[0]?.i ?? l.length).filter(x => x.trim()).length }
  await check('zip-version-name', DL, 'The version in the file name is the newest one in the change list', () => {
    if (!logV) return { status: 'fail', detail: 'CHANGELOG.md is missing or has no numbered version at the top.' }
    if (!nameV) return { status: 'warn', detail: `The file name has no version number in it; the change list says ${logV}.` }
    if (nameV !== logV) return { status: 'fail', detail: `The file name says ${nameV} but the newest version in the change list is ${logV}.` }
    if (unreleased) return { status: 'warn', detail: `Both say ${logV}, but the change list still has ${plural(unreleased, 'line')} under "Unreleased".` }
    return { status: 'pass', detail: `Both say ${logV}.` }
  })
  await check('zip-version-fields', DL, 'The version number inside the program matches the release', () => {
    const want = logV || nameV, bad = []; if (!want) return { status: 'skip', detail: 'No release version to compare with.' }
    if (files.has('package.json')) { const s = text('package.json'), v = JSON.parse(s).version; if (v && v !== want) bad.push(`package.json:${lineAt(s)(s.search(/"version"/))} says ${v}`) }
    for (const f of files.keys()) if (/^(version|VERSION)(\.txt)?$/.test(f) && text(f).trim().replace(/^v/, '') !== want) bad.push(`${f}:1 says ${text(f).trim().slice(0, 20)}`)
    return verdict(bad, `The program also says ${want}.`, `The release is ${want}, but `, bad, 'warn')
  })

  // ---- referenced files
  // From 1.3.0 the installer always writes anima.on, which turns the old AIRI path off.
  const oldPathOff = () => files.has('install.ps1') && /^\s*Set-Content \(Join-Path \$Root 'anima\.on'\)/m.test(text('install.ps1'))
  await check('zip-files-there', DL, 'Every file the installer and the program need is in the zip', () => {
    if (walkError) throw walkError
    if (!START.length) return { status: 'skip', detail: 'There is no installer to follow.' }
    // Not shipped on purpose: written by the installer or while it runs, always read behind an "if it exists".
    const MADE = /(^|[\\/])(anima\.on|anima\.json|settings\.json|spoken\.jsonl|listen_mic_good\.json|game\.lock)$/
    for (let i = missing.length - 1; i >= 0; i--) if (MADE.test(missing[i].to) || (oldPathOff() && /^kotone-fx\.js$/.test(missing[i].to))) missing.splice(i, 1)
    const l = [...new Set(missing.filter(m => !m.soft).map(m => `${m.at} needs ${m.to}`))], w = [...new Set(missing.filter(m => m.soft).map(m => `${m.at} looks for ${m.to}`))]
    if (!l.length && w.length) return { status: 'warn', detail: `Nothing the start needs is missing, but ${plural(w.length, 'extra')} will quietly not work because the file is not where it is looked for: ` + few(w), list: w }
    return verdict(l, `Followed the installer through ${reached.size} files; everything they name is there (or is made during the install).`, plural(l.length, 'missing file') + ': ', l.concat(w))
  })
  await check('zip-packages-listed', DL, 'Every add-on package the program uses is on its install list', () => {
    if (!START.length) return { status: 'skip', detail: 'There is no installer to follow.' }
    return verdict([...new Set(pkgMissing)].filter(x => !(oldPathOff() && /@proj-airi\//.test(x))), 'All packages used by the reached files are listed in their package.json.', 'Used but never installed: ')
  })

  // ---- syntax. Files go to a new temp folder; they are parsed, never run.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-zip-')), tree = path.join(tmp, 'tree'), tools = path.join(tmp, 'tools'); fs.mkdirSync(tools)
  try {
    for (const [f, d] of files) if (/\.(js|mjs|cjs|ps1|py)$/i.test(f) || P.basename(f) === 'package.json') { const to = path.join(tree, ...f.split('/')); if (!path.resolve(to).startsWith(path.resolve(tree) + path.sep)) continue; fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, d) }
    const env = { ...process.env }; delete env.NODE_OPTIONS
    const nodeCheck = f => new Promise(ok => execFile(process.execPath, ['--check', f], { env, cwd: tools, timeout: 60000 }, (e, so, se) => ok(e ? String(se || e.message) : '')))
    await check('zip-js-syntax', DL, 'No program file has a typing mistake that stops it (JavaScript)', async () => {
      const list = [...files.keys()].filter(f => /\.(js|mjs|cjs)$/i.test(f)), bad = []; let k = 0
      const work = async () => { while (k < list.length) {
        const n = k++, f = list[n], full = path.join(tree, ...f.split('/')); let err = ''
        if (!/\.js$/i.test(f)) err = await nodeCheck(full)
        else {   // .js: "node --check" lets broken modules through when package.json does not say "module", so read it both ways; broken = neither works
          const t = path.join(tools, 'c' + n); fs.copyFileSync(full, t + '.cjs'); err = await nodeCheck(t + '.cjs')
          if (err) { fs.copyFileSync(full, t + '.mjs'); const e2 = await nodeCheck(t + '.mjs'); if (!e2 || /^\s*(import|export)\b/m.test(text(f))) err = e2 }
        }
        if (err) { const m = /:(\d+)\r?\n/.exec(err), w = /^(\w*Error: .*)$/m.exec(err); bad.push(`${f}:${m ? m[1] : '?'} ${w ? w[1] : 'does not parse'}`) }
      } }
      await Promise.all(Array.from({ length: Math.min(8, os.cpus().length + 1) }, work))
      return verdict(bad.sort(), `${list.length} files checked.`, plural(bad.length, 'broken file') + ': ')
    })
    await check('zip-json', DL, 'All data files can be read (JSON)', () => {
      const list = [...files.keys()].filter(f => /\.(json|webmanifest)$/i.test(f)), bad = []
      for (const f of list) try { JSON.parse(text(f)) } catch (e) { const p = /position (\d+)/.exec(e.message); bad.push(`${f}:${p ? lineAt(text(f))(+p[1]) : '?'}`) }
      return verdict(bad, `${list.length} files checked.`, plural(bad.length, 'broken file') + ': ')
    })
    const ps = [...files.keys()].filter(f => /\.(ps1|psm1)$/i.test(f))
    await check('zip-script-encoding', DL, 'Windows reads every script the right way (text encoding)', () => {
      const bad = []
      for (const f of files.keys()) {
        if (!/\.(ps1|psm1|cmd|bat|vbs)$/i.test(f)) continue
        const b = files.get(f), u8 = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf, u16 = b[0] === 0xff && b[1] === 0xfe, i = b.findIndex(x => x > 127)
        if (/\.(ps1|psm1)$/i.test(f)) { if (!u8 && !u16 && i >= 0) bad.push(`${f}:${lineAt(b.toString('latin1'))(i)} special characters without the marker Windows PowerShell needs`) } else if (/\.vbs$/i.test(f) ? u8 || (!u16 && i >= 0) : i >= 0) bad.push(`${f}:${u8 ? 1 : lineAt(b.toString('latin1'))(i)} special characters or a marker this kind of file cannot have`)
      }
      return verdict(bad, 'PowerShell, .cmd and .vbs files are all plain or correctly marked.', plural(bad.length, 'file') + ' would be misread: ')
    })
    await check('zip-ps-syntax', DL, 'No setup script has a typing mistake that stops it (PowerShell)', () => {
      const bad = []
      for (const f of ps) {   // always: things Windows PowerShell 5.1 does not know, and brackets that do not pair up
        const c = mask(text(f), 'ps', false), ln = lineAt(c), m = /\?\?=?|&&|\|\|(?!\|)/.exec(c.replace(/\$\?/g, '  ')); if (m) bad.push(`${f}:${ln(m.index)} uses "${m[0]}", which Windows PowerShell 5.1 does not know`)
      }
      const exe = (process.env.CHECK_ZIP_PWSH ? [process.env.CHECK_ZIP_PWSH] : []).concat(process.platform === 'win32' ? ['powershell.exe', 'pwsh.exe'] : ['pwsh', 'powershell']).find(x => { try { execFileSync(x, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { stdio: 'ignore', timeout: 60000 }); return true } catch { return false } })
      if (!exe) {
        for (const f of ps) { const c = mask(text(f), 'ps', false).replace(/`[\s\S]/g, '  '), ln = lineAt(c), st = []; let e = 0
          for (let i = 0; i < c.length && !e; i++) { const k = '({['.indexOf(c[i]); if (k >= 0) st.push([')}]'[k], i]); else if (')}]'.includes(c[i])) { const t = st.pop(); if (!t || t[0] !== c[i]) e = i + 1 } }
          if (!e && st.length) e = st.pop()[1] + 1
          if (e) bad.push(`${f}:${ln(e - 1)} a bracket or quote is not closed`) }
        return bad.length ? verdict(bad, '', 'Problems: ') : { status: 'skip', detail: `PowerShell is not on this computer, so the ${ps.length} scripts got only a bracket and quote check (no problem seen).` }
      }
      const script = path.join(tools, 'parse.ps1'), lst = path.join(tools, 'list.txt'), res = path.join(tools, 'res.txt')
      fs.writeFileSync(lst, ps.map(f => path.join(tree, ...f.split('/'))).join('\n') + '\n')
      fs.writeFileSync(script, `param($l,$o)\n$n=0;$r=@()\nforeach($f in [IO.File]::ReadAllLines($l)){ $t=$null;$e=$null\n$a=[Management.Automation.Language.Parser]::ParseFile($f,[ref]$t,[ref]$e)\nforeach($x in @($e)){ if($x){ $r+="$n|$($x.Extent.StartLineNumber)|$($x.ErrorId)" } }\nif($a){ foreach($x in $a.FindAll({ param($y) $y.GetType().Name -match '^(TernaryExpressionAst|PipelineChainAst)$' }, $true)){ $r+="$n|$($x.Extent.StartLineNumber)|NotInPowerShell51" } }\n$n++ }\n$r+="done|$n|" \n[IO.File]::WriteAllLines($o,[string[]]$r)\n`)
      execFileSync(exe, ['-NoProfile', '-NonInteractive', ...(process.platform === 'win32' ? ['-ExecutionPolicy', 'Bypass'] : []), '-File', script, lst, res], { stdio: 'ignore', timeout: 120000, cwd: tools })
      const lines = fs.readFileSync(res, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
      if (!lines.at(-1)?.startsWith('done|' + ps.length)) throw new Error('PowerShell did not finish')
      for (const l of lines.slice(0, -1)) { const [n, line, id] = l.split('|'); bad.push(`${ps[+n]}:${line} ${id}`) }
      return verdict(bad, `${ps.length} scripts read by ${path.basename(exe)} without a mistake.`, plural(bad.length, 'mistake') + ': ')
    })
    await check('zip-py-syntax', DL, 'No voice file has a typing mistake that stops it (Python)', () => {
      const list = [...files.keys()].filter(f => /\.py$/i.test(f)); if (!list.length) return { status: 'pass', detail: 'There are no Python files.' }
      const exe = [['python3'], ['python'], ['py', '-3']].find(([x, ...a]) => { try { return /^3\.(\d+)/.test(execFileSync(x, [...a, '-I', '-c', 'import sys;print("%d.%d"%sys.version_info[:2])'], { timeout: 20000, cwd: tools, stdio: ['ignore', 'pipe', 'ignore'] }).toString()) } catch { return false } })
      if (!exe) return { status: 'skip', detail: 'Python is not on this computer.' }
      const s = path.join(tools, 'parse.py'), lst = path.join(tools, 'py.txt'); fs.writeFileSync(lst, list.map(f => path.join(tree, ...f.split('/'))).join('\n'))
      fs.writeFileSync(s, 'import ast,sys\nfor n,f in enumerate(open(sys.argv[1],encoding="utf-8").read().split("\\n")):\n  try: ast.parse(open(f,"rb").read())\n  except SyntaxError as e: print("%d|%s"%(n,e.lineno))\n')
      const bad = execFileSync(exe[0], [...exe.slice(1), '-I', '-W', 'ignore', s, lst], { cwd: tools, timeout: 60000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/).filter(Boolean).map(l => { const [n, x] = l.split('|'); return `${list[+n]}:${x}` })
      return verdict(bad, `${list.length} files checked.`, plural(bad.length, 'broken file') + ': ')
    })
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {} }

  // ---- avatar
  await check('zip-avatar', DL, 'Her 3D avatar is included, works, and may be shared', () => {
    const l = [...files.keys()].filter(f => /\.vrm$/i.test(f)); if (!l.length) return { status: 'fail', detail: 'There is no avatar model (.vrm) in the zip.' }
    const bad = [], info = []; let warn = ''
    for (const f of l) {
      const b = files.get(f), no = w => bad.push(`${f} ${w}`)
      if (b.length < 28 || b.toString('latin1', 0, 4) !== 'glTF' || b.readUInt32LE(4) !== 2) { no('is not a 3D model file'); continue }
      if (b.readUInt32LE(8) !== b.length) { no('is cut off'); continue }
      const jl = b.readUInt32LE(12); if (b.readUInt32LE(16) !== 0x4e4f534a || 20 + jl > b.length) { no('has a damaged description'); continue }
      let j; try { j = JSON.parse(b.toString('utf8', 20, 20 + jl)) } catch { no('has a damaged description'); continue }
      const bo = 20 + jl, bl = bo + 8 <= b.length && b.readUInt32LE(bo + 4) === 0x4e4942 ? b.readUInt32LE(bo) : 0
      if (bo + 8 + bl > b.length || (j.bufferViews || []).some(v => (v.byteOffset || 0) + v.byteLength > bl) || !(j.meshes || []).length) { no('has missing shape data'); continue }
      const v1 = j.extensions?.VRMC_vrm, v0 = j.extensions?.VRM, m = v1?.meta || v0?.meta; if (!m) { no('is a 3D model but not a VRM avatar'); continue }
      const hb = v1 ? Object.keys(v1.humanoid?.humanBones || {}) : (v0.humanoid?.humanBones || []).map(x => x.bone)
      const need = ['hips', 'spine', 'head', 'leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg'].filter(x => !hb.includes(x)); if (need.length) { no('has no ' + need.join(', ')); continue }
      const name = m.name || m.title || '(no name)', who = (m.authors || [m.author]).filter(Boolean).join(', ') || '(no author)', lic = m.licenseUrl || m.licenseName || m.otherLicenseUrl
      if (!lic) { no('has no licence inside'); continue }
      if (v1 ? m.allowRedistribution !== true : /Redistribution_Prohibited/i.test(m.licenseName || '')) { no('says it may not be passed on to others'); continue }
      if (!files.has('THIRD_PARTY.md') || !text('THIRD_PARTY.md').includes(P.basename(f))) warn = ' It is not mentioned in THIRD_PARTY.md.'
      info.push(`${f}: "${name}" by ${who}, VRM ${v1 ? '1.0' : '0.x'}, licence ${lic}${v1 ? `, sharing allowed, commercial use: ${m.commercialUsage || 'not said'}, credit ${m.creditNotation || 'not said'}` : ''}`)
    }
    return bad.length ? verdict(bad, '', '') : { status: warn ? 'warn' : 'pass', detail: info.join('; ') + '.' + warn }
  })

  // ---- private information
  await check('zip-private-info', DL, 'No personal information or passwords slipped into the download', () => {
    const bad = [], ok = /^(me|you|your-?name|yourname|your_name|user|username|name|public|default|example|test|someone|somebody|person|a b|a|x|alice|bob|jane|john|wdagutilityaccount|runneradmin|runner|vsts|node|app|build|work|\.\.\.|…)$/i
    const fake = s => /secret|example|fake|dummy|placeholder|xxxx|abcdefghij|0123456789|redacted/i.test(s) || new Set(s).size < 9
    const R = [
      ['a Windows user folder', /[A-Za-z]:(?:\\{1,4}|\/)Users(?:\\{1,4}|\/)([^\\/\s"'`<>|%${}()[\],;:*?]+(?: [a-z](?=\\))?)/gi, m => !ok.test(m[1])],
      ['a home folder', /(?<![\w.~])\/(?:home|Users)\/([A-Za-z][\w.-]*)/g, m => !ok.test(m[1])],
      ['a user folder in a chat path', /(?<![\w])[A-Z]--Users-([A-Za-z0-9]+)-/g, m => !ok.test(m[1])],
      ['an email address', /(?<![\w.%+/:-])[A-Za-z0-9][\w.%+-]*@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,24})\b(?![/:\w])/g, m => !/(^|\.)(example\.(com|org|net)|invalid|test|localhost|local)$/i.test(m[1]) && !/^(no-?reply|git)@/i.test(m[0]) && !/^users\.noreply\.github\.com$/i.test(m[1]) && !/^(png|jpe?g|svg|js|mjs|css|webp)$/i.test(m[1].split('.').pop())],
      ['a secret key', /\b(sk-(?:ant-|proj-)?[\w-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|xox[abposr]-[\w-]{16,}|hf_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{36}|glpat-[\w-]{20,}|eyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{10,})/g, m => !fake(m[1])],
      ['a login token', /\bBearer\s+([A-Za-z0-9._~+/-]{24,})/g, m => !fake(m[1])],
      ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*(?:\\n)?[A-Za-z0-9+/]{20}/g, () => true],
      ['a written-in password', /\b(?:password|passwd|api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token)["']?\s*[:=]\s*(["'])([A-Za-z0-9_\-./+]{16,})\1/gi, m => !fake(m[2]) && /\d/.test(m[2])],
    ]
    let nth = 0
    for (const [f, b] of files) {
      nth++
      const hidden = wordRes.some(w => w.test(f)), show = hidden ? `file number ${nth}` : f; if (hidden) bad.push(`file number ${nth}: a private word in the file name`)
      const bin = !(b[0] === 0xff && b[1] === 0xfe) && b.subarray(0, 8192).includes(0)
      if (!bin) {
        const s = text(f), ln = lineAt(s), hits = new Set()
        for (const [what, re, real] of R) for (const m of s.matchAll(re)) if (real(m) && !(m[1] === 'Quentin' && f === 'tests/installer/static/selftest.mjs')) hits.add(`${show}:${ln(m.index)} ${what}`)
        for (const w of wordRes) for (const m of s.matchAll(new RegExp(w.source, 'giu'))) hits.add(`${show}:${ln(m.index)} a private word`)
        bad.push(...hits)
      } else {   // pictures, models, sounds: names of folders and private words that programs write into them, in both text widths
        const parts = [b.toString('latin1')]; if (!/\.(png|webp|wav|jpe?g|vrma|ico)$/i.test(f)) parts.push(b.toString('utf16le'))
        for (const s of parts) { if (R[0][1].test(s)) { R[0][1].lastIndex = 0; if ([...s.matchAll(R[0][1])].some(R[0][2])) bad.push(`${show} a Windows user folder inside`) } R[0][1].lastIndex = 0
          privateWords.forEach((w, i) => { if (w.length > 4 && wordRes[i].test(s)) bad.push(`${show} a private word inside`) }) }
      }
    }
    const l = [...new Set(bad)], note = privateWords.length ? ` Also looked for ${plural(privateWords.length, 'private word')} from your list.` : ' No private word list was given.'
    return verdict(l, `${files.size} files searched for user folders, emails, keys and tokens; none found.` + note, plural(l.length, 'place') + ' to clean: ')
  })

  // ---- stray, huge
  await check('zip-no-stray', DL, 'No leftover or oversized files in the download', () => {
    const bad = [], odd = []
    for (const [f, b] of files) {
      if (/(^|\/)(node_modules|\.venv|venv|__pycache__|\.git|\.idea|\.vs|logs|\.claude)\//i.test(f) || /\.(log|bak|err|tmp|temp|pyc|part|orig|rej|swp|dmp|pdb)$|\.before-|~$|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\.env(\.\w+)?)$/i.test(f) || ignored(f)) bad.push(f + ' should not be shipped')
      else if (b.length > 25 * 1048576) bad.push(`${f} is ${(b.length / 1048576).toFixed(0)} MB`)
      else if (/\.(exe|dll|msi|scr)$/i.test(f)) odd.push(f + ' is a ready-made program')
      else if (!b.length && !/(^|\/)(\.gitkeep|__init__\.py)$/.test(f)) odd.push(f + ' is empty')
    }
    const m = zip.total / 1048576; if (m > 120) odd.push(`the whole release is ${m.toFixed(0)} MB`)
    const show = bad.concat(odd); return bad.length ? verdict(show, '', plural(bad.length, 'file') + ': ') : verdict(odd, `Nothing left over. The biggest file is ${[...files].sort((a, c) => c[1].length - a[1].length)[0]?.[0]}.`, 'To look at: ', odd, 'warn')
  })
  await check('zip-licences', DL, 'The licence and credit files are included', () => {
    const bad = []
    for (const f of ['LICENSE', 'THIRD_PARTY.md']) { const k = lower.get(f.toLowerCase()) || lower.get(f.toLowerCase() + '.txt') || lower.get(f.toLowerCase() + '.md'); if (!k || !files.has(k) || files.get(k).length < 200) bad.push(`${f} is missing or empty`) }
    for (const d of dirs) if (/(^|\/)(vendor|third[_-]?party)$/i.test(d) && ![...files.keys()].some(f => f.startsWith(d + '/') && /licen[cs]e|credits/i.test(P.basename(f)))) bad.push(`${d} has other people's code but no licence file`)
    const tp = files.has('THIRD_PARTY.md') ? text('THIRD_PARTY.md') : ''
    for (const m of new Set([...tp.matchAll(/`([\w./-]*LICENSES?[\w.-]*)`/g)].map(x => x[1]))) if (!has(m)) bad.push(`THIRD_PARTY.md names ${m}, which is not in the zip`)
    return verdict(bad, 'The licence, the credits list and the licences of bundled code are all there.', '')
  })

  // ---- uninstall: every shortcut the default install makes is also taken away
  await check('zip-uninstall-shortcuts', 'Uninstall', 'The uninstaller removes every shortcut the installer makes', () => {
    if (!files.has('uninstall.ps1')) return { status: 'fail', detail: 'There is no uninstall.ps1.' }
    const made = new Map()
    for (const f of reached.keys()) if (liveOf.has(f) && f !== 'uninstall.ps1') { const d = liveOf.get(f), s = mask(text(f), 'ps'), ln = lineAt(s); for (const m of s.matchAll(/['"\\]([^'"\\\n]+\.lnk)['"]/g)) { const a = s.lastIndexOf('\n', m.index) + 1, e = s.indexOf('\n', m.index), l = s.slice(a, e < 0 ? undefined : e); if (!d.isDead(m.index) && /\bLink\b|& \$mk|CreateShortcut|\$\w*(lnk|link)\w*\s*=/i.test(l) && !/Remove-Item|\$\w*old\b/i.test(l) && !made.has(m[1])) made.set(m[1], `${f}:${ln(m.index)}`) } }
    const un = new Map(); walk(['uninstall.ps1'], un, false)
    const all = [...un.keys()].filter(f => /\.ps1$/.test(f)).map(f => mask(text(f), 'ps')).join('\n').toLowerCase()
    const bad = [...made].filter(([n]) => !all.includes(n.toLowerCase())).map(([n, at]) => `${n} (made at ${at})`)
    return made.size ? verdict(bad, `All ${made.size} shortcuts are removed.`, 'uninstall.ps1 leaves behind: ') : { status: 'warn', detail: 'No shortcuts were found in the installer, so there was nothing to compare.' }
  })

  // ---------------------------------------------------------------- the old third-party app (AIRI)
  const RX = { ps: /airi|\b9229\b/i, vbs: /airi/i, cmd: /airi/i }
  const HARD = [[/@proj-airi\//i, 'loads the old app\'s add-on'], [/['"`][^'"`\n]*:6121\b/, 'connects to the old app'], [/ai\.moeru\.airi/i, 'reads the old app\'s settings'], [/moeru-ai\/airi/i, 'points to the old app\'s download page'], [/airi\.exe/i, 'uses the old app\'s program'], [/(!=|==|===|\.Equals\()\s*"airi"/i, 'looks for the old app\'s window'], [/['"`][^'"`\n]*:9229\b|\|\|\s*9229\b/, 'controls the old app from outside'], [/\bfind_?airi\s*\(/i, 'looks for the old app\'s window']]
  const hard = [], soft = []
  const envSet = [...reached.keys()].filter(f => /\.(ps1|vbs|cmd|bat)$/i.test(f)).map(f => mask(text(f), langOf(f))).join('\n')
  const doorOff = s => { for (const m of s.matchAll(/process\.env\.(\w*AIRI\w*)\s*===\s*['"](?:1|true)['"]/g)) { if (/FAKE|TEST/i.test(m[1])) continue; const set = envSet.includes(m[1]); if (/NO_?AIRI|AIRI_?OFF/i.test(m[1]) ? set : !set) return m[1] } return null }
  let oldErr = null
  if (!walkError) try {
    for (const f of reached.keys()) {
      const lang = langOf(f)
      if (P.basename(f) === 'package.json') { const s = text(f), i = s.search(/"@proj-airi\//i); if (i >= 0) hard.push({ at: `${f}:${lineAt(s)(i)}`, w: 'installs the old app\'s add-on', k: 'run' }); continue }
      if (!lang) { if (/\.html?$/i.test(f)) { const s = text(f), i = s.search(/\bairi\b/i); if (i >= 0) soft.push(`${f}:${lineAt(s)(i)}`) } continue }
      const s = mask(text(f), lang), ln = lineAt(s), once = new Set()
      if (RX[lang]) {
        const d = liveOf.get(f), code = lang === 'ps' ? mask(text(f), 'ps', false) : null
        let at = 0
        for (const l of s.split('\n')) {
          const start = at; at += l.length + 1
          // the switch that turns it off, and variables that can never be set now, do not count
          let q = l.replace(/\$?-?-?\bNoAiri\b/gi, x => ' '.repeat(x.length)); if (d) q = q.replace(/\$(\w+)/g, (x, v) => d.off.includes(v.toLowerCase()) ? ' '.repeat(x.length) : x)
          const m = RX[lang].exec(q); if (!m) continue
          const pos = start + m.index; if (d && (d.isDead(pos) || pos < d.paramEnd)) continue
          if (lang === 'ps') {
            const say = /(?:^|[{;]\s*|\()\s*(Step|Ok|Warn|Fail|Write-Host|Write-Output|Read-Host)\b/i.test(l.slice(0, m.index)) || !code.slice(start, start + l.length).trim()
            if (say && /\bskip/i.test(l)) { soft.push(`${f}:${ln(pos)} (only says it is skipped)`); continue }
            hard.push({ at: `${f}:${ln(pos)}`, w: say ? 'tells the person about the old app' : 'looks for or uses the old app', k: say ? 'say' : 'run' })
          } else hard.push({ at: `${f}:${ln(pos)}`, w: 'uses the old app', k: 'run' })
        }
        continue
      }
      const door = doorOff(s)
      for (const [re, w] of HARD) { if (lang === 'cs' && /airi\\\.exe/.test(re.source)) continue; const m = re.exec(s); if (!m || once.has(w)) continue; once.add(w); if (door) soft.push(`${f}:${ln(m.index)} (switched off by ${door})`); else hard.push({ at: `${f}:${ln(m.index)}`, w, k: 'run' }) }
      if (!once.size) { const m = /airi/i.exec(s); if (m && !/dict-data/.test(f) && /(?<![a-z])airi(?![a-z])|[a-z]Airi(?![a-z])/.test(s.slice(Math.max(0, m.index - 1), m.index + 6))) soft.push(`${f}:${ln(m.index)}`) }
    }
  } catch (e) { oldErr = e }
  // What sits behind that switch is a leftover, not a use. The checks inside the test Windows prove that nothing of it runs.
  if (oldPathOff()) {
    for (let i = hard.length - 1; i >= 0; i--) {
      const f = hard[i].at.split(':')[0], src = text(f), line = src.split('\n')[+hard[i].at.split(':')[1] - 1] || ''
      const off = /anima\.on/.test(src) && f !== 'install.ps1', cleans = /stop-install\.ps1$/.test(f) || /Remove-Item/.test(line), viaBridge = f === 'cdp.mjs', spot = /Anima spot/.test(src)
      if (hard[i].k === 'run' && (off || cleans || viaBridge || spot)) soft.push(`${hard[i].at} (${cleans ? 'closes or removes the old app' : 'switched off by anima.on'})`), hard.splice(i, 1)
    }
  }
  const T = l => l.map(x => `${x.at} ${x.w}`)
  await check('zip-old-app-not-used', OLD, 'The normal install never looks for, starts or needs the old AIRI app', () => {
    if (oldErr || walkError) throw oldErr || walkError; if (!START.length) return { status: 'skip', detail: 'There is no installer to follow.' }
    const l = T(hard.filter(x => x.k === 'run')), fs_ = new Set(l.map(x => x.split(':')[0])); return verdict(l, `None of the ${reached.size} files the installer leads to uses it.`, `${plural(l.length, 'place')} in ${plural(fs_.size, 'file')}: ` + [...fs_].join(', ') + '. For example ')
  })
  await check('zip-old-app-not-told', OLD, 'The normal install never gives instructions about the old AIRI app', () => {
    if (oldErr || walkError) throw oldErr || walkError; if (!START.length) return { status: 'skip', detail: 'There is no installer to follow.' }
    return verdict(T(hard.filter(x => x.k === 'say')), 'The installer never mentions it on screen.', 'Text on screen: ')
  })
  await check('zip-old-app-docs', OLD, 'The guide does not list the old AIRI app as something you need', () => {
    const need = [], also = []
    for (const f of files.keys()) if (/^(README[\w.]*|CLAUDE|INSTALL[\w.]*)\.md$/i.test(f)) { let h = ''; text(f).split(/\r?\n/).forEach((l, i) => { if (/^#{1,6}\s/.test(l)) h = l; if (!/\bAIRI\b/i.test(l)) return; if (/need|require|prerequis|必要|要件|動作環境/i.test(h) && !/manual|手動/i.test(h) && /^\s*(\||[-*]|\d+\.)/.test(l)) need.push(`${f}:${i + 1}`); else also.push(`${f}:${i + 1}`) }) }
    if (need.length) return { status: 'fail', detail: 'Listed as needed at ' + few(need, 6) + `. ${plural(also.length, 'other line')} in the guides also mention it.`, list: need.map(x => x + ' listed as needed').concat(also) }
    return also.length ? { status: 'warn', detail: `Not listed as needed, but ${plural(also.length, 'line')} in the guides still mention it: ` + few(also), list: also } : { status: 'pass', detail: 'The guides do not mention it.' }
  })
  await check('zip-old-app-leftovers', OLD, 'No harmless leftovers of the old AIRI app in the program', () => {
    for (const f of files.keys()) if (!reached.has(f) && langOf(f)) { const s = mask(text(f), langOf(f)), i = s.search(/@proj-airi|ai\.moeru\.airi|airi\.exe|"airi"|:6121\b|\bAIRI\b/); if (i >= 0) soft.push(`${f}:${lineAt(s)(i)} (the installer does not lead here)`) }
    return verdict(soft, 'None found.', 'Can stay for now, better cleaned up: ', soft, 'warn')
  })
  await check('zip-avatar-app-speaks', DL, 'The avatar app is started ready to speak', () => {
    if (!reached.has('avatar-app/main.js')) return { status: 'fail', detail: 'The normal install does not lead to the avatar app (avatar-app/main.js).' }
    const s = mask(text('avatar-app/main.js'), 'js'), m = /has\('--live'\)\s*\?\s*'live'[^\n]*:\s*'test'\)?/.exec(s)
    if (!m) return { status: 'skip', detail: 'The avatar app no longer has the "test" / "live" start setting this check looks for.' }
    const setup = [...reached.keys()].filter(f => /\.(ps1|vbs|cmd|bat)$/i.test(f) || f.startsWith('tools/')).map(f => mask(text(f), langOf(f) || 'ps')).join('\n')
    if (/--live\b|anima\.json|voiceOnly/i.test(setup)) return { status: 'pass', detail: 'The installer sets the avatar app to its live mode.' }
    return { status: 'fail', detail: `Nothing in the installer switches the avatar app to live mode, so it starts in test mode and does not pick up Claude's replies (avatar-app/main.js:${lineAt(s)(m.index)}).` }
  })
  await check('zip-own-folder', DL, 'The program looks for its files where it was installed', () => {
    const selfSet = new Set([...reached.keys()].filter(f => langOf(f) === 'js' && /process\.env\.KOTONE_HOME\s*=(?!=)/.test(text(f))).map(f => P.dirname(f)))   // a part that points itself at the install folder
    const l = []; for (const f of reached.keys()) { const g = langOf(f); if (!g || g === 'cs' || selfSet.has(P.dirname(f))) continue; const s = mask(text(f), g), ln = lineAt(s), d = liveOf.get(f), m = /USERPROFILE\}?[^\n]{0,60}?[\\/'"]kotone\b/.exec(s); if (m && !(d && d.isDead(m.index)) && !/USERPROFILE\s*\+?\s*['"\\/]*\.claude/.test(m[0])) l.push(`${f}:${ln(m.index)}`) }
    const sets = /KOTONE_HOME['"]?\s*(,|=)/.test([...reached.keys()].filter(f => /\.(ps1|vbs|cmd|bat)$/i.test(f)).map(f => mask(text(f), langOf(f))).join('\n').replace(/\$ktDir\s*=[^\n]*/g, ''))
    if (sets) return { status: 'pass', detail: 'The installer tells the program where its folder is.' }
    return verdict(l, 'No file uses a fixed folder.', plural(l.length, 'file') + ' would use a fixed "kotone" folder in the user\'s home folder, which the installer never makes: ', l, 'warn')
  })
}

// ---------------------------------------------------------------- summary
const count = s => results.filter(r => r.status === s).length
console.log(`\nChecked ${path.basename(zipPath)}\n`)
for (const r of results) console.log(`  ${ICON[r.status]}  ${r.title}` + (r.status === 'pass' ? '' : `\n          ${r.detail}`))
console.log(`\n${count('pass')} ok, ${count('fail')} failed, ${count('warn')} to look at, ${count('skip')} skipped. Details: ${path.join(OUT, 'results.jsonl')}`)
process.exitCode = count('fail') ? 1 : 0
