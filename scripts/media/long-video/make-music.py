"""Soft background music for the long video, made here from nothing (no samples, no network):
a slow pad, a gentle plucked arpeggio and a low note, over four chords that go round and round.
    python scripts/media/long-video/make-music.py <seconds> <out.wav>
"""
import sys
import wave

import numpy as np

SR = 44100
seconds = float(sys.argv[1]) if len(sys.argv) > 1 else 480
out = sys.argv[2] if len(sys.argv) > 2 else "music.wav"
BPM = 84
beat = 60 / BPM
bar = beat * 4
rng = np.random.default_rng(7)
n = int(seconds * SR)
L = np.zeros(n)
R = np.zeros(n)

def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)

# chords (midi): Cmaj9, Am9, Fmaj7(add 9), Gsus/G6, each for two bars
chords = [
    [48, 55, 59, 62, 64],
    [45, 55, 59, 60, 64],
    [41, 52, 57, 60, 64],
    [43, 53, 59, 62, 67],
]

def env_ar(length, attack, release):
    t = np.arange(length) / SR
    e = np.minimum(1, t / attack) * np.minimum(1, (length / SR - t) / release)
    return np.clip(e, 0, 1)

def add(buf, start, sig, pan=0.5):
    i = int(start * SR)
    if i >= n:
        return
    j = min(n, i + len(sig))
    buf[0][i:j] += sig[: j - i] * (1 - pan)
    buf[1][i:j] += sig[: j - i] * pan

def pad(freq, length):
    t = np.arange(int(length * SR)) / SR
    s = np.zeros_like(t)
    for d in (-0.0035, 0.0, 0.0035):  # slightly detuned copies: the pad breathes
        f = freq * (1 + d)
        s += np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t)
    return s * env_ar(len(t), 2.4, 3.0) / 6

def pluck(freq, length=1.6):
    t = np.arange(int(length * SR)) / SR
    s = np.sin(2 * np.pi * freq * t) + 0.4 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t * 5) + 0.15 * np.sin(2 * np.pi * 3 * freq * t) * np.exp(-t * 8)
    return s * np.exp(-t * 2.6) * np.minimum(1, t / 0.006)

buf = (L, R)
t = 0.0
k = 0
while t < seconds:
    ch = chords[k % 4]
    length = bar * 2
    # pad: every note, spread left and right
    for i, m in enumerate(ch):
        add(buf, t, pad(hz(m + 12), length + 2.5) * 0.55, pan=0.25 + 0.5 * (i % 2) * 0.9 + 0.1)
    # a low note
    add(buf, t, pad(hz(ch[0] - 12), length + 1.5) * 0.9, 0.5)
    # a plucked arpeggio on every eighth note, a little different each round
    notes = [ch[1] + 12, ch[2] + 12, ch[3] + 12, ch[4] + 12, ch[3] + 12, ch[2] + 12]
    for e in range(16):
        if (e + k) % 4 == 3 and e % 8 != 0:
            continue  # leave some air
        m = notes[(e + (k % 2)) % len(notes)] + (12 if e % 8 == 6 else 0)
        add(buf, t + e * beat / 2, pluck(hz(m)) * (0.20 if e % 2 == 0 else 0.13), pan=0.2 + 0.6 * ((e * 3) % 5) / 4)
    t += length
    k += 1

L, R = buf

def reverb(x):
    y = x.copy()
    for delay, gain in ((0.113, 0.34), (0.171, 0.28), (0.239, 0.22), (0.347, 0.16), (0.52, 0.1)):
        d = int(delay * SR)
        y[d:] += x[:-d] * gain
    return y

# one echo and a soft room, a gentle fade in and out
echo = int(beat * 0.75 * SR)
L2 = reverb(L)
R2 = reverb(R)
L2[echo:] += R[:-echo] * 0.22
R2[echo:] += L[:-echo] * 0.22
fade = np.minimum(1, np.arange(n) / (SR * 3)) * np.minimum(1, (n - np.arange(n)) / (SR * 5))
audio = np.stack([L2 * fade, R2 * fade], axis=1)
audio = audio / np.max(np.abs(audio)) * 0.6
pcm = (audio * 32767).astype(np.int16)
with wave.open(out, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f"{out}: {seconds:.0f} s")
