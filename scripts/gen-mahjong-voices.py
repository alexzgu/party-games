#!/usr/bin/env python3
"""Generate Hong Kong Mahjong voice sprite packs (Vocaloid Idol & Parlour/Arcade).

Requires: espeak-ng, ffmpeg, numpy, scipy.

Produces:
  src/games/mahjong/audio/vocaloid-en.mp3
  src/games/mahjong/audio/vocaloid-yue.mp3
  src/games/mahjong/audio/parlour-en.mp3
  src/games/mahjong/audio/parlour-yue.mp3
  src/games/mahjong/audio/sprites.ts
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.signal import butter, resample_poly, sosfiltfilt, stft, istft

SR = 24000
STFT_N = 1024
STFT_HOP = 128
TARGET_PEAK = 10 ** (-1.5 / 20.0)  # -1.5 dBFS (~0.8414)
INTER_CUE_GAP_S = 0.080
CUE_PRE_PAD_S = 0.015
CUE_POST_PAD_S = 0.036

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "src" / "games" / "mahjong" / "audio"

# D major pentatonic frequencies (matches src/games/mahjong/bgm.ts)
NOTES = {
    "D4": 293.66,
    "E4": 329.63,
    "Fs4": 369.99,
    "A4": 440.00,
    "B4": 493.88,
    "D5": 587.33,
    "E5": 659.25,
    "Fs5": 739.99,
    "A5": 880.00,
    "B5": 987.77,
    "D6": 1174.66,
}

RANK_EN = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]
RANK_JP = ["jat1", "ji6", "saam1", "sei3", "ng5", "luk6", "cat1", "baat3", "gau2"]

ACTIONS: list[tuple[str, str, str]] = [
    ("chow", "Chow", "soeng5"),
    ("pong", "Pong", "pung3"),
    ("kong", "Kong", "gong3"),
    ("tenpai", "Ready", "giu3 wu2"),
    ("win", "Mahjong", "sik6 wu2"),
    ("tsumo", "Self draw", "zi6 mo2"),
    ("robKong", "Rob the Kong", "coeng2 gong3"),
    ("draw", "Draw", "lau4 guk6"),
]


def build_cues() -> list[tuple[str, str, str]]:
    cues = list(ACTIONS)
    for i in range(9):
        cues.append((f"t{i}", f"{RANK_EN[i]} Wan", f"{RANK_JP[i]} maan6"))
    for i in range(9):
        cues.append((f"t{9 + i}", f"{RANK_EN[i]} Dot", f"{RANK_JP[i]} tung2"))
    for i in range(9):
        cues.append((f"t{18 + i}", f"{RANK_EN[i]} Bamboo", f"{RANK_JP[i]} sok3"))
    cues.extend([
        ("t27", "East Wind", "dung1 fung1"),
        ("t28", "South Wind", "naam4 fung1"),
        ("t29", "West Wind", "sai1 fung1"),
        ("t30", "North Wind", "bak1 fung1"),
        ("t31", "Red Dragon", "hung4 zung1"),
        ("t32", "Green Dragon", "faat3 coi4"),
        ("t33", "White Dragon", "baak6 baan2"),
    ])
    return cues


# Catchy D-major pentatonic melodies for Vocaloid Idol cues.
# Fundamentals stay in the intelligible soprano range (D4-D5); sparkle cues add a soft upper-octave chime.
VOCALOID_MELODIES: dict[str, tuple[list[str], bool]] = {
    "chow": (["E4", "Fs4"], False),
    "pong": (["Fs4", "A4"], True),
    "kong": (["A4", "D5"], True),
    "tenpai": (["E4", "A4", "B4"], False),
    "win": (["D4", "Fs4", "A4", "D5"], True),
    "tsumo": (["D4", "Fs4", "A4", "D5"], True),
    "robKong": (["E4", "A4", "B4", "D5"], True),
    "draw": (["A4", "Fs4", "D4"], False),
}

TILE_CONTOURS = [
    ["D4", "Fs4"],
    ["E4", "A4"],
    ["Fs4", "A4"],
    ["E4", "Fs4"],
    ["D4", "A4"],
    ["Fs4", "B4"],
    ["A4", "Fs4"],
    ["Fs4", "D4"],
    ["A4", "D5"],
]


def melody_for_key(key: str) -> tuple[list[float], bool]:
    if key in VOCALOID_MELODIES:
        note_names, sparkle = VOCALOID_MELODIES[key]
        return [NOTES[n] for n in note_names], sparkle
    idx = int(key[1:])
    # Rotate contour slightly per suit so Wan/Dot/Bamboo each feel distinct.
    suit_offset = (idx // 9) * 2
    rank = idx % 9
    if idx >= 27:
        # Honor tiles get a slightly lifted regal cadence.
        honor_melodies = [
            ["E4", "B4"],   # East
            ["Fs4", "A4"],  # South
            ["A4", "Fs4"],  # West
            ["Fs4", "D4"],  # North
            ["A4", "D5"],   # Red Dragon
            ["Fs4", "D5"],  # Green Dragon
            ["E4", "A4"],   # White Dragon
        ]
        note_names = honor_melodies[idx - 27]
        return [NOTES[n] for n in note_names], idx >= 31
    contour = TILE_CONTOURS[(rank + suit_offset) % len(TILE_CONTOURS)]
    return [NOTES[n] for n in contour], False


def espeak_wav(text: str, voice: str, speed: int, pitch: int, tmp_dir: Path, tag: str) -> np.ndarray:
    wav_path = tmp_dir / f"{tag}.wav"
    subprocess.run(
        [
            "espeak-ng",
            "-v", voice,
            "-s", str(speed),
            "-p", str(pitch),
            "-a", "180",
            "-g", "3",
            "-w", str(wav_path),
            text,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    sr, data = wavfile.read(str(wav_path))
    if data.dtype == np.int16:
        x = data.astype(np.float64) / 32768.0
    elif data.dtype == np.int32:
        x = data.astype(np.float64) / 2147483648.0
    else:
        x = data.astype(np.float64)
    if x.ndim > 1:
        x = x.mean(axis=1)
    if sr != SR:
        g = math.gcd(sr, SR)
        x = resample_poly(x, SR // g, sr // g)
    return x.astype(np.float64)


def trim_silence(x: np.ndarray, thresh_db: float = -36.0, margin_s: float = 0.012) -> np.ndarray:
    peak = float(np.max(np.abs(x))) if len(x) else 0.0
    if peak < 1e-6:
        return x
    win = max(1, int(0.008 * SR))
    env = np.sqrt(np.convolve(x ** 2, np.ones(win) / win, mode="same"))
    thresh = max(peak * (10 ** (thresh_db / 20.0)), 1e-4)
    active = np.flatnonzero(env > thresh)
    if len(active) == 0:
        return x
    margin = int(margin_s * SR)
    lo = max(0, int(active[0]) - margin)
    hi = min(len(x), int(active[-1]) + margin)
    return x[lo:hi]


def apply_fade(x: np.ndarray, fade_in_s: float, fade_out_s: float) -> np.ndarray:
    y = x.copy()
    n_in = min(len(y) // 3, max(1, int(fade_in_s * SR)))
    n_out = min(len(y) // 3, max(1, int(fade_out_s * SR)))
    y[:n_in] *= 0.5 * (1.0 - np.cos(np.pi * np.arange(n_in) / n_in))
    y[-n_out:] *= 0.5 * (1.0 + np.cos(np.pi * np.arange(n_out) / n_out))
    return y


def normalize_peak(x: np.ndarray, target: float = TARGET_PEAK) -> np.ndarray:
    peak = float(np.max(np.abs(x))) if len(x) else 0.0
    if peak < 1e-6:
        return x
    return x * (target / peak)


def peaking_eq(x: np.ndarray, freq_hz: float, gain_db: float, q: float = 1.0) -> np.ndarray:
    """Standard RBJ biquad peaking EQ applied zero-phase via sosfiltfilt."""
    a = 10 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq_hz / SR
    alpha = math.sin(w0) / (2.0 * q)
    cos_w0 = math.cos(w0)
    b0 = 1.0 + alpha * a
    b1 = -2.0 * cos_w0
    b2 = 1.0 - alpha * a
    a0 = 1.0 + alpha / a
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha / a
    sos = np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]])
    return sosfiltfilt(sos, x)


def soft_compress(x: np.ndarray, threshold_db: float = -16.0, ratio: float = 3.0, knee_db: float = 6.0) -> np.ndarray:
    win_att = math.exp(-1.0 / (0.005 * SR))
    win_rel = math.exp(-1.0 / (0.060 * SR))
    abs_x = np.abs(x)
    env = np.empty_like(abs_x)
    prev = 0.0
    for i in range(len(abs_x)):
        s = abs_x[i]
        coeff = win_att if s > prev else win_rel
        prev = coeff * prev + (1.0 - coeff) * s
        env[i] = prev
    env_db = 20.0 * np.log10(np.maximum(env, 1e-7))
    half_knee = knee_db / 2.0
    diff = env_db - threshold_db
    gain_db = np.zeros_like(env_db)
    over = diff >= half_knee
    in_knee = (diff > -half_knee) & (diff < half_knee)
    gain_db[over] = (1.0 / ratio - 1.0) * diff[over]
    gain_db[in_knee] = (1.0 / ratio - 1.0) * ((diff[in_knee] + half_knee) ** 2) / (2.0 * knee_db)
    gain = 10.0 ** (gain_db / 20.0)
    return x * gain


def extract_envelope_and_voicing(
    x: np.ndarray,
    cep_cutoff_bins: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compute STFT, liftered log-magnitude spectral envelope, voicing probability, and frame times."""
    freqs, times, Z = stft(x, fs=SR, window="hann", nperseg=STFT_N, noverlap=STFT_N - STFT_HOP, boundary="zeros")
    mag = np.abs(Z)
    n_bins, n_frames = mag.shape

    # Real cepstrum liftering: keeps smooth vocal tract formants and strips pitch harmonics.
    log_mag = np.log(np.maximum(mag, 1e-5))
    # Mirror magnitude spectrum to full N-point real even spectrum
    full_log = np.vstack([log_mag, log_mag[-2:0:-1, :]])
    cep = np.fft.irfft(full_log, n=STFT_N, axis=0)
    lifter = np.zeros(STFT_N)
    lifter[0] = 1.0
    lifter[1:cep_cutoff_bins] = 1.0
    lifter[cep_cutoff_bins : cep_cutoff_bins + 6] = 0.5 * (
        1.0 + np.cos(np.pi * np.arange(6) / 6.0)
    )
    lifter[STFT_N - cep_cutoff_bins + 1 :] = lifter[1:cep_cutoff_bins][::-1]
    lifter[STFT_N - cep_cutoff_bins - 5 : STFT_N - cep_cutoff_bins + 1] = lifter[
        cep_cutoff_bins : cep_cutoff_bins + 6
    ][::-1]
    cep_l = cep * lifter[:, None]
    env_full = np.fft.rfft(cep_l, n=STFT_N, axis=0).real
    env = np.exp(np.clip(env_full[:n_bins, :], -12.0, 6.0))

    # Voiced/unvoiced probability from low-band vs high-band energy + spectral flatness.
    low_mask = (freqs >= 110.0) & (freqs <= 1650.0)
    high_mask = (freqs >= 2600.0) & (freqs <= 8000.0)
    low_e = np.sqrt(np.mean(mag[low_mask, :] ** 2, axis=0) + 1e-12)
    high_e = np.sqrt(np.mean(mag[high_mask, :] ** 2, axis=0) + 1e-12)
    ratio = low_e / (low_e + high_e + 1e-9)

    band_mag = np.maximum(mag[(freqs >= 180.0) & (freqs <= 6500.0), :], 1e-8)
    flatness = np.exp(np.mean(np.log(band_mag), axis=0)) / (np.mean(band_mag, axis=0) + 1e-12)

    voiced_raw = np.clip((ratio - 0.30) / 0.40, 0.0, 1.0) * np.clip((0.55 - flatness) / 0.35, 0.0, 1.0)
    # Gate out near-silence
    frame_rms = np.sqrt(np.mean(mag ** 2, axis=0))
    peak_rms = float(np.max(frame_rms)) if len(frame_rms) else 1e-6
    active = np.clip((frame_rms / max(peak_rms, 1e-6) - 0.04) / 0.08, 0.0, 1.0)
    voiced = gaussian_filter1d(voiced_raw * active, sigma=1.1)
    return Z, env, voiced, freqs


