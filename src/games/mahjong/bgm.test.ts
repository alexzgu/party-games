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
  BGM_TRACKS,
  DEFAULT_BGM,
  createMahjongBgm,
  loadBgmPrefs,
  saveBgmPrefs,
  subscribeBgm,
  type BgmPrefs,
  type BgmTrack,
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

function makeFakeAudioContext(options: { withBuffers?: boolean; withStereoPanner?: boolean } = {}) {
  const withBuffers = options.withBuffers ?? true;
  const withStereoPanner = options.withStereoPanner ?? true;
  const gains: Array<{ gain: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const filters: Array<{ type: string; frequency: ReturnType<typeof makeFakeParam>; Q: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const delays: Array<{ delayTime: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const stereoPanners: Array<{ pan: ReturnType<typeof makeFakeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const oscillators: Array<{
    type: string;
    frequency: ReturnType<typeof makeFakeParam>;
    detune: ReturnType<typeof makeFakeParam>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: ((ev?: Event) => void) | null;
  }> = [];
  const bufferSources: Array<{
    buffer: unknown;
    loop: boolean;
    playbackRate: ReturnType<typeof makeFakeParam>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: ((ev?: Event) => void) | null;
  }> = [];
  const buffers: Array<{ length: number; sampleRate: number; duration: number; getChannelData: ReturnType<typeof vi.fn> }> = [];

  const ctx: Record<string, unknown> = {
    state: 'running',
    sampleRate: 8000, // light sample rate for fast unit tests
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
        onended: null as ((ev?: Event) => void) | null,
      };
      oscillators.push(node);
      return node;
    }),
  };

  if (withStereoPanner) {
    ctx.createStereoPanner = vi.fn(() => {
      const node = {
        pan: makeFakeParam(0),
        connect: vi.fn(() => node),
        disconnect: vi.fn(),
      };
      stereoPanners.push(node);
      return node;
    });
  }

  if (withBuffers) {
    ctx.createBuffer = vi.fn((_channels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      const buf = {
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: vi.fn(() => data),
      };
      buffers.push(buf);
      return buf;
    });
    ctx.createBufferSource = vi.fn(() => {
      const node = {
        buffer: null as unknown,
        loop: false,
        playbackRate: makeFakeParam(1),
        connect: vi.fn(() => node),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as ((ev?: Event) => void) | null,
      };
      bufferSources.push(node);
      return node;
    });
  }

  function advance(ms: number, stepMs = 25): void {
    let remaining = ms;
    while (remaining > 0) {
      const chunk = Math.min(stepMs, remaining);
      (ctx as { currentTime: number }).currentTime += chunk / 1000;
      vi.advanceTimersByTime(chunk);
      remaining -= chunk;
    }
  }

  function findDuckGain() {
    return gains.find((g) => g.connect.mock.calls.some((c) => c[0] === ctx.destination));
  }

  return {
    ctx: ctx as unknown as AudioContext,
    raw: ctx as { state: string; currentTime: number; destination: object; createGain: ReturnType<typeof vi.fn> },
    gains,
    filters,
    delays,
    stereoPanners,
    oscillators,
    bufferSources,
    buffers,
    advance,
    findDuckGain,
  };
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
  it('loads defaults, migrates legacy prefs, clamps values, validates track, and notifies subscribers', () => {
    expect(BGM_TRACKS).toEqual(['kowloon', 'dragon', 'teahouse', 'parlour']);
    expect(DEFAULT_BGM).toEqual({
      enabled: false,
      volume: 0.35,
      track: 'kowloon',
      chatter: false,
      chatterVolume: 0.35,
    });
    expect(loadBgmPrefs()).toEqual(DEFAULT_BGM);

    // Legacy { enabled, volume } cleanly migrates to new defaults
    store.set('hr:mahjong:bgm', JSON.stringify({ enabled: true, volume: 0.5 }));
    expect(loadBgmPrefs()).toEqual({
      enabled: true,
      volume: 0.5,
      track: 'kowloon',
      chatter: false,
      chatterVolume: 0.35,
    });

    const seen: BgmPrefs[] = [];
    const unsub = subscribeBgm((p) => seen.push(p));

    const saved = saveBgmPrefs({ enabled: true, volume: 0.65, track: 'dragon', chatter: true, chatterVolume: 0.72 });
    expect(saved).toEqual({ enabled: true, volume: 0.65, track: 'dragon', chatter: true, chatterVolume: 0.72 });
    expect(loadBgmPrefs()).toEqual(saved);
    expect(JSON.parse(store.get('hr:mahjong:bgm')!)).toEqual(saved);
    expect(seen).toEqual([saved]);

    expect(saveBgmPrefs({ volume: 2.5 }).volume).toBe(1);
    expect(saveBgmPrefs({ volume: -0.4 }).volume).toBe(0);
    expect(saveBgmPrefs({ chatterVolume: 1.9 }).chatterVolume).toBe(1);
    expect(saveBgmPrefs({ chatterVolume: -0.1 }).chatterVolume).toBe(0);

    // Invalid fields fall back safely
    store.set(
      'hr:mahjong:bgm',
      JSON.stringify({ enabled: 'nope', volume: 'loud', track: 'disco', chatter: 123, chatterVolume: null }),
    );
    expect(loadBgmPrefs()).toEqual(DEFAULT_BGM);

    unsub();
    saveBgmPrefs({ enabled: false });
    expect(seen).toHaveLength(5);
  });
});

