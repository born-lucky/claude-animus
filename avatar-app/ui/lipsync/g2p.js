// English text -> phone units, fully local: text normalisation, a compact CMUdict lookup with
// morphological derivation, and a letter-to-sound fallback for words nobody listed.
import { ARPA_UNITS } from './phones.js'
import { DICT } from './dict-data.js'

// ---------- dictionary ----------
// One char per ARPAbet phone ("x" is unstressed AH, schwa). "'" marks the primary-stress vowel.
export const CODE = {
  AA: 'a', AE: '@', AH: 'A', AH0: 'x', AO: 'c', AW: 'W', AY: 'Y', EH: 'E', ER: 'R', EY: 'e', IH: 'I', IY: 'i', OW: 'o', OY: 'O', UH: 'U', UW: 'u',
  B: 'b', CH: 'C', D: 'd', DH: 'D', F: 'f', G: 'g', HH: 'h', JH: 'J', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'G', P: 'p', R: 'r', S: 's', SH: 'S',
  T: 't', TH: 'T', V: 'v', W: 'w', Y: 'y', Z: 'z', ZH: 'Z'
}
const DECODE = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]))
const VOWELS = 'a@AxcWYEReIioOUu'
const isV = c => VOWELS.includes(c)

let map = null
function dict() {
  if (map) return map
  map = new Map()
  let prev = ''
  for (const line of DICT.split('\n')) {
    if (!line) continue
    const keep = parseInt(line[0], 36), tab = line.indexOf(' ')
    const word = prev.slice(0, keep) + line.slice(1, tab)
    map.set(word, line.slice(tab + 1))
    prev = word
  }
  return map
}
// Names and words the dictionary lacks or has only in another reading, the way the voice says them (tried before the dictionary).
const EXTRA = {
  kotone: "k'aton/kot'oni", anima: "'@nImx", animus: "'@nImxs", vroid: "vir'Od", mordhau: "m'crdhW", json: "J'esan", async: "xs'IGk/'esIGk",
  emoji: "Im'oJi", bruh: "br'A", hmm: "hxm/hm", unreal: "Anr'ixl", md: "Emd'i", pixelated: "p'IksIletxd"
}
const look = w => { const v = Object.hasOwn(EXTRA, w) ? EXTRA[w] : dict().get(w); return v ? v.split('/') : null }

// ---------- morphology: derive inflected forms from a listed base ----------
const last = p => p[p.length - 1]
function plural(p) { const l = last(p); return 'szSZCJ'.includes(l) ? p + 'xz' : 'ptkfT'.includes(l) ? p + 's' : p + 'z' }
function past(p) { const l = last(p); return 'td'.includes(l) ? p + 'xd' : 'pkfTsSC'.includes(l) ? p + 't' : p + 'd' }
const SUFFIXES = [
  ["'s", plural], ["s'", plural], ["'", p => p], ["'ll", p => p + 'xl'], ["'d", p => p + 'd'], ["'ve", p => p + 'v'], ["'re", p => p + 'r'], ["n't", p => p + 'xnt'],
  ['s', plural], ['es', plural], ['ed', past], ['d', past], ['ing', p => p + 'IG'], ['ly', p => p + 'li'], ['er', p => p + 'R'], ['ers', p => p + 'Rz'],
  ['est', p => p + 'xst'], ['ness', p => p + 'nxs'], ['less', p => p + 'lxs'], ['ful', p => p + 'fxl'], ['ment', p => p + 'mxnt'], ['able', p => p + 'xbxl'],
  ['ish', p => p + 'IS'], ['y', p => p + 'i'], ['ings', p => p + 'IGz'], ['like', p => p + 'lYk'], ['ism', p => p + 'Izxm'], ['ist', p => p + 'xst']
]
function derive(w) {
  for (const [suf, fn] of SUFFIXES) {
    if (w.length <= suf.length + 1 || !w.endsWith(suf)) continue
    const stem = w.slice(0, -suf.length)
    const stems = [stem]
    if (suf[0] !== "'") {
      stems.push(stem + 'e')                                                      // bake+d, mak(e)+ing
      if (stem.length > 2 && stem.at(-1) === stem.at(-2)) stems.push(stem.slice(0, -1))   // stopp+ed
      if (stem.endsWith('i')) stems.push(stem.slice(0, -1) + 'y')                 // tri+es, happi+ly
    }
    for (const s of stems) { const b = look(s); if (b) return b.map(fn) }
  }
  return null
}
function compound(w) {
  for (let i = w.length - 3; i >= 3; i--) {
    const a = look(w.slice(0, i)); if (!a) continue
    const b = look(w.slice(i)) || derive(w.slice(i)); if (b) return [a[0] + b[0].replace("'", '')]
  }
  return null
}

