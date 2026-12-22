"""
listen_server.py - Kotone's ears. Local, free speech-to-text (faster-whisper on the CPU).
KotoneStage asks  GET http://127.0.0.1:8769/listen?wait=6&max=30  when Kotone finishes speaking.
It opens the mic, waits up to `wait` seconds for the user to start talking, records until she pauses,
and answers {"text": "...", "reason": "ok|silence|cancelled|error"}.
Live text:     GET /talk/partial?gen=<n> answers {"gen", "text", "final"}: the words heard so far in the current
               /talk, hold or wake command (see "live text" below). Poll it only while listening.
GET /cancel stops the current listen.  GET /state -> idle|waiting|hearing|thinking.  GET /health -> ok.
The mic is only open during a listen. Settings: kotone/settings.json "listen": {"mic": "", "model": "small.en"}.

Hold to talk:  GET /hold/start opens the mic, GET /hold/stop closes it and answers {"text": "..."}.
Wake word:     GET /wake (long poll, KotoneStage keeps asking while the wake word is switched on) answers
               {"event": "woke"} the moment it hears "Hey <name>" or "Hey Anima" (see wake_words), then {"event": "text", "text": "..."} with what was said
               after it, or {"event": "none"}. The mic stays open only while something keeps polling /wake and
               settings.json listen.wake is true. Speech that does not start with the wake word is thrown away unread:
               only its first two seconds go through a tiny model to look for the word.
"""
import json, os, sys, threading, time, queue, math, collections
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
import numpy as np
import sounddevice as sd

PORT = int(os.environ.get("KOTONE_LISTEN_PORT", "8769"))  # sandbox seam: test port
if os.environ.get("KOTONE_NO_MIC") == "1":  # sandbox seam: a copy on a test port can never open a real microphone
    def _no_mic(*a, **k):
        raise sd.PortAudioError("KOTONE_NO_MIC")
    sd.InputStream = _no_mic

DIR = os.path.dirname(os.path.abspath(__file__))
RATE = 16000
BLOCK = 480  # 30 ms
state = "idle"
cancel = threading.Event()
busy = threading.Lock()
_model = None
_model_name = None
_good = None
_bad = {}  # EARS-1: mic index -> time it failed to open; skipped for 10 min so the retry is not repeated or logged again
_GOOD_FILE = os.path.join(DIR, "listen_mic_good.json")  # EARS-1: the mic that opened last time, so a restart does not try the broken one first


def _good_load():
    try:
        with open(_GOOD_FILE, encoding="utf-8") as f:
            j = json.load(f)
        return (j["want"], int(j["dev"]))
    except Exception:
        return None


def _good_set(want, dev):
    global _good
    if _good != (want, dev):
        _good = (want, dev)
        if dev is not None:
            try:
                with open(_GOOD_FILE, "w", encoding="utf-8") as f:
                    json.dump({"want": want, "dev": dev}, f)
            except Exception:
                pass


def _good_set_from_file():
    global _good
    _good = _good_load()


def _mic_failed(dev, e):
    if time.time() - _bad.get(dev, 0) > 600:  # log once per mic, not at every retry
        log("mic %s would not open: %s" % (dev, str(e)[:80]))
    _bad[dev] = time.time()


# ---- MEMDIET-1: models load when needed and are dropped when idle -------------------------------------------------
# settings listen.bigIdleSec (default 300; 0 = never) frees small.en after that long unused; in game mode (stage /game == 1,
# or a file game.lock next to this script) after 20 s unused. listen.wakeIdleSec (default 120) frees the wake / partial models
# once nobody wants the wake word or always-listening any more. They reload by themselves on the next use (a few seconds);
# a wake word, a hold, a talk or a /listen starts loading small.en at once (prefetch_big), so it is usually ready when speech ends.
import gc
_use = {"big": time.time(), "wake": time.time(), "part": time.time()}
_inuse = {"big": 0, "wake": 0, "part": 0}
_use_l = threading.Lock()


class _using:
    def __init__(self, *kinds):
        self.kinds = kinds

    def __enter__(self):
        with _use_l:
            for k in self.kinds:
                _inuse[k] += 1
                _use[k] = time.time()

    def __exit__(self, *a):
        with _use_l:
            for k in self.kinds:
                _inuse[k] -= 1
                _use[k] = time.time()


def prefetch_big():
    def go():
        try:
            with _using("big"):
                model()
        except Exception as e:
            log("prefetch: %r" % e)
    threading.Thread(target=go, daemon=True).start()


def _free_idle():
    global _model, _model_name, _tiny
    now = time.time()
    c = cfg()
    game = game_on() or os.path.exists(os.path.join(DIR, "game.lock"))
    big_idle, small_idle = float(c.get("bigIdleSec", 300)), float(c.get("wakeIdleSec", 120))
    freed = []
    if _model is not None and _inuse["big"] == 0 and now - _use["big"] >= (20 if game else (big_idle or 1e18)):
        _model, _model_name = None, None
        freed.append("big" + (" (game)" if game else ""))
    if _inuse["wake"] == 0 and _inuse["part"] == 0 and not wake_wanted() and not always_wanted() and small_idle > 0:
        if _tiny is not None and now - _use["wake"] >= small_idle:
            _tiny = None
            freed.append("wake")
        for n in list(_pm):
            if now - _use["part"] >= small_idle and now - _use["wake"] >= small_idle:
                _pm.pop(n, None)
                freed.append("partial " + n)
    if freed:
        gc.collect()
        log("freed idle models: %s" % ", ".join(freed))


def _janitor():
    while True:
        time.sleep(15)
        try:
            _free_idle()
        except Exception as e:
            log("janitor: %r" % e)

# ---- LIVEBARS-1: GET /live -> {"state": "idle|hearing|thinking", "levels": [last 40 loudness values 0..1, one per 30 ms block,
# oldest first], "partial": "words so far", "final": bool, "gen": n, "seq": n}. One cheap value per audio block, pushed from the
# loops that already read the mic (no extra mic, no work in the PortAudio callback). Levels are 0 unless the mic is open for a
# command (talk, hold, a woken wake word, or a /listen), so the wake word's idle listening never shows bars.
LV = collections.deque([0.0] * 48, maxlen=48)
LVS = {"seq": 0}


def lv_level(b):
    """dB loudness of one block mapped to 0..1: -52 dBFS (room) -> 0, -12 dBFS (loud speech) -> 1."""
    rms = float(np.sqrt(np.mean(b * b)) + 1e-9)
    return min(1.0, max(0.0, (20.0 * math.log10(rms) + 52.0) / 40.0))


def lv_push(b, on=True):
    LV.append(round(lv_level(b), 3) if on else 0.0)
    LVS["seq"] += 1


def live_get():
    st = state
    with p_lock:
        g, t, fin, kind = P["gen"], P["text"], P["final"], P["kind"]
    look = "hearing" if st in ("hearing", "waiting") else "thinking" if st == "thinking" else "idle"
    if look == "idle" and not fin and kind in ("hold", "talk") and not (hold_on or talk_on):
        look = "thinking"  # mic closed, final words still being made (the pump sets state idle when it lets go of the mic)
    lv = list(LV)[-40:] if look == "hearing" else [0.0] * 40
    return {"state": look, "raw": st, "levels": lv, "partial": t, "final": fin, "gen": g, "seq": LVS["seq"]}


def log(m):
    try:
        with open(os.path.join(DIR, "listen.log"), "a", encoding="utf-8") as f:
            f.write(time.strftime("%H:%M:%S ") + m + "\n")
    except Exception:
        pass