describe('mahjong bgm safety & 4-track scheduler', () => {
  it('never throws when AudioContext is unavailable or lacks createBuffer', () => {
    mockAudio.ctx = null;
    const bgm = createMahjongBgm();
    bgm.setEnabled(true);

    expect(() => bgm.sync(true)).not.toThrow();
    expect(() => bgm.sync(true, true)).not.toThrow();
    expect(() => bgm.setTrack('parlour')).not.toThrow();
    expect(() => bgm.setChatter(true)).not.toThrow();
    expect(() => bgm.setChatterVolume(0.5)).not.toThrow();
    expect(() => bgm.duck(200)).not.toThrow();
    expect(() => bgm.duckTile(200)).not.toThrow();
    expect(() => bgm.unduck()).not.toThrow();
    expect(() => bgm.stop()).not.toThrow();

    // Minimal mock without createBuffer / createBufferSource / createStereoPanner
    const minimal = makeFakeAudioContext({ withBuffers: false, withStereoPanner: false });
    mockAudio.ctx = minimal.ctx;
    for (const track of BGM_TRACKS) {
      bgm.setTrack(track);
      expect(() => bgm.sync(true, false)).not.toThrow();
      expect(() => minimal.advance(300)).not.toThrow();
    }
    expect(minimal.stereoPanners).toHaveLength(0);
    expect(minimal.oscillators.filter((o) => o.type === 'sawtooth').length).toBeGreaterThan(0);
    expect(() => bgm.stop()).not.toThrow();
  });

  it('starts, schedules events, and stops cleanly for all 4 tracks with zero leaked timers/sources', () => {
    const cases: Array<{ track: BgmTrack; advanceMs: number }> = [
      { track: 'kowloon', advanceMs: 8500 }, // spans full 4-bar cycle incl. glissando sweep at step 60
      { track: 'dragon', advanceMs: 5000 },  // spans phrase downbeats, tanggu, muyu, gong, pipa & dizi
      { track: 'teahouse', advanceMs: 2500 },
      { track: 'parlour', advanceMs: 30000 }, // spans multi-speaker phrases, tile slaps, wash cascades & teacup clinks
    ];

    for (const { track, advanceMs } of cases) {
      const fake = makeFakeAudioContext();
      mockAudio.ctx = fake.ctx;

      const bgm = createMahjongBgm();
      saveBgmPrefs({ enabled: true, volume: 0.4, track, chatter: false });
      bgm.sync(true, false);

      expect(fake.filters.length).toBeGreaterThanOrEqual(2);
      expect(fake.delays.length).toBeGreaterThanOrEqual(1);

      fake.advance(advanceMs);

      if (track === 'parlour') {
        // ZERO continuous looping noise sources
        expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);

        // 7 virtual speakers routed via StereoPannerNode
        expect(fake.stereoPanners).toHaveLength(7);
        for (const p of fake.stereoPanners) {
          expect(p.pan.value).toBeGreaterThanOrEqual(-0.75);
          expect(p.pan.value).toBeLessThanOrEqual(0.75);
        }

        // Warm hall voice muffler (1550-1850 Hz) + short slap delays (26 ms & 44 ms at 0.18 mix)
        const voiceMuffler = fake.filters.find((f) => f.type === 'lowpass' && f.frequency.value >= 1550 && f.frequency.value <= 1850);
        expect(voiceMuffler).toBeDefined();
        expect(fake.delays.some((d) => Math.abs(d.delayTime.value - 0.026) < 0.001)).toBe(true);
        expect(fake.delays.some((d) => Math.abs(d.delayTime.value - 0.044) < 0.001)).toBe(true);
        expect(fake.gains.some((g) => Math.abs(g.gain.value - 0.18) < 0.001)).toBe(true);

        // Discrete sawtooth glottal oscillators spanning male (105-150 Hz) and female (195-265 Hz) ranges
        const sawOscs = fake.oscillators.filter((o) => o.type === 'sawtooth');
        expect(sawOscs.length).toBeGreaterThan(20);
        const startFreqs = sawOscs.map((o) => o.frequency.calls.find((c) => c.method === 'set')?.value ?? 0);
        expect(startFreqs.some((f) => f >= 105 && f <= 150)).toBe(true);
        expect(startFreqs.some((f) => f >= 195 && f <= 265)).toBe(true);

        // Parallel bandpass formant filters (Q in 5.5..8.5)
        const formantFilters = fake.filters.filter(
          (f) => f.type === 'bandpass' && f.Q.value >= 5.5 && f.Q.value <= 8.5,
        );
        expect(formantFilters.length).toBeGreaterThanOrEqual(sawOscs.length * 2);

        // Distant tile slaps (~2.4 kHz Q=7.5 & ~4.6 kHz Q=8.0 + wood thump), wash cascades & teacup clinks (~3.8 & ~6.0 kHz)
        expect(fake.bufferSources.length).toBeGreaterThan(20);
        expect(fake.filters.some((f) => f.type === 'bandpass' && f.Q.value === 7.5)).toBe(true);
        expect(fake.filters.some((f) => f.type === 'bandpass' && f.Q.value === 8.0)).toBe(true);
        const sineStartFreqs = fake.oscillators
          .filter((o) => o.type === 'sine')
          .map((o) => o.frequency.calls.find((c) => c.method === 'set')?.value ?? 0);
        expect(sineStartFreqs.some((f) => f >= 740 && f <= 820)).toBe(true);
        expect(sineStartFreqs.some((f) => f >= 3700 && f <= 3900)).toBe(true);
        expect(sineStartFreqs.some((f) => f >= 5900 && f <= 6100)).toBe(true);

        bgm.stop();
        for (const p of fake.stereoPanners) {
          expect(p.disconnect).toHaveBeenCalledTimes(1);
        }
        expect(voiceMuffler!.disconnect).toHaveBeenCalledTimes(1);
      } else {
        expect(fake.oscillators.length).toBeGreaterThan(0);
        if (track === 'kowloon') {
          // Verify tension opens bright filter (3200 -> 5400 Hz)
          expect(fake.filters[0].frequency.value).toBe(3200);
          bgm.sync(true, true);
          expect(fake.filters[0].frequency.calls.at(-1)?.value).toBe(5400);
        } else if (track === 'dragon') {
          expect(fake.filters[0].frequency.value).toBe(2800);
          bgm.sync(true, true);
          expect(fake.filters[0].frequency.calls.at(-1)?.value).toBe(4800);
        }
        bgm.stop();
      }

      const oscBefore = fake.oscillators.length;
      const srcBefore = fake.bufferSources.length;
      fake.advance(5000);
      expect(fake.oscillators).toHaveLength(oscBefore);
      expect(fake.bufferSources).toHaveLength(srcBefore);
    }
  });

  it('teahouse strictly uses sine/triangle oscillators and ramps filter 1150 -> 2200 Hz', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'teahouse', chatter: false });
    bgm.sync(true, false);

    fake.advance(2000);

    // Master filter + damping filter + delay echo created
    expect(fake.filters.length).toBeGreaterThanOrEqual(2);
    expect(fake.delays).toHaveLength(1);
    expect(fake.oscillators.length).toBeGreaterThan(0);
    // No noise buffer sources on pure teahouse
    expect(fake.bufferSources).toHaveLength(0);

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

    const oscCountBeforeStop = fake.oscillators.length;
    bgm.stop();
    expect(masterFilter.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.delays[0].disconnect).toHaveBeenCalledTimes(1);
    fake.advance(5000);
    expect(fake.oscillators).toHaveLength(oscCountBeforeStop);
  });

  it('supports live track switching without dropping playback', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'kowloon', chatter: false });
    bgm.sync(true, false);
    expect(fake.filters[0].frequency.value).toBe(3200);
    const firstDelay = fake.delays[0];

    fake.advance(200);
    const oscAfterKowloon = fake.oscillators.length;

    // Switch live to teahouse -> old graph torn down, new graph starts immediately
    bgm.setTrack('teahouse');
    expect(firstDelay.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.delays.length).toBeGreaterThanOrEqual(2);
    // New masterFilter for teahouse is 1150 Hz
    const teahouseMasterFilter = fake.filters.find((f) => f.frequency.value === 1150);
    expect(teahouseMasterFilter).toBeDefined();

    fake.advance(300);
    expect(fake.oscillators.length).toBeGreaterThan(oscAfterKowloon);

    // Switch live to parlour -> starts 7-speaker vocal-formant engine (no looping noise)
    bgm.setTrack('parlour');
    expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);
    expect(fake.stereoPanners).toHaveLength(7);

    fake.advance(250);
    expect(fake.oscillators.filter((o) => o.type === 'sawtooth').length).toBeGreaterThan(0);

    bgm.stop();
    for (const p of fake.stereoPanners) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('runs chatter overlay concurrently with music, ramps chatterGain live, and disconnects nodes cleanly on toggle off', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.5, track: 'kowloon', chatter: false, chatterVolume: 0.4 });
    bgm.sync(true, false);

    // No chatter panners or looping sources initially
    expect(fake.stereoPanners).toHaveLength(0);
    expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);

    // In buildGraph order: musicBus(0), feedback(1), wet(2), musicGain(3), chatterBus(4), chatterGain(5), duckGain(6)
    const musicDelay = fake.delays[0];
    const chatterGain = fake.gains[5];
    const duckGain = fake.findDuckGain()!;
    expect(chatterGain.connect).toHaveBeenCalledWith(duckGain);
    expect(chatterGain.gain.value).toBe(0);

    // Toggle chatter ON live without restarting music graph
    bgm.setChatter(true);
    expect(musicDelay.disconnect).not.toHaveBeenCalled();
    expect(fake.stereoPanners).toHaveLength(7);
    expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);
    const panners = [...fake.stereoPanners];
    expect(chatterGain.gain.calls.at(-1)?.method).toBe('linear');
    expect(chatterGain.gain.calls.at(-1)?.value).toBeCloseTo(0.4 * 0.65, 3);

    // Adjust chatter volume live
    bgm.setChatterVolume(0.6);
    expect(musicDelay.disconnect).not.toHaveBeenCalled();
    expect(chatterGain.gain.calls.at(-1)?.value).toBeCloseTo(0.6 * 0.65, 3);

    fake.advance(400);
    expect(fake.oscillators.filter((o) => o.type === 'sawtooth').length).toBeGreaterThan(0);

    // Toggle chatter OFF live -> fades out over 0.15s, keeps nodes alive until timer finishes
    const timeBeforeOff = fake.raw.currentTime;
    bgm.setChatter(false);
    expect(musicDelay.disconnect).not.toHaveBeenCalled();
    const offRamp = chatterGain.gain.calls.at(-1);
    expect(offRamp?.method).toBe('linear');
    expect(offRamp?.value).toBe(0);
    expect(offRamp?.time).toBeCloseTo(timeBeforeOff + 0.15, 3);
    for (const p of panners) {
      expect(p.disconnect).not.toHaveBeenCalled();
    }

    // Unrelated sync during fade-out does not abruptly cut off the scheduled stop
    bgm.sync(true, true);
    for (const p of panners) {
      expect(p.disconnect).not.toHaveBeenCalled();
    }

    // After 200ms (past the 180ms cleanup timer), all 7 speaker panners disconnect cleanly
    fake.advance(200);
    expect(musicDelay.disconnect).not.toHaveBeenCalled();
    for (const p of panners) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }

    bgm.stop();
    expect(musicDelay.disconnect).toHaveBeenCalledTimes(1);
  });

  it('cancels pending chatter stop timer when toggled back on within 100ms', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.5, track: 'kowloon', chatter: true, chatterVolume: 0.4 });
    bgm.sync(true, false);

    const chatterGain = fake.gains[5];
    expect(fake.stereoPanners).toHaveLength(7);
    const panners = [...fake.stereoPanners];

    // Toggle OFF then quickly back ON before the 180ms fade-out timer expires
    bgm.setChatter(false);
    fake.advance(100);
    for (const p of panners) {
      expect(p.disconnect).not.toHaveBeenCalled();
    }

    bgm.setChatter(true);
    expect(chatterGain.gain.calls.at(-1)?.value).toBeCloseTo(0.4 * 0.65, 3);

    // Even after 300ms more, original speaker panners keep running with no duplicates created
    fake.advance(300);
    expect(fake.stereoPanners).toHaveLength(7);
    expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);
    for (const p of panners) {
      expect(p.disconnect).not.toHaveBeenCalled();
    }

    bgm.stop();
    for (const p of panners) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('snaps stale chatter speaker & SFX timestamps forward after a clock jump instead of bursting past events', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'parlour', chatter: false });
    bgm.sync(true, false);

    fake.advance(200);
    expect(fake.stereoPanners).toHaveLength(7);

    const bufferSourcesBefore = fake.bufferSources.length;
    const oscillatorsBefore = fake.oscillators.length;

    // Simulate a +60s clock jump / background tab throttle followed by a single scheduler tick
    fake.raw.currentTime += 60;
    const jumpedNow = fake.raw.currentTime;
    vi.advanceTimersByTime(25);

    // Zero burst of speech syllables, tile slaps, shuffle cascades, or teacup clinks on the recovery tick
    expect(fake.bufferSources).toHaveLength(bufferSourcesBefore);
    expect(fake.oscillators).toHaveLength(oscillatorsBefore);

    // After advancing 2s, speech resumes cleanly with all new events scheduled at >= jumpedNow
    fake.advance(2000);
    const newOscs = fake.oscillators.slice(oscillatorsBefore);
    expect(newOscs.length).toBeGreaterThan(0);
    for (const osc of newOscs) {
      const startTime = osc.start.mock.calls[0]?.[0] as number;
      expect(startTime).toBeGreaterThanOrEqual(jumpedNow);
    }

    bgm.stop();
  });

  it('supports voice duck(1000) and gentle tile duckTile(800) with distinct attack/release envelopes', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'teahouse', chatter: false });
    bgm.sync(true, false);

    const duckGain = fake.findDuckGain()!;
    expect(duckGain.connect).toHaveBeenCalledWith(fake.raw.destination);

    // Voice duck: 0.2 over 0.08s attack, 0.55s release
    bgm.duck(1000);
    const voiceDuckRamp = duckGain.gain.calls.at(-1);
    expect(voiceDuckRamp?.method).toBe('linear');
    expect(voiceDuckRamp?.value).toBe(0.2);
    expect(voiceDuckRamp?.time).toBeCloseTo(10.08, 3);

    // duckTile while voice-ducked must NOT raise volume up to 0.45
    bgm.duckTile(500);
    expect(duckGain.gain.calls.at(-1)?.value).toBe(0.2);

    // Auto-unduck fires after 1000ms back to 1.0 over 0.55s
    vi.advanceTimersByTime(1000);
    const voiceUnduckRamp = duckGain.gain.calls.at(-1);
    expect(voiceUnduckRamp?.method).toBe('linear');
    expect(voiceUnduckRamp?.value).toBe(1.0);
    expect(voiceUnduckRamp?.time).toBeCloseTo(10.55, 3);

    // Manual unduck cancels timer and restores 1.0
    bgm.duck(5000);
    bgm.unduck();
    expect(duckGain.gain.value).toBe(1.0);

    // Tile duck: 0.45 over 0.05s attack, 0.28s release
    bgm.duckTile(800);
    const tileDuckRamp = duckGain.gain.calls.at(-1);
    expect(tileDuckRamp?.method).toBe('linear');
    expect(tileDuckRamp?.value).toBe(0.45);
    expect(tileDuckRamp?.time).toBeCloseTo(10.05, 3);

    vi.advanceTimersByTime(800);
    const tileUnduckRamp = duckGain.gain.calls.at(-1);
    expect(tileUnduckRamp?.method).toBe('linear');
    expect(tileUnduckRamp?.value).toBe(1.0);
    expect(tileUnduckRamp?.time).toBeCloseTo(10.28, 3);

    bgm.stop();
  });
});

