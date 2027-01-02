import { settings } from './settings.svelte';

// Synthesised cues: nothing to download, no decode delay, instant on first tap.
let ctx: AudioContext | null = null;

export function isAudioRunning(): boolean {
  return ctx?.state === 'running';
}

/** Returns the already-created AudioContext without initializing one or touching audioSession. */
export function existingAudioContext(): AudioContext | null {
  return ctx;
}

/** Returns the shared AudioContext, initializing it lazily when available (null in SSR/Node). */
export function audioContext(): AudioContext | null {
  if (!ctx && typeof AudioContext !== 'undefined') unlockAudio();
  return ctx;
}

/** Call from a tap handler: iOS only lets audio start inside a user gesture. */
export function unlockAudio(): void {
  try {
    // Plays through the iPhone silent switch, like a game should (Safari 16.4+). Settings promises
    // this on iPhone and iPad (device.ts `soundHint`: "Plays even with the silent switch on"). It
    // can pause other audio, so it is set here, in a game's own tap, never on a menu.
    const session = (navigator as any).audioSession;
    if (session && session.type !== 'playback') session.type = 'playback';
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') void ctx.resume();
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    ctx = null;
  }
}

export type Note = { f: number; t: number; d: number; type?: OscillatorType; g?: number; to?: number };

/** `loud`: 1 as written, less for softer. */
export function play(notes: Note[], loud = 1): void {
  if (!settings.sound || !ctx) return;
  if (ctx.state !== 'running') void ctx.resume();
  const now = ctx.currentTime + 0.01;
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.setValueAtTime(n.f, now + n.t);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, now + n.t + n.d);
    const peak = (n.g ?? 0.22) * loud;
    gain.gain.setValueAtTime(0.0001, now + n.t);
    gain.gain.exponentialRampToValueAtTime(peak, now + n.t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + n.t);
    osc.stop(now + n.t + n.d + 0.05);
  }
}

/** A short burst of filtered noise: cards, cloth, taps. `f`: the filter's pitch, gliding `to` another. */
export type Hiss = { f: number; t: number; d: number; g?: number; q?: number; to?: number; type?: BiquadFilterType };
let grain: AudioBuffer | null = null;
export function hiss(list: Hiss[], loud = 1): void {
  if (!settings.sound || !ctx) return;
  if (ctx.state !== 'running') void ctx.resume();
  if (!grain) {
    grain = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = grain.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const now = ctx.currentTime + 0.01;
  for (const n of list) {
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = grain;
    filter.type = n.type ?? 'bandpass';
    filter.Q.value = n.q ?? 1;
    filter.frequency.setValueAtTime(n.f, now + n.t);
    if (n.to) filter.frequency.exponentialRampToValueAtTime(n.to, now + n.t + n.d);
    gain.gain.setValueAtTime(0.0001, now + n.t);
    gain.gain.exponentialRampToValueAtTime((n.g ?? 0.3) * loud, now + n.t + Math.min(0.006, n.d / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now + n.t, Math.random() * 0.5);
    src.stop(now + n.t + n.d + 0.03);
  }
}

/** A bell-like note: the tone, a softer octave over it that fades first. */
const bell = (f: number, t: number, d: number, g = 0.2): Note[] => [
  { f, t, d, type: 'triangle', g }, { f: f * 2, t, d: d * 0.6, g: g * 0.35 }, { f: f * 3, t, d: d * 0.25, g: g * 0.12 },
];
const thump = (t: number, g = 0.3): Note => ({ f: 150, to: 60, t, d: 0.12, g });
/** C major pentatonic, two octaves: every answer that comes in sounds a step higher. */
const STEPS = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];

export const sfx = {
  tap: () => { play([{ f: 520, to: 340, t: 0, d: 0.045, type: 'triangle', g: 0.1 }]); hiss([{ f: 2600, t: 0, d: 0.018, g: 0.06 }]); },
  tick: () => play([{ f: 880, t: 0, d: 0.06, type: 'square', g: 0.05 }]),
  count: () => play(bell(523, 0, 0.2, 0.24)),
  go: () => play([...bell(587, 0, 0.14, 0.18), ...bell(880, 0.09, 0.4, 0.26)]),
  correct: () => play([...bell(880, 0, 0.14), ...bell(1319, 0.08, 0.34)]),
  pass: () => { play([{ f: 300, t: 0, d: 0.2, type: 'triangle', g: 0.16, to: 170 }]); hiss([{ f: 1400, to: 500, t: 0, d: 0.16, g: 0.12 }]); },
  /** One more answer or vote is in: the nth. */
  arrive: (n: number) => play([{ f: STEPS[Math.min(Math.max(n, 1), STEPS.length) - 1], t: 0, d: 0.13, type: 'triangle', g: 0.17 }, { f: 260, to: 520, t: 0, d: 0.05, g: 0.14 }]),
  reveal: () => {
    hiss([{ f: 500, to: 4200, t: 0, d: 0.24, g: 0.12, q: 0.7 }]);
    play([thump(0.22), ...bell(523, 0.22, 0.5, 0.14), ...bell(659, 0.24, 0.5, 0.12), ...bell(784, 0.26, 0.55, 0.14)]);
  },
  win: () => {
    play([
      ...[523, 659, 784].flatMap((f, i) => bell(f, i * 0.1, 0.22, 0.16)), thump(0.34),
      ...[523, 659, 784, 1047].flatMap((f) => bell(f, 0.34, 0.95, 0.1)),
      ...[1568, 2093, 1760, 2637].map((f, i) => ({ f, t: 0.5 + i * 0.09, d: 0.25, g: 0.05 })),
    ]);
    hiss([{ f: 6000, to: 9000, t: 0.34, d: 0.6, g: 0.07, type: 'highpass' }]);
  },
  buzzer: () => play([{ f: 196, t: 0, d: 0.7, type: 'square', g: 0.14 }, { f: 185, t: 0, d: 0.7, type: 'sawtooth', g: 0.1 }]),
  warn: () => play([{ f: 1200, t: 0, d: 0.05, type: 'square', g: 0.06 }]),
};
