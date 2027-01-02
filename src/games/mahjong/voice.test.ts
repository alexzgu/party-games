import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from '../../lib/settings.svelte';

const mocks = vi.hoisted(() => ({
  sfxTap: vi.fn(),
  sfxCount: vi.fn(),
  sfxGo: vi.fn(),
  sfxReveal: vi.fn(),
  sfxPass: vi.fn(),
  sfxWin: vi.fn(),
  duck: vi.fn(),
  duckTile: vi.fn(),
  unduck: vi.fn(),
  hasClip: vi.fn(async () => false),
  playClip: vi.fn(async () => false),
  stopActiveClip: vi.fn(),
  audioCtx: null as unknown as AudioContext | null,
}));

vi.mock('../../lib/sound', () => ({
  audioContext: () => mocks.audioCtx,
  unlockAudio: vi.fn(),
  sfx: {
    tap: mocks.sfxTap,
    count: mocks.sfxCount,
    go: mocks.sfxGo,
    reveal: mocks.sfxReveal,
    pass: mocks.sfxPass,
    win: mocks.sfxWin,
  },
}));

vi.mock('./bgm', () => ({
  mahjongBgm: {
    duck: mocks.duck,
    duckTile: mocks.duckTile,
    unduck: mocks.unduck,
  },
}));

vi.mock('./voiceClips', async () => {
  const actual = await vi.importActual<typeof import('./voiceClips')>('./voiceClips');
  return {
    ...actual,
    hasClip: mocks.hasClip,
    playClip: mocks.playClip,
    stopActiveClip: mocks.stopActiveClip,
  };
});

import {
  CALLOUTS,
  DEFAULT_VOICE,
  calloutForAction,
  calloutText,
  cancelActiveSpeech,
  checkStudioPackAvailable,
  isCantoneseVoice,
  isMandarinVoice,
  listVoices,
  loadVoice,
  pickVoice,
  pickYueVoice,
  playCallout,
  playMahjongCue,
  playTileCallout,
  saveVoice,
  speakCallout,
  unlockMahjongSpeech,
  type CalloutKind,
} from './voice';
import { CLIP_SLOTS, recordClip, stopActiveRecording, trimAndNormalizeBuffer } from './voiceClips';
import type { ActionKind } from './logic';

class FakeUtterance {
  text: string;
  lang = '';
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  pitch = 1;
  volume = 1;
  onend: ((ev?: unknown) => void) | null = null;
  onerror: ((ev?: unknown) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function fakeVoice(opts: { name: string; lang: string; uri?: string; local?: boolean; def?: boolean }): SpeechSynthesisVoice {
  return {
    name: opts.name,
    lang: opts.lang,
    voiceURI: opts.uri ?? `${opts.lang}:${opts.name}`,
    localService: opts.local ?? true,
    default: opts.def ?? false,
  };
}

function makeFakeAudioCtx() {
  const started: { src: unknown }[] = [];
  const fakeBuf = {
    numberOfChannels: 1,
    length: 100,
    sampleRate: 1000,
    duration: 0.1,
    getChannelData: () => new Float32Array(100).fill(0.25),
  } as unknown as AudioBuffer;

  const ctx = {
    state: 'running' as AudioContextState,
    destination: {},
    decodeAudioData: vi.fn(async () => fakeBuf),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as AudioBuffer | null,
        onended: null as (() => void) | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        stop: vi.fn(),
        start: vi.fn(() => {
          started.push({ src });
          queueMicrotask(() => src.onended?.());
        }),
      };
      return src;
    }),
  } as unknown as AudioContext;

  return { ctx, started, fakeBuf };
}

let store: Map<string, string>;
let originalSound: boolean;