// ---------- letter to sound (fallback) ----------
// [pattern, phones]: first match at the current position wins. Patterns are sticky regexes; a
// lookbehind/lookahead gives context. Compact on purpose: the dictionary covers real words.
const R = (re, ph) => [new RegExp(re, 'y'), ph]
const C = '[bcdfghjklmnpqrstvwxz]'
const LTS = [
  R('tion', 'Sxn'), R('sion', 'Zxn'), R('cious|tious', 'Sxs'), R('ture', 'CR'), R('sure', 'ZR'), R('ough', 'o'), R('augh', 'c'), R('eigh', 'e'), R('igh', 'Y'),
  R('tch', 'C'), R('dge', 'J'), R('sch', 'sk'), R('ch', 'C'), R('sh', 'S'), R('ph', 'f'), R('th', 'T'), R('wh', 'w'), R('ck', 'k'), R('(?<=^)kn', 'n'), R('(?<=^)wr', 'r'),
  R('(?<=^)ps', 's'), R('ng(?=$|' + C + ')', 'G'), R('ng', 'Gg'), R('nk', 'Gk'), R('qu', 'kw'), R('q', 'k'), R('x', 'ks'), R('gh(?=t)', ''), R('gh', 'g'),
  R('c(?=[eiy])', 's'), R('c', 'k'), R('g(?=[eiy])', 'J'), R('g', 'g'), R('j', 'J'), R('s(?=m$)', 'z'), R('(?<=[aeiou])s(?=[aeiou])', 'z'), R('ss', 's'), R('s', 's'),
  R('(?<=.)y(?=$)', 'i'), R('(?<=^)y', 'y'), R('y', 'I'), R('le(?=$)', 'xl'), R('(?<=.' + C + ')e(?=$)', ''), R('(?<=.)es(?=$)', 'z'), R('(?<=.)ed(?=$)', 'd'),
  R('ee|ea', 'i'), R('oo(?=k)', 'U'), R('oo', 'u'), R('ou(?=s$)', 'x'), R('ou|ow(?=n|l|$)', 'W'), R('ow', 'o'), R('oi|oy', 'O'), R('ai|ay', 'e'), R('au|aw', 'c'), R('oa', 'o'),
  R('ie(?=$)', 'i'), R('ie', 'i'), R('ei', 'e'), R('eu|ew', 'yu'), R('ue', 'u'), R('ar', 'ar'), R('er|ir|ur', 'R'), R('or', 'cr'),
  R('a(?=' + C + 'e$)', 'e'), R('i(?=' + C + 'e$)', 'Y'), R('o(?=' + C + 'e$)', 'o'), R('u(?=' + C + 'e$)', 'u'), R('e(?=' + C + 'e$)', 'i'),
  R('a(?=' + C + '[aeiouy])', 'e'), R('i(?=' + C + '[aeiouy])', 'Y'), R('o(?=' + C + '[aeiouy])', 'o'), R('u(?=' + C + '[aeiouy])', 'yu'),
  R('a(?=$)', 'x'), R('a', '@'), R('e(?=$)', 'i'), R('e', 'E'), R('i', 'I'), R('o(?=$)', 'o'), R('o', 'a'), R('u', 'A'),
  R('bb', 'b'), R('dd', 'd'), R('ff', 'f'), R('ll', 'l'), R('mm', 'm'), R('nn', 'n'), R('pp', 'p'), R('rr', 'r'), R('tt', 't'), R('zz', 'z'),
  R('b', 'b'), R('d', 'd'), R('f', 'f'), R('h', 'h'), R('k', 'k'), R('l', 'l'), R('m', 'm'), R('n', 'n'), R('p', 'p'), R('r', 'r'), R('t', 't'), R('v', 'v'), R('w', 'w'), R('z', 'z')
]
export function lettersToSound(w) {
  let out = '', i = 0
  w = w.replace(/[^a-z]/g, '')
  outer: while (i < w.length) {
    for (const [re, ph] of LTS) { re.lastIndex = i; const m = re.exec(w); if (m && m[0].length) { out += ph; i += m[0].length; continue outer } }
    i++
  }
  const v = [...out].findIndex(isV)                    // stress the first vowel
  return v < 0 ? out : out.slice(0, v) + "'" + out.slice(v)
}
const LETTER = { a: "'e", b: "b'i", c: "s'i", d: "d'i", e: "'i", f: "'Ef", g: "J'i", h: "'eC", i: "'Y", j: "J'e", k: "k'e", l: "'El", m: "'Em", n: "'En", o: "'o", p: "p'i", q: "ky'u", r: "'ar", s: "'Es", t: "t'i", u: "y'u", v: "v'i", w: "d'Abxlyu", x: "'Eks", y: "w'Y", z: "z'i" }
const spell = w => [...w].map(c => LETTER[c] || '').join('')

