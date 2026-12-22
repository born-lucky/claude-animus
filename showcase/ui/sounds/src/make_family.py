"""Animus sound family: original, synthesized from scratch (sine partials, filtered noise,
a generated room tail). No samples or recordings. CC0.

One key (D major, Dmaj9 colours: D E F# A B C#), one glass timbre, varied by role.
Run:  python3 make_family.py [out_dir] [sheet_dir]
Writes fx-*.wav (44.1 kHz, 16-bit, stereo) next to this folder, plus a measurement table.
     python3 make_family.py --check   (the first 27 must regenerate byte-identical; exit 0)
The extended voices (make_more) and the synthesized sleigh-bell winter variants come after make(), never before it.
"""
import json, os, sys
import numpy as np
from scipy.signal import butter, sosfilt

SR = 44100
rng = np.random.default_rng(1729)   # fixed seed: the same files every time

# ---------- notes (equal temperament, A4 = 440) ----------
def hz(name):
    names = {'C': -9, 'C#': -8, 'D': -7, 'D#': -6, 'E': -5, 'F': -4, 'F#': -3, 'G': -2, 'G#': -1, 'A': 0, 'A#': 1, 'B': 2}
    n, o = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[n] + 12 * (o - 4)) / 12)

def t_axis(dur):
    return np.arange(int(dur * SR)) / SR

def buf(dur):
    return np.zeros(int(dur * SR))

def place(dst, src, at):
    i = max(0, int(at * SR))
    if i >= len(dst): return dst
    n = min(len(src), len(dst) - i)
    seg = src[:n].copy()
    f = min(int(0.008 * SR), n)               # every voice releases smoothly: no step where it ends
    seg[n - f:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f))
    dst[i:i + n] += seg
    return dst

def attack_env(n, att):
    """raised-cosine attack (no click)"""
    e = np.ones(n)
    a = max(1, int(att * SR))
    a = min(a, n)
    e[:a] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, a))
    return e

# ---------- voices ----------
# glass partial ratios (a struck wine glass / glass bar: a little inharmonic) and their decay scale
GLASS = [(1.0, 1.0, 1.0), (2.005, 0.34, 0.62), (2.76, 0.16, 0.42), (4.07, 0.08, 0.28), (5.43, 0.035, 0.18)]
BELL = [(1.0, 1.0, 1.0), (2.0, 0.42, 0.7), (2.98, 0.2, 0.5), (4.16, 0.12, 0.33), (5.43, 0.06, 0.22), (6.8, 0.03, 0.14)]

def bell(f, dur, decay=0.35, att=0.003, partials=GLASS, bright=1.0, detune=0.0012):
    t = t_axis(dur)
    out = np.zeros_like(t)
    for r, a, d in partials:
        if f * r > 17000: continue
        ph = rng.uniform(0, 2 * np.pi)
        a2 = a * (bright ** (r - 1) if r > 1 else 1)
        # two slightly detuned copies: the slow beating that makes glass shimmer
        for dt in (-detune, detune):
            out += 0.5 * a2 * np.sin(2 * np.pi * f * r * (1 + dt) * t + ph) * np.exp(-t / (decay * d))
    return out * attack_env(len(t), att)

def drop(f0, f1, dur=0.09, sweep=0.03, decay=0.03, att=0.0015):
    """water-drop plink: a sine that glides up quickly, then rings briefly"""
    t = t_axis(dur)
    k = np.clip(t / sweep, 0, 1)
    f = f0 * (f1 / f0) ** (1 - (1 - k) ** 2)
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) + 0.18 * np.sin(2 * ph)
    return y * np.exp(-t / decay) * attack_env(len(t), att)

def noise(dur):
    return rng.standard_normal(int(dur * SR))

def bp(x, lo, hi, order=2):
    sos = butter(order, [lo, hi], btype='band', fs=SR, output='sos')
    return sosfilt(sos, x)

def hp(x, f, order=2):
    return sosfilt(butter(order, f, btype='high', fs=SR, output='sos'), x)

def lp(x, f, order=2):
    return sosfilt(butter(order, f, btype='low', fs=SR, output='sos'), x)