def cfg():
    try:
        with open(os.path.join(DIR, "settings.json"), encoding="utf-8-sig") as f:
            return json.load(f).get("listen", {}) or {}
    except Exception:
        return {}


def mics(want):
    """Input devices whose name contains `want`, best host API first, then the system default (None)."""
    out = []
    try:
        apis = sd.query_hostapis()
        devs = sd.query_devices()
        rank = lambda i: next((k for k, w in enumerate(("WASAPI", "DirectSound", "MME")) if w in apis[devs[i]["hostapi"]]["name"]), 9)
        for i in sorted(range(len(devs)), key=rank):
            if rank(i) < 9 and devs[i]["max_input_channels"] > 0 and want.lower() in devs[i]["name"].lower():
                out.append(i)
    except Exception as e:
        log("mics: %s" % e)
    out = [d for d in out if time.time() - _bad.get(d, 0) > 600]  # EARS-1
    return out + [None]


_load_big = threading.Lock()  # MEMDIET-1: the prefetch thread and a command must not load the model twice at once


# FASTEARS-1: Whisper on the GPU when it can load there (cuBLAS/cuDNN from ~/kotone/cuda-libs), else the CPU as before.
_cuda_ok = None
def _whisper(name, threads, gpu):
    global _cuda_ok
    from faster_whisper import WhisperModel
    if gpu and _cuda_ok is not False:
        try:
            libs = os.path.join(os.path.expanduser("~"), "kotone", "cuda-libs", "nvidia")
            for sub in ("cublas", "cudnn", "cuda_nvrtc"):
                d = os.path.join(libs, sub, "bin")
                if os.path.isdir(d):
                    os.add_dll_directory(d); os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
            m = WhisperModel(name, device="cuda", compute_type="float16")
            m.transcribe(np.zeros(16000, dtype=np.float32), beam_size=1, language="en")  # loads the CUDA kernels now, not on the first command
            m._anima_gpu = True; _cuda_ok = True; log("%s on the GPU" % name)
            return m
        except Exception as e:
            _cuda_ok = False; log("GPU not available, CPU instead: %s" % str(e)[:160])
    return WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=threads)

# In a game (stage :8768/game = 1) the ears never touch the GPU: the GPU model is freed and a CPU copy answers;
# after the game the CPU copy is dropped and the GPU model loads again on the next command.

# FASTEARS-2: keep the last command clip for replay, and read a clip again on the CPU when the GPU heard nothing in it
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

_cpu_m = {}
def _ingame():
    try:
        import urllib.request
        with urllib.request.urlopen("http://127.0.0.1:8768/game", timeout=0.3) as r:
            return r.read().strip() == b"1"
    except Exception:
        return False
def _for_game(name):
    global _model, _model_name
    if _model is not None and getattr(_model, "_anima_gpu", False):
        _model = None; _model_name = None
        import gc; gc.collect(); log("game: GPU model freed")
    m = _cpu_m.get(name)
    if m is None:
        from faster_whisper import WhisperModel
        m = _cpu_m[name] = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4)
    return m


def model():
    global _model, _model_name
    name = cfg().get("model", "small.en")
    with _load_big:
        if cfg().get("gpu", True) is not False and _ingame():  # FASTEARS-1 games: CPU only
            return _for_game(name)
        _cpu_m.clear()
        if _model is None or _model_name != name:
            from faster_whisper import WhisperModel
            t = time.time()
            _model = _whisper(name, 4, cfg().get("gpu", True) is not False)  # FASTEARS-1
            _model_name = name
            log("model %s loaded in %.1fs" % (name, time.time() - t))
        return _model


def record(wait, maxlen):
    """Returns (audio float32 or None, reason). Tries each matching mic until one opens."""
    global _good
    last = None
    want = cfg().get("mic", "")
    cands = mics(want)
    if _good is None:
        _good_set_from_file()
    if _good and _good[0] == want and _good[1] in cands:  # the one that opened last time goes first
        cands = [_good[1]] + [d for d in cands if d != _good[1]]
    for dev in cands:
        try:
            out = record_on(dev, wait, maxlen)
            _good_set(want, dev)
            return out
        except sd.PortAudioError as e:
            last = e
            _mic_failed(dev, e)
    raise last


def record_on(dev, wait, maxlen):
    global state
    c = cfg()
    q = queue.Queue()

    def cb(indata, frames, t, status):
        q.put(indata[:, 0].copy())

    step = 3
    use_rate = RATE * step  # 48 kHz works on every Windows audio path; averaged down to 16 kHz below
    block = BLOCK * step
    chunks, started, floor, loud_run, quiet_run = [], False, None, 0, 0
    pre = []
    _lg = p_begin("listen", lambda: chunks)  # LIVEBARS-1: live words while a /listen records
    t0 = time.time()
    state = "waiting"
    with sd.InputStream(device=dev, channels=1, samplerate=use_rate, blocksize=block, dtype="float32", callback=cb):
        while True:
            if cancel.is_set():
                return None, "cancelled"
            try:
                b = q.get(timeout=0.2)
            except queue.Empty:
                continue
            if step > 1:
                n = len(b) // step * step
                b = b[:n].reshape(-1, step).mean(axis=1)
            rms = float(np.sqrt(np.mean(b * b)) + 1e-9)
            lv_push(b)  # LIVEBARS-1
            if floor is None:
                floor = rms
            thr = max(0.012, floor * 3.5)
            loud = rms > thr
            if not started:
                floor = 0.95 * floor + 0.05 * rms if not loud else floor
                pre.append(b)
                pre[:] = pre[-12:]  # keep ~0.35 s before speech
                loud_run = loud_run + 1 if loud else 0
                if loud_run >= 4:  # ~120 ms of voice
                    started = True
                    state = "hearing"
                    chunks = list(pre)
                    t_start = time.time()
                elif time.time() - t0 > wait:
                    return None, "silence"
            else:
                chunks.append(b)
                quiet_run = 0 if loud else quiet_run + 1
                if quiet_run * 0.03 >= float(c.get("pauseSecs", 1.3)):
                    break
                if time.time() - t_start > maxlen:
                    break
    p_end(_lg, "")  # the final words come back in the /listen answer
    return np.concatenate(chunks).astype(np.float32), "ok"


# ALWAYSLISTEN-1 (bug: talk 12-20 08:35:02 "65.0s audio in 2.6s: ''"). A long clip is cut by Whisper into one segment per 30 s
# window (without_timestamps), and quiet speech gets no_speech_prob 0.6-0.8 even when the words are read with high confidence
# (avg_logprob -0.2). The old filter dropped a segment when EITHER number was bad, so a whole 30 s window of quiet speech vanished
# and a minute of talk came back empty. Whisper's own rule drops a segment only when BOTH say "no speech". Quiet audio is also
# lifted to a normal level before it is read, and an empty answer from audio that clearly had voice is read once more without VAD.
def seg_ok(s):
    if s.no_speech_prob > 0.6 and s.avg_logprob < -1.0:
        return False
    return s.avg_logprob > -1.5 and getattr(s, "compression_ratio", 1.0) < 2.4


def lift(audio):
    """Quiet mic -> normal level (peak about 0.5), so the model's no-speech head is not fooled by a soft headset."""
    if len(audio) == 0:
        return audio
    pk = float(np.percentile(np.abs(audio), 99.9))
    if 0.0005 < pk < 0.25:
        audio = np.clip(audio * (0.5 / pk), -1.0, 1.0).astype(np.float32)
    return audio


