// Procedural Chinese background music & crowded parlour ambiance for Hong Kong Mahjong.
// 25ms lookahead Web Audio scheduler supporting 4 distinct tracks + concurrent chatter overlay:
//   - kowloon  (Neon Kowloon): 122 BPM modern guofeng, D minor pentatonic, erhu/dizi lead, guzheng riffs & glissando
//   - dragon   (Dragon Drum): 114 BPM festive tanggu drums, muyu woodblocks, brass gong swells, pipa & dizi
//   - teahouse (Teahouse Chill): 70 BPM calm D major pentatonic Rhodes/pad + gentle guzheng (sine/triangle only)
//   - parlour  (Crowded Parlour): looping pink-noise formant babble, tile slaps, wash cascades & teacup clinks
// Safe in Node/SSR/restricted browsers; respects global settings.sound and page visibility.
import { settings } from '../../lib/settings.svelte';
import { audioContext, existingAudioContext, unlockAudio } from '../../lib/sound';
import { load, save } from '../../lib/storage';

export type BgmTrack = 'kowloon' | 'dragon' | 'teahouse' | 'parlour';

export interface BgmPrefs {
  enabled: boolean;
  volume: number;        // clamped 0..1
  track: BgmTrack;       // default 'kowloon'
  chatter: boolean;      // default false
  chatterVolume: number; // clamped 0..1, default 0.35
}

export const BGM_TRACKS: readonly BgmTrack[] = ['kowloon', 'dragon', 'teahouse', 'parlour'];

export const DEFAULT_BGM: BgmPrefs = {
  enabled: false,
  volume: 0.35,
  track: 'kowloon',
  chatter: false,
  chatterVolume: 0.35,
};

const KEY = 'mahjong:bgm';

// 25ms lookahead scheduler parameters
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_S = 0.12;

// Track tempos
const KOWLOON_STEP_S = 60 / 122 / 4; // ~0.12295s per 16th note
const DRAGON_STEP_S = 60 / 114 / 4;  // ~0.13158s per 16th note
const TEAHOUSE_BEAT_S = 60 / 70;     // ~0.85714s per beat

// Filter cutoffs per track (calm / tension)
const TRACK_FILTER: Record<BgmTrack, { calm: number; tense: number; delay: number; feedback: number; wet: number; damp: number }> = {
  kowloon:  { calm: 3200, tense: 5400, delay: 0.246, feedback: 0.26, wet: 0.20, damp: 2800 },
  dragon:   { calm: 2800, tense: 4800, delay: 0.263, feedback: 0.20, wet: 0.18, damp: 2400 },
  teahouse: { calm: 1150, tense: 2200, delay: 0.320, feedback: 0.22, wet: 0.22, damp: 1800 },
  parlour:  { calm: 2600, tense: 2600, delay: 0.320, feedback: 0.12, wet: 0.00, damp: 1800 },
};

// Ducking envelopes
const DUCK_LEVEL = 0.2;
const DUCK_IN_S = 0.08;
const DUCK_OUT_S = 0.55;
const DUCK_SAFETY_MS = 4500;

const DUCK_TILE_LEVEL = 0.45;
const DUCK_TILE_IN_S = 0.05;
const DUCK_TILE_OUT_S = 0.28;
const DUCK_TILE_SAFETY_MS = 1400;

const CHATTER_OVERLAY_SCALE = 0.65;

// --- Teahouse (D major pentatonic: D, E, F#, A, B) ---
const TEAHOUSE_CHORDS: readonly (readonly number[])[] = [
  [146.83, 220.0, 293.66, 369.99], // D3, A3, D4, F#4
  [123.47, 185.0, 246.94, 293.66], // B2, F#3, B3, D4
  [146.83, 185.0, 246.94, 329.63], // D3, F#3, B3, E4
  [164.81, 220.0, 293.66, 369.99], // E3, A3, D4, F#4
];