def sweep_noise(dur, f_from, f_to, q=0.6, curve=None, blocks=64):
    """airy whoosh: noise through a band-pass whose centre glides; overlap-added blocks"""
    n = int(dur * SR)
    x = noise(dur + 0.05)
    out = np.zeros(n)
    hop = max(1, n // blocks)
    win = np.hanning(hop * 2)
    for i in range(0, n, hop):
        k = i / n
        c = f_from * (f_to / f_from) ** k
        lo, hi = c * (1 - q / 2), min(c * (1 + q / 2), SR / 2 - 100)
        seg = bp(x[i:i + hop * 2 + 2048], lo, hi)[2048 // 2:][:hop * 2]
        seg = np.pad(seg, (0, hop * 2 - len(seg)))
        m = min(hop * 2, n - i)
        out[i:i + m] += (seg * win)[:m]
    env = curve(np.linspace(0, 1, n)) if curve else np.sin(np.pi * np.linspace(0, 1, n)) ** 2
    return out * env

def tick(dur=0.012, lo=3500, hi=9000):
    """crystal tap transient: a tiny burst of filtered noise"""
    t = t_axis(dur)
    return bp(noise(dur), lo, hi) * np.exp(-t / (dur / 4)) * attack_env(len(t), 0.0007)

def sparkle(dur, start, n=7, notes=('D7', 'E7', 'F#7', 'A7', 'B6', 'A6', 'F#6'), gain=0.3, spread=None):
    out = buf(dur)
    spread = spread or (dur * 0.5)
    for i in range(n):
        at = start + spread * (i / max(1, n - 1)) + rng.uniform(-0.006, 0.006)
        f = hz(notes[i % len(notes)])
        g = gain * rng.uniform(0.55, 1.0)
        place(out, bell(f, 0.16, decay=0.06, att=0.0012, bright=0.6) * g, at)
    return out

# ---------- room ----------
def make_ir(rt=0.55, length=0.9, pre=0.008, damp=5200, seed=0):
    r = np.random.default_rng(seed)
    n = int(length * SR)
    t = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-6.9 * t / rt)
    ir = lp(ir, damp)
    ir = hp(ir, 220)
    ir[: int(pre * SR)] = 0
    for d, g in ((0.011, 0.5), (0.017, 0.35), (0.023, 0.3), (0.031, 0.22)):   # early reflections
        ir[int(d * SR)] += g * (1 if r.random() > 0.5 else -1)
    return ir / np.sqrt(np.sum(ir ** 2))

IR_L, IR_R = make_ir(seed=11), make_ir(seed=23)
IR_SMALL_L, IR_SMALL_R = make_ir(rt=0.22, length=0.35, seed=5), make_ir(rt=0.22, length=0.35, seed=6)

def room(mono, wet=0.22, small=False, width=0.0008):
    from scipy.signal import fftconvolve
    irl, irr = (IR_SMALL_L, IR_SMALL_R) if small else (IR_L, IR_R)
    n = len(mono)
    wl = fftconvolve(mono, irl)[:n]
    wr = fftconvolve(mono, irr)[:n]
    # a hair of Haas width on the dry signal; mono-safe (sums cleanly)
    d = int(width * SR)
    dry_r = np.concatenate([np.zeros(d), mono[:n - d]]) if d else mono
    L = mono + wet * wl
    R = 0.92 * mono + 0.08 * dry_r + wet * wr
    return np.stack([L, R], 1)

def finish(st, fade=0.03, level_db=-18.0, peak_db=-1.0):
    """fade the tail to zero, normalise short-term loudness to the role's level, cap the peak"""
    n = len(st)
    f = int(fade * SR)
    st = st.copy()
    st[-f:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f)))[:, None]
    st[: 32] *= np.linspace(0, 1, 32)[:, None]            # belt and braces: never start on a step
    mono = st.mean(1)
    w = int(0.05 * SR)
    rms = np.sqrt(np.convolve(mono ** 2, np.ones(w) / w, 'same')).max()
    st *= 10 ** (level_db / 20) / max(rms, 1e-9)
    pk = np.abs(st).max()
    cap = 10 ** (peak_db / 20)
    if pk > cap: st *= cap / pk
    return st

# ---------- the family ----------
S = {}
LEVEL = {'whisper': -36.0, 'small': -22.0, 'medium': -19.0, 'big': -16.0}