def voiced_secs(audio):
    """Seconds of 30 ms blocks well above the clip's own floor (a cheap check that someone spoke)."""
    n = len(audio) // BLOCK
    if n == 0:
        return 0.0
    r = np.sqrt(np.mean(audio[:n * BLOCK].reshape(n, BLOCK) ** 2, axis=1)) + 1e-9
    floor = float(np.percentile(r, 20))
    return float(np.sum(r > max(0.006, floor * 3.5))) * 0.03


JUNK = {"", "you", "thank you.", "thanks for watching!", "thank you for watching.", "thanks for watching.", "bye.", ".", "thank you", "you."}


def listen(wait, maxlen):
    global state
    if not busy.acquire(blocking=False):
        return {"text": "", "reason": "busy"}
    cancel.clear()
    try:
        fake = os.path.join(DIR, "listen-fake.txt")  # test seam: one pretend sentence, used once
        if os.path.exists(fake):
            with open(fake, encoding="utf-8-sig") as f:
                t = f.read().strip()
            os.remove(fake)
            time.sleep(1.5)
            log("fake: %r" % t)
            return {"text": t, "reason": "ok"}
        audio, reason = record(wait, maxlen)
        if audio is None:
            return {"text": "", "reason": reason}
        if cancel.is_set():
            return {"text": "", "reason": "cancelled"}
        state = "thinking"
        t = time.time()
        with _using("big"):  # MEMDIET-1
            segs, _ = model().transcribe(lift(audio), language="en", beam_size=3, vad_filter=True, condition_on_previous_text=False, without_timestamps=True)
            parts = [s.text.strip() for s in segs if seg_ok(s)]  # ALWAYSLISTEN-1
        text = " ".join(p for p in parts if p).strip()
        log("heard %.1fs audio in %.1fs: %r" % (len(audio) / RATE, time.time() - t, text))
        if text.lower() in JUNK:
            return {"text": "", "reason": "silence"}
        if cancel.is_set():
            return {"text": "", "reason": "cancelled"}
        return {"text": text, "reason": "ok"}
    except Exception as e:
        log("error: %r" % e)
        return {"text": "", "reason": "error"}
    finally:
        state = "idle"
        with p_lock:  # LIVEBARS-1: close a /listen live-words session that ended early (silence, cancel, error)
            if P["kind"] == "listen" and not P["final"]:
                P.update(final=True, src=None)
        busy.release()


def hot_of(word):
    """Wake word or list of them -> hotwords that help the model spell the names."""
    if not word:
        return None
    return " ".join(w.capitalize() for w in ([word] if isinstance(word, str) else word)) or None


def transcribe(audio, small=False, word=None, beam=3):  # MEMDIET-1: marks the model as in use while it works
    with _using("wake" if small else "big"):
        return _transcribe(audio, small, word, beam)


def _transcribe(audio, small=False, word=None, beam=3):  # ALWAYSLISTEN-1: beam 1 for always-listening finals (half the CPU)
    hot = hot_of(word)  # helps it spell the wake name
    if small:
        m = tiny()
        segs, _ = m.transcribe(audio, language="en", beam_size=1, vad_filter=False, condition_on_previous_text=False, without_timestamps=True, hotwords=hot)
        return " ".join(s.text.strip() for s in segs).strip()
    audio = lift(audio)  # ALWAYSLISTEN-1
    segs, _ = model().transcribe(audio, language="en", beam_size=beam, vad_filter=True, condition_on_previous_text=False, without_timestamps=True, hotwords=hot)
    segs = list(segs)
    parts = [s.text.strip() for s in segs if seg_ok(s)]
    text = " ".join(p for p in parts if p).strip()
    if (not text or text.lower() in JUNK) and voiced_secs(audio) >= 1.0:  # voice was there: read it again without the VAD cut
        segs2, _ = model().transcribe(audio, language="en", beam_size=beam, vad_filter=False, condition_on_previous_text=False, without_timestamps=True, hotwords=hot)
        segs2 = list(segs2)
        text = " ".join(s.text.strip() for s in segs2 if seg_ok(s) and s.text.strip()).strip()
        log("transcribe: retry without VAD (%d segs, %d kept first pass, voiced %.1fs) -> %d chars" % (len(segs), len(parts), voiced_secs(audio), len(text)))
    if (not text or text.lower() in JUNK) and getattr(_model, "_anima_gpu", False) and voiced_secs(audio) >= 1.0:  # FASTEARS-2
        t2 = time.time(); text = _cpu_reread(audio, beam, hot)
        log("transcribe: GPU heard nothing, CPU re-read in %.1fs -> %d chars" % (time.time() - t2, len(text)))
    return "" if text.lower() in JUNK else text


_tiny = None


_load_tiny = threading.Lock()  # MEMDIET-1


def tiny():
    global _tiny
    with _load_tiny:
        if _tiny is None:
            from faster_whisper import WhisperModel
            t = time.time()
            _tiny = _whisper(cfg().get("wakeModel", "base.en"), 2, cfg().get("gpuWake", False) is True)  # FASTEARS-1
            log("wake model loaded in %.1fs" % (time.time() - t))
        return _tiny


HEYS = {"hey", "hay", "hi", "he", "eh", "a", "ay", "aye", "yo", "hate", "okay", "ok", "hei", "heya", "listen", "hello", "hallo", "hiya", "heyy", "hay"}  # WAKEPOP-1: + listen/hello/hiya
CLEAR_HEYS = {"hey", "hay", "hi", "hei", "heya", "yo", "hello", "hiya", "heyy", "listen"}
ALWAYS = "anima"  # wakes her whatever her name is
# "Anima" is close to everyday words (animal, animals, animate, enemy), so it is matched from lists, never by likeness.
# ANIMA_NEAR: other spellings of the same sound. ANIMA_HEARD: real words the wake model may write for it; these count
# only straight after a clear "hey". "Hey, an animal ..." does not wake: the two words together are in neither list.
ANIMA_NEAR = {"anima", "animah", "anema", "enima", "annima", "anyma", "onima", "anama", "ahnima"}
# ANIMA_SOLO (Dec 19, the user: "hey, enema"): misheard forms that also wake her as the very first word, without a "hey" (rare as a first word).
ANIMA_SOLO = {"enema", "anemia", "annema"}
ANIMA_HEARD = {"animal", "anime", "enema", "anemia", "animo", "anina", "annema", "annama"}
# WAKEPOP-1: sound-alikes that only count straight after a clear "hey" (joined 1-3 words: "an ima", "I'm a", "a nima").
ANIMA_SPLIT = {"ima", "imma", "nima", "neema", "animus", "animas", "animar", "anema", "anima", "animah", "enema", "enima", "anemia", "annima", "anyma", "anna ma", "inima", "unima", "anemaa", "ahnima", "aneema", "anyma", "anemah"}
import re as _re
_SOLO_RE = _re.compile(r"^[aeo]nn?[aeiuy]{1,2}m(a|ah|ia|iah)$")  # WAKEPOP-1: anima/anema/enema/anemia/enima/onima/annima... never anime/animal/enemy


def _anima_like(cand):
    """WAKEPOP-1: fuzzy test of a joined 1-3 word candidate that follows a clear 'hey'. Edit distance on the letters, plus a
    consonant skeleton (n-m) that must end in a vowel-a sound, so 'animal', 'anime', 'enemy', 'Emma', 'Anna' stay out."""
    import difflib
    c = cand.replace("'", "")
    if c in ANIMA_SPLIT or _SOLO_RE.match(c):
        return True
    if not 4 <= len(c) <= 8 or c[-1] not in "ah":
        return False
    return difflib.SequenceMatcher(None, c, "anima").ratio() >= 0.8 and "nm" in _re.sub(r"[aeiouyh]", "", c)


