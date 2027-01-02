// Procedural Chinese background music & crowded parlour ambiance for Hong Kong Mahjong.
// 25ms lookahead Web Audio scheduler supporting 4 distinct tracks + concurrent chatter overlay:
//   - kowloon  (Neon Kowloon): 122 BPM modern guofeng, D minor pentatonic, erhu/dizi lead, guzheng riffs & glissando
//   - dragon   (Dragon Drum): 114 BPM festive tanggu drums, muyu woodblocks, brass gong swells, pipa & dizi
//   - teahouse (Teahouse Chill): 70 BPM calm D major pentatonic Rhodes/pad + gentle guzheng (sine/triangle only)
//   - parlour  (Crowded Parlour): multi-speaker vocal-formant conversational chatter & mahjong hall ambiance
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

// --- Crowded Parlour multi-speaker vocal-formant profiles ---
interface SpeakerProfile {
  f0: number;           // fundamental glottal frequency (Hz)
  female: boolean;      // scales vocal-tract formants by 1.15
  distanceGain: number; // relative seating distance (0.35..0.85)
  pan: number;          // stereo placement (-0.75..0.75)
  rateScale: number;    // speech tempo multiplier (0.91..1.08)
}

const SPEAKER_PROFILES: readonly SpeakerProfile[] = [
  { f0: 112, female: false, distanceGain: 0.78, pan: -0.58, rateScale: 1.04 }, // near-left baritone
  { f0: 205, female: true,  distanceGain: 0.82, pan:  0.46, rateScale: 0.94 }, // near-right warm alto
  { f0: 124, female: false, distanceGain: 0.62, pan: -0.22, rateScale: 0.98 }, // mid-left tenor-baritone
  { f0: 222, female: true,  distanceGain: 0.70, pan:  0.72, rateScale: 1.02 }, // right booth bright voice
  { f0: 134, female: false, distanceGain: 0.58, pan:  0.18, rateScale: 0.91 }, // mid-table brisk male
  { f0: 248, female: true,  distanceGain: 0.44, pan: -0.74, rateScale: 1.08 }, // back-left distant female
  { f0: 142, female: false, distanceGain: 0.38, pan:  0.56, rateScale: 1.00 }, // back-right distant male
];

