# Anima lip sync

**Lip sync for an avatar whose voice is played by another program.** The voice program tells the avatar what it says and exactly when it is heard; the mouth follows that sound, phoneme by phoneme. Fully local: no cloud, no account, no cost, no build step.

![Mouth opening over one sentence, before and after, against the voice](media/before-after.svg)

- **Follows the real sound.** Uses the voice model's own phoneme times when there are any, and finds the phonemes in the audio itself when there are not.
- **Lips really meet** on p, b and m, teeth touch the lip on f and v, and "oo", "oh" and "ee" have their own shapes.
- **Any voice program can connect** with five small messages over HTTP on your own PC. A Python sender and a Kokoro example are included.
- **Forgiving.** Late pieces, wrong first guesses, a voice that is cut off, or an avatar that is not running: the voice never waits and the mouth never hangs open.
- **15 standard visemes** (the Oculus set), plus ready recipes for VRM and VRoid faces.

## Quick start

Needs Node 20 or newer. Nothing to install.

```
cd anima-lipsync
npm run demo
```

The demo sends a recorded line to a small receiver and draws the mouth in the terminal, without sound. `node examples/demo.mjs long1` plays another line from `fixtures/`.

To hear a real voice, use the Python example with the [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) model files (`kokoro-v1.0.onnx`, `voices-v1.0.bin`), which you download yourself:

```
node examples/receiver.mjs                                    # window 1: the mouth
pip install -r sender/requirements.txt                        # window 2: the voice
python sender/speak.py "Hello there. How are you today?" --model path/to/kokoro-v1.0.onnx --voices path/to/voices-v1.0.bin
```

`--silent` opens no sound device and only feeds the mouth.

## Set it up with Claude Code

Paste this into Claude Code in your avatar project:

```
Add the lip sync from the folder anima-lipsync of the claude-animus repository to this project.
1. Read anima-lipsync/README.md and lib/lipsync/ENGINE.md first. Run `npm test` and `npm run demo` in
   that folder and show me the result.
2. Copy anima-lipsync/lib into this project, with lib/lipsync/LICENSES.md.
3. Receiver: serve POST /voice on 127.0.0.1 the way examples/receiver.mjs does (keep its checks of
   Host, Origin and size). In Electron the server and voicefeed.cjs go in the main process and
   voice.js in the page, with the messages sent over IPC.
4. Mouth: on a VRM avatar use createMouth from lib/mouth.js as `lips`; on anything else map the 15
   visemes to the shapes my model has.
5. Sender: find where my voice program makes and plays its sound, and send the messages from there.
   If it is Python, use sender/voice_feed.py; if it uses Kokoro, also sender/kokoro_phones.py.
   The sound itself must not change and must never wait for the avatar.
6. Test silently first (sender/speak.py has --silent). Then ask me to listen and watch. If the mouth
   is constantly early or late, shift every `at` by the same number of milliseconds.
Do not download model files or install packages without asking me.
```

## How it works

```
voice program                                      avatar app
  makes a sentence  -- begin, piece (+ sound) -->    voicefeed.cjs   checks and keeps track of lines
  plays it          -- sync: "heard at ..."  -->     voice.js        lays every piece on one clock
  ends or is cut    -- end / stop            -->     lipsync/        sound + phonemes -> 15 visemes
                                                     mouth.js        visemes -> the face
```