def wake_words(extra=None):
    """The words that wake her, in order: the name (settings assistant.name / listen.wakeWord, or `extra` in a test), then "anima"."""
    import re
    names = [extra] if extra else []
    if not extra:
        try:
            with open(os.path.join(DIR, "settings.json"), encoding="utf-8-sig") as f:
                j = json.load(f)
            names = [(j.get("assistant") or {}).get("name", ""), (j.get("listen") or {}).get("wakeWord", "")]
        except Exception:
            names = []
    out = []
    for n in names + [ALWAYS]:
        w = re.sub(r"[^a-z]", "", str(n or "").lower())
        if 3 <= len(w) <= 16 and w not in out:
            out.append(w)
    return out


def wake_split(text, word):
    """If `text` starts with "hey <word>" (loosely spelled), returns what follows it. Otherwise None.
    `word` is one wake word or a list of them (see wake_words)."""
    for w in ([word] if isinstance(word, str) else list(word or [])):
        rest = wake_split1(text, w)
        if rest is not None:
            return rest
    return None


def wake_split1(text, word):
    import re, difflib
    toks = list(re.finditer(r"[A-Za-z']+", text))
    # A soft "hey" is often lost (quiet headset, Dec 18 10:14 PM): her name alone as the first word also wakes her.
    # Only exact spellings count here (ANIMA_NEAR or the name itself), never look-alikes such as "animal".
    if toks:
        f0 = toks[0].group().lower().strip("'")
        f0 = f0[:-2] if f0.endswith("'s") else f0  # WAKEPOP-1: "Anima's"
        if (word.lower() == ALWAYS and (f0 in ANIMA_NEAR or f0 in ANIMA_SOLO or _SOLO_RE.match(f0))) or (word.lower() != ALWAYS and f0 == word.lower()):
            return text[toks[0].end():].lstrip(" ,.!?:;-")
    if len(toks) < 2:
        return None
    first = toks[0].group().lower().strip("'")
    w = word.lower()
    if first not in HEYS:
        # badly heard, e.g. "Hace-A-Leste": compare the opening letters as one run with "hey<word>"
        run = ""
        for k, t in enumerate(toks[:4]):
            run += t.group().lower().replace("'", "")
            if abs(len(run) - len("hey" + w)) <= 2 and difflib.SequenceMatcher(None, run, "hey" + w).ratio() >= 0.78:
                return text[t.end():].lstrip(" ,.!?:;-")
        return None
    for k in (1, 2, 3):  # "hey nova" or "hey, no va"; WAKEPOP-1: k=3 for "hey, an i ma"
        if len(toks) > k:
            cand = "".join(t.group().lower() for t in toks[1:1 + k]).replace("'s", "").strip("'")
            if w == ALWAYS:
                hit = cand in ANIMA_NEAR or (first in CLEAR_HEYS and (cand in ANIMA_HEARD or _anima_like(cand)))  # WAKEPOP-1
                if k == 3 and not (first in CLEAR_HEYS and _anima_like(cand)):
                    hit = False
                if hit and cand.replace("'","") in ("ima", "imma") and len(toks) > 1 + k:
                    hit = False  # WAKEPOP-1: "hey I'm a big fan": only when "I'm a" is all that was heard
                if hit and cand == "animal" and len(toks) > 1 + k and toks[1 + k].group().lower() in ("crossing", "farm", "kingdom", "planet", "welfare"):
                    hit = False
            else:
                if k == 3:
                    continue  # WAKEPOP-1: 3-word joins are only for 'anima'
                hit = cand == w or (len(cand) >= 3 and difflib.SequenceMatcher(None, cand, w).ratio() >= 0.7)
                if k == 2 and toks[1].group().lower() in ("a", "an", "the") and cand != w:
                    hit = False  # "hey, an animal": an article starts ordinary speech, not her name
            if hit:
                return text[toks[k].end():].lstrip(" ,.!?:;-")
    return None


class Wake:
    """Fed 30 ms blocks of 16 kHz audio. Emits ("woke",) and ("text", str) through `out`."""

    def __init__(self, out, word, pause=1.3):
        self.out, self.word, self.pause = out, word, pause
        self.reset()
        self.floor = None

    def reset(self):
        self.mode, self.pre, self.chunks, self.loud_run, self.quiet_run, self.n, self.woke_n, self.cmd = "idle", [], [], 0, 0, 0, 0, False

    def feed(self, b):
        rms = float(np.sqrt(np.mean(b * b)) + 1e-9)
        if self.floor is None:
            self.floor = rms
        loud = rms > max(0.012, self.floor * 3.5)
        if self.mode == "idle":
            if not loud:
                self.floor = 0.95 * self.floor + 0.05 * rms
            self.pre.append(b)
            self.pre[:] = self.pre[-25:]  # 0.75 s before the trigger, so a soft "hey" is kept
            self.loud_run = self.loud_run + 1 if loud else 0
            if self.loud_run >= 4:
                self.mode, self.chunks, self.n, self.quiet_run = "start", list(self.pre), 0, 0
            return
        self.quiet_run = 0 if loud else self.quiet_run + 1
        if self.mode == "skip":  # not for her: wait for a real gap before looking again
            if self.quiet_run * 0.03 >= 0.6:
                self.reset()
            return
        self.chunks.append(b)
        self.n += 1
        if self.mode == "start":
            if self.n * 0.03 >= 1.7 or self.quiet_run * 0.03 >= 0.45:
                head = np.concatenate(self.chunks).astype(np.float32)
                t = time.time()
                self.words = self.word() if callable(self.word) else self.word  # read now: a new name works without reopening the mic
                txt = transcribe(head, small=True, word=self.words)
                rest = wake_split(txt, self.words)
                if rest is None:
                    log("wake: not her name (%.1fs, peak %.3f): %r" % (len(head) / RATE, float(np.abs(head).max()), txt))
                    self.mode = "skip"
                    self.chunks = []
                else:
                    log("wake word in %.2fs: %r" % (time.time() - t, txt))
                    self.mode, self.woke_n, self.cmd = "woke", self.n, False
                    self.pg = p_begin("wake", lambda: self.chunks, self.words)
                    v_begin("wake", self.pg)  # VOICESEND-1
                    self.out(("woke",))
            return
        # woke: record what follows until a pause
        since = (self.n - self.woke_n) * 0.03
        if loud and since > 0.2:
            self.cmd = True
        done = (self.cmd and self.quiet_run * 0.03 >= self.pause and since > 0.8) or (not self.cmd and since > 5.0) or self.n * 0.03 > 32
        if done:
            audio = np.concatenate(self.chunks).astype(np.float32)
            t = time.time()
            words = getattr(self, "words", None) or (self.word() if callable(self.word) else self.word)
            self.reset()
            full = transcribe(audio, word=words)
            _ears_last(audio, full)  # FASTEARS-2
            rest = wake_split(full, words)
            text = rest if rest is not None else full
            import re
            text = re.sub(r"^\W*(hey|hay|hi)\W+\w+\W+", "", text, flags=re.I) if rest is None and re.match(r"^\W*(hey|hay|hi)\b", text, re.I) else text
            log("after wake word, %.1fs audio in %.1fs%s: %r (raw %r, voiced %.1fs)" % (len(audio) / RATE, time.time() - t, " on GPU" if getattr(_model, "_anima_gpu", False) else "", text, full, voiced_secs(audio)))  # FASTEARS-2
            self.out(("text", text.strip()))
            p_end(getattr(self, "pg", 0), text.strip())
            v_end(getattr(self, "pg", 0), {"text": text.strip(), "reason": "ok" if text.strip() else "silence"})


