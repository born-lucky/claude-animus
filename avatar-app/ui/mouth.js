// LIPS-1: Anima's mouth from the local lip sync engine (./lipsync, unchanged copy): spoken lines are aligned to their
// audio in a worker (analyze), muted lines are mouthed from their text over the seconds the stage shows them (fromText).
// The engine gives 15 Oculus visemes per frame; this folds them into the face she has:
//   - every VRM: the five vowels (aa ih ou ee oh), with consonants shaped instead of all reading as 'aa';
//   - VRoid faces (Fcl_MTH_* morphs) get their own recipe per viseme (FACE), tuned on her real face at her real size,
//     where the mouth is about 10 px wide: p/b/m a short dark line without the resting smile's gap, f/v a thin strip of
//     teeth, s/ee wide teeth, sh/ch small lips with teeth, oo a small round hole, oh a tall round one, ah wide open.
// Visemes are mixed as an average, never a sum, so two open sounds cannot add up to a mouth larger than either. The
// closed ones (p/b/m, then f/v) win over whatever is around them.
//   const m = createMouth({ audioContext }); m.bind(vrm)
//   const track = await m.analyze(audioBuffer, text)    // or m.fromText(text, secs)
//   const track = await m.analyzeVoice(pcmFloat32, rate, text, phones)   // a piece of the voice feed; phones may be null
//   m.start(track, () => secondsHeard); ... m.stop()
//   m.frame(em, dt, vis) -> true while it owns the mouth (writes the expression values, mirrors the vowels into vis)
import { createLipSync, VISEMES } from './lipsync/index.js'

// viseme -> weights of the five VRM vowels (generic VRM faces)
export const VOWELS = {
  sil: {},
  PP: {},                                             // lips shut: nothing open
  FF: { ih: 0.45 },                                   // upper teeth on the lower lip
  TH: { ih: 0.35, aa: 0.1 },
  DD: { aa: 0.25, ih: 0.3 },
  kk: { aa: 0.35, ih: 0.2 },
  CH: { ou: 0.45, ee: 0.3 },                          // sh / ch / j: lips forward, teeth showing
  SS: { ee: 0.5, ih: 0.35 },                          // s / z: spread, teeth together
  nn: { aa: 0.2, ih: 0.3 },
  RR: { ou: 0.4, oh: 0.2 },
  aa: { aa: 1 },
  E: { ee: 0.6, aa: 0.15 },
  I: { ih: 0.7, ee: 0.25 },                           // ee: spread
  O: { oh: 0.85, ou: 0.1 },
  U: { ou: 1 },                                       // oo / w: rounded, small
}
// viseme -> weights on a VRoid face (used when it has every raw morph named here): the vowel presets are its Fcl_MTH_A I U E O
export const FACE = {
  sil: {},
  PP: { Fcl_MTH_Close: 1, Fcl_MTH_Small: 0.2, Fcl_MTH_Angry: 0.2 },   // pressed: shorter than the resting mouth, no gap
  FF: { ih: 0.6, Fcl_MTH_Neutral: 0.35, Fcl_MTH_Small: 0.2 },         // the edge of the teeth on the lower lip
  TH: { ee: 0.3, aa: 0.15, Fcl_MTH_Small: 0.1 },                      // the tongue between the teeth
  DD: { aa: 0.25, ih: 0.3 },
  kk: { aa: 0.4, ee: 0.15 },
  CH: { ee: 0.75, Fcl_MTH_Small: 0.85 },                              // lips forward, teeth showing
  SS: { ih: 0.9, ee: 0.15, Fcl_MTH_Small: 0.2 },                      // teeth together
  nn: { aa: 0.2, ih: 0.2 },
  RR: { oh: 0.25, ou: 0.35 },
  aa: { aa: 1 },
  E: { ee: 0.6, aa: 0.35 },
  I: { ih: 0.8, ee: 0.3 },                                            // widest, teeth
  O: { oh: 0.7, ou: 0.4 },
  U: { ou: 0.65, oh: 0.35 },                                          // ou alone (or with Small) shrinks to an unseen slit
}
const SHUT_AT = { PP: 1, FF: 0.93 }     // viseme weight at which the closed shape has the mouth to itself: the peaks of the track, so the lips meet and part with the sound and not 30 ms around it
const REST_S = 0.08                       // seconds from the end of a line to the resting mouth
const OPEN = { aa: 1, oh: 0.8, ou: 0.45, ee: 0.5, ih: 0.3 }   // how open each vowel shape is (talkNod, tests)