1. **When.** The sender works out when the first sample leaves the speakers, and corrects it when playback really starts. Every time in the feed is a moment on the PC's clock, so both programs mean the same instant.
2. **What.** Kokoro plans the length of every phoneme but does not hand it out. `sender/kokoro_phones.py` reads it through one extra model output; the audio stays bit-identical. The times trail the sound by about 50 ms, so the engine shifts them and then sets the lip sounds on the energy steps in the audio.
3. **Without phoneme times** the engine aligns the text to the audio with a small acoustic model (about 3 % of the clip's length in work), or goes by ear when there is no text.
4. **The shape.** Neighbouring sounds blend, lips round early for "oo", loud vowels open wider, and p, b and m always close completely.

More detail: [lib/lipsync/ENGINE.md](lib/lipsync/ENGINE.md).

## Measured results

17 lines (56 s of Kokoro's `af_heart` voice) on a VRoid avatar in an Electron app at 60 fps. A separate judge measured the inner lip line of the drawn face against the sound. "Before" timed the mouth from the text alone.

| Measure | Target | Before | After | |
|---|---|---|---|---|
| Sync error, median | < 40 ms | 460 ms | **26 ms** | met |
| Sync error, 95th percentile | < 80 ms | 2093 ms | **100 ms** | **missed** |
| p, b, m with the lips visibly shut | >= 95 % | 40.7 % | **100 %** | met |
| Mouth still open after the voice ends | <= 100 ms | 1099 ms (median) | **9 ms (worst)** | met |
| Extra processor time while speaking | < 5 % of a core | - | **1.8 % and 3.0 %** (two runs) | met |

What to know about these numbers:

- **The missed target is real.** The slowest 5 % are mostly lip closures and f/v. On 12 further lines the median was 30 ms and the 95th percentile 144 ms.
- With a real voice program and a real (silent) output stream, an earlier build had a median of 36 ms and a 95th percentile of 148 ms, with 0 of 71 pieces late.
- They were measured in the full avatar app, which is not part of this folder. The tests here cover the engine, the player, the receiver, the sender and the judge, not a drawn face.
- One of the 17 lines, a single word, was recorded again with another word for this folder.
- One shape check is close to its limit: 80.6 % of rounded vowels round early enough (limit 80 %). With "Hello," as that single word it was 78.4 %.

## Connect any voice program

Send each message as `POST http://127.0.0.1:8778/voice`. The body is:

| Bytes | Content |
|---|---|
| 4 | length N of the header, unsigned, little endian |
| N | the header: JSON, UTF-8 |
| rest | only for `piece`: the sound, 16-bit little-endian PCM, mono |

Every header has `v: 1`, `kind`, `line` (your id for this spoken line, up to 100 characters) and `sent` (when the message was sent). All moments are **milliseconds since 1970** and may have decimals.

| `kind` | Further fields | When to send it |
|---|---|---|
| `begin` | `text` (the whole line), `pieces` (how many will come, 0 = unknown) | as soon as you know what will be said |
| `piece` | `seq` (0, 1, ...), `text`, `rate` (8000 to 48000), `samples`, `at` (when its first sample will be **heard**), `phones` or `null`, `last` | when a piece of sound is ready, best 300 ms or more before it is heard |
| `sync` | `seq`, `at` | when playback starts or the time changed: the corrected moment |
| `end` | `at` (when the last sample is heard) | after the last piece was handed to the speakers |
| `stop` | `at` | the voice was cut off: the mouth closes now |

`phones` is `[[ipa, start, end], ...]` in seconds from the piece's first sample. Pass Kokoro's times as they are. The engine removes Kokoro's constant lag of 54 ms (`TOKEN_LAG` in `lib/lipsync/phones.js`), so with exact times from another voice add 0.054 s, or send `null` and let the engine listen.

```
{"v":1,"kind":"piece","line":"42","sent":1767225600000,"seq":0,"text":"Hello there.","rate":24000,
 "samples":28800,"at":1767225600400,"phones":[["h",0.11,0.16],["ə",0.16,0.23]],"last":true}
```

Answers: `200` accepted, `400` malformed (the text says what), `403` sent by a web page or to a foreign host name, `413` larger than 8 MB. A sender should ignore failures and keep talking. The smallest complete sender is [examples/send.mjs](examples/send.mjs).

**Sound output delay.** `at` must be when the sound is heard, not when it is handed to the sound card. `sender/voice_feed.py` estimates this for Windows output streams opened with PortAudio; its constants were measured on one PC. No program can see the delay inside wireless headphones.

## What is in the folder

| Path | |
|---|---|
| `lib/lipsync/` | the engine: sound, text and phonemes to visemes. Plain ES modules for browser, Electron and Node |
| `lib/voice.js` | the player: puts the pieces of a line on one clock, for the page |
| `lib/voicefeed.cjs` | the receiver's checks and bookkeeping, for the main process |
| `lib/mouth.js` | visemes to a VRM or VRoid face |
| `sender/` | Python: `voice_feed.py` (the feed), `kokoro_phones.py` (phoneme times), `speak.py` (example) |
| `examples/` | receiver, sender and terminal demo in JavaScript |
| `fixtures/` | 18 synthetic test lines with their phoneme times |
| `test/` | tests, shape checks and the sync judge |

## Tests

```
npm test                                   # engine, player, receiver, round trip, shapes, judge
python test/sender/test_voice_feed.py      # the Python sender; needs only numpy
```

No test makes a sound or opens a window.

## Limits

- English only. The Python sender was made and measured on Windows; elsewhere it runs on a coarser clock and untested delays.
- The face recipes in `lib/mouth.js` were tuned on one VRoid model. Other faces may need their own.
- When the mouth is only a few pixels wide, closed lips, f/v and rest look much alike.
- The avatar, its model file and its expressions are not included.

## License

MIT, like the rest of the repository. Data and model credits: [lib/lipsync/LICENSES.md](lib/lipsync/LICENSES.md) and [THIRD_PARTY.md](../THIRD_PARTY.md).
