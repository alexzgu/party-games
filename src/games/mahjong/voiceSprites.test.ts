import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from '../../lib/settings.svelte';

const mocks = vi.hoisted(() => ({
  existingCtx: null as AudioContext | null,
  ctx: null as AudioContext | null,
  existingAudioContextSpy: vi.fn(),
  audioContextSpy: vi.fn(),
}));

vi.mock('../../lib/sound', () => ({
  existingAudioContext: () => {
    mocks.existingAudioContextSpy();
    return mocks.existingCtx;
  },
  audioContext: () => {
    mocks.audioContextSpy();
    return mocks.ctx;
  },
}));

vi.mock('./audio/vocaloid-en.mp3?url', () => ({
  default: '/mock/vocaloid-en.mp3',
}));

vi.mock('./audio/parlour-en.mp3?url', () => ({
  default: '/mock/parlour-en.mp3',
}));

function makeFakeNode(name: string, createdNodes: Array<{ name: string; disconnect: ReturnType<typeof vi.fn> }>) {
  const disconnect = vi.fn();
  const node = {
    name,
    connect: vi.fn((dest: unknown) => dest),
    disconnect,
    gain: { value: 1 },
    frequency: { value: 1000 },
    Q: { value: 1 },
    type: 'highshelf',
    curve: null as Float32Array | null,
    oversample: 'none',
    delayTime: { value: 0 },
  };
  createdNodes.push({ name, disconnect });
  return node;
}

function makeFakeAudioContext(opts?: {
  state?: AudioContextState;
  resume?: () => Promise<void>;
  onStart?: () => void;
}) {
  const createdNodes: Array<{ name: string; disconnect: ReturnType<typeof vi.fn> }> = [];
  const startSpy = vi.fn(() => {
    opts?.onStart?.();
  });
  const stopSpy = vi.fn();
  let lastSource: {
    buffer: AudioBuffer | null;
    playbackRate: { value: number };
    onended: (() => void) | null;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  } | null = null;

  const stateHolder = { state: (opts?.state ?? 'running') as AudioContextState };
  const fakeBuffer = { duration: 40 } as unknown as AudioBuffer;
  const decodeAudioData = vi.fn(async () => fakeBuffer);
  const resume = vi.fn(opts?.resume ?? (async () => {}));

  const ctx = {
    get state() {
      return stateHolder.state;
    },
    set state(next: AudioContextState) {
      stateHolder.state = next;
    },
    destination: { kind: 'destination' },
    resume,
    decodeAudioData,
    createBufferSource: vi.fn(() => {
      const disconnect = vi.fn();
      const src = {
        buffer: null as AudioBuffer | null,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        connect: vi.fn((dest: unknown) => dest),
        disconnect,
        start: startSpy,
        stop: stopSpy,
      };
      createdNodes.push({ name: 'source', disconnect });
      lastSource = src;
      return src;
    }),
    createGain: vi.fn(() => makeFakeNode('gain', createdNodes)),
    createBiquadFilter: vi.fn(() => makeFakeNode('biquad', createdNodes)),
    createWaveShaper: vi.fn(() => makeFakeNode('shaper', createdNodes)),
    createDelay: vi.fn(() => makeFakeNode('delay', createdNodes)),
  } as unknown as AudioContext;

  return {
    ctx,
    stateHolder,
    createdNodes,
    startSpy,
    stopSpy,
    decodeAudioData,
    resume,
    getLastSource: () => lastSource,
  };
}

let originalSound: boolean;

beforeEach(() => {
  vi.resetModules();
  originalSound = settings.sound;
  settings.sound = true;
  mocks.existingCtx = null;
  mocks.ctx = null;
  mocks.existingAudioContextSpy.mockClear();
  mocks.audioContextSpy.mockClear();
});

afterEach(() => {
  settings.sound = originalSound;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('voiceSprites raw preload, suspended context handling & sync start cleanup', () => {
  it('preloads raw bytes without touching audioContext() when existingAudioContext() is null, then decodes with zero extra fetches', async () => {
    const rawBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => rawBytes,
    }));
    vi.stubGlobal('fetch', fetchSpy);

    const mod = await import('./voiceSprites');

    // Non-gesture preload: must NOT call audioContext()
    const preloaded = await mod.preloadVoiceSprite('vocaloid', 'en');
    expect(preloaded).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith('/mock/vocaloid-en.mp3');
    expect(mocks.existingAudioContextSpy).toHaveBeenCalledTimes(1);
    expect(mocks.audioContextSpy).not.toHaveBeenCalled();

    // First gesture playback: decodes from rawCache with zero additional fetches
    const fake = makeFakeAudioContext({ state: 'running' });
    mocks.ctx = fake.ctx;

    const playPromise = mod.playSpriteCue('vocaloid', 'en', 'pong');
    await vi.waitFor(() => expect(fake.startSpy).toHaveBeenCalledTimes(1));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fake.decodeAudioData).toHaveBeenCalledTimes(1);
    expect(mocks.audioContextSpy).toHaveBeenCalled();

    fake.getLastSource()?.onended?.();
    expect(await playPromise).toBe(true);
  });

  it('returns false without calling source.start() when AudioContext stays suspended or interrupted', async () => {
    const rawBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => rawBytes,
      })),
    );

    const fake = makeFakeAudioContext({
      state: 'suspended',
      resume: async () => {
        // Simulates iOS refusing to transition out of suspended/interrupted state.
      },
    });
    mocks.ctx = fake.ctx;

    const mod = await import('./voiceSprites');
    const ok = await mod.playSpriteCue('vocaloid', 'en', 'pong');
    expect(ok).toBe(false);
    expect(fake.resume).toHaveBeenCalledTimes(1);
    expect(fake.startSpy).not.toHaveBeenCalled();
  });

  it('resolves false on watchdog timeout if AudioContext becomes suspended mid-playback', async () => {
    const rawBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => rawBytes,
      })),
    );

    const fake = makeFakeAudioContext({ state: 'running' });
    mocks.existingCtx = fake.ctx;
    mocks.ctx = fake.ctx;

    const mod = await import('./voiceSprites');
    expect(await mod.preloadVoiceSprite('vocaloid', 'en')).toBe(true);

    vi.useFakeTimers();
    const playPromise = mod.playSpriteCue('vocaloid', 'en', 'pong');
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.startSpy).toHaveBeenCalledTimes(1);

    // Context becomes suspended mid-playback and onended never fires.
    fake.stateHolder.state = 'suspended';
    await vi.advanceTimersByTimeAsync(2000);

    expect(await playPromise).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    for (const node of fake.createdNodes) {
      expect(node.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('cleans up timer, active state, onended, and all FX nodes if source.start() throws synchronously', async () => {
    vi.useFakeTimers();
    const rawBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => rawBytes,
      })),
    );

    const fake = makeFakeAudioContext({
      state: 'running',
      onStart: () => {
        throw new Error('InvalidStateError');
      },
    });
    mocks.ctx = fake.ctx;

    const mod = await import('./voiceSprites');
    const ok = await mod.playSpriteCue('arcade', 'en', 'pong');

    expect(ok).toBe(false);
    expect(fake.startSpy).toHaveBeenCalledTimes(1);
    expect(fake.getLastSource()?.onended).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.createdNodes.length).toBeGreaterThan(1);
    for (const node of fake.createdNodes) {
      expect(node.disconnect).toHaveBeenCalledTimes(1);
    }

    // Active state must be cleared so stopActiveSprite() does not invoke stop() on the failed source.
    mod.stopActiveSprite();
    expect(fake.stopSpy).not.toHaveBeenCalled();
  });
});
