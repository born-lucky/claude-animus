"""Synthesizes sounds/popup.wav: a short, cute two-note bell chime + sparkle (pure numpy, no samples).
Generated from scratch, so it is ours to share (CC0). Replace sounds/popup.wav with any WAV you like.
Usage: python tools/make_popup.py"""
import os, wave
import numpy as np

SR = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'sounds', 'popup.wav')

def bell(freq, dur, t0, amp, total):
    out = np.zeros(total)
    n = int(dur * SR); t = np.arange(n) / SR
    # inharmonic partials give a glassy bell / celesta colour
    sig = sum(a * np.sin(2 * np.pi * freq * r * t) * np.exp(-t * d) for r, a, d in
              [(1, 1.0, 6), (2.0, 0.45, 9), (3.01, 0.22, 13), (4.17, 0.12, 18), (5.43, 0.06, 24)])
    sig *= np.minimum(1, t / 0.003)  # click-free attack
    i = int(t0 * SR); out[i:i + n] += amp * sig[: total - i]
    return out

total = int(0.9 * SR)
rng = np.random.default_rng(7)
x = bell(1318.5, 0.85, 0.00, 0.55, total)   # E6
x += bell(1975.5, 0.75, 0.085, 0.50, total)  # B6
for k in range(9):                            # tiny sparkle on top
    x += bell(rng.uniform(2600, 4200), 0.25, 0.10 + k * 0.035, 0.05, total)
fade = int(0.25 * SR); x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
x *= 0.8 / np.abs(x).max()
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with wave.open(OUT, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((x * 32767).astype('<i2').tobytes())
print('wrote', os.path.normpath(OUT), '%.2fs' % (total / SR))
