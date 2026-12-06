"""Música de la cinemática de Navidad: "Noche de paz" (Franz X. Gruber, 1818, dominio
público) en un arreglo instrumental propio, sincronizado con cinematic/navidad.py.

Re mayor, 3/4, negra = 90 (un compás = 2 s):
  0- 2 s   introducción: celesta en arpegio sobre el acorde de tónica
  2-18 s   primera mitad de la melodía en celesta, con arpegios de piano (planos de Elena)
           y un colchón de cuerdas que entra en "Alles schläft" (10 s)
 17.2 s    arpa en glissando: empiezan a llegar las medallas
 18-34 s   "Schlaf in himmlischer Ruh": la melodía pasa a los violines, con violonchelos,
           piano y celesta; crece hasta la nota más alta (24 s), cuando se ve la pared
           entera, y se resuelve en los rótulos
 34-42     coda: celesta y campanas para "¡Feliz Navidad!" (37 s) y la firma

Pensada para redes (Instagram recomprime el audio y se escucha en móviles): osciladores
de banda limitada, sin subgrave ni energía ultrasónica, compresión lenta y limitador de
pico real a -2 dBTP; sonoridad -14.5 LUFS.

Uso: python -m cinematic.audio_navidad --out build/navidad/musica.wav
"""
from __future__ import annotations

import argparse
import math

import numpy as np
from scipy import signal

from .audio import SR, apply_reverb, bell, env_exp, fade, hp, karplus, loudness, lp, note, reverb_ir, tt, write_wav
from .audio2 import piano
from .audio_teaser import blep_saw, true_peak_limiter, _smooth_gain

DURATION = 42.0
N = int(SR * DURATION)
BEAT = 60.0 / 90
BAR = 3 * BEAT                    # 2.0 s
SHIFT = 2                         # se escribe en Do y suena en Re
RNG = np.random.default_rng(1818)


def hz(name, octave=0):
    return note(name) * 2 ** ((SHIFT + 12 * octave) / 12)


class Bus:
    def __init__(self):
        self.x = np.zeros((N, 2))

    def add(self, t0, sig, gain=1.0, p=0.0):
        if sig.ndim == 1:
            a = (p + 1) * math.pi / 4
            sig = np.stack([sig * math.cos(a), sig * math.sin(a)], -1)
        i0 = int(round(t0 * SR))
        j0 = max(0, -i0)
        i0 = max(0, i0)
        n = min(len(sig) - j0, N - i0)
        if n > 0:
            self.x[i0:i0 + n] += sig[j0:j0 + n] * gain


# --------------------------------------------------------------------------- #
# Instrumentos
# --------------------------------------------------------------------------- #
def celesta(freq, dur=2.6, vel=0.7):
    """Láminas de metal con resonador, golpeadas con macillo de fieltro."""
    t = tt(dur)
    ref = (880.0 / freq) ** 0.35
    x = np.sin(2 * np.pi * freq * t) * np.exp(-t / (1.5 * ref))
    x += 0.16 * np.sin(2 * np.pi * 2.0 * freq * t + 0.3) * np.exp(-t / (0.45 * ref))
    x += 0.055 * np.sin(2 * np.pi * 3.01 * freq * t + 1.1) * np.exp(-t / 0.22)
    if 4.2 * freq < 15000:
        x += 0.045 * np.sin(2 * np.pi * 4.2 * freq * t + 2.0) * np.exp(-t / 0.10)
    ham = lp(RNG.standard_normal(len(t)) * np.exp(-t * 900), 5000) * 0.05
    x = (x + ham) * vel
    a = int(0.0015 * SR)
    x[:a] *= np.linspace(0, 1, a)
    return fade(x, 0.0, 0.3)


def harp(freq, dur=3.5, bright=0.62, seed=0):
    x = karplus(freq, dur, bright=bright, decay=0.9978, seed=seed)
    return hp(x, 70) * 0.8


