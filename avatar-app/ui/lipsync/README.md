# Anima lip sync

Fully local lip sync for a talking avatar: no cloud, no helper app, plain ES modules that run in the
browser / Electron renderer. Output is the 15 Oculus visemes, already smoothed and coarticulated.

```js
import { createLipSync, toVRM } from './lipsync/index.js'
const ls = createLipSync({ audioContext })

// a spoken line: analyse before playback (about 3 % of the clip's length), then sample every frame
const track = await ls.analyze(audioBuffer, text)        // text may be null: goes by ear alone
const best = await ls.analyze(audioBuffer, text, { phones })   // the voice's own phone times: [[ipa, t0, t1], ...] in seconds
const w = track.sample(seconds)                          // { sil, PP, FF, TH, DD, kk, CH, SS, nn, RR, aa, E, I, O, U }, sums to 1
track.duration

// streamed audio with no buffer to analyse first
const live = ls.live(analyserNode); live.sample()        // call once per animation frame

// muted line: mouth the words for a given time, no audio
const mime = ls.fromText(text, seconds); mime.sample(t)
```

Extras beyond that contract (all optional): `track.sample(t, out)` reuses an object; `track.mode`
(`phones` | `text` | `audio` | `silent` | `mime`), `track.confidence`, `track.segments`; `live.latency` (seconds
the live result trails the analyser input, 0.0325) and `live.close()`; `toVRM(weights)` folds the 15
visemes into VRM's five mouth presets `{ aa, ih, ou, ee, oh }`.

## How it works

1. **Text → phones** (`g2p.js`): numbers, times, money, abbreviations are spelled out; words are looked
   up in a compact CMUdict (`dict-data.js`), inflected forms are derived, unknown words go through
   letter-to-sound rules. Every dictionary variant of a word is kept.
2. **Audio → phone posteriors** (`dsp.js`, `model.js`): 16 kHz log-mel frames every 10 ms, minus the clip's own
   mean spectrum (so gain, microphone and much of the voice drop out), into a small MLP trained for this project
   (37 phone units) on Kokoro and Piper voices with heavy augmentation. Any voice can be plugged in: Kokoro scores
   86 % of frames right with text, other neural TTS voices 71-75 %, recorded human speech 74 % (62 % without text).
3. **Forced alignment** (`align.js`): Viterbi search places the phone sequence on the audio. The graph
   holds all pronunciation variants, optional pauses between words, skippable units and confusable
   alternatives (cot/caught, reduced vowels, flapped t), so the audio settles what the text cannot.
   If the text clearly is not what is spoken, the result falls back to free decoding by ear.
4. **Phones → mouth** (`track.js`): Cohen-Massaro style dominance blending. p/b/m always shut the lips
   completely (fast edges, minimum hold), tongue-only consonants borrow the neighbouring vowel's lip
   shape (more for rounded vowels, i.e. anticipatory rounding), vowel opening follows loudness.

### With the voice's own phone times (mode `phones`)

Kokoro knows which sound it makes when, so steps 1-3 are skipped: no dictionary, no acoustic model, about 0.5 ms of work
per second of audio instead of 27.

- `unitsFromTokens` (phones.js) turns the tokens into units. Token times trail the sound by a constant 54 ms, which is
  removed (`TOKEN_LAG`; pass the times as the model gives them, uncorrected). The time of a stress mark belongs to the vowel after it, of a length mark or an unknown
  sign to the phone before, of a space to the phone after it (the lips already close there for the next word).
- `snapToSound` (align.js, tunables in `SNAP`) moves the closing and opening of p b m f v next to vowels onto the nearest
  step in the 600-3500 Hz energy (at most 35 ms away, 60 for f and v), and turns quiet stretches between words into `sil`: 60 ms at
  punctuation, 120 ms elsewhere, not counting the closure right before a stop. The last phone ends where the voice does.
- Tokens that are empty, out of order, or do not fit the length of the sound are ignored and the text is aligned instead.
- `confidence` is on the aligner's scale (0 best, -0.45 worst): the share of expected lip edges that were not heard.

The lip snap also runs on the aligner's result when there are no phone times.
Tests: `node --test tests/engine/engine.test.mjs`; error table: `node tests/engine/table.mjs [fixture dir] [--worst]`.

`live.js` runs a low-look-ahead version of the same acoustic model on the newest samples of an
AnalyserNode (it adds its own tap with a long enough window).

## Wiring notes

- Sample with the time the listener *hears*: `track.sample(ac.currentTime - startTime - (ac.outputLatency || 0))`.
- `analyze()` runs in a module worker (`worker.js`, started by `createLipSync`, which also unpacks the dictionary and
  weights there right away so the first line has no cold start). The page only makes one mono copy of the samples
  (about 15 ms of main-thread time for a 30 s, 48 kHz stereo line). Where no worker can be made, or it fails to load
  (a CSP without `worker-src 'self'`, a missing file), the same code (`analysis.js`) runs on the page and yields to
  the event loop every 8 ms of work (`createLipSync({ yieldEvery })`, 0 = never; `{ worker: false }` forces this).
- Long lines (over 30 s) are aligned in overlapping 25 s windows (`alignLong` in align.js), so memory stays flat:
  all 36 dev lines back to back as one 140 s clip score 85.6 % frame accuracy windowed and 85.6 % in one pass; the
  same five times over (698 s) still 85.6 %, peak RSS 358 MB in Node. If alignment throws, analysis falls back to
  the audio-only decoding.
- For exact sync in live mode, delay the audible path by about `live.latency + 0.02` s (a DelayNode after the analyser); the benchmark's "live, delayed" row uses exactly that.
- Tunables are exported objects (`ALIGN` in align.js, `SHAPE` in track.js, `LIVE` in live.js).

Benchmark, method and limits: `test/lipsync/REPORT.md`. Licenses: `LICENSES.md`.
`package.json` here only tells Node these files are ES modules (for the tests); browsers ignore it.
