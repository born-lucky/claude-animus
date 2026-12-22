"""Renders a few voice-blend samples to samples/*.wav so you can pick one for voice.json.
Usage (from the repo folder): .venv\\Scripts\\python tools\\voice_samples.py
Kokoro voice names: https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md"""
import os, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
M = os.environ.get('KOTONE_MODELS') or os.path.join(ROOT, 'models')
k = Kokoro(os.path.join(M, 'kokoro-v1.0.onnx'), os.path.join(M, 'voices-v1.0.bin'))
out = os.path.join(ROOT, 'samples'); os.makedirs(out, exist_ok=True)
V = {  # name: (voice mix, pitch, speed)
 'light_1': ({'af_heart': .5, 'af_bella': .3, 'af_nicole': .2}, 1.06, 1.05),
 'light_2': ({'af_bella': .5, 'af_kore': .3, 'af_sarah': .2}, 1.02, 1.0),
 'light_3': ({'af_heart': .4, 'af_sky': .3, 'af_nova': .3}, 1.08, 1.07),
 'light_4': ({'af_aoede': .5, 'af_nicole': .3, 'af_heart': .2}, 1.03, 0.97),
}
for i, (name, (mix, p, s)) in enumerate(V.items(), 1):
    st = sum(k.get_voice_style(n) * w for n, w in mix.items())
    a, sr = k.create(f"Voice {i}. Hi! It's me, Kotone. Your build passed, and I'm so proud of you. Ready for the next one?", voice=st, speed=s / p, lang='en-us')
    a = np.interp(np.arange(0, len(a), p), np.arange(len(a)), a).astype(np.float32)
    sf.write(os.path.join(out, name + '.wav'), a, sr)
    print('wrote', name, mix, 'pitch', p, 'speed', s)