beforeEach(() => {
  store = new Map<string, string>();
  originalSound = settings.sound;
  settings.sound = true;
  mocks.sfxTap.mockClear();
  mocks.sfxCount.mockClear();
  mocks.sfxGo.mockClear();
  mocks.sfxReveal.mockClear();
  mocks.sfxPass.mockClear();
  mocks.sfxWin.mockClear();
  mocks.duck.mockClear();
  mocks.duckTile.mockClear();
  mocks.unduck.mockClear();
  mocks.hasClip.mockReset().mockResolvedValue(false);
  mocks.playClip.mockReset().mockResolvedValue(false);
  mocks.stopActiveClip.mockReset();
  mocks.audioCtx = null;

  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

afterEach(() => {
  settings.sound = originalSound;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('mahjong voice settings, persistence & legacy migrations', () => {
  it('loads defaults (en + device + hk + announceTiles + useCustomClips:false) and persists sanitized settings', () => {
    expect(DEFAULT_VOICE).toEqual({
      mode: 'en',
      style: 'device',
      announceTiles: true,
      enVoice: '',
      yueAccent: 'hk',
      rate: 1.05,
      pitch: 1.0,
      useCustomClips: false,
    });
    expect(loadVoice()).toEqual(DEFAULT_VOICE);

    const saved = saveVoice({
      mode: 'yue',
      style: 'studio',
      announceTiles: false,
      enVoice: 'en-US:Samantha',
      yueAccent: 'zh',
      rate: 1.25,
      pitch: 0.9,
    });
    expect(saved).toEqual({
      mode: 'yue',
      style: 'studio',
      announceTiles: false,
      enVoice: 'en-US:Samantha',
      yueAccent: 'zh',
      rate: 1.25,
      pitch: 0.9,
      useCustomClips: false,
    });
    expect(loadVoice()).toEqual(saved);

    // Invalid mode/style/accent + rate/pitch clamping
    store.set(
      'hr:mahjong:voice',
      JSON.stringify({ mode: 'klingon', style: 'robot', yueAccent: 'jp', rate: 9.9, pitch: 0.1 }),
    );
    expect(loadVoice()).toEqual({
      mode: 'en',
      style: 'device',
      announceTiles: true,
      enVoice: '',
      yueAccent: 'hk',
      rate: 1.4,
      pitch: 0.7,
      useCustomClips: false,
    });
  });

  it('migrates legacy mode, persona, packSource and yueVoice fields cleanly', () => {
    // Legacy mode 'both' -> 'yue'
    store.set('hr:mahjong:voice', JSON.stringify({ mode: 'both' }));
    expect(loadVoice().mode).toBe('yue');

    // Legacy personas -> 'device' (and legacy useCustomClips:true ignored without style='custom')
    for (const persona of ['vocaloid', 'arcade', 'pa', 'os']) {
      store.set('hr:mahjong:voice', JSON.stringify({ persona, useCustomClips: true }));
      expect(loadVoice().style).toBe('device');
      expect(loadVoice().useCustomClips).toBe(false);
    }

    // Legacy packSource 'pack' -> 'studio'
    store.set('hr:mahjong:voice', JSON.stringify({ packSource: 'pack', persona: 'os' }));
    expect(loadVoice().style).toBe('studio');
    expect(loadVoice().useCustomClips).toBe(false);

    // Legacy packSource 'auto' or 'os' -> 'device'
    store.set('hr:mahjong:voice', JSON.stringify({ packSource: 'auto' }));
    expect(loadVoice().style).toBe('device');
    store.set('hr:mahjong:voice', JSON.stringify({ packSource: 'os' }));
    expect(loadVoice().style).toBe('device');

    // Legacy Mandarin yueVoice -> 'zh'
    for (const uri of ['zh-CN:Ting-Ting', 'zh-TW:Mei-Jia', 'mandarin-voice', 'Ting-Ting', 'Mei-Jia', 'zh_CN:voice']) {
      store.set('hr:mahjong:voice', JSON.stringify({ yueVoice: uri }));
      expect(loadVoice().yueAccent).toBe('zh');
    }

    // Legacy Cantonese yueVoice stays 'hk'
    for (const uri of ['zh-HK:Sin-ji', 'zh-MO:Macau', 'yue-HK:Cantonese', 'Sinji']) {
      store.set('hr:mahjong:voice', JSON.stringify({ yueVoice: uri }));
      expect(loadVoice().yueAccent).toBe('hk');
    }
  });

  it('keeps style and useCustomClips 100% synchronized in saveVoice and playCallout overrides', async () => {
    saveVoice({ style: 'custom' });
    expect(loadVoice().style).toBe('custom');
    expect(loadVoice().useCustomClips).toBe(true);

    saveVoice({ style: 'studio' });
    expect(loadVoice().style).toBe('studio');
    expect(loadVoice().useCustomClips).toBe(false);

    saveVoice({ useCustomClips: true });
    expect(loadVoice().style).toBe('custom');
    expect(loadVoice().useCustomClips).toBe(true);

    saveVoice({ useCustomClips: false });
    expect(loadVoice().style).toBe('device');
    expect(loadVoice().useCustomClips).toBe(false);

    // When style is 'studio', setting useCustomClips: false keeps 'studio'
    saveVoice({ style: 'studio' });
    saveVoice({ useCustomClips: false });
    expect(loadVoice().style).toBe('studio');
    expect(loadVoice().useCustomClips).toBe(false);

    // Override synchronization in playCallout
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    // Saved 'device' + override { useCustomClips: true } -> enters custom clip tier
    saveVoice({ mode: 'en', style: 'device' });
    mocks.hasClip.mockResolvedValueOnce(true);
    mocks.playClip.mockResolvedValueOnce(true);
    expect(await playCallout('pong', { useCustomClips: true })).toBe(true);
    expect(mocks.playClip).toHaveBeenCalledWith('pong');
    expect(speak).not.toHaveBeenCalled();

    // Saved 'custom' + override { useCustomClips: false } -> skips custom clip tier and goes to OS speech
    saveVoice({ mode: 'en', style: 'custom' });
    mocks.hasClip.mockClear();
    mocks.playClip.mockClear();
    expect(await playCallout('kong', { useCustomClips: false })).toBe(true);
    expect(mocks.hasClip).not.toHaveBeenCalled();
    expect(mocks.playClip).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('maps all 8 clean callouts including tenpai and akong without exclamation padding', () => {
    const kinds: CalloutKind[] = ['chow', 'pong', 'kong', 'tenpai', 'win', 'tsumo', 'robKong', 'draw'];
    expect(CLIP_SLOTS).toEqual(kinds);

    for (const k of kinds) {
      expect(calloutText(k, 'yue')).toBe(CALLOUTS[k].yue);
      expect(calloutText(k, 'en')).toBe(CALLOUTS[k].en);
      expect(calloutText(k, 'off')).toBe('');
      expect(CALLOUTS[k].en.includes('!')).toBe(false);
      expect(CALLOUTS[k].yue.includes('！')).toBe(false);
    }

    expect(calloutForAction('discard')).toBeNull();
    expect(calloutForAction('ckong')).toBe('kong');
    expect(calloutForAction('akong' as ActionKind)).toBe('kong');
    expect(calloutForAction('tenpai' as ActionKind)).toBe('tenpai');
    expect(calloutForAction('tsumo')).toBe('tsumo');
  });
});

describe('2-option Chinese voice selection & curated English cap', () => {
  const voices: SpeechSynthesisVoice[] = [
    fakeVoice({ name: 'Ting-Ting', lang: 'zh-CN', uri: 'zh-CN:Ting-Ting' }),
    fakeVoice({ name: 'Mei-Jia (Enhanced)', lang: 'zh-TW', uri: 'zh-TW:Mei-Jia' }),
    fakeVoice({ name: 'Sin-ji', lang: 'zh-HK', uri: 'zh-HK:Sin-ji' }),
    fakeVoice({ name: 'Daniel', lang: 'en-GB' }),
    fakeVoice({ name: 'Samantha', lang: 'en-US' }),
    fakeVoice({ name: 'French', lang: 'fr-FR' }),
  ];

  it('ranks zh-HK/yue ahead for hk, ranks zh-CN/zh-TW ahead for zh, and populates catalog metadata', () => {
    const cat = listVoices([...voices, fakeVoice({ name: 'Moira', lang: 'en-IE' })]);
    expect(cat.hasCantonese).toBe(true);
    expect(cat.hasMandarin).toBe(true);
    expect(cat.bestHkVoice?.voiceURI).toBe('zh-HK:Sin-ji');
    // zh-TW Enhanced (110+35+20+2=167) outranks plain zh-CN Ting-Ting (120+20+2=142)
    expect(cat.bestZhVoice?.voiceURI).toBe('zh-TW:Mei-Jia');
    expect(cat.totalRawCount).toBe(6);
    expect(cat.yue.map((v) => v.lang)).toEqual(['zh-HK', 'zh-TW', 'zh-CN']);
    expect(cat.en.map((v) => v.lang)).toEqual(['en-US', 'en-GB', 'en-IE']);
    expect(cat.enGroups.map((g) => g.label)).toEqual(['Recommended', 'More English']);
    expect(cat.yueGroups.map((g) => g.label)).toEqual(['Cantonese (HK/MO)', 'Mandarin fallback']);

    expect(pickYueVoice('hk', voices)?.voiceURI).toBe('zh-HK:Sin-ji');
    expect(pickYueVoice('zh', voices)?.voiceURI).toBe('zh-TW:Mei-Jia');
    expect(pickVoice(voices, 'yue', 'hk')?.voiceURI).toBe('zh-HK:Sin-ji');
    expect(pickVoice(voices, 'yue', 'zh')?.voiceURI).toBe('zh-TW:Mei-Jia');
    expect(pickVoice(voices, 'yue', '')?.voiceURI).toBe('zh-HK:Sin-ji');
    expect(pickVoice(voices, 'yue', 'zh-CN:Ting-Ting')?.voiceURI).toBe('zh-CN:Ting-Ting');
    expect(pickVoice(voices, 'en')?.lang).toBe('en-US');
  });

  it('falls back cleanly when only Mandarin or only Cantonese is installed', () => {
    const onlyMandarin = voices.filter((v) => !isCantoneseVoice(v));
    const catM = listVoices(onlyMandarin);
    expect(catM.hasCantonese).toBe(false);
    expect(catM.hasMandarin).toBe(true);
    expect(catM.bestHkVoice).toBeNull();
    expect(catM.bestZhVoice?.voiceURI).toBe('zh-TW:Mei-Jia');
    expect(pickYueVoice('hk', onlyMandarin)?.voiceURI).toBe('zh-TW:Mei-Jia');
    expect(pickYueVoice('zh', onlyMandarin)?.voiceURI).toBe('zh-TW:Mei-Jia');

    const onlyCantonese = voices.filter((v) => !isMandarinVoice(v));
    const catC = listVoices(onlyCantonese);
    expect(catC.hasCantonese).toBe(true);
    expect(catC.hasMandarin).toBe(false);
    expect(catC.bestHkVoice?.voiceURI).toBe('zh-HK:Sin-ji');
    expect(catC.bestZhVoice).toBeNull();
    expect(pickYueVoice('hk', onlyCantonese)?.voiceURI).toBe('zh-HK:Sin-ji');
    expect(pickYueVoice('zh', onlyCantonese)?.voiceURI).toBe('zh-HK:Sin-ji');

    expect(pickYueVoice('hk', [])).toBeNull();
    expect(pickYueVoice('zh', [fakeVoice({ name: 'Samantha', lang: 'en-US' })])).toBeNull();
  });

  it('caps curated English voices to top 6 distinct voices plus preserved enVoice URI', () => {
    const manyEn: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Ava (Premium)', lang: 'en-US', uri: 'en-ava' }),
      fakeVoice({ name: 'Samantha (Enhanced)', lang: 'en-US', uri: 'en-sam' }),
      fakeVoice({ name: 'Google US English', lang: 'en-US', uri: 'en-google' }),
      fakeVoice({ name: 'Siri Voice 1', lang: 'en-US', uri: 'en-siri1' }),
      fakeVoice({ name: 'Siri Voice 2', lang: 'en-US', uri: 'en-siri2' }),
      fakeVoice({ name: 'Daniel', lang: 'en-GB', uri: 'en-daniel' }),
      fakeVoice({ name: 'Moira', lang: 'en-IE', uri: 'en-moira' }),
      fakeVoice({ name: 'Karen', lang: 'en-AU', uri: 'en-karen' }),
      fakeVoice({ name: 'Tessa', lang: 'en-ZA', uri: 'en-tessa' }),
      fakeVoice({ name: 'Bubbles', lang: 'en-US', uri: 'nov-bubbles' }),
    ];

    const curated = listVoices(manyEn);
    expect(curated.en).toHaveLength(6);
    expect(curated.en.map((v) => v.voiceURI)).not.toContain('en-tessa');
    expect(curated.en.map((v) => v.voiceURI)).not.toContain('nov-bubbles');
    expect(curated.enGroups.flatMap((g) => g.voices)).toHaveLength(6);

    // Preserved saved enVoice outside top 6 is appended cleanly
    saveVoice({ enVoice: 'en-tessa' });
    const withSaved = listVoices(manyEn);
    expect(withSaved.en).toHaveLength(7);
    expect(withSaved.en.map((v) => v.voiceURI)).toContain('en-tessa');
    expect(withSaved.enGroups.flatMap((g) => g.voices).map((v) => v.voiceURI)).toContain('en-tessa');

    // includeAll returns every voice unfiltered
    const all = listVoices(manyEn, { includeAll: true });
    expect(all.en).toHaveLength(10);
  });

  it('deduplicates quality twins, classifies zh-mo as Cantonese, and ignores empty URIs', () => {
    const messy: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Ghost En', lang: 'en-US', uri: '' }),
      fakeVoice({ name: 'Samantha (Compact)', lang: 'en-US', uri: 'sam-compact' }),
      fakeVoice({ name: 'Samantha (Premium)', lang: 'en-US', uri: 'sam-premium' }),
      fakeVoice({ name: 'Sin-ji (Compact)', lang: 'zh-HK', uri: 'sinji-compact' }),
      fakeVoice({ name: 'Sin-ji (Enhanced)', lang: 'zh-HK', uri: 'sinji-enhanced' }),
      fakeVoice({ name: 'Macau Voice', lang: 'zh-MO', uri: 'zh-MO:macau' }),
      fakeVoice({ name: 'Ting-Ting', lang: 'zh-CN', uri: 'zh-CN:ting' }),
    ];

    const cat = listVoices(messy);
    expect(cat.en.map((v) => v.voiceURI)).toEqual(['sam-premium']);
    expect(cat.yue.map((v) => v.voiceURI)).toEqual(['sinji-enhanced', 'zh-MO:macau', 'zh-CN:ting']);
    expect(isCantoneseVoice(messy[5])).toBe(true);
    expect(isMandarinVoice(messy[5])).toBe(false);
    expect(isMandarinVoice(messy[6])).toBe(true);
  });
});

describe('speech playback routing, studio pack, BGM ducking & cancelActiveSpeech', () => {
  it('speaks single utterance with crisp defaults (1.02 en / 1.05 yue) and respects yueAccent', () => {
    const spoken: FakeUtterance[] = [];
    const voices = [
      fakeVoice({ name: 'Sin-ji', lang: 'zh-HK', uri: 'zh-HK:Sin-ji' }),
      fakeVoice({ name: 'Ting-Ting', lang: 'zh-CN', uri: 'zh-CN:Ting-Ting' }),
      fakeVoice({ name: 'Samantha', lang: 'en-US', uri: 'en-US:Samantha' }),
    ];

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => voices,
      cancel: vi.fn(),
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    // HK Cantonese default
    saveVoice({ mode: 'yue', style: 'device', yueAccent: 'hk' });
    mocks.duck.mockClear();
    mocks.unduck.mockClear();
    expect(speakCallout('tsumo')).toBe(true);
    expect(spoken[0].text).toBe('自摸');
    expect(spoken[0].rate).toBe(1.05);
    expect(spoken[0].lang).toBe('zh-HK');
    expect(spoken[0].voice?.voiceURI).toBe('zh-HK:Sin-ji');
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    spoken[0].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Mandarin accent
    saveVoice({ mode: 'yue', style: 'device', yueAccent: 'zh' });
    expect(speakCallout('pong')).toBe(true);
    expect(spoken[1].voice?.voiceURI).toBe('zh-CN:Ting-Ting');
    expect(spoken[1].lang).toBe('zh-CN');
    spoken[1].onend?.();

    // English default rate
    saveVoice({ mode: 'en', style: 'device' });
    expect(speakCallout('pong')).toBe(true);
    expect(spoken[2].text).toBe('Pong');
    expect(spoken[2].rate).toBe(1.02);
    expect(spoken[2].lang).toBe('en-US');

    // Superseding utterance prevents stale onend from prematurely unducking
    expect(speakCallout('kong')).toBe(true);
    const unduckCount = mocks.unduck.mock.calls.length;
    spoken[2].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckCount);
    spoken[3].onerror?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckCount + 1);
  });

  it('routes device style directly to OS speech with zero manifest fetch', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    saveVoice({ mode: 'en', style: 'device', announceTiles: true });
    expect(await playCallout('pong')).toBe(true);
    expect(await playTileCallout(22)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.hasClip).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(2);
    expect(mocks.sfxTap).not.toHaveBeenCalled();
    expect(mocks.sfxWin).not.toHaveBeenCalled();
  });

  it('routes studio style through manifest for action callouts and tiles (t0..t33) with OS fallback', async () => {
    vi.resetModules();
    const freshVoice = await import('./voice');
    const { ctx, started } = makeFakeAudioCtx();
    mocks.audioCtx = ctx;
    const manifest = {
      en: { pong: 'en/pong.mp3', t22: 'en/t22.mp3' },
      yue: { pong: 'yue/pong.mp3' },
      files: ['en/pong.mp3', 'en/t22.mp3', 'yue/pong.mp3'],
    };
    const fetchSpy = vi.fn(async (url: string) => {
      if (url.endsWith('manifest.json')) {
        return { ok: true, json: async () => manifest };
      }
      if (url.endsWith('en/pong.mp3') || url.endsWith('en/t22.mp3')) {
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
      }
      return { ok: false, status: 404 };
    });
    vi.stubGlobal('fetch', fetchSpy);

    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    freshVoice.saveVoice({ mode: 'en', style: 'studio', announceTiles: true });
    expect(await freshVoice.playCallout('pong')).toBe(true);
    expect(started).toHaveLength(1);
    expect(speak).not.toHaveBeenCalled();
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Tile studio clip uses duckTile()
    mocks.duckTile.mockClear();
    mocks.unduck.mockClear();
    expect(await freshVoice.playTileCallout(22)).toBe(true);
    expect(started).toHaveLength(2);
    expect(speak).not.toHaveBeenCalled();
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Missing cue falls back to OS speech cleanly (manifest fetched only once!)
    mocks.duck.mockClear();
    expect(await freshVoice.playCallout('kong')).toBe(true);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    const manifestCalls = fetchSpy.mock.calls.filter(([u]) => String(u).endsWith('manifest.json'));
    expect(manifestCalls).toHaveLength(1);
  });

  it('routes custom style: custom clip -> studio pack -> OS speech fallback', async () => {
    vi.resetModules();
    const freshVoice = await import('./voice');
    const { ctx, started } = makeFakeAudioCtx();
    mocks.audioCtx = ctx;
    const manifest = { en: { kong: 'en/kong.mp3' }, files: ['en/kong.mp3'] };
    const fetchSpy = vi.fn(async (url: string) => {
      if (url.endsWith('manifest.json')) return { ok: true, json: async () => manifest };
      if (url.endsWith('en/kong.mp3')) return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
      return { ok: false, status: 404 };
    });
    vi.stubGlobal('fetch', fetchSpy);

    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    freshVoice.saveVoice({ mode: 'en', style: 'custom' });

    // 1) Custom clip exists -> plays custom clip, skips manifest and OS
    mocks.hasClip.mockResolvedValueOnce(true);
    mocks.playClip.mockResolvedValueOnce(true);
    expect(await freshVoice.playCallout('pong')).toBe(true);
    expect(mocks.playClip).toHaveBeenCalledWith('pong');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();

    // 2) No custom clip, studio pack has cue -> plays studio pack
    mocks.hasClip.mockResolvedValueOnce(false);
    expect(await freshVoice.playCallout('kong')).toBe(true);
    expect(started).toHaveLength(1);
    expect(speak).not.toHaveBeenCalled();

    // 3) Neither custom clip nor studio pack -> falls back to OS speech
    mocks.hasClip.mockResolvedValueOnce(false);
    expect(await freshVoice.playCallout('win')).toBe(true);
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('checkStudioPackAvailable() returns true only when manifest has entries', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    const missing = await import('./voice');
    expect(await missing.checkStudioPackAvailable()).toBe(false);

    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ en: {}, yue: {}, files: [] }) })));
    const empty = await import('./voice');
    expect(await empty.checkStudioPackAvailable()).toBe(false);

    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ en: { pong: 'en/pong.mp3' } }) })));
    const valid = await import('./voice');
    expect(await valid.checkStudioPackAvailable()).toBe(true);
  });

  it('cancelActiveSpeech() stops OS speech, custom clips, and unducks BGM', () => {
    const cancel = vi.fn();
    vi.stubGlobal('speechSynthesis', {
      speaking: true,
      pending: false,
      paused: false,
      getVoices: () => [],
      cancel,
      speak: vi.fn(),
    });

    cancelActiveSpeech();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveClip).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
  });

  it('uses import.meta.env.BASE_URL when loading static pack manifest', async () => {
    vi.stubEnv('BASE_URL', '/party-games/');
    vi.resetModules();
    const fetchSpy = vi.fn(async () => ({ ok: false, status: 404 }));
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak: vi.fn(),
    });

    const freshVoice = await import('./voice');
    freshVoice.saveVoice({ mode: 'en', style: 'studio' });
    await freshVoice.playCallout('pong');
    expect(fetchSpy).toHaveBeenCalledWith('/party-games/audio/mahjong/manifest.json');
  });

  it('never calls sfx chimes, suppresses speech when muted/off, unlocks iOS silently once, and handles missing speechSynthesis', () => {
    const spoken: FakeUtterance[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [],
      cancel: vi.fn(),
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    unlockMahjongSpeech();
    unlockMahjongSpeech();
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('');
    expect(spoken[0].volume).toBe(0);

    spoken.length = 0;
    settings.sound = false;
    saveVoice({ mode: 'en', style: 'device' });
    expect(speakCallout('pong')).toBe(false);
    expect(spoken).toHaveLength(0);

    settings.sound = true;
    saveVoice({ mode: 'off', style: 'device' });
    expect(speakCallout('pong')).toBe(false);
    expect(spoken).toHaveLength(0);

    vi.stubGlobal('speechSynthesis', undefined);
    expect(() => speakCallout('win')).not.toThrow();
    expect(speakCallout('win')).toBe(false);
    expect(() => playMahjongCue('pong')).not.toThrow();
    expect(() => playMahjongCue('discard')).not.toThrow();
    expect(mocks.sfxTap).not.toHaveBeenCalled();
    expect(mocks.sfxCount).not.toHaveBeenCalled();
    expect(mocks.sfxGo).not.toHaveBeenCalled();
    expect(mocks.sfxReveal).not.toHaveBeenCalled();
    expect(mocks.sfxPass).not.toHaveBeenCalled();
    expect(mocks.sfxWin).not.toHaveBeenCalled();
  });
});