export function createMouth({ audioContext = null } = {}) {
  const ls = createLipSync({ audioContext })
  let em = null, rawOk = new Set(), talk = null, ease = 0, map = VOWELS
  const w = {}, cur = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }, raw = {}, from = {}
  const st = { open: 0, closure: 0, mode: '', t: 0 }
  const written = new Set()   // raw keys written this frame (the expression engine adds on top of them)
  function bind(vrm) {
    em = vrm && vrm.expressionManager
    const keys = new Set(Object.values(FACE).flatMap(o => Object.keys(o)).filter(k => !(k in cur)))
    const all = !!em && [...keys].every(k => em.getExpression(k))
    map = all ? FACE : VOWELS; rawOk = all ? keys : new Set()
    for (const k in raw) delete raw[k]
  }
  async function analyze(audio, text) {
    try { return await ls.analyze(audio, text) } catch { return ls.fromText(text, audio.duration) }
  }
  const fromText = (text, secs) => ls.fromText(text, secs)
  async function analyzeVoice(pcm, rate, text, phones = null) {
    const duration = pcm.length / rate
    try { return await ls.analyze({ length: pcm.length, numberOfChannels: 1, sampleRate: rate, duration, getChannelData: () => pcm }, text, { phones }) }
    catch { return ls.fromText(text, Math.max(duration, 0.001)) }
  }
  // the share of each viseme in the shape: closures first, the others share what is left in proportion to their weights
  const share = {}
  function shares() {
    const soft = x => { const k = Math.min(1, x); return k * k * (3 - 2 * k) }
    const pp = soft((w.PP || 0) / SHUT_AT.PP), ff = soft((w.FF || 0) / SHUT_AT.FF) * (1 - pp)
    let rest = 0; for (const v of VISEMES) if (v !== 'PP' && v !== 'FF') rest += w[v] || 0
    const k = rest > 0 ? (1 - pp - ff) / Math.max(rest, 1 - (w.PP || 0) - (w.FF || 0)) : 0
    for (const v of VISEMES) share[v] = (w[v] || 0) * k
    share.PP = pp; share.FF = ff
  }
  function start(track, now) { talk = { track, now }; ease = 1; st.mode = track.mode || '' }
  function stop() {
    if (talk) { Object.assign(from, cur, raw, { closure: st.closure }); ease = 1 }
    talk = null
  }
  function frame(emNow, dt, vis) {
    written.clear()
    if (!em) return false
    const tgt = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }, rt = {}
    for (const k of rawOk) rt[k] = 0
    if (talk) {
      const t = Math.max(0, talk.now()); st.t = t
      talk.track.sample(t, w); shares()
      for (const v of VISEMES) {
        const x = share[v]; if (x < 1e-4) continue
        const m = map[v]; for (const k in m) { if (k in tgt) tgt[k] += m[k] * x; else rt[k] += m[k] * x }
      }
      for (const k in tgt) cur[k] = Math.min(1, tgt[k])   // the track is already smoothed and coarticulated: show it as is
      for (const k in rt) raw[k] = Math.min(1, rt[k])
      st.closure = share.PP + share.FF * 0.5
    } else {   // after the line: ease back to the resting mouth in REST_S, then hand the mouth back to the page
      if (!ease) { st.open = 0; return false }
      ease = Math.max(0, ease - dt / REST_S)
      const e = ease * ease * (3 - 2 * ease)
      for (const k in cur) cur[k] = (from[k] || 0) * e
      for (const k in raw) raw[k] = (from[k] || 0) * e
      st.closure = (from.closure || 0) * e
    }
    for (const k in cur) { emNow.setValue(k, cur[k]); if (vis) vis[k] = cur[k] }
    for (const k in raw) { emNow.setValue(k, raw[k]); written.add(k) }
    let o = 0; for (const k in cur) o += OPEN[k] * cur[k]
    st.open = Math.min(1, o)
    return true
  }
  return {
    bind, analyze, analyzeVoice, fromText, start, stop, frame,
    ready: () => !!em,
    get open() { return st.open }, get closure() { return st.closure }, get talking() { return !!talk }, written,
    state: () => ({ talking: !!talk, ...st, cur: { ...cur }, raw: { ...raw }, visemes: talk ? { ...w } : null })
  }
}
