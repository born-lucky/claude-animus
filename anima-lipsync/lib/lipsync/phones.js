// Phone inventory shared by the acoustic model, the aligner, the G2P and the viseme mapper.
//
// A "unit" is one acoustic class. Diphthongs and affricates are two units in a row (eɪ = e + ɪ,
// tʃ = t + ʃ), which lets the aligner place the glide inside a diphthong by ear.

export const VISEMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U']

// unit name -> [viseme, kind]   kind: s silence, c consonant, v vowel, g glide/liquid
const U = {
  sil: ['sil', 's'],
  p: ['PP', 'c'], b: ['PP', 'c'], m: ['PP', 'c'],
  f: ['FF', 'c'], v: ['FF', 'c'],
  th: ['TH', 'c'], dh: ['TH', 'c'],
  t: ['DD', 'c'], d: ['DD', 'c'],
  n: ['nn', 'c'], l: ['nn', 'g'],
  s: ['SS', 'c'], z: ['SS', 'c'],
  sh: ['CH', 'c'], zh: ['CH', 'c'],
  k: ['kk', 'c'], g: ['kk', 'c'], ng: ['kk', 'c'],
  r: ['RR', 'g'], er: ['RR', 'v'],
  h: ['sil', 'c'],            // no shape of its own: takes the next vowel's (see visemeOf)
  y: ['I', 'g'], w: ['U', 'g'],
  ax: ['aa', 'v'], ah: ['aa', 'v'], ae: ['aa', 'v'], aa: ['aa', 'v'], a: ['aa', 'v'],
  eh: ['E', 'v'], e: ['E', 'v'],
  ih: ['I', 'v'], iy: ['I', 'v'],
  ao: ['O', 'v'], o: ['O', 'v'],
  uh: ['U', 'v'], uw: ['U', 'v']
}
export const UNITS = Object.keys(U)
export const UNIT_INDEX = Object.fromEntries(UNITS.map((u, i) => [u, i]))
export const UNIT_VISEME = UNITS.map(u => VISEMES.indexOf(U[u][0]))
export const UNIT_KIND = UNITS.map(u => U[u][1])
export const isVowel = u => U[u][1] === 'v'

// IPA characters as espeak / Kokoro write them -> unit. Stress and length marks carry no unit.
export const IPA_UNIT = {
  p: 'p', b: 'b', m: 'm', f: 'f', v: 'v', 'θ': 'th', 'ð': 'dh', t: 't', d: 'd', 'ɾ': 'd', 'ʔ': 't', n: 'n', l: 'l',
  s: 's', z: 'z', 'ʃ': 'sh', 'ʒ': 'zh', k: 'k', 'ɡ': 'g', g: 'g', 'ŋ': 'ng', 'ɹ': 'r', r: 'r', h: 'h', j: 'y', w: 'w',
  'ə': 'ax', 'ɐ': 'ax', 'ᵊ': 'ax', 'ʌ': 'ah', 'æ': 'ae', 'ɑ': 'aa', 'ɒ': 'aa', a: 'a', 'ɛ': 'eh', e: 'e', 'ɪ': 'ih', 'ᵻ': 'ih', i: 'iy',
  'ɔ': 'ao', o: 'o', 'ʊ': 'uh', u: 'uw', 'ɜ': 'er', 'ɚ': 'er', 'x': 'k', 'ç': 'h', 'ɬ': 'l',
  'ʧ': 't+sh', 'ʤ': 'd+zh', A: 'e+ih', I: 'a+ih', O: 'o+uh', W: 'a+uh', Y: 'ao+ih', 'ɲ': 'n', 'ɫ': 'l'
}

// CMUdict ARPAbet -> units (stress digit decides AH: schwa when unstressed)
export const ARPA_UNITS = {
  AA: ['aa'], AE: ['ae'], AH: ['ah'], AH0: ['ax'], AO: ['ao'], AW: ['a', 'uh'], AY: ['a', 'ih'], EH: ['eh'], ER: ['er'], EY: ['e', 'ih'],
  IH: ['ih'], IY: ['iy'], OW: ['o', 'uh'], OY: ['ao', 'ih'], UH: ['uh'], UW: ['uw'],
  B: ['b'], CH: ['t', 'sh'], D: ['d'], DH: ['dh'], F: ['f'], G: ['g'], HH: ['h'], JH: ['d', 'zh'], K: ['k'], L: ['l'], M: ['m'], N: ['n'],
  NG: ['ng'], P: ['p'], R: ['r'], S: ['s'], SH: ['sh'], T: ['t'], TH: ['th'], V: ['v'], W: ['w'], Y: ['y'], Z: ['z'], ZH: ['zh']
}