describe('playTileCallout, race safety & shared playSeq preemption', () => {
  it('respects announceTiles=false, mode=off, settings.sound=false, and invalid tile kinds', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    saveVoice({ mode: 'en', style: 'studio', announceTiles: false });
    expect(await playTileCallout(22)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    saveVoice({ mode: 'off', announceTiles: true });
    expect(await playTileCallout(22)).toBe(false);

    settings.sound = false;
    saveVoice({ mode: 'en', announceTiles: true });
    expect(await playTileCallout(22)).toBe(false);

    settings.sound = true;
    expect(await playTileCallout(-1)).toBe(false);
    expect(await playTileCallout(34)).toBe(false);
    expect(await playTileCallout(2.5)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('prevents stale playCallout from playing or unducking after being superseded', async () => {
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    let resolveFirst!: (val: boolean) => void;
    let resolveSecond!: (val: boolean) => void;
    mocks.hasClip
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveSecond = r; }));

    saveVoice({ mode: 'en', style: 'custom' });
    const p1 = playCallout('chow');
    const p2 = playCallout('pong');

    resolveSecond(false);
    expect(await p2).toBe(true);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(mocks.duck).toHaveBeenCalledTimes(1);

    resolveFirst(true);
    expect(await p1).toBe(false);
    expect(mocks.playClip).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).not.toHaveBeenCalled();
  });

  it('re-checks settings.sound after await hasClip before playing', async () => {
    let resolveHas!: (val: boolean) => void;
    mocks.hasClip.mockImplementationOnce(() => new Promise<boolean>((r) => { resolveHas = r; }));
    saveVoice({ mode: 'en', style: 'custom' });

    const p = playCallout('pong');
    settings.sound = false;
    resolveHas(true);
    expect(await p).toBe(false);
    expect(mocks.playClip).not.toHaveBeenCalled();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
  });

  it('saveVoice({ mode: "off" }) immediately cancels in-flight playCallout and blocks fallback', async () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: true,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel,
      speak,
    });

    let resolveHas!: (ok: boolean) => void;
    mocks.hasClip.mockImplementationOnce(() => new Promise<boolean>((r) => { resolveHas = r; }));

    saveVoice({ mode: 'en', style: 'custom' });
    const p = playCallout('pong');

    cancel.mockClear();
    mocks.stopActiveClip.mockClear();
    mocks.unduck.mockClear();

    saveVoice({ mode: 'off' });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveClip).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    resolveHas(false);
    expect(await p).toBe(false);
    expect(speak).not.toHaveBeenCalled();
  });

  it('lets playCallout("pong") preempt an in-flight playTileCallout() via shared playSeq', async () => {
    const spoken: FakeUtterance[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    saveVoice({ mode: 'en', style: 'device', announceTiles: true });
    expect(await playTileCallout(22)).toBe(true);
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);

    expect(await playCallout('pong')).toBe(true);
    expect(mocks.duck).toHaveBeenCalledTimes(1);

    // Stale tile onend must NOT unduck active Pong callout
    const unduckBefore = mocks.unduck.mock.calls.length;
    spoken[0].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckBefore);

    spoken[1].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckBefore + 1);
  });
});