const TEAHOUSE_PLUCKS: readonly number[] = [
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

// --- Kowloon (D minor pentatonic: D, F, G, A, C) ---
const KOWLOON_SCALE: readonly number[] = [
  293.66, // 0: D4
  349.23, // 1: F4
  392.00, // 2: G4
  440.00, // 3: A4
  523.25, // 4: C5
  587.33, // 5: D5
  698.46, // 6: F5
  783.99, // 7: G5
  880.00, // 8: A5
];

const KOWLOON_BASS_BARS: readonly (readonly (number | null)[])[] = [
  // 16 steps per bar: D2=73.42, F2=87.31, G2=98.00, A2=110.00, C3=130.81
  [73.42, null, null, 73.42, null, null, 87.31, null, 73.42, null, 110.0, null, 73.42, null, 98.0, null],
  [87.31, null, null, 87.31, null, null, 98.0, null, 87.31, null, 130.81, null, 98.0, null, 87.31, null],
  [98.0, null, null, 98.0, null, null, 110.0, null, 98.0, null, 130.81, null, 110.0, null, 98.0, null],
  [110.0, null, null, 110.0, null, null, 98.0, null, 87.31, null, 98.0, null, 110.0, null, 73.42, null],
];

// Scale indices for guzheng/pipa 16th-note riff per bar (null = rest)
const KOWLOON_RIFF_CALM: readonly (readonly (number | null)[])[] = [
  [0, null, 2, null, 3, null, 5, null, 4, null, 3, null, 2, null, null, null],
  [1, null, 3, null, 4, null, 6, null, 5, null, 4, null, 3, null, null, null],
  [2, null, 4, null, 5, null, 7, null, 6, null, 5, null, 3, null, null, null],
  [3, null, 5, null, 4, null, 3, null, 2, null, 1, null, null, null, null, null],
];

const KOWLOON_RIFF_TENSE: readonly (readonly (number | null)[])[] = [
  [0, 2, 3, 5, 3, 2, 4, 5, 6, 5, 3, 2, 0, 3, 4, 5],
  [1, 3, 4, 6, 4, 3, 5, 6, 7, 6, 4, 3, 1, 4, 5, 6],
  [2, 4, 5, 7, 5, 4, 6, 7, 8, 7, 5, 4, 2, 5, 6, 5],
  [3, 5, 4, 3, 5, 4, 3, 2, 4, 3, 2, 1, null, null, null, null],
];

// Erhu/dizi 4-bar hook: [step, scaleIdx, durationSteps]
const KOWLOON_LEAD: ReadonlyMap<number, readonly [number, number]> = new Map([
  [0,  [5, 6]],  // D5
  [6,  [4, 2]],  // C5
  [8,  [3, 4]],  // A4
  [12, [2, 4]],  // G4
  [16, [3, 6]],  // A4
  [22, [5, 2]],  // D5
  [24, [6, 6]],  // F5
  [30, [5, 2]],  // D5
  [32, [7, 4]],  // G5
  [36, [6, 4]],  // F5
  [40, [5, 4]],  // D5
  [44, [4, 4]],  // C5
  [48, [3, 6]],  // A4
  [54, [2, 2]],  // G4
  [56, [0, 4]],  // D4
]);

// --- Dragon Drum (D major pentatonic: D, E, F#, A, B) ---
const DRAGON_SCALE: readonly number[] = [
  293.66, // 0: D4
  329.63, // 1: E4
  369.99, // 2: F#4
  440.00, // 3: A4
  493.88, // 4: B4
  587.33, // 5: D5
  659.25, // 6: E5
  739.99, // 7: F#5
  880.00, // 8: A5
];

// Tanggu barrel drum accents per bar (0 = rest, 1 = full hit, 0.55 = rim/medium hit)
const DRAGON_TANGGU: readonly (readonly number[])[] = [
  [1.0, 0, 0, 0.6, 0, 0, 0.75, 0, 0.9, 0, 0, 0, 0.85, 0, 0.6, 0],
  [1.0, 0, 0.5, 0, 0.8, 0, 0, 0, 0.95, 0, 0.55, 0, 0.85, 0, 0.7, 0],
  [1.0, 0, 0, 0.65, 0, 0, 0.8, 0, 0.9, 0.55, 0, 0, 0.85, 0, 0.65, 0],
  [1.0, 0, 0, 0, 0.85, 0, 0.7, 0, 0.9, 0, 0.75, 0, 0.95, 0.65, 0.8, 0.75],
];

// Muyu temple woodblock (0 = rest, 1 = low 740 Hz, 2 = high 920 Hz)
const DRAGON_MUYU: readonly (readonly number[])[] = [
  [0, 0, 1, 0, 0, 2, 0, 1, 0, 0, 2, 1, 0, 2, 0, 1],
  [0, 0, 2, 0, 0, 1, 0, 2, 0, 0, 1, 2, 0, 1, 0, 2],
  [0, 0, 1, 0, 0, 2, 0, 1, 0, 0, 2, 0, 0, 1, 0, 2],
  [0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0, 2],
];

const DRAGON_PIPA_RIFFS: readonly (readonly number[])[] = [
  [0, 2, 3, 5, 3, 2, 4, 3],
  [1, 3, 4, 6, 4, 3, 5, 3],
  [2, 3, 5, 7, 5, 3, 4, 2],
  [0, 3, 4, 5, 4, 3, 2, 1],
];

const DRAGON_DIZI: ReadonlyMap<number, readonly [number, number]> = new Map([
  [0,  [5, 6]],  // D5
  [6,  [6, 2]],  // E5
  [8,  [7, 4]],  // F#5
  [12, [5, 4]],  // D5
  [16, [8, 6]],  // A5
  [22, [7, 2]],  // F#5
  [24, [6, 4]],  // E5
  [28, [5, 4]],  // D5
  [32, [4, 4]],  // B4
  [36, [5, 4]],  // D5
  [40, [6, 4]],  // E5
  [44, [7, 4]],  // F#5
  [48, [8, 6]],  // A5
  [54, [6, 2]],  // E5
  [56, [5, 8]],  // D5
]);

// --- Crowded Parlour formant clusters ---
interface FormantCluster {
  freqs: readonly number[];
  qs: readonly number[];
  rate: number;
  offsetS: number;
  baseMin: number;
  baseMax: number;
}

const PARLOUR_FORMANTS: readonly FormantCluster[] = [
  { freqs: [380, 1150], qs: [2.8, 3.2], rate: 0.93, offsetS: 0.0,  baseMin: 0.03, baseMax: 0.14 }, // baritone
  { freqs: [520, 1750], qs: [3.0, 3.5], rate: 1.00, offsetS: 0.85, baseMin: 0.02, baseMax: 0.13 }, // lively alto
  { freqs: [720, 2200], qs: [3.2, 3.8], rate: 1.06, offsetS: 1.72, baseMin: 0.015, baseMax: 0.10 }, // crisp distant
  { freqs: [240],       qs: [1.8],      rate: 0.89, offsetS: 2.55, baseMin: 0.05, baseMax: 0.12 }, // low hall murmur
];

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}

function sanitizeTrack(value: unknown): BgmTrack {
  if (typeof value === 'string' && (BGM_TRACKS as readonly string[]).includes(value)) {
    return value as BgmTrack;
  }
  return DEFAULT_BGM.track;
}

function sanitize(raw: unknown): BgmPrefs {
  const r = raw && typeof raw === 'object' ? (raw as Partial<BgmPrefs>) : {};
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_BGM.enabled,
    volume: clamp01(r.volume, DEFAULT_BGM.volume),
    track: sanitizeTrack(r.track),
    chatter: typeof r.chatter === 'boolean' ? r.chatter : DEFAULT_BGM.chatter,
    chatterVolume: clamp01(r.chatterVolume, DEFAULT_BGM.chatterVolume),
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

function randBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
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

function safeDisconnect(node: AudioNode | null | undefined): void {
  try {
    node?.disconnect();
  } catch {
    /* ignore */
  }
}

function safeStop(node: AudioScheduledSourceNode | null | undefined): void {
  try {
    node?.stop();
  } catch {
    /* ignore */
  }
}

interface BufferCache {
  white: AudioBuffer | null;
  pink: AudioBuffer | null;
}

const bufferCache = new WeakMap<AudioContext, BufferCache>();

function getNoiseBuffers(ctx: AudioContext): BufferCache {
  const existing = bufferCache.get(ctx);
  if (existing) return existing;

  const entry: BufferCache = { white: null, pink: null };
  if (typeof ctx.createBuffer === 'function') {
    const sr = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
    // 1.0s mono white noise buffer for percussion & tile slaps
    try {
      const len = Math.floor(sr);
      const buf = ctx.createBuffer(1, len, sr);
      if (buf && typeof buf.getChannelData === 'function') {
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      }
      entry.white = buf;
    } catch {
      entry.white = null;
    }

    // 3.5s seamless looping mono pink noise buffer (Paul Kellet 7-stage filter)
    try {
      const len = Math.floor(sr * 3.5);
      const buf = ctx.createBuffer(1, len, sr);
      if (buf && typeof buf.getChannelData === 'function') {
        const data = buf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        let maxAbs = 0.001;
        for (let i = 0; i < data.length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
          b6 = white * 0.115926;
          data[i] = pink;
          const abs = Math.abs(pink);
          if (abs > maxAbs) maxAbs = abs;
        }
        // Normalize gently to 0.65 peak
        const scale = 0.65 / maxAbs;
        for (let i = 0; i < data.length; i++) {
          data[i] *= scale;
        }
        // Crossfade seam for click-free looping
        const fade = Math.min(2048, Math.floor(data.length / 8));
        for (let i = 0; i < fade; i++) {
          const t = i / fade;
          const tailIdx = data.length - fade + i;
          const blended = data[tailIdx] * (1 - t) + data[i] * t;
          data[i] = blended;
        }
      }
      entry.pink = buf;
    } catch {
      entry.pink = null;
    }
  }

  bufferCache.set(ctx, entry);
  return entry;
}

function playNoiseBurst(
  ctx: AudioContext,
  dest: AudioNode,
  buf: AudioBuffer | null,
  time: number,
  durS: number,
  filterType: BiquadFilterType,
  freq: number,
  q: number,
  peakGain: number,
): void {
  if (!buf || typeof ctx.createBufferSource !== 'function') return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, time);
    filter.Q.setValueAtTime(q, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peakGain, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + durS);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    const maxStart = Math.max(0, (buf.duration || 0.5) - durS - 0.02);
    const offset = maxStart > 0 ? Math.random() * maxStart : 0;
    try {
      src.start(time, offset, durS + 0.02);
    } catch {
      src.start(time);
    }
    src.stop(time + durS + 0.03);
  } catch {
    /* ignore noise burst error */
  }
}

