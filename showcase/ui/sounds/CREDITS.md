# Animus sounds

All `fx-*.wav` files here are original. They were synthesized from scratch for Animus by
`src/make_family.py` (numpy/scipy: sine partials of a struck glass, water-drop pitch glides, band-passed
noise for air, and a generated stereo room tail). No samples, recordings or third-party sounds were used,
and they are not copies of any operating system, console or game sound.
`arrive.wav`, `open.wav`, `tap.wav`, `close.wav` are the earlier originals; they are kept and still load as the
main script's fallback when `parts/sound.js` is not present.

License: CC0 1.0 (public domain dedication). Use them anywhere, no credit needed.
https://creativecommons.org/publicdomain/zero/1.0/

## The family

One key: D major (Dmaj9 colours: D E F# A B C#). One timbre: soft glass bells and crystal taps, water drops,
airy whooshes, short shimmer tails in a small bright room. No beeps, no square or saw waves.
Every voice starts and ends on a raised-cosine fade (no clicks). 44.1 kHz, 16-bit, stereo (mono-safe).

Loudness tiers (short-term 50 ms RMS, before the player's master gain of 0.62):
whisper -36/-32 dB, small -22 dB, medium -19 dB, big -16/-17 dB. Peaks are always under -6 dBFS.

Measured by `src/make_family.py` (5 ms RMS envelope): peak = loudest point, under 10 % = first time the envelope
drops below 10 % of that peak after it (the motion's T table in index.html uses the same measure).

| File | When | What it is | Tier | Length ms | Peak ms | Under 10 % ms | Peak dBFS | Loudness dB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fx-hover.wav | pointer enters a button, chip, tab or thumbnail inside the app (once per element, at most every 110 ms) | a barely-there crystal kiss on A6 | whisper | 90 | 5 | 57 | -25.3 | -36.0 |
| fx-type.wav | typing in a text field inside the app, rename | a tiny glass keyclick (B6 + filtered tick) | whisper | 60 | 3 | 28 | -13.3 | -32.0 |
| fx-tap.wav | any press without a clearer role; peek "+N more" | one water-drop blip F#5 rising to D6 (timed like the old tap.wav: hit ~7 ms, gone by ~90 ms) | small | 95 | 5 | 46 | -11.0 | -22.0 |
| fx-chip.wav | filter chips, repo chips, gallery thumbnails, zoom, arrow-key stepping | crystal tap on E6 | small | 200 | 5 | 103 | -13.4 | -22.0 |
| fx-nav.wav | section switch: sidebar items, Anima tile | short airy swish landing on A5 + D6 glass | medium | 340 | 74 | 202 | -9.9 | -19.0 |
| fx-toggle-on.wav | toggle chips (Best, Versions, Workers), Compare, settings switches turned on | two quick rising drops into A6 | small | 260 | 4 | 121 | -13.1 | -22.0 |
| fx-toggle-off.wav | the same turned off; un-star; un-save | the pair falling to D5, softer and duller | small | 240 | 49 | 127 | -15.1 | -24.0 |
| fx-secondary.wav | ordinary buttons (.btn, .icon-btn, card actions) | one glass bell on A5 with a crystal edge | small | 240 | 5 | 155 | -14.9 | -22.0 |
| fx-primary.wav | .btn.primary (Open, View, Ask Anima) | struck Dmaj9 glass chord D5 A5 E6 F#6 | medium | 400 | 22 | 235 | -10.2 | -19.0 |
| fx-copy.wav | Copy path / link / image | two identical crystal taps on B6 (a duplicate) | small | 180 | 59 | 123 | -12.0 | -22.0 |
| fx-save.wav | Save / pin on, Enter that confirms a field | plink into the pocket, then A5 -> D6 | medium | 340 | 4 | 220 | -8.5 | -19.0 |
| fx-remove.wav | Remove | a soft downward breath and a low A4 | small | 320 | 69 | 228 | -13.1 | -22.0 |
| fx-menu-open.wav | Send to... menu, settings, See changes, file list opening | upward glass flick E6 -> A6 with air | small | 220 | 24 | 95 | -13.3 | -22.0 |
| fx-menu-close.wav | the same closing (also Esc / click outside) | the flick reversed, quieter | small | 200 | 44 | 116 | -15.5 | -25.0 |
| fx-send.wav | Send to Anima, send to a chat, Ask Anima which is best | upward whoosh landing on an F#6-C#7 chime with sparkle | medium | 500 | 226 | 450 | -9.8 | -18.0 |
| fx-drop.wav | a card lands on Anima (after the flight or a drag-drop) | a soft bloop into water blooming D6 F#6 A6 | medium | 420 | 4 | 200 | -9.7 | -19.0 |
| fx-star.wav | mark a version as best | rising pentatonic sparkle over a soft A6 ring | medium | 460 | 31 | 313 | -9.5 | -19.0 |
| fx-listen-start.wav | speech / mic starts (names listen, speech-start, mic-on, talk) | two rising drops F#5-A5 then B5-E6 | medium | 340 | 108 | 236 | -11.6 | -19.0 |
| fx-listen-stop.wav | speech / mic ends (listen-end, speech-end, mic-off) | E6 falling to A5, softer | medium | 320 | 85 | 267 | -14.5 | -22.0 |
| fx-reply.wav | Anima answers (reply, anima-reply, message) | warm bubble on D5 blooming through F#5 A5 E6 | medium | 600 | 92 | 351 | -7.1 | -19.0 |
| fx-arrive.wav | a new item arrives (stage and peek) | drop + D6 hit at ~35 ms, F#6/A6 bloom at ~130 ms, sparkle; same landmarks as the old arrive.wav | big | 740 | 35 | 472 | -9.6 | -17.0 |
| fx-error.wav | gentle failure (error, fail, warn) | two soft low glass tones F#4 -> D4, low-passed | medium | 460 | 146 | 411 | -11.0 | -19.0 |
| fx-summon-call.wav | pressing Summon / Talk / Retry ("Calling her...") | a soft swelling question A5 -> D6 | small | 360 | 119 | 229 | -14.0 | -22.0 |
| fx-summon.wav | she is on the desktop | rising breath and a climbing D major arpeggio into sparkle | big | 950 | 394 | 716 | -6.0 | -16.0 |
| fx-summon-fail.wav | summon failed | the climb falters and sinks A5 F#5 D5, muffled | medium | 550 | 248 | 489 | -12.1 | -19.0 |
| fx-open.wav | the app opens | breath of air, three rising glass drops at 30/130/230 ms (D A E), loudest ~130 ms; same landmarks as open.wav | big | 860 | 131 | 605 | -6.7 | -16.0 |
| fx-close.wav | the app closes (X, Esc), peek closed by hand | a soft reverse swell to ~139 ms, then a D5 settle; same landmarks as close.wav | medium | 440 | 139 | 352 | -9.7 | -19.0 |

`open`, `arrive`, `close` and `tap` keep the landmarks the motion timings (T table) were measured from:
open loudest ~130-140 ms, arrive hit ~30 ms with a bloom at ~130 ms, close loudest ~136-139 ms, tap gone by ~90 ms.
The player varies their pitch by at most 0.6 % (others by 2 %), so the timing holds.

Re-make: `python3 showcase/ui/sounds/src/make_family.py [out_dir] [sheet_dir]` (fixed seed: identical files).
Check: `python3 showcase/ui/sounds/src/make_family.py --check` (exit 0 when the 27 come out byte-identical).

## Extended family (Dec 18)

Made by the same script, after the first 27 (so those stay bit-identical: `python3 src/make_family.py --check` regenerates in
memory and compares byte for byte with the files here). Same key, same glass, drops and air. New voices cap their peak at
-6.5 dBFS; where the cap bites (goal, arrive-bells) the loudness sits a little under its tier.

The `-bells` files are the winter (Christmas) variants. The sleigh bells are synthesized, not recorded: each strike is a
cluster of high inharmonic partials (1, 1.59, 2.14, 2.92, 3.6, 4.33 x) tuned to D7 / E7 / F#7 / A7 with a +-0.8 % spread,
plus a tiny filtered-noise rattle for the pellet; a shake is 8-14 strikes over 50-80 ms, high-passed at 1.8 kHz and mixed
about 5 dB under the voice so the glass stays the body. They are meant to be swapped in for their plain twin behind a
seasonal Settings toggle (parts/sound.js decides; nothing here plays them).

Names for the player (parts/sound.js maps actions to them): pick, place, return, back, forward, side, done, goal,
remember, forgot, nudge, reveal, session-end, agent-needs, agent-done, talk-open, talk-close, and arrive-bells, save-bells,
done-bells, nudge-bells.

| File | When | What it is | Tier | Length ms | Peak ms | Under 10 % ms | Peak dBFS | Loudness dB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fx-pick.wav | lifting a card, board or item to drag it | a light upward flick D6 -> A6 with air | small (-24) | 180 | 16 | 79 | -14.3 | -24.0 |
| fx-place.wav | setting it down in a place: gallery, notes, a feed lane, a board | a soft glass set-down, A5 over a low D5 | small | 240 | 10 | 111 | -13.3 | -22.0 |
| fx-return.wav | a drag let go nowhere, the item glides back home | a falling breath, A5 sinking to F#5 | small (-25) | 260 | 74 | 164 | -17.0 | -25.0 |
| fx-back.wav | Back in the header history (also mouse button 4) | a short falling swish landing on A5 | small (-24) | 210 | 44 | 140 | -16.1 | -24.0 |
| fx-forward.wav | Forward in the header history (also mouse button 5) | a short rising swish landing on E6 | small (-24) | 210 | 44 | 128 | -15.8 | -24.0 |
| fx-side.wav | hide or show the sidebar | a pane of glass sliding: low-mid air, a faint D5 | small (-25) | 260 | 112 | 209 | -16.7 | -25.0 |
| fx-done.wav | a task or to-do checked off | grace E6, then a ringing open fifth D6 + A6, two sparkle grains | medium | 460 | 57 | 175 | -10.3 | -19.0 |
| fx-goal.wav | a goal or milestone reached | a quick climbing D6 F#6 A6 D7 over air, a sparkle bloom | big (peak-capped) | 950 | 188 | 718 | -6.5 | -17.7 |
| fx-remember.wav | Anima keeps a memory; a memory resurfaces ("remember that?") | a slow warm swell B5 -> F#6 resolving on D6 | medium | 720 | 259 | 591 | -10.9 | -19.0 |
| fx-forgot.wav | a memory let go / removed | D6 A5 F#5 dissolving downward, muffled, into air | small | 560 | 6 | 319 | -13.4 | -22.0 |
| fx-nudge.wav | a gentle "this needs you": reminder or review due | a friendly doorbell pair F#6 then A6 (over D6) | medium | 560 | 144 | 453 | -10.7 | -19.0 |
| fx-reveal.wav | something uncovered: expand, show the answer, open a card | a rising shimmer opening on E6 + B6 | small | 400 | 130 | 335 | -12.2 | -22.0 |
| fx-session-end.wav | a work or focus session ends | a calm falling cadence A5 F#5 E5 resolving on D5 + A5 | big (-17) | 1050 | 378 | 668 | -9.4 | -17.0 |
| fx-agent-needs.wav | an agent is waiting on your input | an open question D6 -> E6, twice, second softer; never alarm-like | medium (-18) | 540 | 74 | 208 | -10.8 | -18.0 |
| fx-agent-done.wav | an agent finished its job | the question answered: E6 resolving to D6, F#6 + A6 bloom | medium | 620 | 74 | 432 | -10.8 | -19.0 |
| fx-talk-open.wav | the talk interface opens (she is listening) | air rising into a soft open D5 A5 D6 | medium | 500 | 190 | 376 | -9.3 | -19.0 |
| fx-talk-close.wav | the talk interface closes | the same three notes falling, softer | small | 400 | 136 | 343 | -13.5 | -22.0 |
| fx-arrive-bells.wav | winter theme: a new item arrives | fx-arrive plus a tuned sleigh-bell shake at the hit and the bloom; arrive landmarks kept (peak 35 ms) | big (-17, peak-capped) | 740 | 35 | 452 | -6.5 | -17.4 |
| fx-save-bells.wav | winter theme: save | fx-save plus one sleigh-bell shake | medium | 340 | 106 | 220 | -8.0 | -19.0 |
| fx-done-bells.wav | winter theme: task done | fx-done plus a shake and a lighter after-shake | medium | 460 | 53 | 299 | -8.1 | -19.0 |
| fx-nudge-bells.wav | winter theme: nudge | fx-nudge plus a shake on each of the two bells | medium | 560 | 145 | 444 | -7.3 | -19.0 |

Listening sheet: `sheet.html` (one play button per sound). Re-make with a sheet folder to also get `family.wav` (the 27),
`family-new.wav`, `family-all.wav`, `measure.json` and `sheet-new.png` (waveform + spectrogram of every new voice).
