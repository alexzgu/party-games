// Procedural ambient teahouse background music for Hong Kong Mahjong.
// D major pentatonic (D, E, F#, A, B) at ~70 BPM using soft sine/triangle synthesis + room echo.
// Safe in Node/SSR/restricted browsers; respects global settings.sound and page visibility.
import { settings } from '../../lib/settings.svelte';
import { existingAudioContext, unlockAudio } from '../../lib/sound';
import { load, save } from '../../lib/storage';

export interface BgmPrefs {
  enabled: boolean;
  volume: number; // clamped 0..1
}

export const DEFAULT_BGM: BgmPrefs = {
  enabled: false,
  volume: 0.35,
};

const KEY = 'mahjong:bgm';
const BPM = 70;
const BEAT_MS = Math.round(60_000 / BPM); // ~857 ms
const CALM_CUTOFF_HZ = 1150;
const TENSE_CUTOFF_HZ = 2200;
const DUCK_LEVEL = 0.2;
const DUCK_IN_S = 0.08;
const DUCK_OUT_S = 0.55;
const DUCK_SAFETY_MS = 4500;

// D major pentatonic chords (strictly D, E, F#, A, B across octaves)
const CHORDS: readonly (readonly number[])[] = [
  [146.83, 220.0, 293.66, 369.99], // D3, A3, D4, F#4
  [123.47, 185.0, 246.94, 293.66], // B2, F#3, B3, D4
  [146.83, 185.0, 246.94, 329.63], // D3, F#3, B3, E4
  [164.81, 220.0, 293.66, 369.99], // E3, A3, D4, F#4
];

// Upper-register guzheng pluck notes (D major pentatonic)
const PLUCK_NOTES: readonly number[] = [
  293.66, // D4
  329.63, // E4
  369.99, // F#4
  440.0,  // A4
  493.88, // B4
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0,  // A5
];

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}

function sanitize(raw: Partial<BgmPrefs>): BgmPrefs {
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_BGM.enabled,
    volume: clamp01(raw.volume, DEFAULT_BGM.volume),
  };
}

const listeners = new Set<(prefs: BgmPrefs) => void>();

export function loadBgmPrefs(): BgmPrefs {
  return sanitize(load<Partial<BgmPrefs>>(KEY, {}));
}

export function saveBgmPrefs(patch: Partial<BgmPrefs>): BgmPrefs {
  const merged = sanitize({ ...loadBgmPrefs(), ...patch });
  save(KEY, merged);
  for (const fn of listeners) {
    try {
      fn(merged);
    } catch {
      /* ignore subscriber errors */
    }
  }
  return merged;
}

export function subscribeBgm(fn: (prefs: BgmPrefs) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function isPageHidden(): boolean {
  try {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  } catch {
    return false;
  }
}

function rampParam(param: AudioParam | undefined, target: number, now: number, durationS: number): void {
  if (!param) return;
  try {
    if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now);
    const current = typeof param.value === 'number' && Number.isFinite(param.value) ? param.value : target;
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(current, now);
    if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(target, now + durationS);
    } else if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(target, now, Math.max(0.01, durationS / 3));
    } else {
      param.value = target;
    }
  } catch {
    /* ignore AudioParam errors in restricted hosts */
  }
}

interface BgmGraph {
  ctx: AudioContext;
  voiceBus: GainNode;
  masterFilter: BiquadFilterNode;
  delay: DelayNode;
  dampFilter: BiquadFilterNode;
  feedbackGain: GainNode;
  wetGain: GainNode;
  masterGain: GainNode;
  duckGain: GainNode;
}

export interface MahjongBgm {
  getPrefs(): BgmPrefs;
  setEnabled(on: boolean): BgmPrefs;
  setVolume(v: number): BgmPrefs;
  sync(active: boolean, tension?: boolean): void;
  duck(ms?: number): void;
  unduck(): void;
  stop(): void;
}