def make():
    # hover: barely-there crystal kiss, high A
    y = buf(0.09)
    place(y, bell(hz('A6'), 0.09, decay=0.025, att=0.004, bright=0.4) * 0.8, 0.0)
    place(y, tick(0.008, 6000, 12000) * 0.15, 0.002)
    S['hover'] = finish(room(y, 0.05, small=True), 0.02, LEVEL['whisper'])

    # type: tiny keyclick of glass (rename / typing in Animus)
    y = buf(0.06)
    place(y, tick(0.01, 3000, 8000) * 0.7, 0.0)
    place(y, bell(hz('B6'), 0.06, decay=0.012, att=0.001, bright=0.3) * 0.35, 0.0)
    S['type'] = finish(room(y, 0.04, small=True), 0.015, LEVEL['whisper'] + 4)

    # tap: generic press. Locked to the old tap.wav timing: hit at ~7 ms, gone by 75 ms
    y = buf(0.095)
    place(y, drop(hz('F#5'), hz('D6'), 0.09, sweep=0.012, decay=0.018, att=0.0012), 0.002)
    place(y, tick(0.006, 4000, 10000) * 0.25, 0.002)
    S['tap'] = finish(np.stack([y, y * 0.97], 1), 0.02, LEVEL['small'])

    # chip / filter: crystal tap, one bright note with a tiny downward lean
    y = buf(0.2)
    place(y, tick(0.008) * 0.35, 0.0)
    place(y, bell(hz('E6'), 0.2, decay=0.07, att=0.0015, bright=0.8), 0.001)
    S['chip'] = finish(room(y, 0.12, small=True), 0.04, LEVEL['small'])

    # nav (section switch): a short airy swish lands on a glass note with its octave shimmer
    y = buf(0.34)
    place(y, sweep_noise(0.09, 2500, 6500, q=0.8) * 0.06, 0.0)
    place(y, bell(hz('A5'), 0.3, decay=0.11, att=0.003, bright=0.9) * 0.55, 0.045)
    place(y, bell(hz('D6'), 0.29, decay=0.13, att=0.003, bright=0.9) * 0.8, 0.07)
    S['nav'] = finish(room(y, 0.2), 0.06, LEVEL['medium'])

    # toggle on: two quick rising drops, D6 then A6 (a switch clicking into light)
    y = buf(0.26)
    place(y, drop(hz('A5'), hz('D6'), 0.1, sweep=0.015, decay=0.03), 0.0)
    place(y, bell(hz('A6'), 0.2, decay=0.06, att=0.002, bright=0.6) * 0.7, 0.05)
    S['toggle-on'] = finish(room(y, 0.15, small=True), 0.05, LEVEL['small'])

    # toggle off: the same pair falling, softer and duller
    y = buf(0.24)
    place(y, bell(hz('A5'), 0.12, decay=0.035, att=0.002, bright=0.5) * 0.7, 0.0)
    place(y, drop(hz('E5'), hz('D5'), 0.14, sweep=0.02, decay=0.04), 0.045)
    S['toggle-off'] = finish(room(lp(y, 3500), 0.12, small=True), 0.05, LEVEL['small'] - 2)

    # secondary button: one glass bell with a crystal edge
    y = buf(0.24)
    place(y, tick(0.007) * 0.3, 0.0)
    place(y, bell(hz('A5'), 0.24, decay=0.08, att=0.002, partials=BELL, bright=0.8), 0.001)
    S['secondary'] = finish(room(y, 0.15), 0.05, LEVEL['small'])

    # primary action: a struck Dmaj9 glass chord (D5 A5 E6), richer and a touch louder
    y = buf(0.4)
    place(y, tick(0.009) * 0.3, 0.0)
    for f, g, d, at in (('D5', 0.7, 0.16, 0.0), ('A5', 0.6, 0.14, 0.006), ('E6', 0.5, 0.11, 0.012), ('F#6', 0.22, 0.08, 0.016)):
        place(y, bell(hz(f), 0.4, decay=d, att=0.003, partials=BELL, bright=0.85) * g, at + 0.001)
    S['primary'] = finish(room(y, 0.24), 0.07, LEVEL['medium'])

    # send: an upward breath of air that lands on an F#-C# chime
    y = buf(0.5)
    place(y, sweep_noise(0.22, 700, 5200, q=0.9, curve=lambda k: np.sin(np.pi * k ** 0.8) ** 2 * k ** 0.6) * 0.12, 0.0)
    place(y, bell(hz('F#6'), 0.3, decay=0.12, att=0.002, bright=0.8) * 0.75, 0.19)
    place(y, bell(hz('C#7'), 0.28, decay=0.1, att=0.002, bright=0.7) * 0.5, 0.215)
    place(y, sparkle(0.5, 0.21, n=3, notes=('A7', 'F#7', 'E7'), gain=0.12, spread=0.08), 0.0)
    S['send'] = finish(room(y, 0.26), 0.08, LEVEL['medium'] + 1)

    # drop landed (a card reached Anima): a soft bloop into water, blooming into D-F#-A
    y = buf(0.42)
    place(y, drop(hz('D5'), hz('A5'), 0.13, sweep=0.03, decay=0.045), 0.0)
    for f, g, at in (('D6', 0.45, 0.035), ('F#6', 0.35, 0.06), ('A6', 0.3, 0.085)):
        place(y, bell(hz(f), 0.33, decay=0.09, att=0.003, bright=0.7) * g, at)
    S['drop'] = finish(room(y, 0.25), 0.07, LEVEL['medium'])

    # star / best: a sparkle, rising pentatonic grains over a soft ring
    y = buf(0.46)
    place(y, bell(hz('A6'), 0.4, decay=0.14, att=0.004, bright=0.6) * 0.35, 0.0)
    place(y, sparkle(0.46, 0.0, n=7, notes=('D7', 'E7', 'F#7', 'A7', 'B7', 'D8', 'A7'), gain=0.55, spread=0.17), 0.0)
    S['star'] = finish(room(hp(y, 600), 0.3), 0.08, LEVEL['medium'])

    # save: a plink into the pocket, then a warm two-note close (A5 then D6)
    y = buf(0.34)
    place(y, drop(hz('A5'), hz('E6'), 0.08, sweep=0.012, decay=0.022), 0.0)
    place(y, bell(hz('A5'), 0.3, decay=0.09, att=0.003, partials=BELL, bright=0.75) * 0.6, 0.04)
    place(y, bell(hz('D6'), 0.28, decay=0.11, att=0.003, partials=BELL, bright=0.75) * 0.7, 0.1)
    S['save'] = finish(room(y, 0.2), 0.06, LEVEL['medium'])

    # copy: two identical crystal taps (a duplicate)
    y = buf(0.18)
    for at in (0.0, 0.055):
        place(y, tick(0.006) * 0.25, at)
        place(y, bell(hz('B6'), 0.12, decay=0.03, att=0.0015, bright=0.5) * 0.8, at + 0.001)
    S['copy'] = finish(room(y, 0.1, small=True), 0.04, LEVEL['small'])

    # remove: a soft downward breath and a low settling note
    y = buf(0.32)
    place(y, sweep_noise(0.16, 3800, 900, q=0.9) * 0.08, 0.0)
    place(y, bell(hz('A4'), 0.26, decay=0.08, att=0.006, bright=0.6) * 0.7, 0.06)
    place(y, bell(hz('E5'), 0.2, decay=0.05, att=0.004, bright=0.6) * 0.3, 0.06)
    S['remove'] = finish(room(lp(y, 4500), 0.16), 0.06, LEVEL['small'])

    # menu open: a little upward flick of glass with air
    y = buf(0.22)
    place(y, sweep_noise(0.07, 2000, 7000, q=0.7) * 0.05, 0.0)
    place(y, drop(hz('E6'), hz('A6'), 0.12, sweep=0.02, decay=0.035) * 0.8, 0.02)
    S['menu-open'] = finish(room(y, 0.15, small=True), 0.05, LEVEL['small'])

    # menu close: the flick reversed, quieter
    y = buf(0.2)
    place(y, sweep_noise(0.06, 6000, 2000, q=0.7) * 0.04, 0.0)
    place(y, bell(hz('A6'), 0.08, decay=0.02, att=0.0015, bright=0.4) * 0.4, 0.008)
    place(y, bell(hz('E6'), 0.16, decay=0.04, att=0.002, bright=0.5) * 0.6, 0.04)
    S['menu-close'] = finish(room(lp(y, 6000), 0.12, small=True), 0.05, LEVEL['small'] - 3)

    # error: two soft low glass tones stepping down F#4 -> D4, rounded off (never harsh)
    y = buf(0.46)
    place(y, bell(hz('F#4'), 0.3, decay=0.12, att=0.01, bright=0.5) * 0.8, 0.0)
    place(y, bell(hz('D4'), 0.36, decay=0.15, att=0.01, bright=0.5), 0.13)
    S['error'] = finish(room(lp(y, 2600), 0.2), 0.08, LEVEL['medium'])

    # listen start / stop (speech button): two rising drops A5 -> E6; stop falls E6 -> A5, softer
    y = buf(0.34)
    place(y, drop(hz('F#5'), hz('A5'), 0.12, sweep=0.02, decay=0.04), 0.0)
    place(y, drop(hz('B5'), hz('E6'), 0.16, sweep=0.02, decay=0.06), 0.085)
    place(y, bell(hz('E6'), 0.24, decay=0.09, att=0.004, bright=0.7) * 0.4, 0.1)
    S['listen-start'] = finish(room(y, 0.22), 0.06, LEVEL['medium'])
    y = buf(0.32)
    place(y, bell(hz('E6'), 0.16, decay=0.05, att=0.003, bright=0.6) * 0.7, 0.0)
    place(y, bell(hz('A5'), 0.26, decay=0.09, att=0.003, bright=0.6) * 0.8, 0.08)
    S['listen-stop'] = finish(room(lp(y, 5000), 0.2), 0.06, LEVEL['medium'] - 3)

    # reply (Anima answers): a warm bubble on D blooming up through F# A E
    y = buf(0.6)
    place(y, drop(hz('D5'), hz('D5') * 1.25, 0.12, sweep=0.04, decay=0.05) * 0.8, 0.0)
    for i, f in enumerate(('D5', 'F#5', 'A5', 'E6')):
        place(y, bell(hz(f), 0.45, decay=0.14, att=0.004, partials=BELL, bright=0.75) * (0.55 - 0.06 * i), 0.03 + 0.055 * i)
    S['reply'] = finish(room(y, 0.28), 0.1, LEVEL['medium'])

    # summon call (the press: "calling her"): a soft question, A5 -> D6 swelling in
    y = buf(0.36)
    sw = bell(hz('A5'), 0.3, decay=0.12, att=0.04, bright=0.7) * 0.6
    place(y, sw, 0.0)
    place(y, bell(hz('D6'), 0.26, decay=0.12, att=0.03, bright=0.7) * 0.6, 0.09)
    place(y, sweep_noise(0.3, 900, 3000, q=0.8) * 0.04, 0.0)
    S['summon-call'] = finish(room(y, 0.25), 0.07, LEVEL['small'])

    # summon (she arrives on the desktop): a rising breath and a climbing D major arpeggio into sparkle
    y = buf(0.95)
    place(y, sweep_noise(0.5, 500, 6000, q=0.9, curve=lambda k: np.sin(np.pi * k ** 0.7) ** 2) * 0.1, 0.0)
    for i, f in enumerate(('D5', 'F#5', 'A5', 'D6', 'F#6', 'A6')):
        place(y, bell(hz(f), 0.6, decay=0.16 + 0.03 * i, att=0.004, partials=BELL, bright=0.8) * (0.42 + 0.06 * i), 0.05 + 0.06 * i)
    place(y, sparkle(0.95, 0.4, n=6, notes=('D7', 'E7', 'A7', 'F#7', 'B7', 'D8'), gain=0.18, spread=0.22), 0.0)
    S['summon'] = finish(room(y, 0.32), 0.15, LEVEL['big'])

    # summon failed: the climb starts, falters and sinks (A5 F#5 D5), muffled
    y = buf(0.55)
    for i, (f, g) in enumerate((('A5', 0.7), ('F#5', 0.65), ('D5', 0.8))):
        place(y, bell(hz(f), 0.35, decay=0.1 + 0.04 * i, att=0.006, bright=0.5) * g, 0.12 * i)
    S['summon-fail'] = finish(room(lp(y, 3000), 0.22), 0.1, LEVEL['medium'])

    # ---- the three sounds the motion is timed to (index.html T table). Same envelope landmarks. ----
    # open the app: a breath of air, three rising glass drops at 30 / 130 / 230 ms (D A E), the loudest
    # bloom at ~140 ms, under 10 % by ~590 ms, silent by ~770 ms. 0.86 s.
    y = buf(0.86)
    place(y, sweep_noise(0.32, 600, 4200, q=0.9, curve=lambda k: np.sin(np.pi * k) ** 2) * 0.05, 0.0)
    place(y, drop(hz('D5'), hz('D6'), 0.2, sweep=0.012, decay=0.05) * 0.55, 0.028)
    place(y, bell(hz('D6'), 0.4, decay=0.07, att=0.003, bright=0.7) * 0.32, 0.03)
    place(y, drop(hz('A5'), hz('A6'), 0.22, sweep=0.01, decay=0.06) * 0.6, 0.127)
    place(y, bell(hz('A5'), 0.7, decay=0.21, att=0.003, partials=BELL, bright=0.8) * 0.75, 0.128)
    place(y, bell(hz('E6'), 0.62, decay=0.18, att=0.003, partials=BELL, bright=0.8) * 0.5, 0.228)
    place(y, sparkle(0.86, 0.24, n=4, notes=('A7', 'E7', 'F#7', 'D8'), gain=0.08, spread=0.15), 0.0)
    S['open'] = finish(room(y, 0.2), 0.18, LEVEL['big'])

    # arrive (a new item): hit at ~29 ms, second bloom at ~130 ms, under 10 % by ~490 ms, silent by ~680 ms. 0.74 s
    y = buf(0.74)
    place(y, drop(hz('A5'), hz('D6'), 0.16, sweep=0.012, decay=0.04) * 0.6, 0.024)
    place(y, bell(hz('D6'), 0.6, decay=0.15, att=0.002, bright=0.8) * 0.75, 0.026)
    place(y, bell(hz('F#6'), 0.6, decay=0.19, att=0.006, partials=BELL, bright=0.75) * 0.6, 0.125)
    place(y, bell(hz('A6'), 0.55, decay=0.17, att=0.006, bright=0.7) * 0.3, 0.13)
    place(y, sparkle(0.74, 0.14, n=4, notes=('D8', 'A7', 'F#7', 'E7'), gain=0.07, spread=0.2), 0.0)
    S['arrive'] = finish(room(y, 0.18), 0.2, LEVEL['big'] - 1)

    # close the app: a soft swell (reverse-bloom) that peaks at ~136 ms, under 10 % by ~365 ms, silent by ~415 ms. 0.44 s
    y = buf(0.44)
    t = t_axis(0.44)
    sw = np.clip(t / 0.136, 0, 1) ** 2.2
    tone = np.zeros_like(t)
    for f, g in (('E6', 0.5), ('A5', 0.7)):
        tone += g * np.sin(2 * np.pi * hz(f) * t + rng.uniform(0, 6.28)) + 0.2 * g * np.sin(2 * np.pi * hz(f) * 2.005 * t)
    after = np.where(t < 0.136, 1.0, np.exp(-(t - 0.136) / 0.12))
    y += tone * sw * after * 0.5
    place(y, sweep_noise(0.2, 5000, 1200, q=0.8) * 0.06, 0.0)
    place(y, bell(hz('D5'), 0.3, decay=0.1, att=0.003, bright=0.6) * 0.5, 0.13)
    S['close'] = finish(room(lp(y, 6000), 0.1, small=True), 0.06, LEVEL['medium'])
    return S