def warp_envelope(env: np.ndarray, freqs: np.ndarray, shift: float) -> np.ndarray:
    """Shift spectral envelope formants by `shift` (>1 brighter/smaller tract, <1 deeper/warmer)."""
    src_freqs = freqs / shift
    out = np.empty_like(env)
    max_f = freqs[-1]
    for t in range(env.shape[1]):
        # Interpolate in log domain for smooth formant peaks
        log_e = np.log(np.maximum(env[:, t], 1e-6))
        warped = np.interp(src_freqs, freqs, log_e, left=log_e[0], right=log_e[-1] - 4.0)
        # Gentle attenuation when extrapolating past Nyquist
        beyond = src_freqs > max_f
        if np.any(beyond):
            warped[beyond] -= 2.5 * ((src_freqs[beyond] - max_f) / 4000.0)
        out[:, t] = np.exp(warped)
    return out


def estimate_f0_track(x: np.ndarray, voiced: np.ndarray, n_frames: int, f_min: float = 80.0, f_max: float = 340.0) -> np.ndarray:
    """Normalized autocorrelation F0 tracker (preserves natural Cantonese tones cleanly)."""
    win_len = 640  # ~26.7 ms
    min_lag = int(SR / f_max)
    max_lag = int(SR / f_min)
    padded = np.pad(x, (win_len // 2, win_len // 2))
    f0 = np.zeros(n_frames)
    for i in range(n_frames):
        if voiced[i] < 0.2:
            continue
        start = i * STFT_HOP
        frame = padded[start : start + win_len]
        if len(frame) < win_len:
            continue
        frame = frame - np.mean(frame)
        if np.sum(frame ** 2) < 1e-6:
            continue
        corr = np.correlate(frame, frame, mode="full")[win_len - 1 :]
        if corr[0] < 1e-8:
            continue
        search = corr[min_lag : max_lag + 1]
        best_idx = int(np.argmax(search))
        if search[best_idx] / corr[0] < 0.25:
            continue
        lag = min_lag + best_idx
        # Parabolic interpolation around peak
        if 0 < best_idx < len(search) - 1:
            y0, y1, y2 = corr[lag - 1], corr[lag], corr[lag + 1]
            denom = 2.0 * (y0 - 2.0 * y1 + y2)
            if abs(denom) > 1e-9:
                lag = lag + np.clip((y0 - y2) / denom, -0.5, 0.5)
        f0[i] = SR / lag

    valid = np.flatnonzero(f0 > 0)
    if len(valid) == 0:
        return np.full(n_frames, 145.0)
    f0_med = f0.copy()
    f0_med[valid] = median_filter(f0[valid], size=min(5, len(valid)))
    interp_f0 = np.interp(np.arange(n_frames), valid, f0_med[valid])
    return gaussian_filter1d(interp_f0, sigma=1.2)


def synth_harmonic_carrier(f0_samples: np.ndarray, brightness_exp: float = 0.25, max_freq_hz: float = 6800.0) -> np.ndarray:
    """Silky bandlimited additive harmonic carrier with instantaneous phase integration.

    Uses a mild harmonic tilt (default 1/k^0.25) so the cepstral vocal-tract envelope
    alone controls natural F1/F2/F3 balance without double-darkening upper formants.
    """
    n = len(f0_samples)
    phase = 2.0 * math.pi * np.cumsum(f0_samples) / SR
    out = np.zeros(n, dtype=np.float64)
    min_f = float(np.min(f0_samples))
    max_k = min(40, int(max_freq_hz / max(min_f, 60.0)))
    for k in range(1, max_k + 1):
        hk_freq = k * f0_samples
        # Smooth anti-aliasing fade near max_freq_hz
        mask = np.clip((max_freq_hz - hk_freq) / 1400.0, 0.0, 1.0)
        if not np.any(mask > 0):
            break
        amp = (1.0 / (k ** brightness_exp)) * mask
        out += amp * np.sin(k * phase)
    rms = float(np.sqrt(np.mean(out ** 2))) + 1e-9
    return out / rms


def build_vocaloid_f0(n_samples: int, notes_hz: list[float]) -> np.ndarray:
    """D-major pentatonic target contour with 30ms attack scoop, smooth portamento, and delayed vibrato."""
    t = np.arange(n_samples) / SR
    dur = max(n_samples / SR, 0.05)
    n_notes = len(notes_hz)
    log_notes = np.log2(np.array(notes_hz))

    # Even note segments with smooth cosine portamento transitions (26ms).
    seg_dur = dur / n_notes
    log_f = np.empty(n_samples, dtype=np.float64)
    glide_s = min(0.032, seg_dur * 0.28)
    for i in range(n_samples):
        ti = t[i]
        idx = min(n_notes - 1, int(ti / seg_dur))
        local = ti - idx * seg_dur
        if idx > 0 and local < glide_s:
            u = 0.5 * (1.0 - math.cos(math.pi * local / glide_s))
            log_f[i] = log_notes[idx - 1] * (1.0 - u) + log_notes[idx] * u
        else:
            log_f[i] = log_notes[idx]

    # Gentle 30ms pitch attack scoop (-1.5 semitones gliding up).
    scoop_len = min(n_samples, int(0.032 * SR))
    if scoop_len > 1:
        u = np.arange(scoop_len) / scoop_len
        scoop_semitones = -1.5 * ((1.0 - u) ** 2)
        log_f[:scoop_len] += scoop_semitones / 12.0

    # Subtle 5.5 Hz vibrato (±20 cents) ramping in after ~90ms on sustained segments.
    vib_delay = 0.090
    vib_ramp = np.clip((t - vib_delay) / 0.090, 0.0, 1.0)
    vib_cents = 20.0 * vib_ramp * np.sin(2.0 * math.pi * 5.5 * np.maximum(t - vib_delay, 0.0))
    log_f += vib_cents / 1200.0

    return 2.0 ** log_f


def synth_sparkle_chime(n_samples: int, notes_hz: list[float], rng: np.random.Generator) -> np.ndarray:
    """Delicate upper-octave bell shimmer layered softly on win/tsumo/kong/robKong/pong."""
    dur = max(n_samples / SR, 0.05)
    t = np.arange(n_samples) / SR
    out = np.zeros(n_samples, dtype=np.float64)
    n_notes = len(notes_hz)
    step = dur / (n_notes + 0.3)
    for i, hz in enumerate(notes_hz):
        onset = int(i * step * SR)
        if onset >= n_samples:
            break
        f = hz * 2.0  # One octave above vocaloid melody
        # Cap gently so it stays crystalline, never shrill
        if f > 1250.0:
            f = hz * 1.0
        rem = n_samples - onset
        lt = np.arange(rem) / SR
        att = np.clip(lt / 0.008, 0.0, 1.0)
        dec = np.exp(-lt / 0.22)
        tone = 0.72 * np.sin(2.0 * math.pi * f * lt) + 0.28 * np.sin(4.0 * math.pi * f * lt) * np.exp(-lt / 0.10)
        out[onset:] += att * dec * tone
    # Tiny stereo-like sparkle smoothness
    out = sosfiltfilt(butter(2, 3800.0, btype="lowpass", fs=SR, output="sos"), out)
    peak = float(np.max(np.abs(out))) + 1e-9
    return (out / peak) * 0.12  # ~ -18 dBFS relative to vocal


def process_vocaloid(raw: np.ndarray, key: str, rng: np.random.Generator) -> np.ndarray:
    x = trim_silence(raw, thresh_db=-36.0, margin_s=0.012)
    if len(x) < int(0.08 * SR):
        x = raw

    # Cepstral cutoff 52 (~2.17 ms) preserves bright soprano formants cleanly.
    Z_orig, env_orig, voiced, freqs = extract_envelope_and_voicing(x, cep_cutoff_bins=52)
    env_shift = warp_envelope(env_orig, freqs, shift=1.23)

    # Target melody F0
    notes_hz, sparkle = melody_for_key(key)
    f0 = build_vocaloid_f0(len(x), notes_hz)

    # Flat-ish harmonic carrier so the shifted vocal-tract envelope dictates F1/F2/F3 crisply.
    carrier = synth_harmonic_carrier(f0, brightness_exp=0.22, max_freq_hz=6400.0)

    # Match length cleanly in STFT domain
    _, _, Z_car = stft(carrier, fs=SR, window="hann", nperseg=STFT_N, noverlap=STFT_N - STFT_HOP, boundary="zeros")
    n_frames = min(Z_orig.shape[1], Z_car.shape[1])
    Z_orig = Z_orig[:, :n_frames]
    Z_car = Z_car[:, :n_frames]
    env_orig = env_orig[:, :n_frames]
    env_shift = env_shift[:, :n_frames]
    voiced = voiced[:n_frames]

    # Whiten carrier magnitude to impose clean formant envelope without spectral double-coloring.
    car_mag = np.abs(Z_car)
    car_phase = np.exp(1j * np.angle(Z_car))
    # Smooth carrier energy envelope slightly across frequency so harmonics stay intact.
    car_norm = np.sqrt(np.mean(car_mag ** 2, axis=0) + 1e-8)
    Z_voiced = (car_mag / car_norm[None, :]) * env_shift * car_phase

    # Preserve original unvoiced consonants with slight brightening for crisp diction.
    env_cons = warp_envelope(env_orig, freqs, shift=1.10)
    cons_ratio = env_cons / np.maximum(env_orig, 1e-5)
    cons_ratio = np.clip(cons_ratio, 0.4, 2.2)
    Z_unvoiced = Z_orig * cons_ratio

    # Match energy of voiced frames to original speech envelope smoothly.
    orig_frame_e = np.sqrt(np.mean(np.abs(Z_orig) ** 2, axis=0) + 1e-9)
    voic_frame_e = np.sqrt(np.mean(np.abs(Z_voiced) ** 2, axis=0) + 1e-9)
    gain_match = np.clip(orig_frame_e / voic_frame_e, 0.0, 6.0)
    gain_match = gaussian_filter1d(gain_match, sigma=0.8)
    Z_voiced *= gain_match[None, :]

    # Blend voiced and unvoiced crisply
    v_w = np.clip(voiced, 0.0, 1.0)[None, :]
    Z_out = Z_voiced * v_w + Z_unvoiced * (1.0 - v_w)

    _, y = istft(Z_out, fs=SR, window="hann", nperseg=STFT_N, noverlap=STFT_N - STFT_HOP, boundary=True)
    y = y[: len(x)]
    if len(y) < len(x):
        y = np.pad(y, (0, len(x) - len(y)))

    # Add subtle airy breath shimmer (~ -24 dB) during voiced segments.
    noise = rng.standard_normal(len(y))
    breath = sosfiltfilt(butter(2, [1800.0, 5200.0], btype="bandpass", fs=SR, output="sos"), noise)
    # Envelope-follow speech softly
    win = max(1, int(0.015 * SR))
    env_t = np.sqrt(np.convolve(y ** 2, np.ones(win) / win, mode="same"))
    env_t /= float(np.max(env_t)) + 1e-9
    breath_gain = env_t * (10 ** (-24.0 / 20.0)) * (float(np.max(np.abs(y))) + 1e-6)
    y = y + breath * breath_gain

    # Optional subtle upper-octave twinkle on special actions
    if sparkle:
        y = y + synth_sparkle_chime(len(y), notes_hz, rng) * (float(np.max(np.abs(y))) + 1e-6)

    # Clean de-rumble + warm de-harsh lowpass (<6.4 kHz)
    y = sosfiltfilt(butter(2, 140.0, btype="highpass", fs=SR, output="sos"), y)
    # Bright, clear vocaloid sheen without harshness
    y = peaking_eq(y, freq_hz=2800.0, gain_db=3.2, q=0.9)
    y = sosfiltfilt(butter(3, 6400.0, btype="lowpass", fs=SR, output="sos"), y)
    y = apply_fade(y, fade_in_s=0.008, fade_out_s=0.018)
    y = normalize_peak(y, TARGET_PEAK)
    return y


def process_parlour(raw: np.ndarray) -> np.ndarray:
    x = trim_silence(raw, thresh_db=-38.0, margin_s=0.010)
    if len(x) < int(0.08 * SR):
        x = raw

    # Cepstral cutoff 68 (~2.83 ms) retains rich warm chest formants cleanly.
    Z_orig, env_orig, voiced, freqs = extract_envelope_and_voicing(x, cep_cutoff_bins=68)
    env_warm = warp_envelope(env_orig, freqs, shift=0.92)

    # Track natural F0 (preserves all 6 Cantonese tones & English stress) and shift gently warmer (0.90x).
    f0_frames = estimate_f0_track(x, voiced, Z_orig.shape[1], f_min=80.0, f_max=340.0)
    f0_target_frames = np.clip(f0_frames * 0.90, 82.0, 320.0)
    frame_centers = np.arange(len(f0_target_frames)) * STFT_HOP
    f0_samples = np.interp(np.arange(len(x)), frame_centers, f0_target_frames)

    # Mild harmonic tilt so natural F1/F2/F3 formants shine through cleanly without buzz.
    carrier = synth_harmonic_carrier(f0_samples, brightness_exp=0.28, max_freq_hz=5200.0)
    _, _, Z_car = stft(carrier, fs=SR, window="hann", nperseg=STFT_N, noverlap=STFT_N - STFT_HOP, boundary="zeros")
    n_frames = min(Z_orig.shape[1], Z_car.shape[1])
    Z_orig = Z_orig[:, :n_frames]
    Z_car = Z_car[:, :n_frames]
    env_orig = env_orig[:, :n_frames]
    env_warm = env_warm[:, :n_frames]
    voiced = voiced[:n_frames]

    car_mag = np.abs(Z_car)
    car_phase = np.exp(1j * np.angle(Z_car))
    car_norm = np.sqrt(np.mean(car_mag ** 2, axis=0) + 1e-8)
    Z_voiced = (car_mag / car_norm[None, :]) * env_warm * car_phase

    # Match frame loudness to original
    orig_frame_e = np.sqrt(np.mean(np.abs(Z_orig) ** 2, axis=0) + 1e-9)
    voic_frame_e = np.sqrt(np.mean(np.abs(Z_voiced) ** 2, axis=0) + 1e-9)
    gain_match = gaussian_filter1d(np.clip(orig_frame_e / voic_frame_e, 0.0, 6.0), sigma=0.8)
    Z_voiced *= gain_match[None, :]

    # Keep unvoiced consonants crisp
    v_w = np.clip(voiced, 0.0, 1.0)[None, :]
    Z_out = Z_voiced * v_w + Z_orig * (1.0 - v_w)

    _, y = istft(Z_out, fs=SR, window="hann", nperseg=STFT_N, noverlap=STFT_N - STFT_HOP, boundary=True)
    y = y[: len(x)]
    if len(y) < len(x):
        y = np.pad(y, (0, len(x) - len(y)))

    # Warm parlour voicing: highpass 85 Hz, chest boost +2.5 dB @ 270 Hz, crisp presence @ 2.1 kHz, de-buzz lowpass 4.9 kHz.
    y = sosfiltfilt(butter(2, 85.0, btype="highpass", fs=SR, output="sos"), y)
    y = peaking_eq(y, freq_hz=270.0, gain_db=2.5, q=1.0)
    y = peaking_eq(y, freq_hz=2100.0, gain_db=2.8, q=0.9)
    y = sosfiltfilt(butter(3, 4900.0, btype="lowpass", fs=SR, output="sos"), y)

    # Tight soft-knee compression for punchy short callouts
    y = soft_compress(y, threshold_db=-16.0, ratio=3.0, knee_db=6.0)
    y = apply_fade(y, fade_in_s=0.006, fade_out_s=0.015)
    y = normalize_peak(y, TARGET_PEAK)
    return y


def encode_mp3(pcm: np.ndarray, wav_path: Path, mp3_path: Path, bitrate: str = "40k") -> None:
    clipped = np.clip(pcm, -1.0, 1.0)
    wavfile.write(str(wav_path), SR, (clipped * 32767.0).astype(np.int16))
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel", "error",
            "-i", str(wav_path),
            "-ar", str(SR),
            "-ac", "1",
            "-c:a", "libmp3lame",
            "-b:a", bitrate,
            str(mp3_path),
        ],
        check=True,
    )


