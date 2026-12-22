"""
listen_server.py - Kotone's ears. Local, free speech-to-text (faster-whisper on the CPU).
KotoneStage asks  GET http://127.0.0.1:8769/listen?wait=6&max=30  when Kotone finishes speaking.
It opens the mic, waits up to `wait` seconds for you to start talking, records until she pauses,
and answers {"text": "...", "reason": "ok|silence|cancelled|error"}.
GET /cancel stops the current listen.  GET /state -> idle|waiting|hearing|thinking.  GET /health -> ok.
The mic is only open during a listen. Settings: settings.json "listen": {"mic": "", "model": "small.en"} (mic = part of a device name, empty = default device).

Hold to talk:  GET /hold/start opens the mic, GET /hold/stop closes it and answers {"text": "..."}.
Wake word:     GET /wake (long poll, KotoneStage keeps asking while the wake word is switched on) answers
               {"event": "woke"} the moment it hears "Hey <wakeWord>", then {"event": "text", "text": "..."} with what was said
               after it, or {"event": "none"}. The mic stays open only while something keeps polling /wake and
               settings.json listen.wake is true. Speech that does not start with the wake word is thrown away unread:
               only its first two seconds go through a tiny model to look for the word.
"""
import json, os, sys, threading, time, queue
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
import numpy as np
import sounddevice as sd

DIR = os.path.dirname(os.path.abspath(__file__))
RATE = 16000
BLOCK = 480  # 30 ms
state = "idle"
cancel = threading.Event()
busy = threading.Lock()
_model = None
_model_name = None
_good = None


def log(m):
    os.makedirs(os.path.join(DIR, "logs"), exist_ok=True)
    try:
        with open(os.path.join(DIR, "logs", "listen.log"), "a", encoding="utf-8") as f:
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
    if not want:
        return [None]
    try:
        apis = sd.query_hostapis()
        devs = sd.query_devices()
        rank = lambda i: next((k for k, w in enumerate(("WASAPI", "DirectSound", "MME")) if w in apis[devs[i]["hostapi"]]["name"]), 9)
        for i in sorted(range(len(devs)), key=rank):
            if rank(i) < 9 and devs[i]["max_input_channels"] > 0 and want.lower() in devs[i]["name"].lower():
                out.append(i)
    except Exception as e:
        log("mics: %s" % e)
    return out + [None]


def model():
    global _model, _model_name
    name = cfg().get("model", "small.en")
    if _model is None or _model_name != name:
        from faster_whisper import WhisperModel
        t = time.time()
        _model = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4)
        _model_name = name
        log("model %s loaded in %.1fs" % (name, time.time() - t))
    return _model


def record(wait, maxlen):
    """Returns (audio float32 or None, reason). Tries each matching mic until one opens."""
    global _good
    last = None
    want = cfg().get("mic", "")
    cands = mics(want)
    if _good and _good[0] == want and _good[1] in cands:  # the one that opened last time goes first
        cands = [_good[1]] + [d for d in cands if d != _good[1]]
    for dev in cands:
        try:
            out = record_on(dev, wait, maxlen)
            _good = (want, dev)
            return out
        except sd.PortAudioError as e:
            last = e
            log("mic %s would not open: %s" % (dev, str(e)[:80]))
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
    return np.concatenate(chunks).astype(np.float32), "ok"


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
        segs, _ = model().transcribe(audio, language="en", beam_size=3, vad_filter=True, condition_on_previous_text=False, without_timestamps=True)
        parts = [s.text.strip() for s in segs if s.no_speech_prob < 0.6 and s.avg_logprob > -1.1]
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
        busy.release()


def transcribe(audio, small=False, word=None):
    hot = word.capitalize() if word else None  # helps it spell the wake name
    if small:
        m = tiny()
        segs, _ = m.transcribe(audio, language="en", beam_size=1, vad_filter=False, condition_on_previous_text=False, without_timestamps=True, hotwords=hot)
        return " ".join(s.text.strip() for s in segs).strip()
    segs, _ = model().transcribe(audio, language="en", beam_size=3, vad_filter=True, condition_on_previous_text=False, without_timestamps=True, hotwords=hot)
    parts = [s.text.strip() for s in segs if s.no_speech_prob < 0.6 and s.avg_logprob > -1.1]
    text = " ".join(p for p in parts if p).strip()
    return "" if text.lower() in JUNK else text


_tiny = None


def tiny():
    global _tiny
    if _tiny is None:
        from faster_whisper import WhisperModel
        t = time.time()
        _tiny = WhisperModel(cfg().get("wakeModel", "base.en"), device="cpu", compute_type="int8", cpu_threads=2)
        log("wake model loaded in %.1fs" % (time.time() - t))
    return _tiny


HEYS = {"hey", "hay", "hi", "he", "eh", "a", "ay", "aye", "yo", "hate", "okay", "ok", "hei", "heya"}