# ---------- the family, extended (Dec 18) ----------
# Made strictly AFTER make(): the shared rng stream that the first 27 voices draw from is untouched, so those files
# stay bit-identical. Same key (D major), same glass, drops and air. New voices cap their peak at -6.5 dBFS.
PEAK_NEW = -6.5

# sleigh-bell (winter) layer: a small metal jingle bell is a thin shell with a loose pellet, so each strike is a
# cluster of high, inharmonic, quickly-dying partials plus a tiny rattle. A shake is a burst of many such strikes.
JINGLE = [(1.0, 1.0, 1.0), (1.59, 0.62, 0.75), (2.14, 0.45, 0.6), (2.92, 0.3, 0.45), (3.6, 0.18, 0.35), (4.33, 0.1, 0.25)]

def jingle(f, dur=0.11, decay=0.03):
    y = bell(f, dur, decay=decay, att=0.0006, partials=JINGLE, bright=0.9, detune=0.004)
    place(y, tick(0.004, 6000, 14000) * 0.35, 0.0)   # the pellet hitting the shell
    return y

def shake(dur, n=14, spread=0.07, notes=('D7', 'F#7', 'A7', 'E7'), gain=1.0):
    """one shake of a strap of sleigh bells: n strikes clustered over `spread` seconds, tuned to the key (+-0.8 %)"""
    out = buf(dur)
    for i in range(n):
        k = i / max(1, n - 1)
        at = spread * k ** 1.3 + rng.uniform(-0.004, 0.004)
        f = hz(notes[int(rng.integers(len(notes)))]) * (1 + rng.uniform(-0.008, 0.008))
        g = gain * rng.uniform(0.4, 1.0) * (1 - 0.55 * k)
        place(out, jingle(f, 0.11, decay=rng.uniform(0.02, 0.04)) * g, max(0.0, at))
    return out