// Six realistic human vowel (F1, F2) formant pairs in Hz (male baseline; female scaled x1.15)
const VOWEL_FORMANTS: readonly (readonly [number, number])[] = [
  [730, 1150], // /a/
  [530, 1840], // /e/
  [320, 2250], // /i/
  [520, 900],  // /o/
  [360, 780],  // /u/
  [480, 1450], // /oe/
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

interface BufferCache {
  white: AudioBuffer | null;
}

const bufferCache = new WeakMap<AudioContext, BufferCache>();

function getNoiseBuffers(ctx: AudioContext): BufferCache {
  const existing = bufferCache.get(ctx);
  if (existing) return existing;

  const entry: BufferCache = { white: null };
  if (typeof ctx.createBuffer === 'function') {
    const sr = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
    // 1.0s mono white noise buffer for percussion & parlour tile slaps / wash cascades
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
  onTrack?: (src: AudioScheduledSourceNode, ownNodes: readonly AudioNode[]) => void,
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
    onTrack?.(src, [filter, gain]);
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

interface SpeakerState {
  profile: SpeakerProfile;
  panner: AudioNode | null;
  nextSpeakTime: number;
  lastVowelIdx: number;
}

interface ChatterState {
  speakers: SpeakerState[];
  nodes: AudioNode[];
  activeSources: Set<AudioScheduledSourceNode>;
  activeCleanups: Set<() => void>;
  voiceBus: GainNode | null;
  voiceMuffler: BiquadFilterNode | null;
  sfxBus: GainNode | null;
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

  function trackChatterSource(
    ch: ChatterState,
    src: AudioScheduledSourceNode,
    ownNodes: readonly AudioNode[] = [],
    onDone?: () => void,
  ): void {
    ch.activeSources.add(src);
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      ch.activeSources.delete(src);
      ch.activeCleanups.delete(cleanup);
      for (const n of ownNodes) safeDisconnect(n);
      onDone?.();
    };
    ch.activeCleanups.add(cleanup);
    src.onended = () => {
      if (done) return;
      safeDisconnect(src);
      cleanup();
    };
  }

  function stopChatter(): void {
    clearChatterStopTimer();
    const ch = chatter;
    chatter = null;
    if (!ch) return;
    for (const src of Array.from(ch.activeSources)) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* ignore */
      }
      safeDisconnect(src);
    }
    ch.activeSources.clear();
    for (const cleanup of Array.from(ch.activeCleanups)) {
      cleanup();
    }
    ch.activeCleanups.clear();
    for (const n of ch.nodes) safeDisconnect(n);
    safeDisconnect(ch.voiceBus);
    safeDisconnect(ch.voiceMuffler);
    safeDisconnect(ch.sfxBus);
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

    // Stagger initial entry: 3 right away, 2 soon after, remaining 2 later
    const speakers: SpeakerState[] = SPEAKER_PROFILES.map((profile, idx) => {
      const initialDelay =
        idx < 3
          ? randBetween(0.04, 0.22)
          : idx < 5
            ? randBetween(0.35, 0.85)
            : randBetween(0.9, 1.7);
      return {
        profile,
        panner: null,
        nextSpeakTime: now + initialDelay,
        lastVowelIdx: -1,
      };
    });

    const state: ChatterState = {
      speakers,
      nodes: [],
      activeSources: new Set<AudioScheduledSourceNode>(),
      activeCleanups: new Set<() => void>(),
      voiceBus: null,
      voiceMuffler: null,
      sfxBus: null,
      nextTileSlapTime: now + randBetween(0.6, 2.2),
      nextShuffleTime: now + randBetween(11.0, 22.0),
      nextClinkTime: now + randBetween(14.0, 28.0),
    };

    try {
      // Warm room muffler bus for voices (keeps speech cozy and unintelligible)
      const voiceBus = ctx.createGain();
      voiceBus.gain.value = 1;
      const voiceMuffler = ctx.createBiquadFilter();
      voiceMuffler.type = 'lowpass';
      voiceMuffler.frequency.value = 1700;
      voiceMuffler.Q.value = 0.65;

      voiceBus.connect(voiceMuffler);
      voiceMuffler.connect(chatterBus);
      state.voiceBus = voiceBus;
      state.voiceMuffler = voiceMuffler;

      // Short room slap/delay reflections
      const slapDelay1 = ctx.createDelay(0.1);
      const slapDelay2 = ctx.createDelay(0.1);
      const slapDamp = ctx.createBiquadFilter();
      const slapWet = ctx.createGain();

      slapDelay1.delayTime.value = 0.026;
      slapDelay2.delayTime.value = 0.044;
      slapDamp.type = 'lowpass';
      slapDamp.frequency.value = 1450;
      slapDamp.Q.value = 0.5;
      slapWet.gain.value = 0.18;

      voiceMuffler.connect(slapDelay1);
      voiceMuffler.connect(slapDelay2);
      slapDelay1.connect(slapDamp);
      slapDelay2.connect(slapDamp);
      slapDamp.connect(slapWet);
      slapWet.connect(chatterBus);
      state.nodes.push(slapDelay1, slapDelay2, slapDamp, slapWet);

      // Dedicated hall SFX bus so ceramic clicks (4.6 kHz) and teacup clinks (6.0 kHz) stay crisp
      const sfxBus = ctx.createGain();
      sfxBus.gain.value = 1;
      const sfxCeiling = ctx.createBiquadFilter();
      sfxCeiling.type = 'lowpass';
      sfxCeiling.frequency.value = 6800;
      sfxCeiling.Q.value = 0.5;
      const sfxSlapSend = ctx.createGain();
      sfxSlapSend.gain.value = 0.12;

      sfxBus.connect(sfxCeiling);
      sfxCeiling.connect(chatterBus);
      sfxCeiling.connect(sfxSlapSend);
      sfxSlapSend.connect(slapDelay1);
      sfxSlapSend.connect(slapDelay2);
      state.sfxBus = sfxBus;
      state.nodes.push(sfxCeiling, sfxSlapSend);

      // Feature-detect stereo panning per virtual speaker
      if (typeof ctx.createStereoPanner === 'function') {
        for (const sp of speakers) {
          try {
            const panner = ctx.createStereoPanner();
            if (panner.pan) panner.pan.value = sp.profile.pan;
            panner.connect(voiceBus);
            sp.panner = panner;
            state.nodes.push(panner);
          } catch {
            sp.panner = null;
          }
        }
      }
    } catch {
      /* ignore chatter setup error in restricted mocks */
    }

    chatter = state;
  }

  // --- Multi-speaker discrete syllabic vocal synthesis ---
  function pickVowelIndex(lastIdx: number): number {
    let idx = Math.floor(Math.random() * VOWEL_FORMANTS.length);
    if (idx === lastIdx && VOWEL_FORMANTS.length > 1) {
      idx = (idx + 1 + Math.floor(Math.random() * (VOWEL_FORMANTS.length - 1))) % VOWEL_FORMANTS.length;
    }
    return idx;
  }

  function scheduleSyllable(
    ctx: AudioContext,
    ch: ChatterState,
    dest: AudioNode,
    profile: SpeakerProfile,
    vowelIdx: number,
    time: number,
    durS: number,
    f0: number,
    peak: number,
    attackS: number,
    releaseS: number,
    applyContour: boolean,
  ): void {
    let osc: OscillatorNode | null = null;
    let f1: BiquadFilterNode | null = null;
    let f2: BiquadFilterNode | null = null;
    let f2Gain: GainNode | null = null;
    let sylGain: GainNode | null = null;
    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;
    let asp: AudioBufferSourceNode | null = null;
    let aspGain: GainNode | null = null;
    try {
      const [baseF1, baseF2] = VOWEL_FORMANTS[vowelIdx];
      const vowelScale = profile.female ? 1.15 : 1.0;

      osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0, time);

      if (applyContour) {
        const contour = Math.random();
        if (contour < 0.25) {
          // Rising Cantonese-style pitch contour (+12..+18%)
          osc.frequency.linearRampToValueAtTime(f0 * randBetween(1.12, 1.18), time + durS);
        } else if (contour < 0.50) {
          // Falling pitch contour (-12..-18%)
          osc.frequency.linearRampToValueAtTime(f0 * randBetween(0.82, 0.88), time + durS);
        } else if (contour < 0.75) {
          // Level tone (±3%)
          osc.frequency.linearRampToValueAtTime(f0 * randBetween(0.97, 1.03), time + durS);
        } else {
          // Dipping contour (-12..-16% midpoint, then +2..+12%)
          osc.frequency.linearRampToValueAtTime(f0 * randBetween(0.84, 0.88), time + durS * 0.5);
          osc.frequency.linearRampToValueAtTime(f0 * randBetween(1.02, 1.12), time + durS);
        }
      } else {
        // Gentle downward lilt for staccato laugh bursts
        osc.frequency.linearRampToValueAtTime(f0 * 0.94, time + durS);
      }

      f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(baseF1 * vowelScale * randBetween(0.96, 1.04), time);
      f1.Q.setValueAtTime(randBetween(5.5, 7.2), time);

      f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(baseF2 * vowelScale * randBetween(0.96, 1.04), time);
      f2.Q.setValueAtTime(randBetween(6.5, 8.5), time);

      // Attenuate F2 relative to F1 (0.42x) to match natural speech spectral rolloff
      f2Gain = ctx.createGain();
      f2Gain.gain.value = 0.42;

      sylGain = ctx.createGain();
      const sustainEnd = Math.max(time + attackS + 0.004, time + durS - releaseS);
      sylGain.gain.setValueAtTime(0.0001, time);
      sylGain.gain.linearRampToValueAtTime(peak, time + attackS);
      sylGain.gain.linearRampToValueAtTime(peak * 0.88, sustainEnd);
      sylGain.gain.exponentialRampToValueAtTime(0.0001, time + durS);

      osc.connect(f1);
      osc.connect(f2);
      f1.connect(sylGain);
      f2.connect(f2Gain);
      f2Gain.connect(sylGain);
      sylGain.connect(dest);

      const sharedNodes: AudioNode[] = [f1, f2, f2Gain, sylGain];
      let remaining = 0;
      let sharedCleaned = false;
      const releaseShared = () => {
        remaining -= 1;
        if (remaining <= 0 && !sharedCleaned) {
          sharedCleaned = true;
          for (const n of sharedNodes) safeDisconnect(n);
        }
      };

      // Subtle 5.2 Hz vocal micro-vibrato (±1.2% pitch)
      try {
        lfo = ctx.createOscillator();
        lfoGain = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(5.2, time);
        lfoGain.gain.setValueAtTime(f0 * 0.012, time);
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
      } catch {
        safeDisconnect(lfo);
        safeDisconnect(lfoGain);
        lfo = null;
        lfoGain = null;
      }

      // Gentle ~9% breathy aspiration noise routed into the formant pair
      const aspBuf = getNoiseBuffers(ctx).white;
      if (aspBuf && typeof ctx.createBufferSource === 'function') {
        try {
          asp = ctx.createBufferSource();
          asp.buffer = aspBuf;
          aspGain = ctx.createGain();
          aspGain.gain.value = 0.09;
          asp.connect(aspGain);
          aspGain.connect(f1);
          aspGain.connect(f2);
        } catch {
          safeDisconnect(asp);
          safeDisconnect(aspGain);
          asp = null;
          aspGain = null;
        }
      }

      osc.start(time);
      osc.stop(time + durS + 0.015);
      remaining += 1;
      trackChatterSource(ch, osc, [], releaseShared);

      if (lfo && lfoGain) {
        try {
          lfo.start(time);
          lfo.stop(time + durS + 0.015);
          remaining += 1;
          trackChatterSource(ch, lfo, [lfoGain], releaseShared);
        } catch {
          safeDisconnect(lfo);
          safeDisconnect(lfoGain);
        }
      }

      if (asp && aspGain && aspBuf) {
        try {
          const maxStart = Math.max(0, (aspBuf.duration || 0.5) - durS - 0.02);
          const offset = maxStart > 0 ? Math.random() * maxStart : 0;
          try {
            asp.start(time, offset, durS + 0.015);
          } catch {
            asp.start(time);
          }
          asp.stop(time + durS + 0.02);
          remaining += 1;
          trackChatterSource(ch, asp, [aspGain], releaseShared);
        } catch {
          safeDisconnect(asp);
          safeDisconnect(aspGain);
        }
      }
    } catch {
      safeDisconnect(osc);
      safeDisconnect(lfo);
      safeDisconnect(lfoGain);
      safeDisconnect(asp);
      safeDisconnect(aspGain);
      safeDisconnect(f1);
      safeDisconnect(f2);
      safeDisconnect(f2Gain);
      safeDisconnect(sylGain);
    }
  }

  function scheduleSpeakerPhrase(g: BgmGraph, ch: ChatterState, sp: SpeakerState, startTime: number): number {
    const dest = sp.panner ?? ch.voiceBus ?? g.chatterBus;
    const { profile } = sp;
    const syllableCount = Math.floor(randBetween(4, 10)); // 4-9 discrete syllables
    let cursor = startTime;

    for (let i = 0; i < syllableCount; i++) {
      const durS = randBetween(0.095, 0.175) * profile.rateScale;
      const gapS = randBetween(0.025, 0.055);
      const vowelIdx = pickVowelIndex(sp.lastVowelIdx);
      sp.lastVowelIdx = vowelIdx;

      const f0 = profile.f0 * randBetween(0.96, 1.04);
      const isFinal = i === syllableCount - 1;
      const peak = randBetween(0.055, 0.085) * profile.distanceGain * (isFinal ? 0.82 : 1.0);

      scheduleSyllable(g.ctx, ch, dest, profile, vowelIdx, cursor, durS, f0, peak, 0.014, 0.028, true);
      cursor += durS + gapS;
    }

    // Occasional soft background chuckle / laugh (~12% chance at phrase end)
    if (Math.random() < 0.12) {
      const laughVowel = Math.random() < 0.5 ? 0 : 3; // /a/ or /o/
      sp.lastVowelIdx = laughVowel;
      const bursts = Math.floor(randBetween(3, 6)); // 3-5 bursts
      const laughDur = 0.085;
      let laughF0 = profile.f0 * randBetween(1.00, 1.04);
      cursor += randBetween(0.04, 0.08);
      for (let i = 0; i < bursts; i++) {
        const laughPeak = randBetween(0.055, 0.085) * profile.distanceGain * 0.75;
        scheduleSyllable(g.ctx, ch, dest, profile, laughVowel, cursor, laughDur, laughF0, laughPeak, 0.01, 0.025, false);
        laughF0 *= 0.94;
        cursor += laughDur + randBetween(0.025, 0.035);
      }
    }

    return cursor;
  }

  // --- Parlour ambiance event scheduling ---
  function scheduleTileSlap(g: BgmGraph, ch: ChatterState, time: number, levelScale = 1): void {
    const dest = ch.sfxBus ?? g.chatterBus;
    const bufs = getNoiseBuffers(g.ctx);
    const clickDur = randBetween(0.014, 0.020);
    const track = (src: AudioScheduledSourceNode, ownNodes: readonly AudioNode[]) =>
      trackChatterSource(ch, src, ownNodes);

    // Dual tight bandpass ceramic clicks (~2.4 kHz + ~4.6 kHz)
    playNoiseBurst(g.ctx, dest, bufs.white, time, clickDur, 'bandpass', randBetween(2280, 2520), 7.5, randBetween(0.06, 0.11) * levelScale, track);
    playNoiseBurst(g.ctx, dest, bufs.white, time, clickDur, 'bandpass', randBetween(4400, 4800), 8.0, randBetween(0.06, 0.13) * levelScale, track);

    // Soft ~780 Hz table wood thump
    try {
      const osc = g.ctx.createOscillator();
      const gain = g.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(randBetween(740, 820), time);
      osc.frequency.exponentialRampToValueAtTime(360, time + 0.022);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(randBetween(0.03, 0.055) * levelScale, time + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.028);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + 0.036);
      trackChatterSource(ch, osc, [gain]);
    } catch {
      /* ignore */
    }
  }

  function scheduleShuffleCascade(g: BgmGraph, ch: ChatterState, startTime: number): void {
    const dest = ch.sfxBus ?? g.chatterBus;
    const bufs = getNoiseBuffers(g.ctx);
    const count = Math.floor(randBetween(18, 33)); // 18-32 staggered soft ceramic clacks
    const spanS = randBetween(2.2, 3.5);
    const track = (src: AudioScheduledSourceNode, ownNodes: readonly AudioNode[]) =>
      trackChatterSource(ch, src, ownNodes);
    for (let i = 0; i < count; i++) {
      const frac = i / Math.max(1, count - 1);
      // Organic rise and fall envelope across the wash cascade
      const env = Math.sin(frac * Math.PI);
      const jitter = randBetween(-0.04, 0.04);
      const t = Math.max(startTime, startTime + frac * spanS + jitter);
      const freq = randBetween(2200, 4600);
      const gain = (0.018 + 0.052 * env) * randBetween(0.7, 1.2);
      playNoiseBurst(g.ctx, dest, bufs.white, t, randBetween(0.016, 0.032), 'bandpass', freq, 6.2, gain, track);
    }
  }

  function scheduleTeacupClink(g: BgmGraph, ch: ChatterState, time: number): void {
    const dest = ch.sfxBus ?? g.chatterBus;
    const partials: readonly [number, number][] = [
      [3800, 0.018],
      [6000, 0.012],
    ];
    for (const [freq, peak] of partials) {
      try {
        const osc = g.ctx.createOscillator();
        const gain = g.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * randBetween(0.985, 1.015), time);

        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.linearRampToValueAtTime(peak, time + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.075);

        osc.connect(gain);
        gain.connect(dest);
        osc.start(time);
        osc.stop(time + 0.085);
        trackChatterSource(ch, osc, [gain]);
      } catch {
        /* ignore */
      }
    }
  }

  function scheduleChatterEvents(g: BgmGraph, ch: ChatterState, now: number, horizon: number): void {
    // Snap stale timestamps strictly beyond the lookahead horizon after a clock jump or tab throttle
    for (const sp of ch.speakers) {
      if (sp.nextSpeakTime < now - 0.5) {
        sp.nextSpeakTime = now + randBetween(0.2, 1.4);
      }
    }
    if (ch.nextTileSlapTime < now - 0.5) {
      ch.nextTileSlapTime = now + randBetween(0.6, 2.2);
    }
    if (ch.nextShuffleTime < now - 0.5) {
      ch.nextShuffleTime = now + randBetween(11.0, 22.0);
    }
    if (ch.nextClinkTime < now - 0.5) {
      ch.nextClinkTime = now + randBetween(14.0, 28.0);
    }

    // Discrete multi-speaker conversational phrases
    for (const sp of ch.speakers) {
      let safety = 0;
      while (sp.nextSpeakTime < horizon && safety++ < 2) {
        const phraseEnd = scheduleSpeakerPhrase(g, ch, sp, sp.nextSpeakTime);
        sp.nextSpeakTime = phraseEnd + randBetween(0.7, 2.2);
      }
    }

    // Randomized distant ceramic tile slaps
    let slapSafety = 0;
    while (ch.nextTileSlapTime < horizon && slapSafety++ < 3) {
      scheduleTileSlap(g, ch, ch.nextTileSlapTime, randBetween(0.65, 1.15));
      ch.nextTileSlapTime += randBetween(0.6, 2.2);
    }

    // Periodic 2.2-3.5s distant tile-washing cascades (洗牌)
    if (ch.nextShuffleTime < horizon) {
      scheduleShuffleCascade(g, ch, ch.nextShuffleTime);
      ch.nextShuffleTime += randBetween(11.0, 22.0);
    }

    // Occasional delicate porcelain teacup clinks
    if (ch.nextClinkTime < horizon) {
      scheduleTeacupClink(g, ch, ch.nextClinkTime);
      ch.nextClinkTime += randBetween(14.0, 28.0);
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