def wake_split(text, word):
    """If `text` starts with "hey <word>" (loosely spelled), returns what follows it. Otherwise None."""
    import re, difflib
    toks = list(re.finditer(r"[A-Za-z']+", text))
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
    for k in (1, 2):  # "hey nova" or "hey, no va"
        if len(toks) > k - 1 + 1:
            cand = "".join(t.group().lower() for t in toks[1:1 + k]).replace("'s", "").strip("'")
            if cand == w or (len(cand) >= 3 and difflib.SequenceMatcher(None, cand, w).ratio() >= 0.7):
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
            self.pre[:] = self.pre[-12:]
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
                txt = transcribe(head, small=True, word=self.word)
                rest = wake_split(txt, self.word)
                if rest is None:
                    self.mode = "skip"
                    self.chunks = []
                else:
                    log("wake word in %.2fs: %r" % (time.time() - t, txt))
                    self.mode, self.woke_n, self.cmd = "woke", self.n, False
                    self.out(("woke",))
            return
        # woke: record what follows until a pause
        since = (self.n - self.woke_n) * 0.03
        if loud and since > 0.2:
            self.cmd = True
        done = (self.cmd and self.quiet_run * 0.03 >= self.pause and since > 0.8) or (not self.cmd and since > 5.0) or self.n * 0.03 > 32
        if done:
            audio = np.concatenate(self.chunks).astype(np.float32)
            self.reset()
            t = time.time()
            full = transcribe(audio, word=self.word)
            rest = wake_split(full, self.word)
            text = rest if rest is not None else full
            import re
            text = re.sub(r"^\W*(hey|hay|hi)\W+\w+\W+", "", text, flags=re.I) if rest is None and re.match(r"^\W*(hey|hay|hi)\b", text, re.I) else text
            log("after wake word, %.1fs audio in %.1fs: %r" % (len(audio) / RATE, time.time() - t, text))
            self.out(("text", text.strip()))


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


def pump():
    """Owns the mic while hold-to-talk or the wake word needs it, then lets go of it."""
    global pump_alive, state, _good
    try:
        want = cfg().get("mic", "")
        cands = mics(want)
        if _good and _good[0] == want and _good[1] in cands:
            cands = [_good[1]] + [d for d in cands if d != _good[1]]
        for dev in cands:
            q = queue.Queue()
            try:
                with sd.InputStream(device=dev, channels=1, samplerate=RATE * 3, blocksize=BLOCK * 3, dtype="float32", callback=lambda i, f, t, s: q.put(i[:, 0].copy())):
                    _good = (want, dev)
                    log("mic open (%s)" % ("hold" if hold_on else "wake word"))
                    wake = Wake(events.put, str(cfg().get("wakeWord", "anima")), float(cfg().get("pauseSecs", 1.3)))
                    while hold_on or talk_on or wake_wanted():
                        try:
                            b = q.get(timeout=0.2)
                        except queue.Empty:
                            continue
                        b = b[:len(b) // 3 * 3].reshape(-1, 3).mean(axis=1)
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
                        wake.feed(b)
                        state = "hearing" if wake.mode == "woke" else "idle"
                    log("mic closed")
                    return
            except sd.PortAudioError as e:
                log("mic %s would not open: %s" % (dev, str(e)[:80]))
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
    T.update(n=0, loud=0, quiet=0, spoke=False, wait=wait, max=maxlen, cancelled=False, pause=float(cfg().get("pauseSecs", 1.3)))
    talk_evt.clear()
    talk_on = True
    ensure_pump()
    talk_evt.wait(maxlen + 10)
    talk_on = False
    audio = np.concatenate(list(hold_buf)).astype(np.float32) if hold_buf else np.zeros(0, np.float32)
    del hold_buf[:]
    if T.get("cancelled"):
        state = "idle"
        return {"text": "", "reason": "cancel"}
    if not T.get("spoke") or len(audio) < RATE * 0.4:
        state = "idle"
        return {"text": "", "reason": "silence"}
    state = "thinking"
    try:
        t = time.time()
        text = transcribe(audio)
        log("talk: %.1fs audio in %.1fs: %r" % (len(audio) / RATE, time.time() - t, text))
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


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        if u.path == "/listen":
            out = json.dumps(listen(float(qs.get("wait", ["6"])[0]), float(qs.get("max", ["30"])[0])))
        elif u.path == "/talk":
            out = json.dumps(talk(float(qs.get("wait", ["7"])[0]), float(qs.get("max", ["45"])[0])))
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
            out = "ok"
        elif u.path == "/hold/start":
            out = json.dumps(hold_start())
        elif u.path == "/hold/stop":
            out = json.dumps(hold_stop())
        elif u.path == "/wake":
            out = json.dumps(wake_poll())
        elif u.path == "/wake/test":
            try:
                out = json.dumps(wake_file(qs["wav"][0], qs.get("word", [str(cfg().get("wakeWord", "anima"))])[0]))
            except Exception as e:
                out = json.dumps({"error": repr(e)})
        elif u.path == "/state":
            out = state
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
    threading.Thread(target=lambda: (time.sleep(1), model()), daemon=True).start()  # warm up
    log("listening on 8769")
    ThreadingHTTPServer(("127.0.0.1", 8769), H).serve_forever()