events = queue.Queue()
last_poll = 0.0
hold_on = False
hold_buf = []
talk_on = False
talk_evt = threading.Event()
T = {}
pump_lock = threading.Lock()
pump_alive = False
wake_fake = []


def wake_wanted():
    return bool(cfg().get("wake", False)) and time.time() - last_poll < 40


# ---- ALWAYSLISTEN-1: always listening (settings listen.always, default false) ----
# The ears keep the same shared mic stream the wake word uses (never exclusive) and write down everything the user says.
# GET /always        -> {"on","active","paused","state","text","lines","partial","levels","seq","n"}; polling it keeps the mic wanted
# GET /always/send   -> {"text"}: everything gathered since the last send/clear (waits for the words being spoken now), then clears
# GET /always/clear  -> empties it
# CPU: an energy gate decides what is speech. Nothing is transcribed in silence; while speech goes on, tiny.en makes a partial
# about once a second (last 10 s only); each utterance gets one small.en pass when it ends. Paused in game mode (stage /game)
# and whenever listen.always is off or no stage asks for 10 s. "Hey Anima ..." utterances are left to the wake word path.
A = {"lines": [], "partial": "", "seq": 0, "last_poll": 0.0, "cut": False, "busy": False}
a_lock = threading.Lock()
a_q = queue.Queue()
a_alive = [False]
_game = {"t": 0.0, "on": False}
GAME_URL = os.environ.get("KOTONE_GAME_URL", "http://127.0.0.1:8768/game")


def game_on():
    if not GAME_URL:
        return False
    if time.time() - _game["t"] > 3:
        _game["t"] = time.time()
        try:
            import urllib.request
            _game["on"] = urllib.request.urlopen(GAME_URL, timeout=0.5).read().strip() in (b"1", b"true")
        except Exception:
            _game["on"] = False
    return _game["on"]


def always_wanted():
    return bool(cfg().get("always", False)) and time.time() - A["last_poll"] < 10 and not game_on()


class Always:
    """Fed 30 ms blocks (16 kHz). Cuts speech into utterances by pauses and queues each one for a final read."""

    def __init__(self):
        self.floor, self.active, self.chunks, self.pre, self.loud_run, self.quiet_run = None, False, [], [], 0, 0

    def feed(self, b):
        rms = float(np.sqrt(np.mean(b * b)) + 1e-9)
        if self.floor is None:
            self.floor = rms
        loud = rms > max(0.010, self.floor * 3.5)
        if not self.active:
            if not loud:
                self.floor = 0.95 * self.floor + 0.05 * rms
            self.pre.append(b)
            self.pre[:] = self.pre[-15:]
            self.loud_run = self.loud_run + 1 if loud else 0
            if self.loud_run >= 4:
                self.active, self.chunks, self.quiet_run = True, list(self.pre), 0
            return
        self.chunks.append(b)
        self.quiet_run = 0 if loud else self.quiet_run + 1
        if self.quiet_run * 0.03 >= float(cfg().get("alwaysPauseSecs", 0.8)) or len(self.chunks) * 0.03 >= 20 or A["cut"]:
            self.flush()

    def flush(self):
        if self.active and len(self.chunks) * 0.03 >= 0.4:
            a_q.put(np.concatenate(self.chunks).astype(np.float32))
        self.active, self.chunks, self.pre, self.loud_run, self.quiet_run = False, [], [], 0, 0
        A["cut"] = False

    def now(self):
        return list(self.chunks) if self.active else []


ALW = Always()


def a_worker():
    """One thread: final reads first (small.en), else a partial of the utterance in progress (tiny.en), else sleep."""
    last_p, seen = 0.0, 0
    while True:
        try:
            if not a_q.empty():
                audio = a_q.get_nowait()
                A["busy"] = True
                t, c = time.time(), time.process_time()
                text = transcribe(audio, beam=int(cfg().get("alwaysBeam", 1)))
                words = wake_words()
                if text and wake_split(text, words) is not None:
                    log("always: %.1fs utterance is a wake command, left to the wake path" % (len(audio) / RATE))
                elif text:
                    with a_lock:
                        A["lines"].append(text)
                        A["lines"][:] = A["lines"][-60:]
                        A["seq"] += 1
                    log("always: %.1fs utterance in %.1fs (cpu %.1fs): %d chars" % (len(audio) / RATE, time.time() - t, time.process_time() - c, len(text)))
                with a_lock:
                    A["partial"] = ""
                A["busy"] = not a_q.empty()
                continue
            ch = ALW.now()
            n = sum(len(x) for x in ch)
            if n >= RATE * 0.8 and n != seen and time.time() - last_p >= float(cfg().get("alwaysPartialSecs", 1.5)):
                seen, last_p = n, time.time()
                audio = np.concatenate(ch).astype(np.float32)[-RATE * 10:]
                pt = p_text(audio)
                if ALW.active:
                    with a_lock:
                        A["partial"] = pt
                continue
            time.sleep(0.1)
        except Exception as e:
            log("always error: %r" % e)
            A["busy"] = False
            time.sleep(1)


def a_start():
    if not a_alive[0]:
        a_alive[0] = True
        threading.Thread(target=a_worker, daemon=True).start()


def always_get():
    A["last_poll"] = time.time()
    on = bool(cfg().get("always", False))
    paused = "off" if not on else "game" if game_on() else ""
    if on and not paused:
        a_start()
        ensure_pump()
    active = on and not paused and pump_alive and not (talk_on or hold_on)
    st = "hearing" if active and ALW.active else "thinking" if active and (A["busy"] or not a_q.empty()) else "idle"
    with a_lock:
        lines, part, seq = list(A["lines"]), A["partial"], A["seq"]
    return {"on": on, "active": active, "paused": paused, "state": st, "text": " ".join(lines).strip(), "lines": lines[-3:],
            "partial": part if st == "hearing" else "", "levels": list(LV)[-40:] if st == "hearing" else [0.0] * 40,
            "seq": LVS["seq"], "n": seq, "cpu": round(time.process_time(), 2)}


def always_send(wait=8.0):
    A["last_poll"] = time.time()
    if ALW.active:
        A["cut"] = True  # the words being spoken right now go in too
    t0 = time.time()
    while time.time() - t0 < wait and (A["cut"] or not a_q.empty() or A["busy"]):
        time.sleep(0.05)
    with a_lock:
        text = " ".join(A["lines"]).strip()
        A["lines"] = []
        A["partial"] = ""
        A["seq"] += 1
    log("always: send %d chars" % len(text))
    return {"text": text}


def always_clear():
    with a_lock:
        A["lines"] = []
        A["partial"] = ""
        A["seq"] += 1
    return {"ok": True}


