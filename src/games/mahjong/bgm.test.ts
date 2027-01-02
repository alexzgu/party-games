import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from '../../lib/settings.svelte';

const mockAudio = vi.hoisted(() => ({
  ctx: null as unknown as AudioContext | null,
  unlockAudio: vi.fn(),
}));

vi.mock('../../lib/sound', () => ({
  audioContext: () => mockAudio.ctx,
  existingAudioContext: () => mockAudio.ctx,
  unlockAudio: mockAudio.unlockAudio,
}));

import {
  DEFAULT_BGM,
  createMahjongBgm,
  loadBgmPrefs,
  saveBgmPrefs,
  subscribeBgm,
} from './bgm';

interface RampCall {
  method: string;
  value: number;
  time: number;
}

function makeFakeParam(initial = 0) {
  const calls: RampCall[] = [];
  const param = {
    value: initial,
    calls,
    cancelScheduledValues: vi.fn((time: number) => {
      calls.push({ method: 'cancel', value: param.value, time });
    }),
    setValueAtTime: vi.fn((value: number, time: number) => {
      param.value = value;
      calls.push({ method: 'set', value, time });
    }),
    linearRampToValueAtTime: vi.fn((value: number, time: number) => {
      param.value = value;
      calls.push({ method: 'linear', value, time });
    }),
    exponentialRampToValueAtTime: vi.fn((value: number, time: number) => {
      param.value = value;
      calls.push({ method: 'exp', value, time });
    }),
    setTargetAtTime: vi.fn((value: number, time: number) => {
      param.value = value;
      calls.push({ method: 'target', value, time });
    }),
  };
  return param;
}