export function createMahjongBgm(): MahjongBgm {
  let graph: BgmGraph | null = null;
  let playing = false;
  let lastActive = false;
  let lastTension = false;
  let beatTimer: ReturnType<typeof setTimeout> | null = null;
  let duckTimer: ReturnType<typeof setTimeout> | null = null;
  let ducked = false;
  let beatCount = 0;
  let chordIndex = 0;
  let nextChordBeat = 0;
  let lastPluckIdx = 3;
  let visBound = false;
  let gestureBound = false;

  function clearBeatTimer(): void {
    if (beatTimer !== null) {
      clearTimeout(beatTimer);
      beatTimer = null;
    }
  }

  function clearDuckTimer(): void {
    if (duckTimer !== null) {
      clearTimeout(duckTimer);
      duckTimer = null;
    }
  }

  function safeDisconnect(node: AudioNode | null | undefined): void {
    try {
      node?.disconnect();
    } catch {
      /* ignore */
    }
  }

  function teardownGraph(): void {
    const g = graph;
    graph = null;
    if (!g) return;
    safeDisconnect(g.voiceBus);
    safeDisconnect(g.masterFilter);
    safeDisconnect(g.delay);
    safeDisconnect(g.dampFilter);
    safeDisconnect(g.feedbackGain);
    safeDisconnect(g.wetGain);
    safeDisconnect(g.masterGain);
    safeDisconnect(g.duckGain);
  }

  function buildGraph(ctx: AudioContext, prefs: BgmPrefs): BgmGraph | null {
    try {
      const voiceBus = ctx.createGain();
      const masterFilter = ctx.createBiquadFilter();
      const delay = ctx.createDelay(1.0);
      const dampFilter = ctx.createBiquadFilter();
      const feedbackGain = ctx.createGain();
      const wetGain = ctx.createGain();
      const masterGain = ctx.createGain();
      const duckGain = ctx.createGain();

      voiceBus.gain.value = 1;
      masterFilter.type = 'lowpass';
      masterFilter.frequency.value = lastTension ? TENSE_CUTOFF_HZ : CALM_CUTOFF_HZ;
      masterFilter.Q.value = 0.7;

      delay.delayTime.value = 0.32;
      dampFilter.type = 'lowpass';
      dampFilter.frequency.value = 1800;
      dampFilter.Q.value = 0.5;
      feedbackGain.gain.value = 0.22;
      wetGain.gain.value = 0.22;

      masterGain.gain.value = prefs.volume;
      duckGain.gain.value = ducked ? DUCK_LEVEL : 1;

      // Signal chain: voices -> warm lowpass -> dry + damped delay echo -> master -> duck -> destination
      voiceBus.connect(masterFilter);
      masterFilter.connect(masterGain);
      masterFilter.connect(delay);
      delay.connect(dampFilter);
      dampFilter.connect(feedbackGain);
      feedbackGain.connect(delay);
      dampFilter.connect(wetGain);
      wetGain.connect(masterGain);
      masterGain.connect(duckGain);
      duckGain.connect(ctx.destination);

      return { ctx, voiceBus, masterFilter, delay, dampFilter, feedbackGain, wetGain, masterGain, duckGain };
    } catch {
      return null;
    }
  }

  function schedulePadChord(g: BgmGraph, freqList: readonly number[], durationBeats: number): void {
    const { ctx, voiceBus } = g;
    const now = ctx.currentTime + 0.02;
    const durS = (durationBeats * BEAT_MS) / 1000;
    const attackS = Math.min(1.4, durS * 0.35);
    const releaseS = Math.min(2.2, durS * 0.45);
    const perNotePeak = 0.032 / Math.max(1, Math.sqrt(freqList.length));

    for (let i = 0; i < freqList.length; i++) {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        // Warm sine fundamentals with gentle triangle colour on upper chord tones
        osc.type = i >= 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freqList[i], now);
        // Subtle detune for soft Rhodes/pad width
        if (osc.detune) osc.detune.setValueAtTime(i % 2 === 0 ? -3 : 3, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(perNotePeak, now + attackS);
        gain.gain.setValueAtTime(perNotePeak * 0.85, Math.max(now + attackS, now + durS - releaseS));
        gain.gain.exponentialRampToValueAtTime(0.0001, now + durS + 0.15);

        osc.connect(gain);
        gain.connect(voiceBus);
        osc.start(now);
        osc.stop(now + durS + 0.25);
      } catch {
        /* ignore individual voice errors */
      }
    }
  }

  function schedulePluck(g: BgmGraph, freq: number, offsetS = 0, level = 0.055): void {
    try {
      const { ctx, voiceBus } = g;
      const now = ctx.currentTime + 0.02 + offsetS;
      const durS = lastTension ? 1.45 : 1.95;

      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();

      // Damped guzheng-like pluck: triangle body + faint octave sine shimmer
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 0.988, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.055);

      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(level, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durS);

      const overGain = ctx.createGain();
      overGain.gain.value = 0.18;

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(gain);
      gain.connect(voiceBus);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + durS + 0.08);
      overtone.stop(now + durS + 0.08);
    } catch {
      /* ignore individual pluck errors */
    }
  }

  function pickNextPluckIndex(): number {
    const stepChoices = [-2, -1, 1, 2];
    const step = stepChoices[Math.floor(Math.random() * stepChoices.length)];
    let idx = lastPluckIdx + step;
    if (idx < 0 || idx >= PLUCK_NOTES.length) {
      idx = Math.max(0, Math.min(PLUCK_NOTES.length - 1, lastPluckIdx - step));
    }
    lastPluckIdx = idx;
    return idx;
  }

  function tick(): void {
    if (!playing || !graph) return;
    if (!settings.sound || !loadBgmPrefs().enabled || isPageHidden() || !lastActive) {
      pausePlayback();
      return;
    }

    const g = graph;
    if (beatCount >= nextChordBeat) {
      const span = 6; // calm 6-beat (~5.1s) chord changes
      schedulePadChord(g, CHORDS[chordIndex % CHORDS.length], span);
      chordIndex = (chordIndex + 1) % CHORDS.length;
      nextChordBeat = beatCount + span;
    }

    const pluckChance = lastTension ? 0.78 : 0.5;
    if (Math.random() < pluckChance) {
      const idx = pickNextPluckIndex();
      schedulePluck(g, PLUCK_NOTES[idx], 0, lastTension ? 0.062 : 0.05);
      // Occasional quiet pentatonic grace note for silk-string phrasing
      if (Math.random() < (lastTension ? 0.28 : 0.14)) {
        const graceIdx = Math.min(PLUCK_NOTES.length - 1, idx + 1);
        schedulePluck(g, PLUCK_NOTES[graceIdx], BEAT_MS / 2000, 0.032);
      }
    }

    beatCount++;
    beatTimer = setTimeout(tick, BEAT_MS);
  }

  function removeGestureUnlock(): void {
    if (!gestureBound) return;
    gestureBound = false;
    try {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pointerdown', onGestureUnlock);
        window.removeEventListener('keydown', onGestureUnlock);
      }
    } catch {
      /* ignore */
    }
  }

  function onGestureUnlock(): void {
    removeGestureUnlock();
    if (!lastActive || !loadBgmPrefs().enabled || !settings.sound || isPageHidden()) return;
    unlockAudio();
    const ac = existingAudioContext();
    if (!ac) return;
    const prefs = loadBgmPrefs();
    if (!playing || !graph) {
      start(ac, prefs);
    } else {
      applyTension(lastTension);
      applyVolume(prefs.volume);
    }
  }

  function ensureGestureUnlock(): void {
    if (gestureBound) return;
    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('pointerdown', onGestureUnlock, { passive: true });
        window.addEventListener('keydown', onGestureUnlock, { passive: true });
        gestureBound = true;
      }
    } catch {
      /* ignore */
    }
  }

  function onVisibilityChange(): void {
    if (isPageHidden()) {
      pausePlayback();
    } else if (lastActive) {
      sync(lastActive, lastTension);
    }
  }

  function ensureVisibilityListener(): void {
    if (visBound) return;
    try {
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', onVisibilityChange);
        visBound = true;
      }
    } catch {
      /* ignore */
    }
  }

  function removeVisibilityListener(): void {
    if (!visBound) return;
    visBound = false;
    try {
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    } catch {
      /* ignore */
    }
  }

  function start(ctx: AudioContext, prefs: BgmPrefs): void {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        void ctx.resume();
      } catch {
        /* ignore */
      }
    }
    const built = buildGraph(ctx, prefs);
    if (!built) return;
    graph = built;
    playing = true;
    beatCount = 0;
    nextChordBeat = 0;
    ensureVisibilityListener();
    tick();
  }

  function applyTension(tension: boolean): void {
    if (!graph) return;
    const cutoff = tension ? TENSE_CUTOFF_HZ : CALM_CUTOFF_HZ;
    rampParam(graph.masterFilter.frequency, cutoff, graph.ctx.currentTime, 0.85);
  }

  function applyVolume(volume: number): void {
    if (!graph) return;
    rampParam(graph.masterGain.gain, volume, graph.ctx.currentTime, 0.15);
  }

  function pausePlayback(): void {
    removeGestureUnlock();
    clearBeatTimer();
    clearDuckTimer();
    playing = false;
    ducked = false;
    teardownGraph();
  }

  function stop(): void {
    lastActive = false;
    removeVisibilityListener();
    pausePlayback();
  }

  function sync(active: boolean, tension = false): void {
    lastActive = active;
    lastTension = Boolean(tension);

    const prefs = loadBgmPrefs();
    const shouldPlay = active && prefs.enabled && settings.sound;

    if (!active) {
      removeVisibilityListener();
      pausePlayback();
      return;
    }

    ensureVisibilityListener();

    if (!shouldPlay || isPageHidden()) {
      pausePlayback();
      return;
    }

    if (playing && graph) {
      applyTension(lastTension);
      applyVolume(prefs.volume);
      return;
    }

    // Never create an AudioContext or touch audioSession from a non-gesture effect;
    // wait for the user's first pointerdown/keydown in Mahjong if none is running yet.
    const ac = existingAudioContext();
    if (!ac || ac.state !== 'running') {
      ensureGestureUnlock();
      return;
    }

    removeGestureUnlock();
    start(ac, prefs);
  }

  function duck(ms = DUCK_SAFETY_MS): void {
    ducked = true;
    clearDuckTimer();
    if (graph) {
      rampParam(graph.duckGain.gain, DUCK_LEVEL, graph.ctx.currentTime, DUCK_IN_S);
    }
    const waitMs = Number.isFinite(ms) && ms > 0 ? ms : DUCK_SAFETY_MS;
    duckTimer = setTimeout(() => {
      unduck();
    }, waitMs);
  }

  function unduck(): void {
    clearDuckTimer();
    ducked = false;
    if (graph) {
      rampParam(graph.duckGain.gain, 1.0, graph.ctx.currentTime, DUCK_OUT_S);
    }
  }

  return {
    getPrefs: loadBgmPrefs,
    setEnabled(on: boolean): BgmPrefs {
      const next = saveBgmPrefs({ enabled: Boolean(on) });
      if (next.enabled && lastActive && settings.sound && !isPageHidden()) {
        unlockAudio();
        removeGestureUnlock();
        ensureVisibilityListener();
        const ac = existingAudioContext();
        if (ac) {
          if (!playing || !graph) start(ac, next);
          else {
            applyTension(lastTension);
            applyVolume(next.volume);
          }
          return next;
        }
      }
      sync(lastActive, lastTension);
      return next;
    },
    setVolume(v: number): BgmPrefs {
      const next = saveBgmPrefs({ volume: v });
      applyVolume(next.volume);
      return next;
    },
    sync,
    duck,
    unduck,
    stop,
  };
}

export const mahjongBgm: MahjongBgm = createMahjongBgm();