def with_bells(base, shakes, level_db, fade=0.12, mix=0.55):
    """the base voice (already finished) plus a sleigh-bell layer, re-levelled to the same tier.
    shakes: (start_s, strikes, spread_s, gain). mix: jingle RMS relative to the voice's loudest 50 ms."""
    dur = len(base) / SR
    j = buf(dur)
    for at, n, spread, g in shakes:
        place(j, shake(dur, n, spread) * g, at)
    j = room(hp(j, 1800), 0.25)
    w = int(0.05 * SR)
    rb = np.sqrt(np.convolve(base.mean(1) ** 2, np.ones(w) / w, 'same')).max()
    rj = np.sqrt(np.convolve(j.mean(1) ** 2, np.ones(w) / w, 'same')).max()
    return finish(base + j * (mix * rb / max(rj, 1e-12)), fade, level_db, PEAK_NEW)

def make_more(S):
    L = LEVEL
    # pick: lifting a card off the glass to drag it. A light upward flick, airy, quick.
    y = buf(0.18)
    place(y, sweep_noise(0.06, 1800, 5000, q=0.7) * 0.04, 0.0)
    place(y, drop(hz('D6'), hz('A6'), 0.1, sweep=0.014, decay=0.026) * 0.8, 0.012)
    S['pick'] = finish(room(y, 0.12, small=True), 0.04, L['small'] - 2, PEAK_NEW)

    # place: setting it down somewhere (gallery, notes, a feed lane). A soft glass set-down: A5 with a low D5 body.
    y = buf(0.24)
    place(y, tick(0.006, 2500, 7000) * 0.25, 0.0)
    place(y, bell(hz('A5'), 0.22, decay=0.06, att=0.002, partials=BELL, bright=0.7) * 0.7, 0.001)
    place(y, bell(hz('D5'), 0.22, decay=0.05, att=0.003, bright=0.5) * 0.45, 0.004)
    S['place'] = finish(room(lp(y, 6000), 0.14, small=True), 0.05, L['small'], PEAK_NEW)

    # return: the drag let go nowhere, the card glides home. A falling breath and a soft F#5 settle.
    y = buf(0.26)
    place(y, sweep_noise(0.12, 4200, 1400, q=0.8) * 0.05, 0.0)
    place(y, drop(hz('A5'), hz('F#5'), 0.14, sweep=0.03, decay=0.04) * 0.6, 0.07)
    S['return'] = finish(room(lp(y, 5000), 0.12, small=True), 0.05, L['small'] - 3, PEAK_NEW)

    # back / forward (history): a short swish that lands; back leans down onto A5, forward up onto E6.
    y = buf(0.21)
    place(y, sweep_noise(0.07, 5000, 2200, q=0.8) * 0.045, 0.0)
    place(y, bell(hz('A5'), 0.17, decay=0.05, att=0.002, bright=0.7) * 0.7, 0.04)
    S['back'] = finish(room(y, 0.12, small=True), 0.05, L['small'] - 2, PEAK_NEW)
    y = buf(0.21)
    place(y, sweep_noise(0.07, 2200, 5000, q=0.8) * 0.045, 0.0)
    place(y, bell(hz('E6'), 0.17, decay=0.05, att=0.002, bright=0.7) * 0.7, 0.04)
    S['forward'] = finish(room(y, 0.12, small=True), 0.05, L['small'] - 2, PEAK_NEW)

    # side: hide / show the sidebar. A pane of glass sliding: low-mid air with a faint D5 under it.
    y = buf(0.26)
    place(y, sweep_noise(0.2, 1200, 3200, q=0.9) * 0.08, 0.0)
    place(y, bell(hz('D5'), 0.2, decay=0.05, att=0.01, bright=0.5) * 0.25, 0.1)
    S['side'] = finish(room(y, 0.1, small=True), 0.05, L['small'] - 3, PEAK_NEW)

    # done: a task checked off. A grace E6, then a ringing open fifth D6 + A6 with a two-grain sparkle.
    y = buf(0.46)
    place(y, tick(0.007) * 0.3, 0.0)
    place(y, bell(hz('E6'), 0.08, decay=0.02, att=0.0015, bright=0.5) * 0.45, 0.0)
    place(y, bell(hz('D6'), 0.4, decay=0.13, att=0.002, partials=BELL, bright=0.8) * 0.75, 0.045)
    place(y, bell(hz('A6'), 0.38, decay=0.12, att=0.002, partials=BELL, bright=0.8) * 0.5, 0.05)
    place(y, sparkle(0.46, 0.07, n=2, notes=('F#7', 'D8'), gain=0.12, spread=0.05), 0.0)
    S['done'] = finish(room(y, 0.24), 0.08, L['medium'], PEAK_NEW)

    # goal: a goal or milestone reached. A quick climbing D major run to D7 over air, then a sparkle bloom.
    y = buf(0.95)
    place(y, sweep_noise(0.3, 700, 5000, q=0.9, curve=lambda k: np.sin(np.pi * k ** 0.7) ** 2) * 0.07, 0.0)
    for i, f in enumerate(('D6', 'F#6', 'A6', 'D7')):
        place(y, bell(hz(f), 0.6, decay=0.14 + 0.05 * i, att=0.003, partials=BELL, bright=0.8) * (0.45 + 0.08 * i), 0.04 + 0.045 * i)
    place(y, bell(hz('D5'), 0.7, decay=0.25, att=0.008, bright=0.6) * 0.35, 0.175)
    place(y, sparkle(0.95, 0.22, n=7, notes=('A7', 'D8', 'F#7', 'E7', 'B7', 'D8', 'A7'), gain=0.16, spread=0.3), 0.0)
    S['goal'] = finish(room(y, 0.32), 0.2, L['big'], PEAK_NEW)

    # remember: Anima keeps something / a memory resurfaces. A slow warm swell B5 -> F#6, resolving to D6.
    y = buf(0.72)
    place(y, bell(hz('B5'), 0.5, decay=0.2, att=0.05, bright=0.6) * 0.5, 0.0)
    place(y, bell(hz('F#6'), 0.45, decay=0.18, att=0.04, bright=0.6) * 0.45, 0.11)
    place(y, bell(hz('D6'), 0.5, decay=0.2, att=0.02, partials=BELL, bright=0.7) * 0.6, 0.24)
    place(y, sweep_noise(0.4, 1500, 4000, q=0.8) * 0.025, 0.0)
    S['remember'] = finish(room(y, 0.32), 0.18, L['medium'], PEAK_NEW)

    # forgot: a memory let go. The same colours dissolving downward (D6 A5 F#5), muffled, into air.
    y = buf(0.56)
    for i, (f, g) in enumerate((('D6', 0.55), ('A5', 0.5), ('F#5', 0.45))):
        place(y, bell(hz(f), 0.3, decay=0.08 + 0.03 * i, att=0.004, bright=0.5) * g, 0.085 * i)
    place(y, sweep_noise(0.35, 4000, 800, q=0.9) * 0.05, 0.12)
    S['forgot'] = finish(room(lp(y, 3800), 0.24), 0.12, L['small'], PEAK_NEW)

    # nudge: a gentle "this needs you" (reminder due). A friendly doorbell pair F#6 then A6, unhurried.
    y = buf(0.56)
    place(y, bell(hz('F#6'), 0.35, decay=0.12, att=0.003, partials=BELL, bright=0.75) * 0.7, 0.0)
    place(y, bell(hz('A6'), 0.4, decay=0.14, att=0.003, partials=BELL, bright=0.75) * 0.7, 0.14)
    place(y, bell(hz('D6'), 0.4, decay=0.14, att=0.006, bright=0.6) * 0.25, 0.14)
    S['nudge'] = finish(room(y, 0.26), 0.12, L['medium'], PEAK_NEW)

    # reveal: something is uncovered (expand, show answer, open a card). A rising shimmer that opens on E6 + B6.
    y = buf(0.4)
    place(y, sweep_noise(0.14, 2500, 8000, q=0.7, curve=lambda k: k ** 1.5 * np.sin(np.pi * k) ** 0.5) * 0.05, 0.0)
    place(y, bell(hz('E6'), 0.3, decay=0.1, att=0.003, bright=0.8) * 0.6, 0.11)
    place(y, bell(hz('B6'), 0.28, decay=0.08, att=0.003, bright=0.7) * 0.4, 0.125)
    place(y, sparkle(0.4, 0.13, n=3, notes=('E7', 'B7', 'F#7'), gain=0.08, spread=0.06), 0.0)
    S['reveal'] = finish(room(y, 0.22), 0.08, L['small'], PEAK_NEW)

    # session-end: a work session is over. A calm falling cadence A5 F#5 E5 resolving on D5 with its fifth.
    y = buf(1.05)
    for i, (f, g) in enumerate((('A5', 0.5), ('F#5', 0.5), ('E5', 0.5))):
        place(y, bell(hz(f), 0.5, decay=0.16, att=0.004, partials=BELL, bright=0.7) * g, 0.12 * i)
    place(y, bell(hz('D5'), 0.7, decay=0.3, att=0.006, partials=BELL, bright=0.7) * 0.7, 0.36)
    place(y, bell(hz('A5'), 0.65, decay=0.26, att=0.008, bright=0.6) * 0.3, 0.37)
    S['session-end'] = finish(room(y, 0.3), 0.25, L['big'] - 1, PEAK_NEW)

    # agent-needs: an agent is waiting on you. An open question that does not resolve: D6 -> E6, twice, the
    # second softer. Distinct from nudge (that one resolves); never alarm-like.
    y = buf(0.54)
    for k, g in ((0.0, 1.0), (0.22, 0.7)):
        place(y, bell(hz('D6'), 0.12, decay=0.04, att=0.002, bright=0.6) * 0.55 * g, k)
        place(y, bell(hz('E6'), 0.28, decay=0.09, att=0.002, partials=BELL, bright=0.7) * 0.7 * g, k + 0.07)
    S['agent-needs'] = finish(room(y, 0.24), 0.1, L['medium'] + 1, PEAK_NEW)

    # agent-done: an agent finished. The question answered: E6 resolving to D6 with an F#6 + A6 bloom.
    y = buf(0.62)
    place(y, bell(hz('E6'), 0.14, decay=0.04, att=0.002, bright=0.6) * 0.5, 0.0)
    place(y, bell(hz('D6'), 0.5, decay=0.16, att=0.002, partials=BELL, bright=0.8) * 0.7, 0.07)
    place(y, bell(hz('F#6'), 0.45, decay=0.14, att=0.005, bright=0.7) * 0.4, 0.11)
    place(y, bell(hz('A6'), 0.42, decay=0.13, att=0.005, bright=0.7) * 0.35, 0.15)
    place(y, sparkle(0.62, 0.16, n=3, notes=('D7', 'A7', 'F#7'), gain=0.08, spread=0.1), 0.0)
    S['agent-done'] = finish(room(y, 0.26), 0.12, L['medium'], PEAK_NEW)

    # talk-open: the talk interface opens (she is listening). Air rising into a soft open D5 A5 D6.
    y = buf(0.5)
    place(y, sweep_noise(0.2, 800, 4000, q=0.9, curve=lambda k: np.sin(np.pi * k ** 0.8) ** 2) * 0.06, 0.0)
    for i, f in enumerate(('D5', 'A5', 'D6')):
        place(y, bell(hz(f), 0.36, decay=0.12, att=0.008, partials=BELL, bright=0.7) * (0.55 - 0.05 * i), 0.1 + 0.04 * i)
    S['talk-open'] = finish(room(y, 0.26), 0.1, L['medium'], PEAK_NEW)

    # talk-close: the talk interface closes. The same three notes falling, softer, air falling.
    y = buf(0.4)
    place(y, sweep_noise(0.16, 3500, 900, q=0.9) * 0.04, 0.0)
    for i, f in enumerate(('D6', 'A5', 'D5')):
        place(y, bell(hz(f), 0.3, decay=0.08 + 0.02 * i, att=0.004, bright=0.6) * 0.5, 0.03 + 0.05 * i)
    S['talk-close'] = finish(room(lp(y, 5000), 0.2), 0.08, L['small'], PEAK_NEW)

    # ---- winter (sleigh-bell) variants: the same voice, same landmarks, plus a tuned jingle shake ----
    S['arrive-bells'] = with_bells(S['arrive'], ((0.026, 14, 0.06, 1.0), (0.125, 12, 0.08, 0.8)), L['big'] - 1, 0.2)
    S['save-bells'] = with_bells(S['save'], ((0.04, 12, 0.07, 1.0),), L['medium'], 0.06)
    S['done-bells'] = with_bells(S['done'], ((0.045, 14, 0.07, 1.0), (0.16, 8, 0.06, 0.5)), L['medium'], 0.08)
    S['nudge-bells'] = with_bells(S['nudge'], ((0.0, 10, 0.05, 1.0), (0.14, 10, 0.05, 0.9)), L['medium'], 0.12)
    return S

