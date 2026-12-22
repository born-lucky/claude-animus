// FASTEARS-1: Anima's ears transcribe on the NVIDIA GPU instead of the CPU (measured on the PC: 7.7 s of speech in
// 0.30 s on CUDA vs 1.54 s on the CPU, same words). Falls back to the CPU by itself if CUDA can't load.
// Needs cuBLAS + cuDNN DLLs in %USERPROFILE%\kotone\cuda-libs (uv pip install --target <that> nvidia-cublas-cu12 "nvidia-cudnn-cu12==9.*").
// In a game (:8768/game = 1) the GPU model is freed and the CPU answers until the game ends.
// Settings (settings.json "listen"): gpu (default true) for the command model; gpuWake (default false) for the always-on wake model.
// Idempotent:  node patch-ears.mjs <path to listen_server.py> [--check]     backup: listen_server.before-fastears.py
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
const f = process.argv[2]; const check = process.argv.includes('--check')
if (!f || !existsSync(f)) { console.error('usage: node patch-ears.mjs <listen_server.py> [--check]'); process.exit(2) }
let s = readFileSync(f, 'utf8'); const MARK = 'FASTEARS-1'
if (check) { console.log(JSON.stringify({ patched: s.includes(MARK) })); process.exit(s.includes(MARK) ? 0 : 1) }
if (s.includes(MARK)) { console.log(JSON.stringify({ ok: true, already: true })); process.exit(0) }
const rep = (a, b, what) => { if (!s.includes(a)) { console.error('anchor not found: ' + what); process.exit(3) } s = s.replace(a, b) }
const helper = `

# ${MARK}: Whisper on the GPU when it can load there (cuBLAS/cuDNN from ~/kotone/cuda-libs), else the CPU as before.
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
`
rep('\n\ndef model():\n', helper + '\n\ndef model():\n', 'def model')
rep('    with _load_big:\n        if _model is None or _model_name != name:', '    with _load_big:\n        if cfg().get("gpu", True) is not False and _ingame():  # ' + MARK + ' games: CPU only\n            return _for_game(name)\n        _cpu_m.clear()\n        if _model is None or _model_name != name:', 'model lock')
rep('_model = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4)', '_model = _whisper(name, 4, cfg().get("gpu", True) is not False)  # ' + MARK, 'big model')
rep('_tiny = WhisperModel(cfg().get("wakeModel", "base.en"), device="cpu", compute_type="int8", cpu_threads=2)', '_tiny = _whisper(cfg().get("wakeModel", "base.en"), 2, cfg().get("gpuWake", False) is True)  # ' + MARK, 'wake model')
copyFileSync(f, f.replace(/\.py$/, '.before-fastears.py'))
writeFileSync(f, s)
console.log(JSON.stringify({ ok: true, file: f }))