describe('trimAndNormalizeBuffer DSP helper', () => {
  function makeBuf(samples: number[], sampleRate = 1000): AudioBuffer {
    const arr = new Float32Array(samples);
    return {
      numberOfChannels: 1,
      length: arr.length,
      sampleRate,
      duration: arr.length / sampleRate,
      getChannelData: () => arr,
    } as unknown as AudioBuffer;
  }

  function makeFakeCtx() {
    return {
      createBuffer: (channels: number, length: number, sampleRate: number) => {
        const buffers = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: (ch: number) => buffers[ch],
        } as unknown as AudioBuffer;
      },
    } as unknown as AudioContext;
  }

  it('trims leading/trailing silence with a ~4ms pad and normalizes peak toward targetPeak', () => {
    const ctx = makeFakeCtx();
    const samples = [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0.2, -0.46, 0.1,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ];
    const trimmed = trimAndNormalizeBuffer(ctx, makeBuf(samples, 1000), 0.015, 0.92);
    expect(trimmed.length).toBe(11);
    const data = trimmed.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    expect(peak).toBeCloseTo(0.92, 4);
  });

  it('returns the original buffer safely when completely silent', () => {
    const ctx = makeFakeCtx();
    const silent = makeBuf([0, 0.001, -0.002, 0], 1000);
    const result = trimAndNormalizeBuffer(ctx, silent, 0.015, 0.92);
    expect(result).toBe(silent);
  });
});

