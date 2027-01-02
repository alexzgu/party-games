// Lazy-loaded MP3 voice sprite playback engine with per-persona Web Audio FX chains.
// Safe in Node/SSR/restricted AudioContext environments; respects global settings.sound.
import { settings } from '../../lib/settings.svelte';
import { audioContext, existingAudioContext } from '../../lib/sound';
import { VOICE_SPRITES, type SpritePackId } from './audio/sprites';

export type BuiltInVoicePersona = 'vocaloid' | 'arcade' | 'pa';
export type SpriteLang = 'en' | 'yue';

const SPRITE_LOADERS: Readonly<Record<SpritePackId, () => Promise<{ default: string }>>> = {
  'vocaloid-en': () => import('./audio/vocaloid-en.mp3?url'),
  'vocaloid-yue': () => import('./audio/vocaloid-yue.mp3?url'),
  'parlour-en': () => import('./audio/parlour-en.mp3?url'),
  'parlour-yue': () => import('./audio/parlour-yue.mp3?url'),
};

const rawCache = new Map<SpritePackId, ArrayBuffer>();
const rawInflight = new Map<SpritePackId, Promise<ArrayBuffer | null>>();
const decodedCache = new Map<SpritePackId, AudioBuffer>();
const inflightCache = new Map<SpritePackId, Promise<AudioBuffer | null>>();

let softClipCurve: Float32Array<ArrayBuffer> | null = null;
function getSoftClipCurve(): Float32Array<ArrayBuffer> {
  if (softClipCurve) return softClipCurve;
  const n = 256;
  const buf = new ArrayBuffer(n * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buf);
  const drive = 1.65;
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  softClipCurve = curve;
  return curve;
}

function packIdFor(persona: BuiltInVoicePersona, lang: SpriteLang): SpritePackId {
  if (persona === 'vocaloid') return lang === 'yue' ? 'vocaloid-yue' : 'vocaloid-en';
  return lang === 'yue' ? 'parlour-yue' : 'parlour-en';
}

function safeRateScale(rateScale?: number): number {
  if (typeof rateScale !== 'number' || !Number.isFinite(rateScale)) return 1;
  return Math.max(0.5, Math.min(2.0, rateScale));
}

function disconnectNodes(nodes: AudioNode[]): void {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}

interface ActivePlayback {
  source: AudioBufferSourceNode;
  nodes: AudioNode[];
  timer: ReturnType<typeof setTimeout> | null;
  finish: (completed: boolean) => void;
}

let active: ActivePlayback | null = null;
let playToken = 0;

/** Immediately stops any playing voice sprite, disconnects its FX graph, and resolves its promise to `false`. */
export function stopActiveSprite(): void {
  playToken++;
  const cur = active;
  if (!cur) return;
  active = null;
  if (cur.timer !== null) clearTimeout(cur.timer);
  try {
    cur.source.onended = null;
    cur.source.stop();
  } catch {
    /* source may already be stopped */
  }
  disconnectNodes(cur.nodes);
  cur.finish(false);
}

async function ensureRunningContext(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === 'running') return true;
  if (typeof ctx.resume === 'function') {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.resolve(ctx.resume()).catch(() => {}),
        new Promise<void>((r) => {
          timer = setTimeout(r, 150);
        }),
      ]);
    } catch {
      /* ignore */
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  return (ctx.state as AudioContextState) === 'running';
}

async function fetchRawBytes(packId: SpritePackId): Promise<ArrayBuffer | null> {
  const cached = rawCache.get(packId);
  if (cached) return cached;

  const existing = rawInflight.get(packId);
  if (existing) return existing;

  if (typeof fetch !== 'function') return null;

  const job = (async (): Promise<ArrayBuffer | null> => {
    try {
      const mod = await SPRITE_LOADERS[packId]();
      const url = mod?.default;
      if (!url) return null;
      const res = await fetch(url);
      if (!res.ok) return null;
      const raw = await res.arrayBuffer();
      rawCache.set(packId, raw);
      return raw;
    } catch {
      return null;
    } finally {
      rawInflight.delete(packId);
    }
  })();

  rawInflight.set(packId, job);
  return job;
}