def decode_mp3(mp3_path: Path) -> np.ndarray:
    res = subprocess.run(
        [
            "ffmpeg",
            "-loglevel", "error",
            "-i", str(mp3_path),
            "-f", "f32le",
            "-ar", str(SR),
            "-ac", "1",
            "-",
        ],
        check=True,
        stdout=subprocess.PIPE,
    )
    return np.frombuffer(res.stdout, dtype=np.float32).astype(np.float64)


def build_pack(
    pack_id: str,
    persona: str,
    lang: str,
    cues: list[tuple[str, str, str]],
    tmp_dir: Path,
    rng: np.random.Generator,
) -> tuple[dict[str, list[float]], dict[str, float]]:
    if persona == "vocaloid":
        voice = "en-us+f3" if lang == "en" else "yue-Latn-jyutping+f3"
        speed = 152 if lang == "en" else 148
        pitch = 65
    else:
        voice = "en-us" if lang == "en" else "yue-Latn-jyutping"
        speed = 166 if lang == "en" else 156
        pitch = 42 if lang == "en" else 44

    gap = np.zeros(int(INTER_CUE_GAP_S * SR), dtype=np.float64)
    pre_pad = np.zeros(int(CUE_PRE_PAD_S * SR), dtype=np.float64)
    post_pad = np.zeros(int(CUE_POST_PAD_S * SR), dtype=np.float64)

    chunks: list[np.ndarray] = []
    cue_map: dict[str, list[float]] = {}
    cursor = 0

    for key, en_text, jp_text in cues:
        spoken = en_text if lang == "en" else jp_text
        raw = espeak_wav(spoken, voice=voice, speed=speed, pitch=pitch, tmp_dir=tmp_dir, tag=f"{pack_id}_{key}")
        if persona == "vocaloid":
            proc = process_vocaloid(raw, key, rng)
        else:
            proc = process_parlour(raw)

        assert np.all(np.isfinite(proc)), f"NaN/Inf in {pack_id}:{key}"
        segment = np.concatenate([pre_pad, proc, post_pad])
        start_s = cursor / SR
        dur_s = len(segment) / SR
        cue_map[key] = [round(start_s, 4), round(dur_s, 4)]
        chunks.append(segment)
        cursor += len(segment)
        chunks.append(gap)
        cursor += len(gap)

    sprite = np.concatenate(chunks)
    wav_path = tmp_dir / f"{pack_id}.wav"
    mp3_path = OUT_DIR / f"{pack_id}.mp3"
    encode_mp3(sprite, wav_path, mp3_path, bitrate="40k")

    # Decode MP3 back to verify real-world offsets, RMS, peak, and zero bleed!
    decoded = decode_mp3(mp3_path)
    min_rms = float("inf")
    max_peak = 0.0
    max_gap_rms = 0.0
    total_rms = float(np.sqrt(np.mean(decoded ** 2)))

    # Measure any residual delay offset via quick cross-correlation on first 1.5s
    check_n = min(len(sprite), len(decoded), int(1.5 * SR))
    if check_n > 500:
        a = sprite[:check_n]
        b = decoded[:check_n]
        lags = range(-200, 2000)
        best_lag = 0
        best_val = -1.0
        # Coarse check every 8 samples then fine refine
        for lag in range(0, min(1800, len(decoded) - check_n), 8):
            val = float(np.dot(a, decoded[lag : lag + check_n]))
            if val > best_val:
                best_val = val
                best_lag = lag
        for lag in range(max(0, best_lag - 16), min(1800, best_lag + 17)):
            val = float(np.dot(a, decoded[lag : lag + check_n]))
            if val > best_val:
                best_val = val
                best_lag = lag
    else:
        best_lag = 0

    # If ffmpeg decoded with non-zero delay shift, note it (should be ~0 with Xing tag)
    if best_lag > 24:
        print(f"  [warn] {pack_id}: decoded MP3 lag = {best_lag} samples ({best_lag / SR * 1000:.2f} ms)")

    for idx, (key, _, _) in enumerate(cues):
        start_s, dur_s = cue_map[key]
        s0 = max(0, int(round(start_s * SR)))
        s1 = min(len(decoded), int(round((start_s + dur_s) * SR)))
        seg = decoded[s0:s1]
        assert len(seg) > 0, f"Empty decoded segment {pack_id}:{key}"
        rms = float(np.sqrt(np.mean(seg ** 2)))
        pk = float(np.max(np.abs(seg)))
        min_rms = min(min_rms, rms)
        max_peak = max(max_peak, pk)
        assert rms > 0.02, f"Cue too quiet {pack_id}:{key} rms={rms:.5f}"
        assert pk < 1.05, f"Severe clipping {pack_id}:{key} peak={pk:.4f}"

        # Check middle 40ms of the following inter-cue gap for zero bleed
        if idx < len(cues) - 1:
            g0 = s1 + int(0.020 * SR)
            g1 = s1 + int(0.060 * SR)
            if g1 <= len(decoded):
                gap_rms = float(np.sqrt(np.mean(decoded[g0:g1] ** 2)))
                max_gap_rms = max(max_gap_rms, gap_rms)

    stats = {
        "bytes": mp3_path.stat().st_size,
        "duration_s": round(len(decoded) / SR, 2),
        "total_rms": round(total_rms, 4),
        "min_cue_rms": round(min_rms, 4),
        "max_peak": round(max_peak, 4),
        "max_gap_rms": round(max_gap_rms, 5),
        "lag_ms": round(best_lag / SR * 1000.0, 2),
    }
    print(
        f"{pack_id:13s} | {stats['bytes'] / 1024:6.1f} KB | {stats['duration_s']:5.2f} s | "
        f"rms={stats['total_rms']:.3f} | min_cue_rms={stats['min_cue_rms']:.3f} | "
        f"peak={stats['max_peak']:.3f} | gap_rms={stats['max_gap_rms']:.5f} | lag={stats['lag_ms']:.1f}ms"
    )
    return cue_map, stats


