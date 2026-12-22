"""FASTEARS check: the same speech through the GPU and CPU models with the live ears' exact settings.
Usage: python test-gpu-ears.py <16 kHz mono wav> [model]. Prints text and time per path. Never opens the mic."""
import os, sys, time, wave
import numpy as np
libs = os.path.join(os.path.expanduser("~"), "kotone", "cuda-libs", "nvidia")
for sub in ("cublas", "cudnn", "cuda_nvrtc"):
    d = os.path.join(libs, sub, "bin")
    if os.path.isdir(d):
        os.add_dll_directory(d); os.environ["PATH"] = d + os.pathsep + os.environ["PATH"]
from faster_whisper import WhisperModel

def load(path):
    with wave.open(path) as w:
        assert w.getframerate() == 16000 and w.getnchannels() == 1, "need 16 kHz mono"
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    return a

def lift(audio):
    pk = float(np.percentile(np.abs(audio), 99.9))
    if 0.0005 < pk < 0.25:
        audio = np.clip(audio * (0.5 / pk), -1.0, 1.0).astype(np.float32)
    return audio

def run(m, audio, label, **kw):
    t = time.time(); segs, _ = m.transcribe(audio, language="en", condition_on_previous_text=False, without_timestamps=True, **kw); segs = list(segs)
    print("%-28s %.2fs %r" % (label, time.time() - t, " ".join(s.text.strip() for s in segs)))
    for s in segs:
        print("    seg lp=%.2f nsp=%.2f cr=%.2f" % (s.avg_logprob, s.no_speech_prob, s.compression_ratio))

audio = lift(load(sys.argv[1])); name = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith("--") else "small.en"
for dev, ct in (() if "--threads" in sys.argv else (("cuda", "float16"), ("cuda", "int8_float16"), ("cpu", "int8"))):
    m = WhisperModel(name, device=dev, compute_type=ct)
    m.transcribe(np.zeros(16000, dtype=np.float32), beam_size=1, language="en")
    run(m, audio, dev + "/" + ct + " live", beam_size=3, vad_filter=True, hotwords="Anima")
    run(m, audio, dev + "/" + ct + " no hotwords", beam_size=3, vad_filter=True)
    run(m, audio, dev + "/" + ct + " no vad", beam_size=3, vad_filter=False, hotwords="Anima")
    del m

# the live ears load the model on one thread and transcribe on HTTP handler threads: check that path too
if "--threads" in sys.argv:
    import threading
    m = WhisperModel(name, device="cuda", compute_type="float16")
    m.transcribe(np.zeros(16000, dtype=np.float32), beam_size=1, language="en")
    for i in range(3):
        th = threading.Thread(target=run, args=(m, audio, "cuda other thread %d" % i), kwargs=dict(beam_size=3, vad_filter=True, hotwords="Anima"))
        th.start(); th.join()