/**
 * Viseme index for each unit of a sequence, with the two context rules:
 *  - t before sh and d before zh are one affricate: the whole thing is CH
 *  - h has no lip shape: it borrows the next unit's viseme (the mouth is already there)
 */
export function visemesOf(units) {
  const out = new Array(units.length)
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i], nx = units[i + 1]
    if ((u === 't' && nx === 'sh') || (u === 'd' && nx === 'zh')) out[i] = VISEMES.indexOf('CH')
    else if (u === 'h') out[i] = i + 1 < units.length && units[i + 1] !== 'sil' ? out[i + 1] : VISEMES.indexOf('aa')
    else out[i] = UNIT_VISEME[UNIT_INDEX[u]]
  }
  return out
}

// Kokoro's token times against the sound. A token's boundaries trail what is heard by a constant 54 ms (sibilant, lip
// closure and lip release edges agree, sd about 10 ms): its durations come from an attention aligner.
export const TOKEN_LAG = 0.054
const STRESS = new Set(['ˈ', 'ˌ', "'"]), PAUSE_MARK = /[,.;:!?\u2026\u2014\u2013()"\u201c\u201d]/
const ATTACHED = /[\u02d0\u02d1\u02b0\u02b2\u02b7\u0300-\u036f]/          // length marks, aspiration, combining signs: part of the phone before

/**
 * Kokoro tokens [[ipa, t0, t1], ...] -> { units: [{ unit, t0, t1, stress, word }], breaks: [i, ...] }, times in the sound's
 * clock, no gaps between units. breaks: units that follow punctuation. null when the tokens cannot be right.
 *  - a stress mark's time belongs to the phone after it, a length mark's (or an unknown sign's) to the phone before;
 *  - a space belongs to the phone after it: that is where the lips already close for the next word;
 *  - the stress itself goes to the next vowel.
 */
export function unitsFromTokens(tokens, duration, lag = TOKEN_LAG) {
  if (!Array.isArray(tokens) || !tokens.length || !(duration > 0)) return null
  const units = [], breaks = new Set()
  let from = null, stress = false, word = 0, prev = -Infinity, newWord = false, newBreak = false
  for (const tk of tokens) {
    if (!Array.isArray(tk) || typeof tk[0] !== 'string') return null
    let t0 = +tk[1], t1 = +tk[2]
    if (!Number.isFinite(t0) || !Number.isFinite(t1) || t0 < prev - 0.002) return null
    if (t0 > duration + 0.5 && t0 - prev > 0.5) return null
    prev = t0
    t0 = Math.min(t0, duration + lag); t1 = Math.max(t0, Math.min(t1, duration + lag))
    const chars = [...tk[0]], n = chars.length
    for (let i = 0; i < n; i++) {
      const c = chars[i], a = t0 + (t1 - t0) * i / n, b = t0 + (t1 - t0) * (i + 1) / n
      if (STRESS.has(c)) { stress = true; if (from == null) from = a; continue }
      const mark = PAUSE_MARK.test(c)
      if (mark || /\s/.test(c)) { newWord = true; if (mark) newBreak = true; if (from == null) from = a; continue }
      const u = ATTACHED.test(c) ? null : IPA_UNIT[c]
      if (!u) { if (units.length && from == null) units[units.length - 1].t1 = b; continue }
      if (newWord && units.length) word++
      if (newBreak && units.length) breaks.add(units.length)
      const parts = u.split('+'), s = from ?? a
      parts.forEach((unit, k) => {
        const v = isVowel(unit)
        units.push({ unit, t0: s + (b - s) * k / parts.length, t1: s + (b - s) * (k + 1) / parts.length, stress: v && stress, word })
        if (v) stress = false
      })
      from = null; newWord = newBreak = false
    }
  }
  if (!units.length) return null
  for (const u of units) { u.t0 = Math.max(0, u.t0 - lag); u.t1 = Math.max(u.t0, u.t1 - lag) }
  return { units, breaks }
}