def pump():
    """Owns the mic while hold-to-talk or the wake word needs it, then lets go of it."""
    global pump_alive, state, _good
    try:
        want = cfg().get("mic", "")
        cands = mics(want)
        if _good is None:
            _good_set_from_file()
        if _good and _good[0] == want and _good[1] in cands:
            cands = [_good[1]] + [d for d in cands if d != _good[1]]
        for dev in cands:
            q = queue.Queue()
            try:
                with sd.InputStream(device=dev, channels=1, samplerate=RATE * 3, blocksize=BLOCK * 3, dtype="float32", callback=lambda i, f, t, s: q.put(i[:, 0].copy())):
                    _good_set(want, dev)
                    log("mic open (%s, device %s)" % ("hold" if hold_on else "wake word", dev))
                    wake = Wake(events.put, wake_words, float(cfg().get("wakePauseSecs", 2.0)))  # Dec 19: the user pauses mid-request; 1.3 s cut "Hey, I don't like the"
                    while hold_on or talk_on or wake_wanted() or always_wanted():  # ALWAYSLISTEN-1
                        try:
                            b = q.get(timeout=0.2)
                        except queue.Empty:
                            continue
                        b = b[:len(b) // 3 * 3].reshape(-1, 3).mean(axis=1)
                        lv_push(b, hold_on or talk_on or wake.mode == "woke" or ALW.active)  # LIVEBARS-1, ALWAYSLISTEN-1
                        if hold_on:
                            hold_buf.append(b)
                            continue
                        if talk_on:  # tap to talk: record until she has heard speech and then a pause
                            hold_buf.append(b)
                            rms = float(np.sqrt(np.mean(b * b)) + 1e-9)
                            loud = rms > max(0.012, (wake.floor or 0.003) * 3.5)
                            T["n"] += 1
                            T["quiet"] = 0 if loud else T["quiet"] + 1
                            T["loud"] += 1 if loud else 0
                            if T["loud"] >= 4:
                                T["spoke"] = True
                            secs = T["n"] * 0.03
                            state = "hearing" if T["spoke"] else "waiting"
                            if (T["spoke"] and T["quiet"] * 0.03 >= T["pause"]) or (not T["spoke"] and secs > T["wait"]) or secs > T["max"]:
                                globals()["talk_on"] = False
                                talk_evt.set()
                                wake.reset()
                            continue
                        if cancel.is_set():
                            cancel.clear()
                            wake.reset()
                        if wake_wanted():
                            wake.feed(b)
                        if always_wanted():  # ALWAYSLISTEN-1: the same blocks the wake word hears
                            ALW.feed(b)
                        elif ALW.active:
                            ALW.flush()
                        state = "hearing" if wake.mode == "woke" else "idle"
                    log("mic closed")
                    return
            except sd.PortAudioError as e:
                _mic_failed(dev, e)
        events.put(("error",))
    except Exception as e:
        log("pump error: %r" % e)
    finally:
        state = "idle"
        with pump_lock:
            pump_alive = False


def ensure_pump():
    global pump_alive
    with pump_lock:
        if not pump_alive:
            pump_alive = True
            if _tiny is None:  # WAKEPOP-1: load + warm the wake model while the mic opens; the first head after a restart took up to 6 s
                threading.Thread(target=lambda: transcribe(np.zeros(8000, dtype=np.float32), small=True), daemon=True).start()
            threading.Thread(target=pump, daemon=True).start()


def hold_start():
    global hold_on, state
    del hold_buf[:]
    hold_on = True
    state = "hearing"
    ensure_pump()
    return {"ok": True}


def hold_stop():
    global hold_on, state
    time.sleep(0.15)  # the last word
    hold_on = False
    fake = os.path.join(DIR, "listen-fake.txt")
    if os.path.exists(fake):
        with open(fake, encoding="utf-8-sig") as f:
            t = f.read().strip()
        os.remove(fake)
        return {"text": t, "reason": "ok"}
    if not hold_buf:
        return {"text": "", "reason": "silence"}
    audio = np.concatenate(list(hold_buf)).astype(np.float32)
    del hold_buf[:]
    if len(audio) < RATE * 0.5:
        return {"text": "", "reason": "short"}
    state = "thinking"
    try:
        t = time.time()
        text = transcribe(audio)
        log("hold: %.1fs audio in %.1fs: %r" % (len(audio) / RATE, time.time() - t, text))
        return {"text": text, "reason": "ok" if text else "silence"}
    except Exception as e:
        log("hold error: %r" % e)
        return {"text": "", "reason": "error"}
    finally:
        state = "idle"


def talk(wait, maxlen):
    """Tap to talk: open the mic now, stop by itself after a pause in speech. /talk/stop ends it early, /cancel drops it."""
    global talk_on, state
    fake = os.path.join(DIR, "listen-fake.txt")  # test seam
    if os.path.exists(fake):
        with open(fake, encoding="utf-8-sig") as f:
            t = f.read().strip()
        os.remove(fake)
        time.sleep(1.5)
        return {"text": t, "reason": "ok"}
    if talk_on or hold_on:
        return {"text": "", "reason": "busy"}
    del hold_buf[:]
    pause = float(cfg().get("pauseSecs", 1.3))
    if cfg().get("talkPauseSend", False):  # HIDE-1 batch, Dec 21: opt-in, a pause after speech sends it; a tap still sends at once
        pause, maxlen = min(10.0, max(0.8, float(cfg().get("talkPauseSecs", 2)))), min(max(float(maxlen), 45.0), float(cfg().get("talkMaxSecs", 50)))
    elif cfg().get("talkUntilStop", True):  # Dec 18 (the user): like Claude's, keep listening until the end tap; a pause never sends
        # VOICESEND-1: was max(maxlen, 65). 65 s of audio + 6-11 s transcription ran past KotoneStage's 70 s
        # request timeout, so the stage saw "offline" and the words were thrown away (12-18 22:10, 12-19 08:24).
        pause, maxlen = 1e9, min(max(float(maxlen), 45.0), float(cfg().get("talkMaxSecs", 50)))
    T.update(n=0, loud=0, quiet=0, spoke=False, wait=wait, max=maxlen, cancelled=False, pause=pause)
    talk_evt.clear()
    talk_on = True
    ensure_pump()
    talk_evt.wait(maxlen + 10)
    talk_on = False
    audio = np.concatenate(list(hold_buf)).astype(np.float32) if hold_buf else np.zeros(0, np.float32)
    del hold_buf[:]
    if T.get("cancelled"):
        state = "idle"
        log("talk: cancelled after %.1fs" % (T.get("n", 0) * 0.03))  # VOICESEND-1: drops were invisible in listen.log
        return {"text": "", "reason": "cancel"}
    if not T.get("spoke") or len(audio) < RATE * 0.4:
        state = "idle"
        log("talk: nothing heard (%.1fs, %d loud blocks, peak %.3f)" % (T.get("n", 0) * 0.03, T.get("loud", 0), float(np.abs(audio).max()) if len(audio) else 0.0))  # VOICESEND-1
        return {"text": "", "reason": "silence"}
    state = "thinking"
    try:
        t = time.time()
        text = transcribe(audio)
        log("talk: %.1fs audio in %.1fs (peak %.3f, voiced %.1fs): %r" % (len(audio) / RATE, time.time() - t, float(np.abs(audio).max()), voiced_secs(audio), text))  # ALWAYSLISTEN-1
        return {"text": text, "reason": "ok" if text else "silence"}
    except Exception as e:
        log("talk error: %r" % e)
        return {"text": "", "reason": "error"}
    finally:
        state = "idle"


def wake_poll():
    global last_poll
    last_poll = time.time()
    fake = os.path.join(DIR, "wake-fake.txt")  # test seam
    if os.path.exists(fake):
        with open(fake, encoding="utf-8-sig") as f:
            wake_fake.append(f.read().strip())
        os.remove(fake)
        return {"event": "woke"}
    if wake_fake:
        time.sleep(1.2)
        return {"event": "text", "text": wake_fake.pop()}
    if not cfg().get("wake", False):
        time.sleep(2)
        return {"event": "off"}
    ensure_pump()
    try:
        e = events.get(timeout=25)
    except queue.Empty:
        return {"event": "none"}
    last_poll = time.time()
    return {"event": e[0], "text": e[1] if len(e) > 1 else ""}


def wake_file(path, word):
    """Test: run a wav file through the wake word logic exactly as the mic would."""
    import wave
    with wave.open(path, "rb") as wf:
        sr, ch = wf.getframerate(), wf.getnchannels()
        a = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        a = a.reshape(-1, ch).mean(axis=1)
    if sr != RATE:
        a = np.interp(np.arange(0, len(a), sr / RATE), np.arange(len(a)), a).astype(np.float32)
    a = np.concatenate([np.zeros(RATE // 2, np.float32) + 0.001, a, np.zeros(RATE * 3, np.float32) + 0.001])
    got = []
    w = Wake(got.append, word)
    for i in range(0, len(a) - BLOCK, BLOCK):
        w.feed(a[i:i + BLOCK])
    return [list(g) for g in got]


# ---- live text: GET /talk/partial?gen=<n> -> {"gen", "text", "final"} ----
# One session = one /talk, one hold, or one wake command. `gen` goes up by one when a session starts.
# While it records, a single worker re-reads the audio so far with a small model (beam 1, one thread) and
# keeps the newest text here. When the session ends, `final` is true and `text` is the session's real result.
P = {"gen": 0, "text": "", "final": True, "kind": "", "src": None, "word": None, "log": [], "t0": 0.0, "off": False}
P_EVERY = 0.6
p_lock = threading.Lock()
p_evt = threading.Event()
p_alive = False
p_hold_gen = 0


def p_begin(kind, src=None, word=None):
    global p_alive
    prefetch_big()  # MEMDIET-1: a wake word, hold, talk or /listen is about to need small.en
    with p_lock:
        P["gen"] += 1
        P.update(text="", final=False, kind=kind, src=src, word=word, log=[], t0=time.time())
        g = P["gen"]
        start = not p_alive
        p_alive = True
    if start:
        threading.Thread(target=p_worker, daemon=True).start()
    p_evt.set()
    return g


def p_end(g, text):
    with p_lock:
        if P["gen"] == g and not P["final"]:
            P.update(text=text or "", final=True, src=None)


def p_get(n=None):
    with p_lock:
        g = P["gen"]
        if n is not None and n != g:
            return {"gen": n, "text": "", "final": n < g}
        return {"gen": g, "text": P["text"], "final": P["final"]}


def p_live(kind):
    if kind == "talk":
        return talk_on and bool(T.get("spoke"))
    if kind == "hold":
        return hold_on
    if kind == "listen":
        return state == "hearing"
    return kind == "wake"


_pm = {}


def p_model():
    """settings listen.partialModel (default tiny.en). Same name as the wake model: that one is shared.
    Only models already on this PC are used; anything else falls back to the wake model."""
    name = P.get("model") or cfg().get("partialModel", "tiny.en")
    if name == cfg().get("wakeModel", "base.en"):
        return tiny()
    if name not in _pm:
        try:
            from faster_whisper import WhisperModel
            t = time.time()
            _pm[name] = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=int(cfg().get("partialThreads", 1)), local_files_only=True)
            log("partial model %s loaded in %.1fs" % (name, time.time() - t))
        except Exception as e:
            log("partial model %s: %r" % (name, e))
            _pm[name] = None
    return _pm[name] or tiny()


def p_text(audio, word=None):
    hot = hot_of(word)
    cap = int(len(audio) / RATE * 5) + 16  # a pass can never run away: about twice the tokens real speech needs
    with _using("part", "wake"):  # MEMDIET-1 (p_model may be the shared wake model)
        segs, _ = p_model().transcribe(lift(audio), language="en", beam_size=1, temperature=0.0, max_new_tokens=cap, vad_filter=True, condition_on_previous_text=False, without_timestamps=True, hotwords=hot)
        parts = [s.text.strip() for s in segs if seg_ok(s)]  # ALWAYSLISTEN-1
    text = " ".join(p for p in parts if p).strip()
    if text.lower() in JUNK:
        return ""
    if word:
        text = wake_split(text, word) or ""
    return text


def p_worker():
    """The only thread that makes partial text. One pass at a time; a slow pass makes the next one wait."""
    seen = (0, 0)
    while True:
        try:
            with p_lock:
                g, final, kind, src, word = P["gen"], P["final"], P["kind"], P["src"], P["word"]
            if final or src is None or P["off"]:
                p_evt.wait(2)
                p_evt.clear()
                continue
            if not p_live(kind):
                time.sleep(0.1)
                continue
            chunks = list(src())
            n = sum(len(c) for c in chunks)
            if n < RATE * 0.8 or seen == (g, n):
                time.sleep(0.1)
                continue
            seen = (g, n)
            t = time.time()
            text = p_text(np.concatenate(chunks).astype(np.float32), word)
            dt = time.time() - t
            with p_lock:
                if P["gen"] == g and not P["final"] and text and p_live(kind):
                    P["text"] = text
                    P["log"].append([round(time.time() - P["t0"], 2), round(dt, 2), text])
            time.sleep(max(0.05, P_EVERY - dt, dt * 0.5))  # never busier than two thirds of one core
        except Exception as e:
            log("partial error: %r" % e)
            time.sleep(1)


def p_fake(g):
    """With the listen-fake.txt seam there is no audio: show its words one by one instead."""
    try:
        with open(os.path.join(DIR, "listen-fake.txt"), encoding="utf-8-sig") as f:
            words = f.read().strip().split()
    except Exception:
        return

    def run():
        for k in range(1, len(words) + 1):
            time.sleep(min(0.25, 1.2 / max(1, len(words))))
            with p_lock:
                if P["gen"] != g or P["final"]:
                    return
                P["text"] = " ".join(words[:k])
    threading.Thread(target=run, daemon=True).start()


# ---- VOICESEND-1: feedback status, GET /status -> {"gen","phase","kind","text","reason","where","age"} ----
# phase: idle | listening | hearing | thinking | heard | nothing | sending | sent | failed
# The ears set listening..heard/nothing; KotoneStage reports sending/sent/failed with GET /status/sent.
V = {"gen": 0, "phase": "idle", "kind": "", "text": "", "reason": "", "where": "", "t": 0.0}
v_lock = threading.Lock()


def vset(**kw):
    with v_lock:
        V.update(kw)
        V["t"] = time.time()


def v_begin(kind, g):
    vset(gen=g, phase="listening", kind=kind, text="", reason="", where="")


def v_end(g, r):
    with v_lock:
        if V["gen"] != g:
            return
    t = (r or {}).get("text", "") or ""
    if t.strip():
        vset(phase="heard", text=t.strip(), reason="ok")
    else:
        vset(phase="nothing", text="", reason=(r or {}).get("reason", "") or "silence")


def v_get():
    with v_lock:
        out = dict(V)
    if out["phase"] == "listening":  # live sub-state from the mic loop
        out["phase"] = {"hearing": "hearing", "thinking": "thinking"}.get(state, "listening")
        pg = p_get(out["gen"])
        if pg.get("text"):
            out["text"] = pg["text"]
    out["age"] = round(time.time() - out.pop("t"), 2)
    return out


def v_sent(qs):
    """GET /status/sent?phase=sending|sent|failed&where=<chat>&why=<reason>  (from KotoneStage)."""
    ph = qs.get("phase", ["sent"])[0]
    if ph not in ("sending", "sent", "failed"):
        ph = "sent"
    kw = dict(phase=ph, where=qs.get("where", [""])[0][:120])
    if ph == "failed":
        kw["reason"] = qs.get("why", [""])[0][:200]
    if "text" in qs:
        kw["text"] = qs["text"][0][:2000]
    vset(**kw)
    return v_get()


def p_talk(wait, maxlen):
    if talk_on or hold_on:
        return talk(wait, maxlen)
    g = p_begin("talk", lambda: hold_buf)
    v_begin("talk", g)  # VOICESEND-1
    p_fake(g)
    r = {}
    try:
        r = talk(wait, maxlen)
        return r
    finally:
        p_end(g, r.get("text", ""))
        v_end(g, r)


def p_hold_start():
    global p_hold_gen
    p_hold_gen = p_begin("hold", lambda: hold_buf)
    v_begin("hold", p_hold_gen)  # VOICESEND-1
    p_fake(p_hold_gen)
    return hold_start()


def p_hold_stop():
    r = {}
    try:
        r = hold_stop()
        return r
    finally:
        p_end(p_hold_gen, r.get("text", ""))
        v_end(p_hold_gen, r)


def p_cancel():
    with p_lock:
        if not P["final"]:
            P.update(text="", final=True, src=None)


# ---- test seam (only with KOTONE_NO_MIC=1): a wav file plays the microphone, at real time ----
_feed = {"wav": None}


class _FeedStream:
    def __init__(self, device=None, channels=1, samplerate=48000, blocksize=1440, dtype="float32", callback=None, **k):
        import wave
        path = _feed["wav"]
        if not path:
            raise sd.PortAudioError("KOTONE_NO_MIC")
        with wave.open(path, "rb") as wf:
            sr, ch = wf.getframerate(), wf.getnchannels()
            a = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        if ch > 1:
            a = a.reshape(-1, ch).mean(axis=1)
        if sr != samplerate:
            a = np.interp(np.arange(0, len(a), sr / float(samplerate)), np.arange(len(a)), a).astype(np.float32)
        self.a = np.concatenate([np.zeros(int(samplerate * 0.3), np.float32) + 0.001, a])
        self.block, self.secs, self.cb, self.stop = int(blocksize), blocksize / float(samplerate), callback, threading.Event()

    def __enter__(self):
        def run():
            t0, i = time.time(), 0
            while not self.stop.is_set():
                b = self.a[i * self.block:(i + 1) * self.block]
                if len(b) < self.block:  # after the file: room noise until the session closes the mic
                    b = np.zeros(self.block, np.float32) + 0.001
                self.cb(b.reshape(-1, 1), self.block, None, None)
                i += 1
                d = t0 + i * self.secs - time.time()
                if d > 0:
                    time.sleep(d)
        threading.Thread(target=run, daemon=True).start()
        return self

    def __exit__(self, *a):
        self.stop.set()


if os.environ.get("KOTONE_NO_MIC") == "1":
    sd.InputStream = _FeedStream


def p_test(path, mode, partial, secs, name=None):
    if os.environ.get("KOTONE_NO_MIC") != "1":
        return {"error": "test only"}
    if talk_on or hold_on or _feed["wav"]:
        return {"error": "busy"}
    import wave
    with wave.open(path, "rb") as wf:
        dur = wf.getnframes() / float(wf.getframerate())
    _feed["wav"], P["off"], P["model"] = path, not partial, name
    t0, c0 = time.time(), time.process_time()
    try:
        if mode == "wake":  # needs settings listen.wake true; run it last (the wake mic stays open 40 s)
            while not events.empty():
                events.get_nowait()
            r = {"reason": wake_poll().get("event")}
            r["text"] = wake_poll().get("text", "") if r["reason"] == "woke" else ""
        elif mode == "hold":
            p_hold_start()
            time.sleep(secs or dur + 0.5)
            r = dict(p_hold_stop())
        else:
            r = dict(p_talk(7, 45))
        with p_lock:
            r.update(gen=P["gen"], partials=list(P["log"]))
        r.update(wav_secs=round(dur, 2), wall=round(time.time() - t0, 2), cpu=round(time.process_time() - c0, 2))
        return r
    finally:
        _feed["wav"], P["off"], P["model"] = None, False, None
        globals()["hold_on"] = False


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        if u.path == "/listen":
            out = json.dumps(listen(float(qs.get("wait", ["6"])[0]), float(qs.get("max", ["30"])[0])))
        elif u.path == "/talk":
            out = json.dumps(p_talk(float(qs.get("wait", ["7"])[0]), float(qs.get("max", ["45"])[0])))
        elif u.path == "/talk/partial":
            try:
                n = int(qs["gen"][0]) if "gen" in qs else None
            except ValueError:
                n = None
            out = json.dumps(p_get(n))
        elif u.path == "/talk/partial/test":
            try:
                out = json.dumps(p_test(qs["wav"][0], qs.get("mode", ["talk"])[0], qs.get("partial", ["1"])[0] != "0", float(qs.get("secs", ["0"])[0]), qs.get("model", [None])[0]))
            except Exception as e:
                out = json.dumps({"error": repr(e)})
        elif u.path == "/talk/stop":
            globals()["talk_on"] = False
            talk_evt.set()
            out = "ok"
        elif u.path == "/cancel":
            cancel.set()
            globals()["hold_on"] = False
            if talk_on:
                T["cancelled"] = True
                globals()["talk_on"] = False
                talk_evt.set()
            p_cancel()
            out = "ok"
        elif u.path == "/hold/start":
            out = json.dumps(p_hold_start())
        elif u.path == "/hold/stop":
            out = json.dumps(p_hold_stop())
        elif u.path == "/wake":
            out = json.dumps(wake_poll())
        elif u.path == "/wake/test":
            try:
                # word=<name> tests that name plus "anima", exactly like the mic path; without it the saved settings decide
                out = json.dumps(wake_file(qs["wav"][0], wake_words(qs.get("word", [""])[0])))
            except Exception as e:
                out = json.dumps({"error": repr(e)})
        elif u.path == "/always":  # ALWAYSLISTEN-1
            out = json.dumps(always_get())
        elif u.path == "/always/send":
            out = json.dumps(always_send(float(qs.get("wait", ["8"])[0])))
        elif u.path == "/always/clear":
            out = json.dumps(always_clear())
        elif u.path == "/always/feed" and os.environ.get("KOTONE_NO_MIC") == "1":  # test seam: the wav that plays the mic
            _feed["wav"] = qs.get("wav", [None])[0]
            out = "ok"
        elif u.path == "/live":  # LIVEBARS-1
            out = json.dumps(live_get())
        elif u.path == "/state":
            out = state
        elif u.path == "/status":  # VOICESEND-1: feedback for the box
            out = json.dumps(v_get())
        elif u.path == "/status/sent":  # VOICESEND-1: the stage reports sending / sent / failed
            out = json.dumps(v_sent(qs))
        elif u.path == "/mics":  # names for the settings page
            names = []
            try:
                apis = sd.query_hostapis()
                for d in sd.query_devices():
                    n = d["name"]
                    if d["max_input_channels"] > 0 and "WASAPI" in apis[d["hostapi"]]["name"] and n not in names:
                        names.append(n)
            except Exception as e:
                log("mics list: %s" % e)
            out = json.dumps(names)
        else:
            out = "ok"
        b = out.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        try:
            self.wfile.write(b)
        except Exception:
            pass


if __name__ == "__main__":
    threading.Thread(target=_janitor, daemon=True).start()  # MEMDIET-1: no start-up warm-up of small.en any more (prefetch on first use)
    log("listening on %d" % PORT)
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
