import { settings } from './settings.svelte';

// Synthesised cues: nothing to download, no decode delay, instant on first tap.
let ctx: AudioContext | null = null;

export function isAudioRunning(): boolean {
  return ctx?.state === 'running';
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

export const sfx = {
  tap: () => play([{ f: 660, t: 0, d: 0.05, type: 'triangle', g: 0.08 }]),
  tick: () => play([{ f: 880, t: 0, d: 0.06, type: 'square', g: 0.05 }]),
  count: () => play([{ f: 523, t: 0, d: 0.16, type: 'triangle', g: 0.25 }]),
  go: () => play([{ f: 784, t: 0, d: 0.3, type: 'triangle', g: 0.3 }, { f: 1046, t: 0, d: 0.3, type: 'sine', g: 0.15 }]),
  correct: () => play([{ f: 880, t: 0, d: 0.1, type: 'triangle' }, { f: 1318, t: 0.08, d: 0.22, type: 'triangle' }]),
  pass: () => play([{ f: 300, t: 0, d: 0.22, type: 'sawtooth', g: 0.1, to: 180 }]),
  reveal: () => play([{ f: 392, t: 0, d: 0.12, type: 'triangle' }, { f: 523, t: 0.1, d: 0.12, type: 'triangle' }, { f: 784, t: 0.2, d: 0.3, type: 'triangle' }]),
  win: () => play([523, 659, 784, 1046].map((f, i) => ({ f, t: i * 0.11, d: 0.35, type: 'triangle' as const }))),
  buzzer: () => play([{ f: 196, t: 0, d: 0.7, type: 'square', g: 0.14 }, { f: 185, t: 0, d: 0.7, type: 'sawtooth', g: 0.1 }]),
  warn: () => play([{ f: 1200, t: 0, d: 0.05, type: 'square', g: 0.06 }]),
};