interface BgmGraph {
  ctx: AudioContext;
  musicBus: GainNode;
  masterFilter: BiquadFilterNode;
  delay: DelayNode;
  dampFilter: BiquadFilterNode;
  feedbackGain: GainNode;
  wetGain: GainNode;
  musicGain: GainNode;
  chatterBus: GainNode;
  chatterGain: GainNode;
  duckGain: GainNode;
}

interface ChatterState {
  sources: AudioBufferSourceNode[];
  nodes: AudioNode[];
  formantGains: GainNode[];
  ceilingFilter: BiquadFilterNode | null;
  nextSwellTime: number[];
  nextTileSlapTime: number;
  nextShuffleTime: number;
  nextClinkTime: number;
}

export interface MahjongBgm {
  getPrefs(): BgmPrefs;
  setEnabled(on: boolean): BgmPrefs;
  setVolume(v: number): BgmPrefs;
  setTrack(track: BgmTrack): BgmPrefs;
  setChatter(on: boolean): BgmPrefs;
  setChatterVolume(v: number): BgmPrefs;
  sync(active: boolean, tension?: boolean): void;
  duck(ms?: number): void;
  duckTile(ms?: number): void;
  unduck(): void;
  setPreview(on: boolean): void;
  isPreviewing(): boolean;
  stop(): void;
}

function musicTargetGain(prefs: BgmPrefs): number {
  return prefs.track === 'parlour' ? 0 : prefs.volume;
}

function chatterTargetGain(prefs: BgmPrefs): number {
  if (prefs.track === 'parlour') return prefs.volume;
  return prefs.chatter ? prefs.chatterVolume * CHATTER_OVERLAY_SCALE : 0;
}

function shouldRunChatter(prefs: BgmPrefs): boolean {
  return prefs.track === 'parlour' || prefs.chatter;
}

