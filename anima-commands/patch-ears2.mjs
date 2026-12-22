// FASTEARS-2: on top of FASTEARS-1. (1) The "after wake word" log line also shows the raw transcript (before the wake
// name is cut off), whether the GPU did it, and how many seconds held voice, so an empty result can be told apart:
// "only the wake word was said" vs "the model lost the words". (2) The last command clip is kept as
// kotone\ears-last.wav (overwritten each time, never sent anywhere) so it can be replayed with test-gpu-ears.py.
// (3) If the GPU model returns nothing for a clip that clearly held voice, the same clip is read again on the CPU.
// Idempotent:  node patch-ears2.mjs <path to listen_server.py> [--check]     backup: listen_server.before-fastears2.py
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
const f = process.argv[2]; const check = process.argv.includes('--check')
if (!f || !existsSync(f)) { console.error('usage: node patch-ears2.mjs <listen_server.py> [--check]'); process.exit(2) }
let s = readFileSync(f, 'utf8'); const MARK = 'FASTEARS-2'
if (check) { console.log(JSON.stringify({ patched: s.includes(MARK) })); process.exit(s.includes(MARK) ? 0 : 1) }
if (s.includes(MARK)) { console.log(JSON.stringify({ ok: true, already: true })); process.exit(0) }
if (!s.includes('FASTEARS-1')) { console.error('run patch-ears.mjs (FASTEARS-1) first'); process.exit(4) }
const rep = (a, b, what) => { if (!s.includes(a)) { console.error('anchor not found: ' + what); process.exit(3) } s = s.replace(a, b) }

const helper = `

# ${MARK}: keep the last command clip for replay, and read a clip again on the CPU when the GPU heard nothing in it
def _ears_last(audio, raw):
    try:
        import wave
        p = os.path.join(os.path.expanduser("~"), "kotone", "ears-last.wav")
        with wave.open(p + ".tmp", "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
            w.writeframes((np.clip(audio, -1.0, 1.0) * 32767).astype(np.int16).tobytes())
        os.replace(p + ".tmp", p)
        with open(p[:-4] + ".txt", "w", encoding="utf-8") as fh:
            fh.write(raw or "")
    except Exception as e:
        log("ears-last: %s" % str(e)[:120])
_cpu_safety = {}
def _cpu_reread(audio, beam, hot):
    from faster_whisper import WhisperModel
    name = cfg().get("model", "small.en")
    m = _cpu_safety.get(name)
    if m is None:
        m = _cpu_safety[name] = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4)
    segs, _ = m.transcribe(audio, language="en", beam_size=beam, vad_filter=False, condition_on_previous_text=False, without_timestamps=True, hotwords=hot)
    return " ".join(x.text.strip() for x in segs if seg_ok(x) and x.text.strip()).strip()
`
rep('\n_cpu_m = {}\n', helper + '\n_cpu_m = {}\n', 'cpu_m')

// GPU heard nothing in a voiced clip: CPU reads it again
rep(`    return "" if text.lower() in JUNK else text\n\n\n_tiny = None`,
`    if (not text or text.lower() in JUNK) and getattr(_model, "_anima_gpu", False) and voiced_secs(audio) >= 1.0:  # ${MARK}
        t2 = time.time(); text = _cpu_reread(audio, beam, hot)
        log("transcribe: GPU heard nothing, CPU re-read in %.1fs -> %d chars" % (time.time() - t2, len(text)))
    return "" if text.lower() in JUNK else text\n\n\n_tiny = None`, 'transcribe end')

// raw text + GPU + voiced seconds in the log line, and keep the clip
rep(`            full = transcribe(audio, word=words)\n`, `            full = transcribe(audio, word=words)\n            _ears_last(audio, full)  # ${MARK}\n`, 'after transcribe')
rep(`log("after wake word, %.1fs audio in %.1fs: %r" % (len(audio) / RATE, time.time() - t, text))`,
`log("after wake word, %.1fs audio in %.1fs%s: %r (raw %r, voiced %.1fs)" % (len(audio) / RATE, time.time() - t, " on GPU" if getattr(_model, "_anima_gpu", False) else "", text, full, voiced_secs(audio)))  # ${MARK}`, 'log line')

copyFileSync(f, f.replace(/\.py$/, '.before-fastears2.py'))
writeFileSync(f, s)
console.log(JSON.stringify({ ok: true, patched: true }))