# ---------- measuring ----------
def measure(st):
    m = np.abs(st).max(1)
    w = int(0.005 * SR)
    env = np.sqrt(np.convolve(st.mean(1) ** 2, np.ones(w) / w, 'same'))
    pk_i = int(env.argmax())
    top = env[pk_i]
    after = np.where(env[pk_i:] < 0.1 * top)[0]
    under10 = (pk_i + after[0]) / SR if len(after) else len(env) / SR
    loud = np.where(env > 0.001 * top)[0]     # -60 dB from the top: "silent"
    silent = (loud[-1] + 1) / SR if len(loud) else 0
    rms = np.sqrt(np.convolve(st.mean(1) ** 2, np.ones(int(.05 * SR)) / int(.05 * SR), 'same')).max()
    return {
        'length_ms': round(len(st) / SR * 1000), 'peak_ms': round(pk_i / SR * 1000),
        'under10_ms': round(under10 * 1000), 'silent_ms': round(silent * 1000),
        'peak_dbfs': round(20 * np.log10(m.max()), 1), 'loud_db': round(20 * np.log10(rms), 1),
        'start_abs': float(np.abs(st[0]).max()), 'end_abs': float(np.abs(st[-1]).max()),
    }

def write_wav(path, st):
    import wave
    x = np.clip(np.round(st * 32767), -32768, 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(x.tobytes())

ORDER = ['hover', 'type', 'tap', 'chip', 'nav', 'toggle-on', 'toggle-off', 'secondary', 'primary', 'copy', 'save',
         'remove', 'menu-open', 'menu-close', 'send', 'drop', 'star', 'listen-start', 'listen-stop', 'reply',
         'arrive', 'error', 'summon-call', 'summon', 'summon-fail', 'open', 'close']
ORDER_NEW = ['pick', 'place', 'return', 'back', 'forward', 'side', 'done', 'goal', 'remember', 'forgot', 'nudge',
             'reveal', 'session-end', 'agent-needs', 'agent-done', 'talk-open', 'talk-close',
             'arrive-bells', 'save-bells', 'done-bells', 'nudge-bells']

def read_wav(path):
    import wave
    with wave.open(path, 'rb') as w:
        x = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float) / 32767
    return x.reshape(-1, 2)