async function decodeFromRaw(
  packId: SpritePackId,
  ctx: AudioContext,
  raw: ArrayBuffer,
): Promise<AudioBuffer | null> {
  const cached = decodedCache.get(packId);
  if (cached) return cached;

  const existing = inflightCache.get(packId);
  if (existing) return existing;

  const job = (async (): Promise<AudioBuffer | null> => {
    try {
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      decodedCache.set(packId, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      inflightCache.delete(packId);
    }
  })();

  inflightCache.set(packId, job);
  return job;
}

async function fetchAndDecode(packId: SpritePackId): Promise<AudioBuffer | null> {
  const cached = decodedCache.get(packId);
  if (cached) return cached;

  const ctx = audioContext();
  if (!ctx || typeof ctx.decodeAudioData !== 'function') return null;

  const raw = await fetchRawBytes(packId);
  if (!raw) return null;

  return decodeFromRaw(packId, ctx, raw);
}

function createBiquad(
  ctx: AudioContext,
  type: BiquadFilterType,
  frequency: number,
  options?: { gain?: number; Q?: number },
): BiquadFilterNode | null {
  if (typeof ctx.createBiquadFilter !== 'function') return null;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  if (options?.gain !== undefined && f.gain) f.gain.value = options.gain;
  if (options?.Q !== undefined && f.Q) f.Q.value = options.Q;
  return f;
}

function wirePersonaGraph(
  ctx: AudioContext,
  source: AudioBufferSourceNode,
  persona: BuiltInVoicePersona,
): AudioNode[] {
  const nodes: AudioNode[] = [source];
  const out = ctx.destination;
  const masterGain = typeof ctx.createGain === 'function' ? ctx.createGain() : null;
  if (masterGain) {
    masterGain.gain.value = 1.0;
    nodes.push(masterGain);
  }

  const connectDryEnd = (node: AudioNode) => {
    if (masterGain) {
      node.connect(masterGain);
      masterGain.connect(out);
    } else {
      node.connect(out);
    }
  };

  if (persona === 'vocaloid') {
    const airShelf = createBiquad(ctx, 'highshelf', 3200, { gain: 2.5 });
    if (airShelf) {
      nodes.push(airShelf);
      source.connect(airShelf);
      connectDryEnd(airShelf);
    } else {
      connectDryEnd(source);
    }
    return nodes;
  }

  if (persona === 'arcade') {
    // Warm cabinet bandpass (320–4200 Hz) + gentle soft-clip saturation + 68ms slapback delay.
    let tail: AudioNode = source;
    const hp = createBiquad(ctx, 'highpass', 320, { Q: 0.707 });
    const lp = createBiquad(ctx, 'lowpass', 4200, { Q: 0.707 });
    if (hp) {
      nodes.push(hp);
      tail.connect(hp);
      tail = hp;
    }
    if (lp) {
      nodes.push(lp);
      tail.connect(lp);
      tail = lp;
    }
    if (typeof ctx.createWaveShaper === 'function') {
      const shaper = ctx.createWaveShaper();
      shaper.curve = getSoftClipCurve();
      shaper.oversample = '2x';
      nodes.push(shaper);
      tail.connect(shaper);
      tail = shaper;
    }

    const dryGain = typeof ctx.createGain === 'function' ? ctx.createGain() : null;
    if (dryGain) {
      dryGain.gain.value = 1.0;
      nodes.push(dryGain);
      tail.connect(dryGain);
      connectDryEnd(dryGain);
    } else {
      connectDryEnd(tail);
    }

    if (typeof ctx.createDelay === 'function' && typeof ctx.createGain === 'function') {
      const delay = ctx.createDelay(0.2);
      delay.delayTime.value = 0.068;
      const wet = ctx.createGain();
      wet.gain.value = 0.24;
      nodes.push(delay, wet);
      tail.connect(delay);
      delay.connect(wet);
      wet.connect(masterGain ?? out);
    }
    return nodes;
  }

  // 'pa': Vintage Kowloon loudspeaker bandpass (420–2900 Hz) + +3 dB @ 1400 Hz horn presence + 28ms room reflection.
  let tail: AudioNode = source;
  const hp = createBiquad(ctx, 'highpass', 420, { Q: 0.8 });
  const lp = createBiquad(ctx, 'lowpass', 2900, { Q: 0.8 });
  const horn = createBiquad(ctx, 'peaking', 1400, { gain: 3.0, Q: 1.4 });
  if (hp) {
    nodes.push(hp);
    tail.connect(hp);
    tail = hp;
  }
  if (lp) {
    nodes.push(lp);
    tail.connect(lp);
    tail = lp;
  }
  if (horn) {
    nodes.push(horn);
    tail.connect(horn);
    tail = horn;
  }

  const dryGain = typeof ctx.createGain === 'function' ? ctx.createGain() : null;
  if (dryGain) {
    dryGain.gain.value = 1.0;
    nodes.push(dryGain);
    tail.connect(dryGain);
    connectDryEnd(dryGain);
  } else {
    connectDryEnd(tail);
  }

  if (typeof ctx.createDelay === 'function' && typeof ctx.createGain === 'function') {
    const delay = ctx.createDelay(0.15);
    delay.delayTime.value = 0.028;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    nodes.push(delay, wet);
    tail.connect(delay);
    delay.connect(wet);
    wet.connect(masterGain ?? out);
  }
  return nodes;
}

/** Preloads the requested voice sprite pack bytes (and decodes if an AudioContext already exists). */
export async function preloadVoiceSprite(persona: BuiltInVoicePersona, lang: SpriteLang): Promise<boolean> {
  try {
    const packId = packIdFor(persona, lang);
    const raw = await fetchRawBytes(packId);
    if (!raw) return false;
    const ctx = existingAudioContext();
    if (ctx && typeof ctx.decodeAudioData === 'function') {
      const decoded = await decodeFromRaw(packId, ctx, raw);
      return decoded !== null;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a single cue from the requested built-in voice sprite pack.
 * Resolves `true` if the cue completed cleanly, or `false` if muted, unavailable, or interrupted.
 */
export async function playSpriteCue(
  persona: BuiltInVoicePersona,
  lang: SpriteLang,
  key: string,
  rateScale?: number,
): Promise<boolean> {
  try {
    if (!settings.sound) return false;
    const packId = packIdFor(persona, lang);
    const cue = VOICE_SPRITES[packId]?.[key];
    if (!cue) return false;

    stopActiveSprite();
    const token = playToken;

    const buffer = await fetchAndDecode(packId);
    if (!buffer || token !== playToken || !settings.sound) return false;

    const ctx = audioContext();
    if (!ctx || typeof ctx.createBufferSource !== 'function') return false;
    if (!(await ensureRunningContext(ctx))) return false;
    if (token !== playToken || !settings.sound) return false;

    const [startSec, durSec] = cue;
    if (startSec < 0 || durSec <= 0 || startSec >= buffer.duration) return false;
    const safeDur = Math.min(durSec, buffer.duration - startSec);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const baseRate = persona === 'pa' ? 0.96 : 1.0;
    const playbackRate = baseRate * safeRateScale(rateScale);
    if (source.playbackRate) source.playbackRate.value = playbackRate;

    const nodes = wirePersonaGraph(ctx, source, persona);

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (completed: boolean) => {
        if (settled) return;
        settled = true;
        if (active?.source === source) active = null;
        if (timer !== null) clearTimeout(timer);
        try {
          source.onended = null;
        } catch {
          /* ignore */
        }
        disconnectNodes(nodes);
        resolve(completed);
      };

      const fxTailMs = persona === 'arcade' ? 90 : persona === 'pa' ? 50 : 20;
      const timeoutMs = Math.ceil((safeDur / playbackRate) * 1000) + 600 + fxTailMs;
      timer = setTimeout(() => finish(ctx.state === 'running'), timeoutMs);

      active = { source, nodes, timer, finish };

      source.onended = () => {
        // Give slapback/reflection tail a brief moment to ring out before disconnecting.
        if (fxTailMs > 20 && active?.source === source) {
          if (timer !== null) clearTimeout(timer);
          timer = setTimeout(() => finish(true), fxTailMs);
          active.timer = timer;
        } else {
          finish(true);
        }
      };

      try {
        source.start(0, startSec, safeDur);
      } catch {
        finish(false);
      }
    });
  } catch {
    return false;
  }
}
