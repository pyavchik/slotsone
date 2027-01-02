#!/usr/bin/env python3
"""Generates frontend/public/sounds/neon. Needs numpy and ffmpeg.

Everything is composed here, in C major pentatonic, so there are no samples to license.
"""
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 48000
OUT = Path(__file__).resolve().parent.parent / 'frontend/public/sounds/neon'
rng = np.random.default_rng(7)
NOTE = {n: i for i, n in enumerate(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])}


def hz(name):
    return 440 * 2 ** ((NOTE[name[:-1]] + 12 * (int(name[-1]) + 1) - 69) / 12)


def t(sec):
    return np.arange(int(sec * SR)) / SR


def decay(sec, tau, attack=0.002):
    x = t(sec)
    return np.minimum(1, x / attack) * np.exp(-x / tau) * np.minimum(1, (sec - x) / 0.01)


def band(x, lo, hi):
    """Brick-soft band filter in the frequency domain."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    gain = 1 / (1 + (lo / np.maximum(f, 1)) ** 6) / (1 + (f / hi) ** 6)
    return np.fft.irfft(np.fft.rfft(x) * gain, len(x))


def noise(sec, lo, hi):
    x = band(rng.standard_normal(int(sec * SR)), lo, hi)
    return x / np.max(np.abs(x))


def sweep(f0, f1, sec, curve=1.0):
    x = t(sec) / sec
    f = f0 * (f1 / f0) ** (x ** curve)
    return 2 * np.pi * np.cumsum(f) / SR


def bell(freq, sec=1.2, bright=2.2):
    """Two-operator FM: a glassy attack that mellows as it rings."""
    x = t(sec)
    index = bright * np.exp(-x / 0.12) + 0.25
    a = np.sin(2 * np.pi * freq * x + index * np.sin(2 * np.pi * freq * 3.5 * x))
    b = np.sin(2 * np.pi * freq * 2.002 * x) * np.exp(-x / 0.25) * 0.35
    c = np.sin(2 * np.pi * freq * 5.4 * x) * np.exp(-x / 0.05) * 0.2
    return (a + b + c) * decay(sec, sec / 4)


def pluck(freq, sec=0.6):
    """Warm synth pluck: a detuned saw pair through a closing filter."""
    x = t(sec)
    y = np.zeros_like(x)
    for det in (-0.004, 0.004):
        for k in range(1, 14):
            if freq * k > 15000:
                break
            y += np.sin(2 * np.pi * freq * (1 + det) * k * x + k) / k * np.exp(-x * k * 1.6)
    return y * decay(sec, sec / 3, 0.003) * 0.5


def brass(freq, sec):
    """Wide supersaw stab whose brightness swells and settles."""
    x = t(sec)
    open_ = np.minimum(1, x / 0.09) * (0.35 + 0.65 * np.exp(-x / 0.5))
    y = np.zeros_like(x)
    for i, det in enumerate((-0.007, -0.003, 0, 0.003, 0.007)):
        for k in range(1, 18):
            if freq * k > 14000:
                break
            y += np.sin(2 * np.pi * freq * (1 + det) * k * x + i * 1.7 + k) / k * open_ ** (k * 0.16)
    env = np.minimum(1, x / 0.015) * np.minimum(1, (sec - x) / (sec * 0.45))
    return y * env * 0.2


def boom(sec=1.0, f0=130, f1=38):
    return np.sin(sweep(f0, f1, sec, 0.35)) * decay(sec, sec / 3.5, 0.003)


def stereo(x, pan=0.0):
    a = (pan + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1) * np.sqrt(2)


class Mix:
    def __init__(self, sec):
        self.buf = np.zeros((int(sec * SR), 2))

    def add(self, x, at=0.0, gain=1.0, pan=0.0):
        if x.ndim == 1:
            x = stereo(x, pan)
        i = int(at * SR)
        n = min(len(x), len(self.buf) - i)
        if n > 0:
            self.buf[i:i + n] += x[:n] * gain
        return self

    def done(self, wet=0.2, room=0.9, peak=0.89):
        y = self.buf
        if wet:
            y = y + reverb(y, room) * wet
        y = np.tanh(y / max(1e-9, np.max(np.abs(y))) * 1.25)
        fade = int(0.02 * SR)
        y[-fade:] *= np.linspace(1, 0, fade)[:, None]
        return y / np.max(np.abs(y)) * peak


def reverb(y, room):
    n = int(room * SR)
    ir = np.stack([band(rng.standard_normal(n), 350, 9000) for _ in range(2)], 1)
    ir *= np.exp(-np.arange(n) / SR / (room / 5))[:, None]
    ir[: int(0.012 * SR)] = 0
    ir /= np.sqrt(np.sum(ir ** 2, 0))
    size = 1 << int(np.ceil(np.log2(len(y) + n)))
    return np.fft.irfft(np.fft.rfft(y, size, 0) * np.fft.rfft(ir, size, 0), size, 0)[: len(y)]


def loudness(y):
    """Loudest 120 ms, ignoring deep bass that small speakers cannot play."""
    mono = band(np.pad(y.mean(1), (0, 6000)), 150, 9000)
    n = int(0.12 * SR)
    return np.sqrt(np.max(np.convolve(mono**2, np.ones(n) / n, 'valid')))


def save(name, y):
    """Write one file at a balanced loudness, so the game needs no per-file volume table."""
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2')
    y = pcm / 32768
    gain = min(0.13 / loudness(y), 0.55 / np.max(np.abs(y)))
    # WAV where the start must be exact or the loop seamless; MP3 for everything longer.
    exact = name == 'click' or name.startswith('stop') or name.endswith('_loop')
    codec = ['-ac', '1', '-bitexact'] if exact else ['-c:a', 'libmp3lame', '-b:a', '128k']
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
        with wave.open(tmp.name, 'wb') as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(pcm.tobytes())
        target = OUT / f"{name}.{'wav' if exact else 'mp3'}"
        command = ['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, '-map_metadata', '-1', '-af', f'volume={gain:.4f}']
        subprocess.run([*command, *codec, str(target)], check=True)


def click():
    m = Mix(0.14)
    m.add(noise(0.012, 2500, 9000) * decay(0.012, 0.003, 0.0005), 0, 0.7)
    m.add(np.sin(2 * np.pi * hz('C6') * t(0.06)) * decay(0.06, 0.014), 0, 0.5)
    m.add(np.sin(sweep(260, 120, 0.07)) * decay(0.07, 0.018), 0, 0.6)
    return m.done(0.06, 0.25, 0.6)


def spin_start():
    sec = 0.7
    x = t(sec) / sec
    m = Mix(sec)
    air = sum(noise(sec, lo, lo * 2.2) * np.exp(-((x - c) / 0.17) ** 2) for lo, c in ((400, 0.2), (1100, 0.38), (2800, 0.55)))
    m.add(air, 0, 0.5)
    m.add(np.sin(sweep(hz('C3'), hz('C4'), 0.5, 1.6)) * decay(0.5, 0.25, 0.03), 0, 0.45)
    m.add(boom(0.3, 150, 50), 0, 0.7)
    for i, n in enumerate(('C5', 'G5', 'C6')):
        m.add(bell(hz(n), 0.35, 1.2), 0.05 + i * 0.06, 0.12, (i - 1) * 0.5)
    return m.done(0.18, 0.5, 0.75)


def reel_loop():
    """One second, exact loop: soft ratchet ticks over a hum. Built periodic, so there is no seam."""
    sec = 1.0
    y = np.zeros((SR, 2))
    for i in range(24):
        g = 0.5 + 0.14 * (i % 3 == 0) + 0.05 * rng.standard_normal()
        tick = noise(0.03, 1400 + 500 * (i % 2), 5200) * decay(0.03, 0.006, 0.0006) * g
        idx = (int(i * SR / 24) + np.arange(len(tick))) % SR
        y[idx] += stereo(tick, 0.5 * np.sin(i * 2.1))
    hum = sum(np.sin(2 * np.pi * f * t(sec) + f) * a for f, a in ((65, 0.3), (131, 0.2), (196, 0.07)))
    y += stereo(hum * (0.85 + 0.15 * np.sin(2 * np.pi * 6 * t(sec))))
    return y / np.max(np.abs(y)) * 0.5


def reel_stop(i):
    m = Mix(0.45)
    m.add(boom(0.28, 190 - i * 6, 46), 0, 1.0)
    m.add(noise(0.05, 900, 4200) * decay(0.05, 0.01, 0.0005), 0, 0.55)
    for f, a in ((1870, 0.16), (2930, 0.1), (4410, 0.06)):  # inharmonic metal latch
        m.add(np.sin(2 * np.pi * f * (1 + i * 0.012) * t(0.14)) * decay(0.14, 0.022), 0.003, a)
    m.add(pluck(hz(('C4', 'D4', 'E4', 'G4', 'A4')[i]), 0.3), 0, 0.24)
    return m.done(0.12, 0.35, 0.85)


def scatter(i):
    root = ('C5', 'E5', 'G5', 'C6', 'E6')[i]
    m = Mix(1.7)
    m.add(boom(0.4, 110, 45), 0, 0.5)
    m.add(bell(hz(root), 1.5, 2.6), 0, 0.6)
    m.add(bell(hz(root) * 1.5, 1.2, 1.6), 0.05, 0.3, -0.5)
    m.add(bell(hz(root) * 2, 1.2, 1.4), 0.1, 0.3, 0.5)
    for k in range(7 + i * 2):  # glitter
        m.add(bell(hz(root) * rng.choice([2, 3, 4]), 0.3, 0.8), 0.12 + k * 0.05, 0.06, rng.uniform(-0.9, 0.9))
    return m.done(0.4, 1.4)


def riser():
    sec = 4.5
    x = t(sec) / sec
    pulse = 0.55 + 0.45 * np.sin(2 * np.pi * np.cumsum(6 + 12 * x) / SR)
    phase = sweep(hz('G3'), hz('G5'), sec)
    tone = sum(np.sin(phase * k * d + k) / k ** 1.3 for k in range(1, 7) for d in (0.997, 1.003))
    m = Mix(sec)
    level = np.minimum(1, t(sec) / 0.08) * (0.45 + 0.55 * x)
    m.add(tone * pulse * level, 0, 0.16, -0.25)
    m.add(np.roll(tone, 400) * pulse * level, 0, 0.16, 0.25)
    m.add(sum(noise(sec, lo, lo * 2) * np.exp(-((x - c) / 0.3) ** 2) for lo, c in ((700, 0.1), (1600, 0.5), (3600, 0.95))) * level, 0, 0.3)
    beat = 0.0
    while beat < sec - 0.2:  # quickening heartbeat
        m.add(boom(0.2, 105, 45), beat, 0.55)
        beat += 0.42 - 0.24 * beat / sec
    return m.done(0.2, 0.8, 0.7)


def melody(sec, notes, step, tier):
    m = Mix(sec)
    for i, n in enumerate(notes):
        at, pan = i * step, 0.35 * (-1) ** i
        m.add(bell(hz(n), 1.1, 1.8), at, 0.42, pan)
        m.add(pluck(hz(n) / 2, 0.5), at, 0.45, -pan)
    return m


def win_small():
    return melody(1.3, ('C5', 'E5', 'G5'), 0.085, 0).done(0.3, 0.9, 0.7)


def win_nice():
    m = melody(2.3, ('C5', 'E5', 'G5', 'A5', 'C6'), 0.11, 1)
    for n in ('C4', 'E4', 'G4'):
        m.add(brass(hz(n), 1.1), 0.55, 0.3)
    m.add(boom(0.7), 0.55, 0.6)
    return m.done(0.32, 1.2, 0.8)


CHORDS = {'C': ('C4', 'E4', 'G4', 'C5'), 'F': ('C4', 'F4', 'A4', 'C5'), 'G': ('B3', 'D4', 'G4', 'D5'), 'Am': ('C4', 'E4', 'A4', 'E5'), 'C2': ('E4', 'G4', 'C5', 'E5')}


def fanfare(sec, hits, run_step):
    """Impact, brass chords in rhythm, a running bell arpeggio, and a held final chord."""
    m = Mix(sec)
    m.add(boom(1.3, 140, 34), 0, 1.0)
    m.add(noise(1.5, 3000, 12000) * decay(1.5, 0.4, 0.002), 0, 0.2)
    for at, length, chord in hits:
        for j, n in enumerate(CHORDS[chord]):
            m.add(brass(hz(n), length), at, 0.34, (j - 1.5) * 0.4)
        m.add(brass(hz(CHORDS[chord][0]) / 2, length), at, 0.4)
        m.add(boom(0.35, 120, 48), at, 0.6)
        m.add(noise(0.14, 1200, 8000) * decay(0.14, 0.035, 0.001), at, 0.22)
    run = ('C5', 'E5', 'G5', 'A5', 'C6', 'A5', 'G5', 'E5')
    at, i = 0.0, 0
    while at < sec - 1.1:
        m.add(bell(hz(run[i % 8]) * (2 if (i // 8) % 2 else 1), 0.7, 1.4), at, 0.2, 0.7 * np.sin(i))
        at, i = at + run_step, i + 1
    return m.done(0.35, 1.6)


def coins(sec, n):
    m = Mix(sec)
    for _ in range(n):
        f = rng.uniform(3200, 6800)
        ring = sum(np.sin(2 * np.pi * f * r * t(0.16)) * decay(0.16, d, 0.0005) * a for r, d, a in ((1, 0.035, 1), (1.47, 0.025, 0.6), (2.09, 0.014, 0.4)))
        m.add(ring, rng.beta(1.2, 1.8) * (sec - 0.25), rng.uniform(0.08, 0.4), rng.uniform(-0.9, 0.9))
    return m.done(0.14, 0.6, 0.6)


def count_loop():
    """Half a second, exact loop of soft ticks."""
    n = SR // 2
    y = np.zeros((n, 2))
    for i in range(8):
        x = bell(hz(('C6', 'G5')[i % 2]), 0.09, 1.0) * 0.5
        idx = (i * n // 8 + np.arange(len(x))) % n
        y[idx] += stereo(x, 0.3 * (-1) ** i)
    return y / np.max(np.abs(y)) * 0.4


if __name__ == '__main__':
    save('click', click())
    save('spin', spin_start())
    save('reel_loop', reel_loop())
    for i in range(5):
        save(f'stop{i + 1}', reel_stop(i))
        save(f'scatter{i + 1}', scatter(i))
    save('riser', riser())
    save('win_small', win_small())
    save('win_nice', win_nice())
    save('win_big', fanfare(3.6, [(0, 0.45, 'C'), (0.5, 0.45, 'F'), (1.0, 2.3, 'C2')], 0.125))
    save('win_mega', fanfare(4.6, [(0, 0.45, 'C'), (0.5, 0.45, 'Am'), (1.0, 0.45, 'F'), (1.5, 0.45, 'G'), (2.0, 2.4, 'C2')], 0.125))
    save('win_ultra', fanfare(5.8, [(0, 0.45, 'C'), (0.5, 0.45, 'F'), (1.0, 0.45, 'Am'), (1.5, 0.45, 'F'), (2.0, 0.95, 'G'), (3.0, 2.6, 'C2')], 0.0833))
    save('coins', coins(1.6, 70))
    save('count_loop', count_loop())
    print(f'Wrote {len(list(OUT.iterdir()))} files to {OUT}')