def check(S, folder):
    """the existing files must come out again: bit-identical, or failing that every landmark within 5 ms"""
    bad = 0
    for k in ORDER:
        path = os.path.join(folder, f'fx-{k}.wav')
        x = np.clip(np.round(S[k] * 32767), -32768, 32767).astype('<i2')
        old = open(path, 'rb').read()[44:]
        if x.tobytes() == old:
            print(f'same      fx-{k}.wav'); continue
        a, b = measure(read_wav(path)), measure(S[k])
        d = max(abs(a[m] - b[m]) for m in ('length_ms', 'peak_ms', 'under10_ms', 'silent_ms'))
        print(f'{"ok" if d <= 5 else "DRIFT":9} fx-{k}.wav (landmarks differ by up to {d} ms)')
        bad += d > 5
    return bad

def sheet_png(S, names, path):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    rows = len(names)
    fig, ax = plt.subplots(rows, 2, figsize=(13, 1.25 * rows), gridspec_kw={'width_ratios': [1, 1.4]})
    for r, k in enumerate(names):
        st = S[k]; m = st.mean(1); t = np.arange(len(m)) / SR * 1000
        a = ax[r, 0]
        a.plot(t, m, lw=0.5, color='#1d6fb8'); a.set_xlim(0, 1050); a.set_ylim(-0.5, 0.5)
        a.axhline(10 ** (-6 / 20), color='#c33', lw=0.5, ls=':'); a.axhline(-(10 ** (-6 / 20)), color='#c33', lw=0.5, ls=':')
        me = measure(st)
        a.set_ylabel(k, rotation=0, ha='right', va='center', fontsize=8)
        a.text(1040, 0.3, f"pk {me['peak_dbfs']} dBFS  loud {me['loud_db']} dB  peak@{me['peak_ms']}  <10% {me['under10_ms']} ms",
               fontsize=6.5, ha='right')
        a.tick_params(labelsize=6)
        b = ax[r, 1]
        b.specgram(m + 1e-9, NFFT=512, Fs=SR, noverlap=448, cmap='magma', vmin=-150, vmax=-30)
        b.set_xlim(0, 1.05); b.set_ylim(0, 16000); b.tick_params(labelsize=6)
    ax[-1, 0].set_xlabel('ms (dotted: -6 dBFS)', fontsize=7); ax[-1, 1].set_xlabel('s / Hz', fontsize=7)
    fig.tight_layout(); fig.savefig(path, dpi=90); plt.close(fig)