describe('voiceClips concurrent recording & clip playback cancellation', () => {
  it('stops stale mic stream tracks when cancelled while getUserMedia is pending', async () => {
    const track1Stop = vi.fn();
    const track2Stop = vi.fn();
    const stream1 = { getTracks: () => [{ stop: track1Stop }] } as unknown as MediaStream;
    const stream2 = { getTracks: () => [{ stop: track2Stop }] } as unknown as MediaStream;

    let resolveGum1!: (s: MediaStream) => void;
    let resolveGum2!: (s: MediaStream) => void;
    const getUserMedia = vi.fn()
      .mockImplementationOnce(() => new Promise<MediaStream>((r) => { resolveGum1 = r; }))
      .mockImplementationOnce(() => new Promise<MediaStream>((r) => { resolveGum2 = r; }));

    class FakeMediaRecorder {
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported = () => true;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    }

    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);

    const r1 = recordClip('chow', { maxMs: 500 });
    const r2 = recordClip('pong', { maxMs: 500 });

    resolveGum1(stream1);
    expect(await r1).toEqual({ ok: false });
    expect(track1Stop).toHaveBeenCalledTimes(1);

    resolveGum2(stream2);
    await Promise.resolve();
    stopActiveRecording();
    await r2;
    expect(track2Stop).toHaveBeenCalledTimes(1);
  });

  it('obeys global mute and cancels active source via actual voiceClips.playClip / stopActiveClip', async () => {
    const actualClips = await vi.importActual<typeof import('./voiceClips')>('./voiceClips');
    const stopSpy = vi.fn();
    const disconnectSpy = vi.fn();
    const startSpy = vi.fn();
    const fakeSrc = {
      buffer: null,
      onended: null as (() => void) | null,
      connect: vi.fn(),
      disconnect: disconnectSpy,
      start: startSpy,
      stop: stopSpy,
    };
    const fakeBuf = {
      numberOfChannels: 1,
      length: 100,
      sampleRate: 1000,
      duration: 1,
      getChannelData: () => new Float32Array(100).fill(0.5),
    } as unknown as AudioBuffer;
    mocks.audioCtx = {
      state: 'running',
      createBufferSource: () => fakeSrc,
      createBuffer: (c: number, l: number, sr: number) => ({
        numberOfChannels: c,
        length: l,
        sampleRate: sr,
        duration: l / sr,
        getChannelData: () => new Float32Array(l),
      }),
      decodeAudioData: async () => fakeBuf,
      destination: {},
    } as unknown as AudioContext;

    settings.sound = false;
    expect(await actualClips.playClip('pong')).toBe(false);
    expect(startSpy).not.toHaveBeenCalled();

    expect(() => actualClips.stopActiveClip()).not.toThrow();
  });

  it('returns false without calling src.start() when AudioContext stays suspended in actual voiceClips.playClip()', async () => {
    const actualClips = await vi.importActual<typeof import('./voiceClips')>('./voiceClips');
    const startSpy = vi.fn();
    const resumeSpy = vi.fn(async () => {
      // Remains suspended (e.g. blocked autoplay or iOS interruption).
    });
    const fakeSrc = {
      buffer: null,
      onended: null as (() => void) | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: startSpy,
      stop: vi.fn(),
    };
    const fakeBuf = {
      numberOfChannels: 1,
      length: 100,
      sampleRate: 1000,
      duration: 1,
      getChannelData: () => new Float32Array(100).fill(0.5),
    } as unknown as AudioBuffer;

    store.set(
      'hr:mahjong:voice-clip:pong',
      JSON.stringify({ mime: 'audio/webm', data: btoa('fake-audio'), updatedAt: 1 }),
    );
    mocks.audioCtx = {
      state: 'suspended',
      resume: resumeSpy,
      createBufferSource: () => fakeSrc,
      createBuffer: (c: number, l: number, sr: number) => ({
        numberOfChannels: c,
        length: l,
        sampleRate: sr,
        duration: l / sr,
        getChannelData: () => new Float32Array(l),
      }),
      decodeAudioData: async () => fakeBuf,
      destination: {},
    } as unknown as AudioContext;

    settings.sound = true;
    expect(await actualClips.playClip('pong')).toBe(false);
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(startSpy).not.toHaveBeenCalled();
  });
});