function makeFakeAudioContext() {
  const gains: Array<{ gain: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const filters: Array<{ type: string; frequency: ReturnType<typeof makeFakeParam>; Q: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const delays: Array<{ delayTime: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const oscillators: Array<{ type: string; frequency: ReturnType<typeof makeFakeParam>; detune: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = [];

  const ctx = {
    state: 'running',
    currentTime: 10,
    destination: { kind: 'destination' },
    resume: vi.fn(() => Promise.resolve()),
    createGain: vi.fn(() => {
      const node = {
        gain: makeFakeParam(1),
        connect: vi.fn(() => node),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    }),
    createBiquadFilter: vi.fn(() => {
      const node = {
        type: 'lowpass',
        frequency: makeFakeParam(1000),
        Q: makeFakeParam(1),
        connect: vi.fn(() => node),
        disconnect: vi.fn(),
      };
      filters.push(node);
      return node;
    }),
    createDelay: vi.fn(() => {
      const node = {
        delayTime: makeFakeParam(0.32),
        connect: vi.fn(() => node),
        disconnect: vi.fn(),
      };
      delays.push(node);
      return node;
    }),
    createOscillator: vi.fn(() => {
      const node = {
        type: 'sine',
        frequency: makeFakeParam(440),
        detune: makeFakeParam(0),
        connect: vi.fn(() => node),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(node);
      return node;
    }),
  };

  return { ctx: ctx as unknown as AudioContext, gains, filters, delays, oscillators, raw: ctx };
}

let store: Map<string, string>;
let originalSound: boolean;

beforeEach(() => {
  vi.useFakeTimers();
  store = new Map<string, string>();
  originalSound = settings.sound;
  settings.sound = true;
  mockAudio.ctx = null;
  mockAudio.unlockAudio.mockReset();

  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

afterEach(() => {
  settings.sound = originalSound;
  mockAudio.ctx = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('mahjong bgm prefs & persistence', () => {
  it('loads defaults, persists updates under hr:mahjong:bgm, clamps volume, and notifies subscribers', () => {
    expect(loadBgmPrefs()).toEqual(DEFAULT_BGM);

    const seen: Array<{ enabled: boolean; volume: number }> = [];
    const unsub = subscribeBgm((p) => seen.push(p));

    const saved = saveBgmPrefs({ enabled: true, volume: 0.65 });
    expect(saved).toEqual({ enabled: true, volume: 0.65 });
    expect(loadBgmPrefs()).toEqual(saved);
    expect(JSON.parse(store.get('hr:mahjong:bgm')!)).toEqual(saved);
    expect(seen).toEqual([{ enabled: true, volume: 0.65 }]);

    expect(saveBgmPrefs({ volume: 2.5 }).volume).toBe(1);
    expect(saveBgmPrefs({ volume: -0.4 }).volume).toBe(0);

    store.set('hr:mahjong:bgm', JSON.stringify({ enabled: 'nope', volume: 'loud' }));
    expect(loadBgmPrefs()).toEqual(DEFAULT_BGM);

    unsub();
    saveBgmPrefs({ enabled: false });
    expect(seen).toHaveLength(3);
  });
});

describe('mahjong bgm safety & synthesis graph', () => {
  it('never throws when AudioContext is unavailable (SSR / before unlock)', () => {
    mockAudio.ctx = null;
    const bgm = createMahjongBgm();
    bgm.setEnabled(true);

    expect(() => bgm.sync(true)).not.toThrow();
    expect(() => bgm.sync(true, true)).not.toThrow();
    expect(() => bgm.duck(200)).not.toThrow();
    expect(() => bgm.unduck()).not.toThrow();
    expect(() => bgm.stop()).not.toThrow();
  });

  it('builds the warm teahouse graph, uses only sine/triangle voices, and stops cleanly', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    bgm.setEnabled(true);
    bgm.setVolume(0.4);
    bgm.sync(true, false);

    // Master filter + damping filter + delay echo created
    expect(fake.filters.length).toBeGreaterThanOrEqual(2);
    expect(fake.delays).toHaveLength(1);
    expect(fake.oscillators.length).toBeGreaterThan(0);

    // Strictly sine and triangle oscillators (no harsh square/sawtooth)
    for (const osc of fake.oscillators) {
      expect(['sine', 'triangle']).toContain(osc.type);
    }

    // Master lowpass starts calm (~1150 Hz)
    const masterFilter = fake.filters[0];
    expect(masterFilter.type).toBe('lowpass');
    expect(masterFilter.frequency.value).toBe(1150);

    // Tension smoothly brightens cutoff (~2200 Hz)
    bgm.sync(true, true);
    const lastFreqRamp = masterFilter.frequency.calls.at(-1);
    expect(lastFreqRamp?.method).toBe('linear');
    expect(lastFreqRamp?.value).toBe(2200);

    // Ducking ramps duckGain (the 5th created gain node: voiceBus, feedback, wet, master, duck) down to 0.2 over 80ms
    const duckGain = fake.gains[4];
    expect(duckGain.connect).toHaveBeenCalledWith(fake.raw.destination);

    bgm.duck(1000);
    const duckRamp = duckGain.gain.calls.at(-1);
    expect(duckRamp?.method).toBe('linear');
    expect(duckRamp?.value).toBe(0.2);
    expect(duckRamp?.time).toBeCloseTo(10.08, 3);

    // Auto-unduck fires after ms timeout back to 1.0 over 550ms
    vi.advanceTimersByTime(1000);
    const unduckRamp = duckGain.gain.calls.at(-1);
    expect(unduckRamp?.method).toBe('linear');
    expect(unduckRamp?.value).toBe(1.0);
    expect(unduckRamp?.time).toBeCloseTo(10.55, 3);

    // Manual unduck cancels timer and ramps back to 1.0
    bgm.duck(5000);
    bgm.unduck();
    expect(duckGain.gain.value).toBe(1.0);

    // Stop disconnects graph nodes and halts further beats
    const oscCountBeforeStop = fake.oscillators.length;
    bgm.stop();
    expect(masterFilter.disconnect).toHaveBeenCalledTimes(1);
    expect(duckGain.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.delays[0].disconnect).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);
    expect(fake.oscillators).toHaveLength(oscCountBeforeStop);
  });

  it('suppresses playback when global settings.sound is false or BGM is disabled', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    bgm.setEnabled(false);
    bgm.sync(true);
    expect(fake.raw.createGain).not.toHaveBeenCalled();

    settings.sound = false;
    bgm.setEnabled(true);
    bgm.sync(true);
    expect(fake.raw.createGain).not.toHaveBeenCalled();

    settings.sound = true;
    bgm.sync(true);
    expect(fake.raw.createGain).toHaveBeenCalled();
    const duckGain = fake.gains[4];

    settings.sound = false;
    bgm.sync(true);
    expect(duckGain.disconnect).toHaveBeenCalledTimes(1);
  });

  it('pauses on document.hidden and resumes when visible again', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    let hidden = false;
    const handlers: Array<() => void> = [];
    vi.stubGlobal('document', {
      get hidden() {
        return hidden;
      },
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        if (ev === 'visibilitychange') handlers.push(fn);
      }),
      removeEventListener: vi.fn(),
    });

    const bgm = createMahjongBgm();
    bgm.setEnabled(true);
    bgm.sync(true);
    expect(fake.delays).toHaveLength(1);
    expect(handlers).toHaveLength(1);

    hidden = true;
    handlers[0]();
    expect(fake.delays[0].disconnect).toHaveBeenCalledTimes(1);

    hidden = false;
    handlers[0]();
    expect(fake.delays).toHaveLength(2);

    bgm.stop();
  });

  it('never resurrects BGM on visibilitychange after stop()', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    let hidden = false;
    const handlers = new Map<string, Set<() => void>>();
    vi.stubGlobal('document', {
      get hidden() {
        return hidden;
      },
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        if (!handlers.has(ev)) handlers.set(ev, new Set());
        handlers.get(ev)!.add(fn);
      }),
      removeEventListener: vi.fn((ev: string, fn: () => void) => {
        handlers.get(ev)?.delete(fn);
      }),
    });

    const bgm = createMahjongBgm();
    bgm.setEnabled(true);
    bgm.sync(true);
    expect(fake.delays).toHaveLength(1);

    // Leaving Mahjong calls stop() -> clears lastActive and removes visibility listener
    bgm.stop();
    expect(fake.delays[0].disconnect).toHaveBeenCalledTimes(1);
    expect(handlers.get('visibilitychange')?.size ?? 0).toBe(0);

    // Even if a visibilitychange fires later, BGM must stay dead
    hidden = true;
    for (const fn of handlers.get('visibilitychange') ?? []) fn();
    hidden = false;
    for (const fn of handlers.get('visibilitychange') ?? []) fn();
    expect(fake.delays).toHaveLength(1);
  });

  it('does not call unlockAudio from sync() and starts on first pointerdown/keydown gesture', () => {
    const fake = makeFakeAudioContext();
    (fake.raw as { state: string }).state = 'suspended';
    mockAudio.ctx = fake.ctx;

    const winListeners = new Map<string, Set<() => void>>();
    vi.stubGlobal('window', {
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        if (!winListeners.has(ev)) winListeners.set(ev, new Set());
        winListeners.get(ev)!.add(fn);
      }),
      removeEventListener: vi.fn((ev: string, fn: () => void) => {
        winListeners.get(ev)?.delete(fn);
      }),
    });

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true });

    // Non-gesture mount sync with a suspended context must NOT call unlockAudio or build graph
    bgm.sync(true);
    expect(mockAudio.unlockAudio).not.toHaveBeenCalled();
    expect(fake.raw.createGain).not.toHaveBeenCalled();
    expect(winListeners.get('pointerdown')?.size).toBe(1);
    expect(winListeners.get('keydown')?.size).toBe(1);

    // Same when existingAudioContext() returns null
    mockAudio.ctx = null;
    bgm.sync(true);
    expect(mockAudio.unlockAudio).not.toHaveBeenCalled();

    // First user gesture unlocks, removes both listeners, and starts BGM
    mockAudio.unlockAudio.mockImplementationOnce(() => {
      (fake.raw as { state: string }).state = 'running';
      mockAudio.ctx = fake.ctx;
    });
    const [onPointer] = [...(winListeners.get('pointerdown') ?? [])];
    onPointer();
    expect(mockAudio.unlockAudio).toHaveBeenCalledTimes(1);
    expect(winListeners.get('pointerdown')?.size).toBe(0);
    expect(winListeners.get('keydown')?.size).toBe(0);
    expect(fake.delays).toHaveLength(1);

    // stop() also removes pending gesture listeners if unmount happens before any tap
    bgm.stop();
    mockAudio.ctx = null;
    bgm.sync(true);
    expect(winListeners.get('pointerdown')?.size).toBe(1);
    expect(winListeners.get('keydown')?.size).toBe(1);
    bgm.stop();
    expect(winListeners.get('pointerdown')?.size).toBe(0);
    expect(winListeners.get('keydown')?.size).toBe(0);
  });

  it('calls unlockAudio when user toggles setEnabled(true) while active', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = null;
    mockAudio.unlockAudio.mockImplementationOnce(() => {
      mockAudio.ctx = fake.ctx;
    });

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: false });
    bgm.sync(true);
    expect(mockAudio.unlockAudio).not.toHaveBeenCalled();

    bgm.setEnabled(true);
    expect(mockAudio.unlockAudio).toHaveBeenCalledTimes(1);
    expect(fake.delays).toHaveLength(1);

    bgm.stop();
  });
});
