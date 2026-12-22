"""Anima voice server: OpenAI-compatible /v1/audio/speech on 127.0.0.1:8766 (the avatar app plays it).
Engine: Kokoro via kokoro-onnx (local, free, CPU). Voice settings in voice.json next to this file.
Model files (kokoro-v1.0.onnx, voices-v1.0.bin) live in models/ (install.ps1 downloads them),
or in the folder named by the KOTONE_MODELS environment variable."""
import io, json, os, re, threading
import numpy as np, soundfile as sf
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from kokoro_onnx import Kokoro
HERE = os.path.dirname(os.path.abspath(__file__))
M = os.environ.get('KOTONE_MODELS') or os.path.join(HERE, 'models')
k = Kokoro(os.path.join(M, 'kokoro-v1.0.onnx'), os.path.join(M, 'voices-v1.0.bin'))
lock = threading.Lock()
import subprocess, time
DUCK = os.path.join(HERE, 'bin', 'Duck.exe'); _duck = {'until': 0.0, 'timer': None}; _dl = threading.Lock()
def _restore():
    with _dl:
        if time.time() < _duck['until'] - 0.05:
            _duck['timer'] = threading.Timer(_duck['until'] - time.time(), _restore); _duck['timer'].start(); return
        _duck['timer'] = None
    if os.path.exists(DUCK): subprocess.Popen([DUCK, 'up'], creationflags=0x08000000)
def duck_for(seconds):
    c = cfg()
    if not c.get('duck', True) or not os.path.exists(DUCK): return
    with _dl:
        if _duck['timer'] is None:
            subprocess.Popen([DUCK, 'down', str(c.get('duck_level', 0.25))], creationflags=0x08000000)
        _duck['until'] = max(_duck['until'], time.time() + seconds + 1.5)
        if _duck['timer'] is None:
            _duck['timer'] = threading.Timer(seconds + 1.5, _restore); _duck['timer'].start()
def stage(text, secs):
    def go():
        try:
            import urllib.request
            urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8768/say', data=(f'{secs:.2f}\n' + text).encode('utf-8'), method='POST'), timeout=2)
        except Exception: pass
    threading.Thread(target=go, daemon=True).start()
def cfg():
    try: return json.load(open(os.path.join(HERE, 'voice.json'), encoding='utf-8'))
    except Exception: return {"mix": {"jf_alpha": 1.0}, "pitch": 0.96, "speed": 1.0}
def style(mix):
    return sum(k.get_voice_style(n) * w for n, w in mix.items())
def speak(text):
    try:  # game mode: KotoneStage says a full-screen game is in front -> stay silent, it keeps the line for later
        import urllib.request
        if urllib.request.urlopen('http://127.0.0.1:8768/game', timeout=0.4).read() == b'1':
            stage(text, 0.1); b = io.BytesIO(); sf.write(b, np.zeros(2400, np.float32), 24000, format='WAV', subtype='PCM_16'); return b.getvalue()
    except Exception: pass
    c = cfg(); p = float(c.get("pitch", 1.0))
    with lock:
        a, sr = k.create(text, voice=style(c["mix"]), speed=float(c.get("speed", 1.0)) / p, lang="en-us")
    if p != 1.0:
        idx = np.arange(0, len(a), p); a = np.interp(idx, np.arange(len(a)), a).astype(np.float32)
    duck_for(len(a) / sr); stage(text, len(a) / sr)
    b = io.BytesIO(); sf.write(b, a, sr, format='WAV', subtype='PCM_16'); return b.getvalue()
class H(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype):
        self.send_response(code); self.send_header('Content-Type', ctype)
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self): self._send(204, b'', 'text/plain')
    def do_GET(self):
        if self.path.rstrip('/').endswith('/models'):
            return self._send(200, json.dumps({"object": "list", "data": [{"id": "kotone", "object": "model"}]}).encode(), 'application/json')
        if self.path.rstrip('/').endswith('/voices'):
            return self._send(200, json.dumps({"voices": [{"id": "kotone", "name": "Kotone"}]}).encode(), 'application/json')
        self._send(200, b'{"ok":true}', 'application/json')
    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0); raw = self.rfile.read(n)
        try: d = json.loads(raw or b'{}')
        except Exception: d = {}
        text = str(d.get('input') or d.get('text') or '').strip()
        if not text: return self._send(400, b'{"error":"no input"}', 'application/json')
        try: self._send(200, speak(text), 'audio/wav')
        except Exception as e: self._send(500, json.dumps({"error": str(e)}).encode(), 'application/json')
    def log_message(self, *a): pass
if __name__ == '__main__':
    print('Kotone voice server on http://127.0.0.1:8766', flush=True)
    ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('KOTONE_VOICE_PORT', 8766))), H).serve_forever()