if __name__ == '__main__':
    # make_family.py [out_dir] [sheet_dir]   writes all fx-*.wav (old 27 + new), measure.json, sheet wav + png
    # make_family.py --check [sounds_dir]    regenerates in memory and compares with the 27 files on disk
    here = os.path.dirname(os.path.abspath(__file__))
    S = make()          # the original 27 first: their rng draws must come before anything new
    make_more(S)
    if len(sys.argv) > 1 and sys.argv[1] == '--check':
        sys.exit(1 if check(S, sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(here)) else 0)
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(here)
    sheet = sys.argv[2] if len(sys.argv) > 2 else None
    meas = {}
    for k in ORDER + ORDER_NEW:
        write_wav(os.path.join(out, f'fx-{k}.wav'), S[k])
        meas[k] = measure(S[k])
    print(json.dumps(meas, indent=1))
    if sheet:
        os.makedirs(sheet, exist_ok=True)
        gap = np.zeros((int(0.4 * SR), 2))
        for name, keys in (('family.wav', ORDER), ('family-new.wav', ORDER_NEW), ('family-all.wav', ORDER + ORDER_NEW)):
            seq = []
            for k in keys: seq += [S[k], gap]
            write_wav(os.path.join(sheet, name), np.concatenate(seq))
        json.dump(meas, open(os.path.join(sheet, 'measure.json'), 'w'), indent=1)
        try:
            sheet_png(S, ORDER_NEW, os.path.join(sheet, 'sheet-new.png'))
        except ImportError:
            print('matplotlib missing: no png')