describe('mahjong bgm lifecycle invariants', () => {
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
    const duckGain = fake.findDuckGain()!;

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

  it('guards setTrack() with settings.sound and document.hidden', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    let hidden = false;
    vi.stubGlobal('document', {
      get hidden() {
        return hidden;
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'kowloon', chatter: false });
    bgm.sync(true, false);
    expect(fake.delays).toHaveLength(1);
    const firstDelay = fake.delays[0];

    // Muted: setTrack persists track, pauses active graph, and creates no new graph
    settings.sound = false;
    expect(bgm.setTrack('dragon').track).toBe('dragon');
    expect(loadBgmPrefs().track).toBe('dragon');
    expect(firstDelay.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.delays).toHaveLength(1);

    // Calling setTrack again while muted still does not start audio
    expect(bgm.setTrack('teahouse').track).toBe('teahouse');
    expect(loadBgmPrefs().track).toBe('teahouse');
    expect(fake.delays).toHaveLength(1);

    // Restore sound and start again, then hide page
    settings.sound = true;
    bgm.sync(true, false);
    expect(fake.delays).toHaveLength(2);
    const secondDelay = fake.delays[1];

    hidden = true;
    expect(bgm.setTrack('dragon').track).toBe('dragon');
    expect(loadBgmPrefs().track).toBe('dragon');
    expect(secondDelay.disconnect).toHaveBeenCalledTimes(1);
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
    fake.raw.state = 'suspended';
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
      fake.raw.state = 'running';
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

describe('mahjong bgm live preview mode', () => {
  it('unlocks audio and starts playback even when inactive and disabled, reflecting isPreviewing()', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = null;
    mockAudio.unlockAudio.mockImplementationOnce(() => {
      mockAudio.ctx = fake.ctx;
    });

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: false, volume: 0.4, track: 'kowloon', chatter: false });
    expect(bgm.isPreviewing()).toBe(false);

    bgm.setPreview(true);
    expect(bgm.isPreviewing()).toBe(true);
    expect(mockAudio.unlockAudio).toHaveBeenCalledTimes(1);
    expect(fake.delays).toHaveLength(1);

    fake.advance(400);
    expect(fake.oscillators.length).toBeGreaterThan(0);

    // Toggling enabled=false during preview must NOT stop preview playback
    bgm.setEnabled(false);
    expect(bgm.isPreviewing()).toBe(true);
    expect(fake.delays[0].disconnect).not.toHaveBeenCalled();

    // Turning preview off while inactive stops playback cleanly
    bgm.setPreview(false);
    expect(bgm.isPreviewing()).toBe(false);
    expect(fake.delays[0].disconnect).toHaveBeenCalledTimes(1);

    const oscBefore = fake.oscillators.length;
    fake.advance(1000);
    expect(fake.oscillators).toHaveLength(oscBefore);
  });

  it('supports live track switching, chatter toggling, and volume ramps during preview', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: false, volume: 0.35, track: 'kowloon', chatter: false, chatterVolume: 0.3 });

    bgm.setPreview(true);
    expect(bgm.isPreviewing()).toBe(true);
    const firstDelay = fake.delays[0];
    const musicGain = fake.gains[3];
    const chatterGain = fake.gains[5];

    // Volume ramp applies live immediately
    bgm.setVolume(0.7);
    expect(musicGain.gain.calls.at(-1)?.method).toBe('linear');
    expect(musicGain.gain.calls.at(-1)?.value).toBe(0.7);

    // Chatter ON/OFF & chatter volume work live during preview
    bgm.setChatter(true);
    expect(fake.stereoPanners).toHaveLength(7);
    expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);
    const previewPanners = [...fake.stereoPanners];
    expect(chatterGain.gain.calls.at(-1)?.value).toBeCloseTo(0.3 * 0.65, 3);

    bgm.setChatterVolume(0.8);
    expect(chatterGain.gain.calls.at(-1)?.value).toBeCloseTo(0.8 * 0.65, 3);

    bgm.setChatter(false);
    fake.advance(200);
    for (const p of previewPanners) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }

    // Track switch during preview tears down old graph and switches live
    bgm.setTrack('teahouse');
    expect(firstDelay.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.filters.find((f) => f.frequency.value === 1150)).toBeDefined();

    fake.advance(300);
    const oscBeforeParlour = fake.oscillators.length;

    // Switch to pure parlour track during preview
    bgm.setTrack('parlour');
    expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);
    expect(fake.stereoPanners).toHaveLength(14); // 7 previous + 7 new
    expect(oscBeforeParlour).toBeGreaterThan(0);

    bgm.setPreview(false);
    expect(bgm.isPreviewing()).toBe(false);
  });

  it('ducks and unducks the live preview graph with duck(), duckTile(), and unduck()', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: false, volume: 0.5, track: 'teahouse', chatter: false });

    bgm.setPreview(true);
    const duckGain = fake.findDuckGain()!;

    bgm.duck(800);
    expect(duckGain.gain.calls.at(-1)?.value).toBe(0.2);

    bgm.unduck();
    expect(duckGain.gain.calls.at(-1)?.value).toBe(1.0);

    bgm.duckTile(500);
    expect(duckGain.gain.calls.at(-1)?.value).toBe(0.45);

    vi.advanceTimersByTime(500);
    expect(duckGain.gain.calls.at(-1)?.value).toBe(1.0);

    bgm.setPreview(false);
    expect(duckGain.disconnect).toHaveBeenCalledTimes(1);
  });

  it('stops on setPreview(false) when disabled, but continues seamlessly when active and enabled', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();

    // Case A: active = true, enabled = false -> preview stops on exit
    saveBgmPrefs({ enabled: false, volume: 0.4, track: 'dragon', chatter: false });
    bgm.sync(true, false);
    expect(fake.delays).toHaveLength(0);

    bgm.setPreview(true);
    expect(fake.delays).toHaveLength(1);
    const delayA = fake.delays[0];

    bgm.setPreview(false);
    expect(bgm.isPreviewing()).toBe(false);
    expect(delayA.disconnect).toHaveBeenCalledTimes(1);

    // Case B: active = true, enabled = true -> preview exits seamlessly without teardown
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'kowloon', chatter: false });
    bgm.sync(true, false);
    expect(fake.delays).toHaveLength(2);
    const delayB = fake.delays[1];

    bgm.setPreview(true);
    expect(bgm.isPreviewing()).toBe(true);
    expect(delayB.disconnect).not.toHaveBeenCalled();

    bgm.setPreview(false);
    expect(bgm.isPreviewing()).toBe(false);
    expect(delayB.disconnect).not.toHaveBeenCalled();

    fake.advance(300);
    expect(fake.oscillators.length).toBeGreaterThan(0);

    bgm.stop();
    expect(delayB.disconnect).toHaveBeenCalledTimes(1);
  });

  it('resets isPreviewing() on stop() and respects settings.sound = false', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: false, volume: 0.4, track: 'kowloon', chatter: false });

    // Muted: does not start preview or unlock audio
    settings.sound = false;
    bgm.setPreview(true);
    expect(bgm.isPreviewing()).toBe(false);
    expect(mockAudio.unlockAudio).not.toHaveBeenCalled();
    expect(fake.raw.createGain).not.toHaveBeenCalled();

    // Unmute: preview starts, then stop() tears down and resets preview flag
    settings.sound = true;
    bgm.setPreview(true);
    expect(bgm.isPreviewing()).toBe(true);
    const delay = fake.delays[0];

    bgm.stop();
    expect(bgm.isPreviewing()).toBe(false);
    expect(delay.disconnect).toHaveBeenCalledTimes(1);
  });
});