def write_sprites_ts(all_maps: dict[str, dict[str, list[float]]]) -> None:
    lines = [
        "// Auto-generated by scripts/gen-mahjong-voices.py — do not hand-edit.",
        "export type SpritePackId = 'vocaloid-en' | 'vocaloid-yue' | 'parlour-en' | 'parlour-yue';",
        "export type SpriteCue = readonly [startSec: number, durSec: number];",
        "",
        "export const VOICE_SPRITES: Readonly<Record<SpritePackId, Readonly<Record<string, SpriteCue>>>> = {",
    ]
    for pack_id in ("vocaloid-en", "vocaloid-yue", "parlour-en", "parlour-yue"):
        lines.append(f"  '{pack_id}': {{")
        for key, (start_s, dur_s) in all_maps[pack_id].items():
            lines.append(f"    {key}: [{start_s}, {dur_s}],")
        lines.append("  },")
    lines.append("};")
    lines.append("")
    (OUT_DIR / "sprites.ts").write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cues = build_cues()
    assert len(cues) == 42, f"Expected 42 cues, got {len(cues)}"

    all_maps: dict[str, dict[str, list[float]]] = {}
    rng = np.random.default_rng(20270102)

    with tempfile.TemporaryDirectory(prefix="mj-voices-") as tmp:
        tmp_dir = Path(tmp)
        for pack_id, persona, lang in (
            ("vocaloid-en", "vocaloid", "en"),
            ("vocaloid-yue", "vocaloid", "yue"),
            ("parlour-en", "parlour", "en"),
            ("parlour-yue", "parlour", "yue"),
        ):
            cue_map, _ = build_pack(pack_id, persona, lang, cues, tmp_dir, rng)
            all_maps[pack_id] = cue_map

    write_sprites_ts(all_maps)
    print(f"Wrote {OUT_DIR / 'sprites.ts'} with {len(cues)} cues × 4 packs.")


if __name__ == "__main__":
    main()