def section(points, dur, octave_mix=(1.0,), bright=0.55, vib=0.0045, voices=5, attack=0.18,
            gain=1.0, seed=0, glide=0.035):
    """Sección de cuerda en legato: una línea continua (portamento entre notas, vibrato
    que entra en cada nota) con varias voces de sierra desafinadas y resonancias de caja.
    points: [(t, Hz, amplitud)] (inicio de cada nota relativo al comienzo)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    starts = np.array([p[0] for p in points])
    f_tgt = np.array([p[1] for p in points])
    amps = np.array([p[2] for p in points])
    idx = np.clip(np.searchsorted(starts, t, side="right") - 1, 0, len(points) - 1)
    lf = np.log(f_tgt[idx])
    # portamento: seguimiento exponencial de la nota (en log-frecuencia)
    a = math.exp(-1.0 / (glide * SR))
    lf = signal.lfilter([1 - a], [1, -a], lf - lf[0]) + lf[0]
    since = t - starts[idx]
    rng = np.random.default_rng(seed)
    vdepth = vib * np.clip((since - 0.22) / 0.35, 0, 1)
    amp = amps[idx]
    amp = signal.lfilter([1 - math.exp(-1 / (0.09 * SR))], [1, -math.exp(-1 / (0.09 * SR))], amp)
    # golpe de arco al empezar cada nota (más marcado si se repite la misma nota)
    same = np.r_[False, np.isclose(f_tgt[1:], f_tgt[:-1])]
    dip = np.where(same[idx], 0.42, 0.12)
    ramp = np.clip(since / 0.012, 0, 1)
    amp = amp * (1 - dip * np.exp(-since / 0.07) * ramp - dip * (1 - ramp))
    out = np.zeros((n, 2))
    for k, mult in enumerate(octave_mix):
        for v in range(voices):
            det = (v - (voices - 1) / 2) * 7.0 + rng.uniform(-2, 2)
            rate = 5.2 + rng.uniform(-0.5, 0.6)
            f = np.exp(lf) * mult * 2 ** (det / 1200) * (1 + vdepth * np.sin(2 * np.pi * rate * t + rng.uniform(0, 6.28)))
            s = blep_saw(f)
            ch = (v + k) % 2
            out[:, ch] += s
            out[:, 1 - ch] += s * 0.35
    out /= voices * len(octave_mix)
    # caja: resonancias suaves y techo de brillo
    body = sum(signal.sosfilt(signal.butter(2, [fc / 1.25 / (SR / 2), fc * 1.25 / (SR / 2)], "band", output="sos"),
                              out, axis=0) * g for fc, g in ((420, 0.9), (1150, 0.7), (2600, 0.45)))
    out = out * 0.35 + body
    fc = 2400 + 3200 * bright
    out = lp(lp(out, fc), fc * 1.3)
    out = hp(out, 90)
    env = np.clip(t / attack, 0, 1) * np.clip((dur - t) / 0.6, 0, 1)
    return out * (amp * env)[:, None] * gain


def pad(freqs, dur, attack=1.4, release=1.8, bright=0.35, gain=1.0):
    """Colchón de cuerdas (sordina): sierras muy filtradas y lentas."""
    tot = dur + release
    t = tt(tot)
    L = np.zeros_like(t)
    R = np.zeros_like(t)
    for j, f in enumerate(freqs):
        for v, det in enumerate((-9, -3, 4, 10)):
            inst = f * 2 ** (det / 1200) * (1 + 0.0025 * np.sin(2 * np.pi * (4.6 + 0.3 * v) * t + v))
            s = blep_saw(inst)
            if (j + v) % 2:
                L += s
            else:
                R += s
    x = np.stack([L, R], -1) / (len(freqs) * 2.5)
    fc = 900 + 1800 * bright
    x = hp(lp(lp(x, fc), fc * 1.3), 120)
    env = np.minimum(np.clip(t / attack, 0, 1), np.clip((tot - t) / release, 0, 1))
    return x * (np.sin(env * np.pi / 2) ** 2)[:, None] * gain


def timpani_roll(dur, f0, peak=0.8):
    t = tt(dur + 1.5)
    x = np.zeros_like(t)
    k = 0
    tk = 0.0
    while tk < dur:
        a = 0.25 + 0.75 * (tk / dur) ** 1.6
        hit_t = t[int(tk * SR):] - tk
        f = f0 * (1 + 0.08 * np.exp(-hit_t * 20))
        h = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-hit_t * 2.2)
        h += lp(RNG.standard_normal(len(hit_t)), 400) * np.exp(-hit_t * 30) * 0.25
        x[int(tk * SR):] += h * a * peak
        tk += 0.085 + RNG.uniform(-0.01, 0.01)
        k += 1
    return fade(x * 0.25, 0.01, 0.6)


def chime(freq, dur=4.0):
    x = bell(freq, dur, index=1.6, ratio=3.5) * 0.6
    y = bell(freq * 2.01, dur * 0.6, index=0.8, ratio=2.0) * 0.18
    x[:len(y)] += y
    return x


# --------------------------------------------------------------------------- #
# Partitura (escrita en Do mayor, en negras; compás 1 = 2 s)
# --------------------------------------------------------------------------- #
MEL_A = [  # compases 1-8
    ("G4", 1.5), ("A4", 0.5), ("G4", 1), ("E4", 3),
    ("G4", 1.5), ("A4", 0.5), ("G4", 1), ("E4", 3),
    ("D5", 2), ("D5", 1), ("B4", 3),
    ("C5", 2), ("C5", 1), ("G4", 3),
]
MEL_B = [  # compases 17-24
    ("D5", 2), ("D5", 1), ("F5", 1.5), ("D5", 0.5), ("B4", 1),
    ("C5", 3), ("E5", 3),
    ("C5", 1.5), ("G4", 0.5), ("E4", 1), ("G4", 1.5), ("F4", 0.5), ("D4", 1),
    ("C4", 3), ("C4", 3),
]
# armonía por compás: (bajo, notas del acorde para el arpegio)
CH = {
    "C": ("C3", ["G3", "C4", "E4"]),
    "Cmaj7": ("C3", ["G3", "B3", "E4"]),
    "Am7": ("A2", ["G3", "C4", "E4"]),
    "G7": ("G2", ["F3", "B3", "D4"]),
    "G": ("G2", ["D3", "G3", "B3"]),
    "Fmaj7": ("F2", ["A3", "C4", "E4"]),
    "C/G": ("G2", ["G3", "C4", "E4"]),
    "G7sus": ("G2", ["F3", "C4", "D4"]),
    "Cadd9": ("C3", ["G3", "D4", "E4"]),
}
HARM_A = ["C", "C", "Cmaj7", "Am7", "G7", "G", "C", "C"]
HARM_B = ["G7", "G7", "C", "Fmaj7", "C/G", "G7", "C", "Cadd9"]
T_A = BAR                          # compás 1
T_B = BAR * 9                      # "compás 17" (18 s)
T_CODA = BAR * 17                  # 34 s


def melody_times(mel, t0):
    out, t = [], t0
    for n_, d in mel:
        out.append((t, n_, d * BEAT))
        t += d * BEAT
    return out


def arpeggio(bus, t0, chord, bars=1, vel=0.32):
    """Piano en ondas de corcheas: bajo en la parte fuerte y el acorde subiendo y bajando."""
    bass, tones = CH[chord]
    fs = [hz(x) for x in tones]
    wave = (0, 1, 2, 1, 0)
    for b in range(bars):
        tb = t0 + b * BAR
        bus.add(tb, piano(hz(bass), BAR * 0.95, vel=vel, release=0.8), 0.75, -0.15)
        for k, pi in enumerate(wave, start=1):
            bus.add(tb + k * BEAT / 2, piano(fs[pi], BEAT * 0.9, vel=vel * (0.85 if k % 2 else 0.95), release=0.7),
                    0.75, 0.2 - 0.08 * (k % 3))


def compose():
    cel, pno, strg, low, fx = Bus(), Bus(), Bus(), Bus(), Bus()
    # --- introducción: arpegio de celesta subiendo y bajando, con brillo ---
    intro = ["C5", "E5", "G5", "C6", "G5", "E5"]
    for k, n_ in enumerate(intro):
        cel.add(0.15 + k * BEAT / 2, celesta(hz(n_), 2.4, 0.42 - 0.03 * abs(k - 3)), 1.0, -0.3 + 0.12 * k)
    pno.add(0.0, piano(hz("C3"), 1.9, vel=0.22, release=1.0), 0.8, -0.1)
    # --- A: melodía en celesta (8va), arpegios de piano, colchón desde el compás 5 ---
    for (t, n_, d) in melody_times(MEL_A, T_A):
        v = 0.78 if d >= BEAT else 0.62
        cel.add(t, celesta(hz(n_, 1), max(2.2, d + 1.2), v), 1.0, 0.05)
        cel.add(t + 0.003, celesta(hz(n_), max(2.0, d + 1.0), v * 0.32), 1.0, -0.1)   # cuerpo una 8ª abajo
    for b, ch in enumerate(HARM_A):
        arpeggio(pno, T_A + b * BAR, ch, vel=0.23 + 0.02 * (b >= 4))
    for b in range(4, 8):
        bass, tones = CH[HARM_A[b]]
        strg.add(T_A + b * BAR - 0.3, pad([hz(x) for x in tones], BAR + 0.3, attack=1.0, release=1.2, gain=0.5))
    # arpa en glissando hacia la revelación (empiezan a llegar las medallas)
    gl = ["C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5", "G5", "A5", "C6", "D6"]
    for k, n_ in enumerate(gl):
        fx.add(17.15 + k * 0.055, harp(hz(n_), 3.0, bright=0.5, seed=k), 0.38 + 0.02 * k, -0.4 + 0.07 * k)
    # destellos de celesta mientras las medallas aparecen
    spark = ["E6", "G6", "C7", "A6", "D6", "G6", "E6", "C7"]
    for k, n_ in enumerate(spark):
        fx.add(17.9 + k * 0.33 + RNG.uniform(-0.05, 0.05), celesta(hz(n_), 1.6, 0.16), 1.0, RNG.uniform(-0.7, 0.7))
    # --- B: violines con la melodía, celesta doblando, chelos, piano, colchón ---
    pts = []
    mel_b = melody_times(MEL_B, T_B)
    for i, (t, n_, d) in enumerate(mel_b):
        # dinámica de la frase: crece hasta el Mi agudo (24 s) y se recoge al final
        tm = t + d / 2
        dyn = 0.62 + 0.38 * math.exp(-((tm - 25.0) / 3.2) ** 2) - 0.15 * max(0.0, (tm - 30.0) / 4.0)
        pts.append((t - T_B, hz(n_), dyn))
    last_end = mel_b[-1][0] + mel_b[-1][2]
    strg.add(T_B - 0.08, section(pts, last_end - T_B + 0.9, octave_mix=(1.0, 0.5), bright=0.55, gain=1.05,
                                 seed=3), 1.0)
    for (t, n_, d) in mel_b:
        cel.add(t, celesta(hz(n_, 1), max(2.0, d + 1.0), 0.40), 1.0, 0.25)
    bass_pts = []
    for b, ch in enumerate(HARM_B):
        arpeggio(pno, T_B + b * BAR, ch, vel=0.22 if b < 6 else 0.18)
        bass, tones = CH[ch]
        bass_pts.append((b * BAR, hz(bass), 0.8 if b < 6 else 0.6))
        strg.add(T_B + b * BAR - 0.25, pad([hz(x) for x in tones] + [hz(tones[2], 1)], BAR + 0.25,
                                          attack=0.8, release=1.4, bright=0.45,
                                          gain=0.62 + 0.28 * math.exp(-((b - 3) / 1.6) ** 2)))
    low.add(T_B - 0.05, section(bass_pts, 8 * BAR + 1.0, octave_mix=(1.0,), bright=0.3, vib=0.003, voices=4,
                                attack=0.25, gain=0.95, seed=5, glide=0.05), 1.0)
    # trompas suaves que sostienen el clímax (compases 19-21)
    for b, chord in ((2, ["E3", "G3", "C4"]), (3, ["F3", "A3", "C4", "E4"]), (4, ["E3", "G3", "C4"])):
        low.add(T_B + b * BAR - 0.2, pad([hz(x) for x in chord], BAR + 0.2, attack=0.7, release=1.2, bright=0.6,
                                         gain=0.55), 1.0)
    # redoble de timbal hacia la nota más alta (24 s) y campana en ella
    low.add(22.2, timpani_roll(1.8, hz("C2")), 0.6)
    low.add(24.0, timpani_roll(0.25, hz("C2"), peak=0.9), 0.55)
    fx.add(24.0, chime(hz("E5")), 0.28, 0.3)
    # --- coda: eco de la última frase en celesta, campanas y acorde final ---
    coda = [("G5", 0.0), ("E5", 0.5), ("C5", 1.0), ("G4", 1.5), ("E5", 2.4), ("C5", 2.9), ("G5", 3.6), ("C6", 4.3)]
    for n_, dt in coda:
        cel.add(T_CODA + dt * BEAT * 1.5, celesta(hz(n_), 2.6, 0.36), 1.0, RNG.uniform(-0.4, 0.4))
    strg.add(T_CODA - 0.4, pad([hz("C3"), hz("G3"), hz("E4"), hz("G4")], 7.6, attack=1.0, release=2.4,
                               bright=0.3, gain=0.5))
    pno.add(T_CODA, piano(hz("C2"), 6.5, vel=0.30, release=1.8), 0.8)
    fx.add(37.0, chime(hz("C6")), 0.30, -0.2)
    fx.add(37.0, chime(hz("G5")), 0.20, 0.3)
    fx.add(37.6, chime(hz("E6")), 0.14, 0.5)
    return cel, pno, strg, low, fx


# --------------------------------------------------------------------------- #
# Masterización
# --------------------------------------------------------------------------- #
def master(buses, target=-14.5, ceiling_db=-2.0):
    cel, pno, strg, low, fx = buses
    hall = reverb_ir(3.4, 0.03, 41)
    room = reverb_ir(1.6, 0.012, 42)
    mix = (cel.x * 0.24 + apply_reverb(cel.x, hall, 0.14) +
           pno.x * 0.70 + apply_reverb(pno.x, room, 0.20) + apply_reverb(pno.x, hall, 0.22) +
           strg.x * 0.80 + apply_reverb(strg.x, hall, 0.36) +
           low.x * 0.80 + apply_reverb(low.x, hall, 0.22) +
           fx.x * 0.70 + apply_reverb(fx.x, hall, 0.45))
    mix = signal.sosfilt(signal.butter(4, 40 / (SR / 2), "high", output="sos"), mix, axis=0)
    mix = mix - 0.40 * lp(mix, 90, 2)
    mix = signal.sosfilt(signal.butter(6, 16000 / (SR / 2), "low", output="sos"), mix, axis=0)
    win = int(0.03 * SR)
    lvl = np.sqrt(np.convolve(np.mean(mix ** 2, 1), np.ones(win) / win, "same").clip(1e-12))
    thr = np.percentile(lvl[lvl > 1e-4], 88)
    gr = np.where(lvl > thr, (thr / lvl) ** 0.30, 1.0)
    mix *= _smooth_gain(gr, attack=0.02, release=0.35)[:, None]
    y = mix / np.abs(mix).max() * 0.5
    for _ in range(4):
        L = loudness(y)
        y = y * 10 ** ((target - L) / 20)
        y = true_peak_limiter(y, ceiling_db)
    L = loudness(y)
    t = np.arange(len(y)) / SR
    y = y * np.clip(t / 0.05, 0, 1)[:, None] * np.clip((DURATION - t) / 1.6, 0, 1)[:, None]
    up = signal.resample_poly(y, 4, 1, axis=0)
    print(f"  sonoridad {L:.1f} LUFS, pico real {20 * np.log10(np.abs(up).max()):.2f} dBTP")
    return y


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="build/navidad/musica.wav")
    a = ap.parse_args(argv)
    y = master(compose())
    write_wav(a.out, y)
    print("OK", a.out, f"{len(y) / SR:.1f}s")


if __name__ == "__main__":
    main()