describe('mahjong bgm chatter cleanup & vocal-formant naturalness', () => {
  it('attenuates F2 (0.42x), adds 5.2 Hz vibrato LFO, and layers ~9% breathy aspiration', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'parlour', chatter: false });
    bgm.sync(true, false);

    fake.advance(400);

    const sawOscs = fake.oscillators.filter((o) => o.type === 'sawtooth');
    expect(sawOscs.length).toBeGreaterThan(0);

    // Dedicated F2 attenuation gain (0.42x) per syllable
    const f2Gains = fake.gains.filter((g) => Math.abs(g.gain.value - 0.42) < 0.001);
    expect(f2Gains.length).toBe(sawOscs.length);

    // Subtle 5.2 Hz vocal micro-vibrato sine LFO per syllable
    const lfos = fake.oscillators.filter(
      (o) => o.type === 'sine' && Math.abs((o.frequency.calls.find((c) => c.method === 'set')?.value ?? 0) - 5.2) < 0.001,
    );
    expect(lfos.length).toBe(sawOscs.length);

    // Gentle ~9% breathy aspiration noise gain per syllable (non-looping)
    const aspGains = fake.gains.filter((g) => Math.abs(g.gain.value - 0.09) < 0.001);
    expect(aspGains.length).toBe(sawOscs.length);
    expect(fake.bufferSources.filter((s) => s.loop)).toHaveLength(0);

    bgm.stop();
  });

  it('disconnects per-event nodes and untracks sources on onended without double-stopping on stopChatter', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'parlour', chatter: false });
    bgm.sync(true, false);

    fake.advance(400);

    const allOscs = [...fake.oscillators];
    const allBufs = [...fake.bufferSources];
    expect(allOscs.length).toBeGreaterThan(0);
    expect(allBufs.length).toBeGreaterThan(0);

    const f2Gains = fake.gains.filter((g) => Math.abs(g.gain.value - 0.42) < 0.001);
    const aspGains = fake.gains.filter((g) => Math.abs(g.gain.value - 0.09) < 0.001);
    const formantFilters = fake.filters.filter(
      (f) => f.type === 'bandpass' && f.Q.value >= 5.5 && f.Q.value <= 8.5,
    );

    // Record scheduled stop() counts (every source receives exactly 1 scheduled stop(endTime))
    const oscStopsBeforeEnded = allOscs.map((o) => o.stop.mock.calls.length);
    const bufStopsBeforeEnded = allBufs.map((s) => s.stop.mock.calls.length);

    // Every scheduled chatter source must attach an onended handler
    for (const o of allOscs) {
      expect(typeof o.onended).toBe('function');
      o.onended!();
    }
    for (const s of allBufs) {
      expect(typeof s.onended).toBe('function');
      s.onended!();
    }

    // Firing onended disconnects every source and its associated per-event nodes exactly once
    for (const o of allOscs) {
      expect(o.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const s of allBufs) {
      expect(s.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of f2Gains) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of aspGains) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of formantFilters) {
      expect(f.disconnect).toHaveBeenCalledTimes(1);
    }

    // Double-firing onended is safely idempotent
    for (const o of allOscs) {
      o.onended!();
    }
    for (const o of allOscs) {
      expect(o.disconnect).toHaveBeenCalledTimes(1);
    }

    // Calling stop() after onended does NOT re-stop or double-disconnect already-ended sources
    bgm.stop();
    allOscs.forEach((o, i) => {
      expect(o.stop).toHaveBeenCalledTimes(oscStopsBeforeEnded[i]);
      expect(o.disconnect).toHaveBeenCalledTimes(1);
    });
    allBufs.forEach((s, i) => {
      expect(s.stop).toHaveBeenCalledTimes(bufStopsBeforeEnded[i]);
      expect(s.disconnect).toHaveBeenCalledTimes(1);
    });
  });

  it('immediately stops and disconnects active scheduled chatter sources in stopChatter()', () => {
    const fake = makeFakeAudioContext();
    mockAudio.ctx = fake.ctx;

    const bgm = createMahjongBgm();
    saveBgmPrefs({ enabled: true, volume: 0.4, track: 'kowloon', chatter: true, chatterVolume: 0.4 });
    bgm.sync(true, false);

    fake.advance(400);

    // Filter to chatter-only sources (those with onended attached)
    const chatterOscs = fake.oscillators.filter((o) => typeof o.onended === 'function');
    const chatterBufs = fake.bufferSources.filter((s) => typeof s.onended === 'function');
    expect(chatterOscs.length).toBeGreaterThan(0);
    expect(chatterBufs.length).toBeGreaterThan(0);

    const oscStopsBefore = chatterOscs.map((o) => o.stop.mock.calls.length);
    const bufStopsBefore = chatterBufs.map((s) => s.stop.mock.calls.length);

    const f2Gains = fake.gains.filter((g) => Math.abs(g.gain.value - 0.42) < 0.001);
    const aspGains = fake.gains.filter((g) => Math.abs(g.gain.value - 0.09) < 0.001);
    const formantFilters = fake.filters.filter(
      (f) => f.type === 'bandpass' && f.Q.value >= 5.5 && f.Q.value <= 8.5,
    );

    // Toggle chatter OFF and let the 180ms fade-out complete -> triggers stopChatter()
    bgm.setChatter(false);
    fake.advance(200);

    // All active chatter sources had immediate stop() called and were disconnected
    chatterOscs.forEach((o, i) => {
      expect(o.stop.mock.calls.length).toBeGreaterThan(oscStopsBefore[i]);
      expect(o.disconnect).toHaveBeenCalledTimes(1);
    });
    chatterBufs.forEach((s, i) => {
      expect(s.stop.mock.calls.length).toBeGreaterThan(bufStopsBefore[i]);
      expect(s.disconnect).toHaveBeenCalledTimes(1);
    });
    for (const g of f2Gains) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of aspGains) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of formantFilters) {
      expect(f.disconnect).toHaveBeenCalledTimes(1);
    }

    bgm.stop();
  });
});