/** Pronunciation variants (coded strings) of one lowercase word. Always returns at least one. */
export function wordProns(w) {
  w = w.replace(/^'+/, '')
  if (!look(w)) w = w.replace(/'+$/, m => (w.endsWith("s'") ? "'" : ''))
  if (!w) return ['']
  const hit = look(w) || derive(w) || (w.includes('-') ? null : compound(w))
  if (hit) return hit
  if (w.includes('-')) return [w.split('-').filter(Boolean).map(p => wordProns(p)[0]).join('')]
  if (w.length <= 4 && !/[aeiouy]/.test(w)) return [spell(w)]
  return [lettersToSound(w)]
}

// ---------- text normalisation ----------
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
function int(n) {
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '')
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + int(n % 100) : '')
  for (const [v, name] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']])
    if (n >= v) return int(Math.floor(n / v)) + ' ' + name + (n % v ? ' ' + int(n % v) : '')
  return ''
}
function number(s) {
  s = s.replace(/,/g, '')
  const [a, b] = s.split('.')
  if (a.length > 15) return [...a].map(d => ONES[+d]).join(' ')
  let out = /^0\d/.test(a) ? [...a].map(d => ONES[+d]).join(' ') : int(parseInt(a, 10))
  if (b) out += ' point ' + [...b].map(d => ONES[+d]).join(' ')
  return out
}
function ordinal(s) {
  const w = number(s).split(' '), l = w.pop()
  w.push(ORD[l] || (l.endsWith('y') ? l.slice(0, -1) + 'ieth' : l + 'th'))
  return w.join(' ')
}
// Years and clock times as espeak (the voice's phonemizer) reads them: "nineteen hundred ninety nine", "two thousand twenty six", "eight zero five".
const year = y => y >= 2000 ? int(y) : int(Math.floor(y / 100)) + ' hundred' + (y % 100 ? ' ' + int(y % 100) : '')
const ABBR = { mr: 'mister', mrs: 'missis', ms: 'miz', dr: 'doctor', st: 'saint', vs: 'versus', etc: 'et cetera', jr: 'junior', sr: 'senior', prof: 'professor', approx: 'approximately' }
const SYMBOL = { '&': ' and ', '+': ' plus ', '=': ' equals ', '@': ' at ', '%': ' percent ', '#': ' number ', '°': ' degrees ', '/': ' slash ', '~': ' about ', '<': ' less than ', '>': ' greater than ', '×': ' times ' }

/** Text -> flat list of tokens: { word } or { pause } (pause strength 1 comma … 3 sentence end). */
export function normalize(text) {
  let s = ' ' + String(text || '').normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"') + ' '
  s = s.replace(/https?:\/\/\S+/g, ' link ')
  s = s.replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h, m) => `${number(h)} ${m === '00' ? 'zero zero' : (m[0] === '0' ? 'zero ' : '') + number(String(+m))}`)
  s = s.replace(/([$£€])\s?(\d[\d,]*)(?:\.(\d{2}))?/g, (_, c, a, b) => `${number(a)} ${{ $: 'dollars', '£': 'pounds', '€': 'euros' }[c]}${b ? ' and ' + number(b) + ' cents' : ''}`)
  s = s.replace(/(^|\s)[-\u2212](?=\d)/g, '$1minus ')
  s = s.replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, n) => ordinal(n))
  s = s.replace(/\b(1[5-9]\d\d|20\d\d)\b(?![.,]\d)/g, (_, y) => year(+y))
  s = s.replace(/\d[\d,]*(\.\d+)?/g, m => ' ' + number(m.replace(/,$/, '')) + (m.endsWith(',') ? ', ' : ' '))
  s = s.replace(/[&+=@%#°/~<>×]/g, m => SYMBOL[m])
  const out = []
  const re = /([A-Za-z][A-Za-z'\-]*)(\.)?|([,;:\u2014\u2013()"]+|\s-+\s)|([.!?\u2026]+)|(\n+)/g
  let m
  while ((m = re.exec(s))) {
    if (m[1]) {
      let w = m[1].replace(/-+$/, '')
      const lower = w.toLowerCase().replace(/^'+/, '')
      if (m[2] && ABBR[lower]) { for (const x of ABBR[lower].split(' ')) out.push({ word: x }); continue }
      if (/^[A-Z]{2,5}s$/.test(w) && !look(lower)) { out.push({ word: lower, spell: 'plural' }); if (m[2]) out.push({ pause: 3 }); continue }   // GPUs
      if (w.length > 1 && w.length <= 5 && w === w.toUpperCase() && !look(lower)) { out.push({ word: lower, spell: true }); if (m[2]) out.push({ pause: 3 }); continue }
      out.push({ word: lower })
      if (m[2]) out.push({ pause: 3 })
    } else if (m[3]) out.push({ pause: 1 })
    else if (m[4] || m[5]) out.push({ pause: 3 })
  }
  while (out.length && out[0].pause) out.shift()
  return out.filter((t, i) => !(t.pause && out[i - 1] && out[i - 1].pause))
}

const decode = code => {
  const units = []
  let stress = -1
  for (const c of code) {
    if (c === "'") { stress = units.length; continue }
    const arpa = DECODE[c]; if (!arpa) continue
    for (const u of ARPA_UNITS[arpa]) units.push(u)
  }
  return { units, stress }
}

/**
 * Text -> [{ word, prons: [{ units: [...], stress }] } | { pause }]
 * prons lists every dictionary variant; the aligner picks by ear, fromText takes the first.
 */
export function g2p(text) {
  return normalize(text).map(t => {
    if (t.pause) return t
    const codes = t.spell === 'plural' ? [spell(t.word.slice(0, -1)) + 'z'] : t.spell ? [spell(t.word)] : wordProns(t.word)
    const prons = codes.map(decode).filter(p => p.units.length)
    return prons.length ? { word: t.word, prons } : null
  }).filter(Boolean)
}

/** Build-time hook (dictionary pruning): swap the lookup table. */
export function __setDict(m) { map = m }
export const derivable = w => derive(w)