export function createMahjongBgm(): MahjongBgm {
  let graph: BgmGraph | null = null;
  let chatter: ChatterState | null = null;
  let playing = false;
  let previewing = false;
  let lastActive = false;
  let lastTension = false;
  let activeTrack: BgmTrack = DEFAULT_BGM.track;

  let schedulerTimer: ReturnType<typeof setTimeout> | null = null;
  let duckTimer: ReturnType<typeof setTimeout> | null = null;
  let chatterStopTimer: ReturnType<typeof setTimeout> | null = null;
  let ducked = false;
  let duckLevel = 1;
  let duckReleaseS = DUCK_OUT_S;

  // Scheduler cursors
  let nextNoteTime = 0;
  let stepIndex = 0;
  let beatCount = 0;
  let chordIndex = 0;
  let nextChordBeat = 0;
  let lastPluckIdx = 3;
  let lastLeadFreq = 587.33;

  let visBound = false;
  let gestureBound = false;

  function clearSchedulerTimer(): void {
    if (schedulerTimer !== null) {
      clearTimeout(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function clearDuckTimer(): void {
    if (duckTimer !== null) {
      clearTimeout(duckTimer);
      duckTimer = null;
    }
  }

  function clearChatterStopTimer(): void {
    if (chatterStopTimer !== null) {
      clearTimeout(chatterStopTimer);
      chatterStopTimer = null;
    }
  }

  function stopChatter(): void {
    clearChatterStopTimer();
    const ch = chatter;
    chatter = null;
    if (!ch) return;
    for (const src of ch.sources) {
      safeStop(src);
      safeDisconnect(src);
    }
    for (const g of ch.formantGains) safeDisconnect(g);
    for (const n of ch.nodes) safeDisconnect(n);
    safeDisconnect(ch.ceilingFilter);
  }

  function teardownGraph(): void {
    stopChatter();
    const g = graph;
    graph = null;
    if (!g) return;
    safeDisconnect(g.musicBus);
    safeDisconnect(g.masterFilter);
    safeDisconnect(g.delay);
    safeDisconnect(g.dampFilter);
    safeDisconnect(g.feedbackGain);
    safeDisconnect(g.wetGain);
    safeDisconnect(g.musicGain);
    safeDisconnect(g.chatterBus);
    safeDisconnect(g.chatterGain);
    safeDisconnect(g.duckGain);
  }

  function buildGraph(ctx: AudioContext, prefs: BgmPrefs): BgmGraph | null {
    try {
      const cfg = TRACK_FILTER[prefs.track];

      // Music path nodes (masterFilter is strictly the first filter created!)
      const musicBus = ctx.createGain();
      const masterFilter = ctx.createBiquadFilter();
      const delay = ctx.createDelay(1.0);
      const dampFilter = ctx.createBiquadFilter();
      const feedbackGain = ctx.createGain();
      const wetGain = ctx.createGain();
      const musicGain = ctx.createGain();

      // Chatter path nodes sharing the same duckGain
      const chatterBus = ctx.createGain();
      const chatterGain = ctx.createGain();
      const duckGain = ctx.createGain();

      musicBus.gain.value = 1;
      masterFilter.type = 'lowpass';
      masterFilter.frequency.value = lastTension ? cfg.tense : cfg.calm;
      masterFilter.Q.value = 0.7;

      delay.delayTime.value = cfg.delay;
      dampFilter.type = 'lowpass';
      dampFilter.frequency.value = cfg.damp;
      dampFilter.Q.value = 0.5;
      feedbackGain.gain.value = cfg.feedback;
      wetGain.gain.value = cfg.wet;

      musicGain.gain.value = musicTargetGain(prefs);
      chatterBus.gain.value = 1;
      chatterGain.gain.value = chatterTargetGain(prefs);
      duckGain.gain.value = ducked ? duckLevel : 1;

      // Music chain: musicBus -> masterFilter -> dry + damped delay -> musicGain -> duckGain -> destination
      musicBus.connect(masterFilter);
      masterFilter.connect(musicGain);
      masterFilter.connect(delay);
      delay.connect(dampFilter);
      dampFilter.connect(feedbackGain);
      feedbackGain.connect(delay);
      dampFilter.connect(wetGain);
      wetGain.connect(musicGain);
      musicGain.connect(duckGain);

      // Chatter chain: chatterBus -> chatterGain -> duckGain -> destination
      chatterBus.connect(chatterGain);
      chatterGain.connect(duckGain);

      duckGain.connect(ctx.destination);

      return {
        ctx,
        musicBus,
        masterFilter,
        delay,
        dampFilter,
        feedbackGain,
        wetGain,
        musicGain,
        chatterBus,
        chatterGain,
        duckGain,
      };
    } catch {
      return null;
    }
  }

  function startChatter(g: BgmGraph): void {
    stopChatter();
    const { ctx, chatterBus } = g;
    const now = ctx.currentTime;
    const state: ChatterState = {
      sources: [],
      nodes: [],
      formantGains: [],
      ceilingFilter: null,
      nextSwellTime: PARLOUR_FORMANTS.map(() => now + randBetween(0.05, 0.25)),
      nextTileSlapTime: now + randBetween(0.4, 1.4),
      nextShuffleTime: now + randBetween(6.0, 12.0),
      nextClinkTime: now + randBetween(8.0, 16.0),
    };

    try {
      const ceilingFilter = ctx.createBiquadFilter();
      ceilingFilter.type = 'lowpass';
      ceilingFilter.frequency.value = 2600;
      ceilingFilter.Q.value = 0.6;
      ceilingFilter.connect(chatterBus);
      state.ceilingFilter = ceilingFilter;

      // Subtle hall reflection delay
      const hallDelay = ctx.createDelay(0.5);
      const hallDamp = ctx.createBiquadFilter();
      const hallWet = ctx.createGain();
      hallDelay.delayTime.value = 0.21;
      hallDamp.type = 'lowpass';
      hallDamp.frequency.value = 1900;
      hallDamp.Q.value = 0.5;
      hallWet.gain.value = 0.24;

      ceilingFilter.connect(hallDelay);
      hallDelay.connect(hallDamp);
      hallDamp.connect(hallWet);
      hallWet.connect(chatterBus);
      state.nodes.push(hallDelay, hallDamp, hallWet);

      // Continuous multi-table pink-noise formant babble (guarded for minimal mocks)
      const bufs = getNoiseBuffers(ctx);
      if (bufs.pink && typeof ctx.createBufferSource === 'function') {
        const dur = bufs.pink.duration || 3.5;
        for (const cluster of PARLOUR_FORMANTS) {
          try {
            const src = ctx.createBufferSource();
            src.buffer = bufs.pink;
            src.loop = true;
            if (src.playbackRate) src.playbackRate.value = cluster.rate;

            const fg = ctx.createGain();
            fg.gain.value = (cluster.baseMin + cluster.baseMax) * 0.5;
            fg.connect(ceilingFilter);
            state.formantGains.push(fg);

            for (let i = 0; i < cluster.freqs.length; i++) {
              const bp = ctx.createBiquadFilter();
              bp.type = 'bandpass';
              bp.frequency.value = cluster.freqs[i];
              bp.Q.value = cluster.qs[i];
              src.connect(bp);
              bp.connect(fg);
              state.nodes.push(bp);
            }

            try {
              src.start(now, cluster.offsetS % dur);
            } catch {
              src.start(now);
            }
            state.sources.push(src);
          } catch {
            /* ignore individual formant source errors */
          }
        }
      }
    } catch {
      /* ignore chatter setup error in restricted mocks */
    }

    chatter = state;
  }

  // --- Parlour ambiance event scheduling ---
  function scheduleTileSlap(g: BgmGraph, ch: ChatterState, time: number, levelScale = 1): void {
    const dest = ch.ceilingFilter ?? g.chatterBus;
    const bufs = getNoiseBuffers(g.ctx);
    const ceramicFreq = randBetween(2400, 4200);
    const clickGain = randBetween(0.035, 0.085) * levelScale; // quiet -24 to -16 dB distant hall feel
    playNoiseBurst(g.ctx, dest, bufs.white, time, 0.032, 'bandpass', ceramicFreq, 6.0, clickGain);

    // Subtle hollow wooden table thud
    try {
      const osc = g.ctx.createOscillator();
      const gain = g.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(randBetween(290, 355), time);
      osc.frequency.exponentialRampToValueAtTime(165, time + 0.035);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.03 * levelScale, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.048);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + 0.055);
    } catch {
      /* ignore */
    }
  }

  function scheduleShuffleCascade(g: BgmGraph, ch: ChatterState, startTime: number): void {
    const dest = ch.ceilingFilter ?? g.chatterBus;
    const bufs = getNoiseBuffers(g.ctx);
    const count = Math.floor(randBetween(22, 39)); // 22-38 overlapping ceramic clacks
    const spanS = randBetween(2.5, 4.0);
    for (let i = 0; i < count; i++) {
      const frac = i / Math.max(1, count - 1);
      // Organic rise and fall envelope across the wash cascade
      const env = Math.sin(frac * Math.PI);
      const jitter = randBetween(-0.04, 0.04);
      const t = Math.max(startTime, startTime + frac * spanS + jitter);
      const freq = randBetween(2200, 4400);
      const gain = (0.018 + 0.05 * env) * randBetween(0.7, 1.2);
      playNoiseBurst(g.ctx, dest, bufs.white, t, randBetween(0.025, 0.048), 'bandpass', freq, 5.2, gain);
    }
  }

  function scheduleTeacupClink(g: BgmGraph, ch: ChatterState, time: number): void {
    const dest = ch.ceilingFilter ?? g.chatterBus;
    const partials: readonly [number, number][] = [
      [2650, 0.016],
      [4180, 0.011],
    ];
    for (const [freq, peak] of partials) {
      try {
        const osc = g.ctx.createOscillator();
        const gain = g.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * randBetween(0.985, 1.015), time);

        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.linearRampToValueAtTime(peak, time + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.058);

        osc.connect(gain);
        gain.connect(dest);
        osc.start(time);
        osc.stop(time + 0.068);
      } catch {
        /* ignore */
      }
    }
  }

  function scheduleChatterEvents(g: BgmGraph, ch: ChatterState, now: number, horizon: number): void {
    // Snap stale chatter timestamps forward after a clock jump or tab throttle
    for (let i = 0; i < ch.nextSwellTime.length; i++) {
      if (ch.nextSwellTime[i] < now - 0.5) {
        ch.nextSwellTime[i] = now + randBetween(0.05, 0.25);
      }
    }
    if (ch.nextTileSlapTime < now - 0.5) {
      ch.nextTileSlapTime = now + randBetween(0.4, 1.4);
    }
    if (ch.nextShuffleTime < now - 0.5) {
      ch.nextShuffleTime = now + randBetween(6.0, 12.0);
    }
    if (ch.nextClinkTime < now - 0.5) {
      ch.nextClinkTime = now + randBetween(8.0, 16.0);
    }

    // Organic syllabic formant swells every 180-450ms
    for (let i = 0; i < ch.formantGains.length; i++) {
      let safety = 0;
      while (ch.nextSwellTime[i] < horizon && safety++ < 4) {
        const t = ch.nextSwellTime[i];
        const cluster = PARLOUR_FORMANTS[i];
        const durS = randBetween(0.18, 0.45);
        const pause = Math.random() < 0.16;
        const target = pause ? 0.01 : randBetween(cluster.baseMin, cluster.baseMax);
        rampParam(ch.formantGains[i].gain, target, t, durS * 0.7);
        ch.nextSwellTime[i] = t + durS;
      }
    }

    // Randomized distant ceramic tile slaps
    let slapSafety = 0;
    while (ch.nextTileSlapTime < horizon && slapSafety++ < 3) {
      scheduleTileSlap(g, ch, ch.nextTileSlapTime, randBetween(0.65, 1.15));
      ch.nextTileSlapTime += randBetween(0.75, 2.4);
    }

    // Periodic 2.5-4s distant tile-shuffling cascades (洗牌)
    if (ch.nextShuffleTime < horizon) {
      scheduleShuffleCascade(g, ch, ch.nextShuffleTime);
      ch.nextShuffleTime += randBetween(8.5, 16.0);
    }

    // Occasional tiny porcelain teacup clinks
    if (ch.nextClinkTime < horizon) {
      scheduleTeacupClink(g, ch, ch.nextClinkTime);
      ch.nextClinkTime += randBetween(10.0, 20.0);
    }
  }

  // --- Shared melodic/percussive voice builders ---
  function schedulePluckedString(
    g: BgmGraph,
    freq: number,
    time: number,
    durS: number,
    level: number,
    overtoneRatio = 0.2,
    slide = true,
  ): void {
    try {
      const { ctx, musicBus } = g;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const overGain = ctx.createGain();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      if (slide) {
        osc.frequency.setValueAtTime(freq * 0.988, time);
        osc.frequency.exponentialRampToValueAtTime(freq, time + 0.05);
      } else {
        osc.frequency.setValueAtTime(freq, time);
      }

      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, time);
      overGain.gain.value = overtoneRatio;

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(level, time + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + durS);

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(gain);
      gain.connect(musicBus);

      osc.start(time);
      overtone.start(time);
      osc.stop(time + durS + 0.06);
      overtone.stop(time + durS + 0.06);
    } catch {
      /* ignore */
    }
  }

  function scheduleKick(g: BgmGraph, time: number, accent = 1): void {
    const bufs = getNoiseBuffers(g.ctx);
    try {
      const osc = g.ctx.createOscillator();
      const gain = g.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(135, time);
      osc.frequency.exponentialRampToValueAtTime(46, time + 0.11);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.24 * accent, time + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);

      osc.connect(gain);
      gain.connect(g.musicBus);
      osc.start(time);
      osc.stop(time + 0.24);
    } catch {
      /* ignore */
    }
    playNoiseBurst(g.ctx, g.musicBus, bufs.white, time, 0.018, 'highpass', 1800, 0.7, 0.045 * accent);
  }

  function scheduleSnare(g: BgmGraph, time: number, accent = 1): void {
    const bufs = getNoiseBuffers(g.ctx);
    playNoiseBurst(g.ctx, g.musicBus, bufs.white, time, 0.12, 'bandpass', 1450, 1.1, 0.11 * accent);
    try {
      const body = g.ctx.createOscillator();
      const gain = g.ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(190, time);
      body.frequency.exponentialRampToValueAtTime(118, time + 0.065);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.09 * accent, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);

      body.connect(gain);
      gain.connect(g.musicBus);
      body.start(time);
      body.stop(time + 0.1);
    } catch {
      /* ignore */
    }
  }

  function scheduleHiHat(g: BgmGraph, time: number, accent = 1): void {
    const bufs = getNoiseBuffers(g.ctx);
    playNoiseBurst(g.ctx, g.musicBus, bufs.white, time, 0.042, 'highpass', 7500, 0.8, 0.04 * accent);
  }

  function scheduleSynthBass(g: BgmGraph, freq: number, time: number, durS: number): void {
    try {
      const { ctx, musicBus } = g;
      const tri = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      tri.type = 'triangle';
      tri.frequency.setValueAtTime(freq, time);
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, time);

      filter.type = 'lowpass';
      filter.Q.value = 1.6;
      filter.frequency.setValueAtTime(lastTension ? 1200 : 880, time);
      filter.frequency.exponentialRampToValueAtTime(190, time + durS * 0.85);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.14, time + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + durS);

      tri.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(musicBus);

      tri.start(time);
      sub.start(time);
      tri.stop(time + durS + 0.03);
      sub.stop(time + durS + 0.03);
    } catch {
      /* ignore */
    }
  }

  function scheduleErhuLead(g: BgmGraph, freq: number, time: number, durS: number, vibratoHz = 5.5, breathy = false): void {
    try {
      const { ctx, musicBus } = g;
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const harmGain = ctx.createGain();
      const gain = ctx.createGain();

      osc.type = 'sine';
      harm.type = 'triangle';
      const startFreq = lastLeadFreq;
      lastLeadFreq = freq;

      // Portamento glide from previous note
      osc.frequency.setValueAtTime(startFreq, time);
      osc.frequency.exponentialRampToValueAtTime(freq, time + 0.055);
      harm.frequency.setValueAtTime(startFreq * 2, time);
      harm.frequency.exponentialRampToValueAtTime(freq * 2, time + 0.055);
      harmGain.gain.value = breathy ? 0.16 : 0.28;

      // Subtle pitch vibrato LFO
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(vibratoHz, time);
      lfoGain.gain.setValueAtTime(freq * 0.008, time);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfoGain.connect(harm.frequency);

      const peak = lastTension ? 0.072 : 0.058;
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(peak, time + Math.min(0.075, durS * 0.25));
      gain.gain.setValueAtTime(peak * 0.85, Math.max(time + 0.08, time + durS - 0.12));
      gain.gain.exponentialRampToValueAtTime(0.0001, time + durS + 0.08);

      osc.connect(gain);
      harm.connect(harmGain);
      harmGain.connect(gain);
      gain.connect(musicBus);

      lfo.start(time);
      osc.start(time);
      harm.start(time);
      lfo.stop(time + durS + 0.1);
      osc.stop(time + durS + 0.1);
      harm.stop(time + durS + 0.1);

      if (breathy) {
        const bufs = getNoiseBuffers(ctx);
        playNoiseBurst(ctx, musicBus, bufs.white, time, Math.min(0.11, durS * 0.4), 'bandpass', 2200, 2.5, 0.02);
      }
    } catch {
      /* ignore */
    }
  }

  function scheduleTanggu(g: BgmGraph, time: number, accent: number): void {
    const bufs = getNoiseBuffers(g.ctx);
    try {
      const osc = g.ctx.createOscillator();
      const gain = g.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, time);
      osc.frequency.exponentialRampToValueAtTime(72, time + 0.14);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.22 * accent, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);

      osc.connect(gain);
      gain.connect(g.musicBus);
      osc.start(time);
      osc.stop(time + 0.3);
    } catch {
      /* ignore */
    }
    // Woody stick transient
    playNoiseBurst(g.ctx, g.musicBus, bufs.white, time, 0.024, 'bandpass', 1250, 2.2, 0.055 * accent);
  }

  function scheduleMuyu(g: BgmGraph, time: number, high: boolean): void {
    const bufs = getNoiseBuffers(g.ctx);
    const freq = high ? 920 : 740;
    try {
      const osc = g.ctx.createOscillator();
      const gain = g.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, time);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, time + 0.04);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.075, time + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.048);

      osc.connect(gain);
      gain.connect(g.musicBus);
      osc.start(time);
      osc.stop(time + 0.056);
    } catch {
      /* ignore */
    }
    playNoiseBurst(g.ctx, g.musicBus, bufs.white, time, 0.018, 'bandpass', 1050, 5.0, 0.032);
  }

  function scheduleGongSwell(g: BgmGraph, time: number): void {
    const partials: readonly [number, number][] = [
      [110, 0.024],
      [168, 0.017],
      [241, 0.012],
      [319, 0.009],
    ];
    for (const [freq, peak] of partials) {
      try {
        const osc = g.ctx.createOscillator();
        const gain = g.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, time);

        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.linearRampToValueAtTime(peak, time + 0.12);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 2.32);

        osc.connect(gain);
        gain.connect(g.musicBus);
        osc.start(time);
        osc.stop(time + 2.4);
      } catch {
        /* ignore */
      }
    }
  }

  // --- Track step/beat schedulers ---
  function scheduleKowloonStep(g: BgmGraph, step: number, time: number): void {
    const bar = (step >> 4) & 3;
    const s = step & 15;

    // Kick drum: four-on-the-floor + syncopated pickups
    const kickHit =
      s === 0 || s === 4 || s === 8 || s === 12 ||
      ((bar === 1 || bar === 3) && s === 14) ||
      (lastTension && s === 10);
    if (kickHit) {
      scheduleKick(g, time, s % 4 === 0 ? 1.0 : 0.72);
    }

    // Snare/clap on 2 & 4 (+ ghost in tension)
    if (s === 4 || s === 12) {
      scheduleSnare(g, time, 1.0);
    } else if (lastTension && bar % 2 === 1 && s === 15) {
      scheduleSnare(g, time, 0.45);
    }

    // Hi-hats: 8ths calm, driving 16ths in tension
    if (lastTension || s % 2 === 0) {
      const accent = s % 4 === 2 ? 1.0 : s % 2 === 0 ? 0.68 : 0.42;
      scheduleHiHat(g, time, accent);
    }

    // Driving D-minor pentatonic synth bass
    const bassFreq = KOWLOON_BASS_BARS[bar][s];
    if (bassFreq !== null) {
      scheduleSynthBass(g, bassFreq, time, KOWLOON_STEP_S * 2.2);
    }

    // Guzheng/pipa plucked riffs (doubles density in tension)
    const riffNote = lastTension ? KOWLOON_RIFF_TENSE[bar][s] : KOWLOON_RIFF_CALM[bar][s];
    if (riffNote !== null) {
      schedulePluckedString(g, KOWLOON_SCALE[riffNote], time, lastTension ? 0.34 : 0.52, lastTension ? 0.056 : 0.046, 0.24);
    }

    // Dramatic rising pentatonic guzheng glissando sweep on bar 4 beat 4 (step 60)
    if (step === 60) {
      for (let i = 0; i < KOWLOON_SCALE.length; i++) {
        schedulePluckedString(g, KOWLOON_SCALE[i], time + i * 0.042, 0.65, 0.042, 0.28, false);
      }
    }

    // Expressive erhu/dizi portamento lead
    const lead = KOWLOON_LEAD.get(step);
    if (lead) {
      scheduleErhuLead(g, KOWLOON_SCALE[lead[0]], time, lead[1] * KOWLOON_STEP_S, 5.5, false);
    }
  }

  function scheduleDragonStep(g: BgmGraph, step: number, time: number): void {
    const bar = (step >> 4) & 3;
    const s = step & 15;

    // Resonant tanggu barrel drums
    const tanggu = DRAGON_TANGGU[bar][s];
    if (tanggu > 0) {
      scheduleTanggu(g, time, lastTension ? Math.min(1.15, tanggu * 1.1) : tanggu);
    }

    // Hollow muyu temple woodblocks
    const muyu = DRAGON_MUYU[bar][s];
    if (muyu > 0 && (lastTension || s % 2 === 1 || s === 2 || s === 10)) {
      scheduleMuyu(g, time, muyu === 2);
    }

    // Warm soft brass gong swells on phrase downbeats
    if (step === 0 || step === 32) {
      scheduleGongSwell(g, time);
    }

    // Brisk pipa ostinato (8ths calm, 16ths in tension)
    const pipaBar = DRAGON_PIPA_RIFFS[bar];
    if (s % 2 === 0) {
      const idx = pipaBar[s >> 1];
      schedulePluckedString(g, DRAGON_SCALE[idx], time, 0.42, 0.048, 0.26);
    } else if (lastTension) {
      const idx = (pipaBar[s >> 1] + 1) % DRAGON_SCALE.length;
      schedulePluckedString(g, DRAGON_SCALE[idx], time, 0.28, 0.036, 0.22);
    }

    // Heroic D-major pentatonic bamboo flute (dizi) melody with breathy attack
    const dizi = DRAGON_DIZI.get(step);
    if (dizi) {
      scheduleErhuLead(g, DRAGON_SCALE[dizi[0]], time, dizi[1] * DRAGON_STEP_S, 4.8, true);
    }
  }

  // Strictly sine & triangle oscillators only (zero noise drums, zero sawtooth/square)
  function scheduleTeahousePad(g: BgmGraph, freqList: readonly number[], time: number, durationBeats: number): void {
    const { ctx, musicBus } = g;
    const durS = durationBeats * TEAHOUSE_BEAT_S;
    const attackS = Math.min(1.4, durS * 0.35);
    const releaseS = Math.min(2.2, durS * 0.45);
    const perNotePeak = 0.032 / Math.max(1, Math.sqrt(freqList.length));

    for (let i = 0; i < freqList.length; i++) {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i >= 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freqList[i], time);
        if (osc.detune) osc.detune.setValueAtTime(i % 2 === 0 ? -3 : 3, time);

        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.linearRampToValueAtTime(perNotePeak, time + attackS);
        gain.gain.setValueAtTime(perNotePeak * 0.85, Math.max(time + attackS, time + durS - releaseS));
        gain.gain.exponentialRampToValueAtTime(0.0001, time + durS + 0.15);

        osc.connect(gain);
        gain.connect(musicBus);
        osc.start(time);
        osc.stop(time + durS + 0.25);
      } catch {
        /* ignore */
      }
    }
  }

  function pickNextTeahousePluck(): number {
    const stepChoices = [-2, -1, 1, 2];
    const step = stepChoices[Math.floor(Math.random() * stepChoices.length)];
    let idx = lastPluckIdx + step;
    if (idx < 0 || idx >= TEAHOUSE_PLUCKS.length) {
      idx = Math.max(0, Math.min(TEAHOUSE_PLUCKS.length - 1, lastPluckIdx - step));
    }
    lastPluckIdx = idx;
    return idx;
  }

  function scheduleTeahouseBeat(g: BgmGraph, beat: number, time: number): void {
    if (beat >= nextChordBeat) {
      const span = 6; // calm 6-beat (~5.1s) chord changes
      scheduleTeahousePad(g, TEAHOUSE_CHORDS[chordIndex % TEAHOUSE_CHORDS.length], time, span);
      chordIndex = (chordIndex + 1) % TEAHOUSE_CHORDS.length;
      nextChordBeat = beat + span;
    }

    const pluckChance = lastTension ? 0.78 : 0.5;
    if (Math.random() < pluckChance) {
      const idx = pickNextTeahousePluck();
      const durS = lastTension ? 1.45 : 1.95;
      schedulePluckedString(g, TEAHOUSE_PLUCKS[idx], time, durS, lastTension ? 0.062 : 0.05, 0.18, true);
      if (Math.random() < (lastTension ? 0.28 : 0.14)) {
        const graceIdx = Math.min(TEAHOUSE_PLUCKS.length - 1, idx + 1);
        schedulePluckedString(g, TEAHOUSE_PLUCKS[graceIdx], time + TEAHOUSE_BEAT_S * 0.5, durS, 0.032, 0.18, true);
      }
    }
  }

  // --- 25ms Lookahead Scheduler ---
  function shouldKeepRunning(prefs: BgmPrefs): boolean {
    return previewing || (lastActive && prefs.enabled);
  }

  function schedulerTick(): void {
    if (!playing || !graph) return;
    if (!settings.sound || isPageHidden() || !shouldKeepRunning(loadBgmPrefs())) {
      pausePlayback();
      return;
    }

    const g = graph;
    const now = g.ctx.currentTime;
    const horizon = now + SCHEDULE_AHEAD_S;

    // Snap forward cleanly if the tab/clock paused for a long time
    if (nextNoteTime < now - 0.5) {
      nextNoteTime = now + 0.02;
    }

    if (activeTrack === 'kowloon') {
      let safety = 0;
      while (nextNoteTime < horizon && safety++ < 16) {
        scheduleKowloonStep(g, stepIndex, nextNoteTime);
        nextNoteTime += KOWLOON_STEP_S;
        stepIndex = (stepIndex + 1) % 64;
      }
    } else if (activeTrack === 'dragon') {
      let safety = 0;
      while (nextNoteTime < horizon && safety++ < 16) {
        scheduleDragonStep(g, stepIndex, nextNoteTime);
        nextNoteTime += DRAGON_STEP_S;
        stepIndex = (stepIndex + 1) % 64;
      }
    } else if (activeTrack === 'teahouse') {
      let safety = 0;
      while (nextNoteTime < horizon && safety++ < 8) {
        scheduleTeahouseBeat(g, beatCount, nextNoteTime);
        nextNoteTime += TEAHOUSE_BEAT_S;
        beatCount++;
      }
    }

    if (chatter && chatterStopTimer === null) {
      scheduleChatterEvents(g, chatter, now, horizon);
    }

    schedulerTimer = setTimeout(schedulerTick, LOOKAHEAD_MS);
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
      applyPrefs(prefs);
      applyTension(lastTension);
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
    } else if (previewing) {
      if (settings.sound) {
        const ac = audioContext() ?? existingAudioContext();
        if (ac) {
          const prefs = loadBgmPrefs();
          if (!playing || !graph) start(ac, prefs);
          else updatePlayingGraph(prefs);
        }
      }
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

  function resetCursors(ctx: AudioContext): void {
    nextNoteTime = ctx.currentTime + 0.02;
    stepIndex = 0;
    beatCount = 0;
    chordIndex = 0;
    nextChordBeat = 0;
    lastPluckIdx = 3;
    lastLeadFreq = 587.33;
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
    activeTrack = prefs.track;
    playing = true;
    resetCursors(ctx);
    if (shouldRunChatter(prefs)) {
      startChatter(built);
    }
    ensureVisibilityListener();
    clearSchedulerTimer();
    schedulerTick();
  }

  function switchTrackLive(prefs: BgmPrefs): void {
    if (!playing || !graph) return;
    const ctx = graph.ctx;
    clearSchedulerTimer();
    teardownGraph();
    const built = buildGraph(ctx, prefs);
    if (!built) {
      playing = false;
      return;
    }
    graph = built;
    activeTrack = prefs.track;
    resetCursors(ctx);
    if (shouldRunChatter(prefs)) {
      startChatter(built);
    }
    schedulerTick();
  }

  function applyTension(tension: boolean): void {
    if (!graph) return;
    const cfg = TRACK_FILTER[activeTrack];
    const cutoff = tension ? cfg.tense : cfg.calm;
    rampParam(graph.masterFilter.frequency, cutoff, graph.ctx.currentTime, 0.85);
  }

  function applyPrefs(prefs: BgmPrefs): void {
    if (!graph) return;
    const now = graph.ctx.currentTime;
    rampParam(graph.musicGain.gain, musicTargetGain(prefs), now, 0.15);
    rampParam(graph.chatterGain.gain, chatterTargetGain(prefs), now, 0.15);
  }

  function pausePlayback(): void {
    removeGestureUnlock();
    clearSchedulerTimer();
    clearDuckTimer();
    playing = false;
    ducked = false;
    duckLevel = 1;
    duckReleaseS = DUCK_OUT_S;
    teardownGraph();
  }

  function updatePlayingGraph(prefs: BgmPrefs): void {
    if (!playing || !graph) return;
    if (activeTrack !== prefs.track) {
      switchTrackLive(prefs);
    } else {
      if (shouldRunChatter(prefs)) {
        clearChatterStopTimer();
        if (!chatter) startChatter(graph);
      } else if (chatter && chatterStopTimer === null) {
        stopChatter();
      }
      applyTension(lastTension);
      applyPrefs(prefs);
    }
  }

  function stop(): void {
    previewing = false;
    lastActive = false;
    removeVisibilityListener();
    pausePlayback();
  }

  function setPreview(on: boolean): void {
    if (!on) {
      previewing = false;
      sync(lastActive, lastTension);
      return;
    }
    if (!settings.sound) {
      previewing = false;
      pausePlayback();
      return;
    }
    unlockAudio();
    previewing = true;
    ensureVisibilityListener();
    removeGestureUnlock();
    if (isPageHidden()) {
      pausePlayback();
      return;
    }
    const ac = audioContext() ?? existingAudioContext();
    if (!ac) return;
    const prefs = loadBgmPrefs();
    if (playing && graph) {
      updatePlayingGraph(prefs);
    } else {
      start(ac, prefs);
    }
  }

  function sync(active: boolean, tension = false): void {
    lastActive = active;
    lastTension = Boolean(tension);

    const prefs = loadBgmPrefs();

    if (previewing) {
      ensureVisibilityListener();
      if (!settings.sound || isPageHidden()) {
        pausePlayback();
        return;
      }
      if (playing && graph) {
        updatePlayingGraph(prefs);
        return;
      }
      const ac = audioContext() ?? existingAudioContext();
      if (!ac) return;
      removeGestureUnlock();
      start(ac, prefs);
      return;
    }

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
      updatePlayingGraph(prefs);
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
    duckLevel = DUCK_LEVEL;
    duckReleaseS = DUCK_OUT_S;
    clearDuckTimer();
    if (graph) {
      rampParam(graph.duckGain.gain, DUCK_LEVEL, graph.ctx.currentTime, DUCK_IN_S);
    }
    const waitMs = Number.isFinite(ms) && ms > 0 ? ms : DUCK_SAFETY_MS;
    duckTimer = setTimeout(() => {
      unduck();
    }, waitMs);
  }

  function duckTile(ms = DUCK_TILE_SAFETY_MS): void {
    // Do not raise volume if a deeper voice callout duck is already active
    if (ducked && duckLevel < DUCK_TILE_LEVEL) return;
    ducked = true;
    duckLevel = DUCK_TILE_LEVEL;
    duckReleaseS = DUCK_TILE_OUT_S;
    clearDuckTimer();
    if (graph) {
      rampParam(graph.duckGain.gain, DUCK_TILE_LEVEL, graph.ctx.currentTime, DUCK_TILE_IN_S);
    }
    const waitMs = Number.isFinite(ms) && ms > 0 ? ms : DUCK_TILE_SAFETY_MS;
    duckTimer = setTimeout(() => {
      unduck();
    }, waitMs);
  }

  function unduck(): void {
    clearDuckTimer();
    const releaseS = duckReleaseS;
    ducked = false;
    duckLevel = 1;
    duckReleaseS = DUCK_OUT_S;
    if (graph) {
      rampParam(graph.duckGain.gain, 1.0, graph.ctx.currentTime, releaseS);
    }
  }

  function gestureStartIfReady(next: BgmPrefs): boolean {
    if (next.enabled && lastActive && settings.sound && !isPageHidden()) {
      unlockAudio();
      removeGestureUnlock();
      ensureVisibilityListener();
      const ac = existingAudioContext();
      if (ac) {
        if (!playing || !graph) {
          start(ac, next);
        } else if (activeTrack !== next.track) {
          switchTrackLive(next);
        } else {
          applyTension(lastTension);
          applyPrefs(next);
        }
        return true;
      }
    }
    return false;
  }

  return {
    getPrefs: loadBgmPrefs,
    setEnabled(on: boolean): BgmPrefs {
      const next = saveBgmPrefs({ enabled: Boolean(on) });
      if (previewing) {
        if (!settings.sound || isPageHidden()) {
          pausePlayback();
          return next;
        }
        if (playing && graph) {
          applyPrefs(next);
          return next;
        }
        const ac = audioContext() ?? existingAudioContext();
        if (ac) start(ac, next);
        return next;
      }
      if (gestureStartIfReady(next)) return next;
      sync(lastActive, lastTension);
      return next;
    },
    setVolume(v: number): BgmPrefs {
      const next = saveBgmPrefs({ volume: v });
      applyPrefs(next);
      return next;
    },
    setTrack(track: BgmTrack): BgmPrefs {
      const next = saveBgmPrefs({ track });
      if (!settings.sound || isPageHidden()) {
        if (playing) pausePlayback();
        return next;
      }
      if (playing && graph) {
        if (activeTrack !== next.track) switchTrackLive(next);
        return next;
      }
      if (previewing) {
        const ac = audioContext() ?? existingAudioContext();
        if (ac) start(ac, next);
        return next;
      }
      if (gestureStartIfReady(next)) return next;
      sync(lastActive, lastTension);
      return next;
    },
    setChatter(on: boolean): BgmPrefs {
      const next = saveBgmPrefs({ chatter: Boolean(on) });
      if (playing && graph) {
        if (activeTrack !== 'parlour') {
          if (next.chatter) {
            clearChatterStopTimer();
            if (!chatter) startChatter(graph);
            rampParam(graph.chatterGain.gain, chatterTargetGain(next), graph.ctx.currentTime, 0.25);
          } else {
            rampParam(graph.chatterGain.gain, 0, graph.ctx.currentTime, 0.15);
            clearChatterStopTimer();
            if (chatter) {
              const target = chatter;
              chatterStopTimer = setTimeout(() => {
                chatterStopTimer = null;
                if (chatter === target) stopChatter();
              }, 180);
            }
          }
        }
        return next;
      }
      if (previewing && settings.sound && !isPageHidden()) {
        const ac = audioContext() ?? existingAudioContext();
        if (ac) start(ac, next);
        return next;
      }
      if (next.enabled && lastActive && settings.sound && !isPageHidden()) {
        gestureStartIfReady(next);
      }
      return next;
    },
    setChatterVolume(v: number): BgmPrefs {
      const next = saveBgmPrefs({ chatterVolume: v });
      if (playing && graph && activeTrack !== 'parlour') {
        rampParam(graph.chatterGain.gain, chatterTargetGain(next), graph.ctx.currentTime, 0.15);
      }
      return next;
    },
    sync,
    duck,
    duckTile,
    unduck,
    setPreview,
    isPreviewing: () => previewing,
    stop,
  };
}

export const mahjongBgm: MahjongBgm = createMahjongBgm();
