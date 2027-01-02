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
  playSpriteCue: vi.fn(async () => false),
  stopActiveSprite: vi.fn(),
  preloadVoiceSprite: vi.fn(async () => true),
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

vi.mock('./voiceSprites', () => ({
  playSpriteCue: mocks.playSpriteCue,
  stopActiveSprite: mocks.stopActiveSprite,
  preloadVoiceSprite: mocks.preloadVoiceSprite,
}));

import {
  CALLOUTS,
  DEFAULT_VOICE,
  calloutForAction,
  calloutText,
  isCantoneseVoice,
  listVoices,
  loadVoice,
  pickVoice,
  playCallout,
  playMahjongCue,
  playTileCallout,
  preloadMahjongVoices,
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
  mocks.playSpriteCue.mockReset().mockResolvedValue(false);
  mocks.stopActiveSprite.mockReset();
  mocks.preloadVoiceSprite.mockReset().mockResolvedValue(true);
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
});

describe('mahjong voice settings & persistence', () => {
  it('loads defaults (vocaloid + announceTiles) and persists sanitized settings', () => {
    expect(loadVoice()).toEqual(DEFAULT_VOICE);
    expect(DEFAULT_VOICE.persona).toBe('vocaloid');
    expect(DEFAULT_VOICE.announceTiles).toBe(true);
    expect(DEFAULT_VOICE.useCustomClips).toBe(true);
    expect(DEFAULT_VOICE.packSource).toBe('auto');

    const saved = saveVoice({
      mode: 'yue',
      persona: 'arcade',
      announceTiles: false,
      rate: 1.25,
      pitch: 0.9,
      yueVoice: 'zh-HK:Sin-ji',
      useCustomClips: false,
      packSource: 'pack',
    });
    expect(saved).toEqual({
      mode: 'yue',
      persona: 'arcade',
      announceTiles: false,
      enVoice: '',
      yueVoice: 'zh-HK:Sin-ji',
      rate: 1.25,
      pitch: 0.9,
      useCustomClips: false,
      packSource: 'pack',
    });
    expect(loadVoice()).toEqual(saved);

    // Invalid mode/persona + clamping
    store.set('hr:mahjong:voice', JSON.stringify({ mode: 'klingon', persona: 'robot', rate: 9.9, pitch: 0.1 }));
    expect(loadVoice()).toEqual({
      mode: DEFAULT_VOICE.mode,
      persona: 'vocaloid',
      announceTiles: true,
      enVoice: '',
      yueVoice: '',
      rate: 1.4,
      pitch: 0.7,
      useCustomClips: true,
      packSource: 'auto',
    });
  });

  it('migrates legacy saved voice URIs to os persona and defaults others to vocaloid', () => {
    store.set('hr:mahjong:voice', JSON.stringify({ enVoice: 'en-US:Samantha' }));
    expect(loadVoice().persona).toBe('os');
    expect(loadVoice().enVoice).toBe('en-US:Samantha');
    expect(loadVoice().announceTiles).toBe(true);

    store.set('hr:mahjong:voice', JSON.stringify({ yueVoice: 'zh-HK:Sin-ji' }));
    expect(loadVoice().persona).toBe('os');
    expect(loadVoice().yueVoice).toBe('zh-HK:Sin-ji');

    store.set('hr:mahjong:voice', JSON.stringify({ mode: 'yue', enVoice: '   ', yueVoice: '' }));
    expect(loadVoice().persona).toBe('vocaloid');
    expect(loadVoice().mode).toBe('yue');
  });

  it('maps all 8 clean callouts including tenpai and akong without exclamation padding', () => {
    const kinds: CalloutKind[] = ['chow', 'pong', 'kong', 'tenpai', 'win', 'tsumo', 'robKong', 'draw'];
    expect(CLIP_SLOTS).toEqual(kinds);

    for (const k of kinds) {
      expect(calloutText(k, 'yue')).toBe(CALLOUTS[k].yue);
      expect(calloutText(k, 'en')).toBe(CALLOUTS[k].en);
      expect(calloutText(k, 'both')).toBe(CALLOUTS[k].display);
      expect(calloutText(k, 'off')).toBe('');
      expect(CALLOUTS[k].en.includes('!')).toBe(false);
      expect(CALLOUTS[k].yue.includes('！')).toBe(false);
    }

    expect(calloutText('tenpai', 'yue')).toBe('叫糊');
    expect(calloutText('tenpai', 'en')).toBe('Ready');
    expect(calloutText('pong', 'yue')).toBe('碰');
    expect(calloutText('win', 'yue')).toBe('食糊');
    expect(calloutText('tsumo', 'yue')).toBe('自摸');
    expect(calloutText('robKong', 'yue')).toBe('搶槓');
    expect(calloutText('robKong', 'en')).toBe('Rob the Kong');

    expect(calloutForAction('discard')).toBeNull();
    expect(calloutForAction('ckong')).toBe('kong');
    expect(calloutForAction('akong' as ActionKind)).toBe('kong');
    expect(calloutForAction('tenpai' as ActionKind)).toBe('tenpai');
    expect(calloutForAction('tsumo')).toBe('tsumo');
  });
});

describe('smart OS voice ranking, deduplication & grouping', () => {
  const voices: SpeechSynthesisVoice[] = [
    fakeVoice({ name: 'Ting-Ting', lang: 'zh-CN' }),
    fakeVoice({ name: 'Mei-Jia (Enhanced)', lang: 'zh-TW' }),
    fakeVoice({ name: 'Sin-ji', lang: 'zh-HK' }),
    fakeVoice({ name: 'Daniel', lang: 'en-GB' }),
    fakeVoice({ name: 'Samantha', lang: 'en-US' }),
    fakeVoice({ name: 'French', lang: 'fr-FR' }),
  ];

  it('ranks zh-HK / yue ahead of even Enhanced Mandarin voices and populates groups', () => {
    const cat = listVoices([...voices, fakeVoice({ name: 'Moira', lang: 'en-IE' })]);
    expect(cat.hasCantonese).toBe(true);
    expect(cat.totalRawCount).toBe(6);
    expect(cat.yue.map((v) => v.lang)).toEqual(['zh-HK', 'zh-TW', 'zh-CN']);
    expect(cat.en.map((v) => v.lang)).toEqual(['en-US', 'en-GB', 'en-IE']);
    expect(cat.enGroups.map((g) => g.label)).toEqual(['Recommended', 'More English']);
    expect(cat.enGroups[0].voices.map((v) => v.name)).toEqual(['Samantha', 'Daniel']);
    expect(cat.enGroups[1].voices.map((v) => v.name)).toEqual(['Moira']);
    expect(cat.yueGroups.map((g) => g.label)).toEqual(['Cantonese (HK/MO)', 'Mandarin fallback']);
    expect(cat.yueGroups[0].voices.map((v) => v.name)).toEqual(['Sin-ji']);
    expect(cat.yueGroups[1].voices.map((v) => v.name)).toEqual(['Mei-Jia (Enhanced)', 'Ting-Ting']);

    expect(pickVoice(voices, 'yue')?.lang).toBe('zh-HK');
    expect(pickVoice(voices, 'en')?.lang).toBe('en-US');
  });

  it('deduplicates quality twins, hides novelty voices, preserves saved URIs, and supports includeAll', () => {
    const messy: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Samantha (Compact)', lang: 'en-US', uri: 'sam-compact' }),
      fakeVoice({ name: 'Samantha (Enhanced)', lang: 'en-US', uri: 'sam-enhanced' }),
      fakeVoice({ name: 'Samantha (Premium)', lang: 'en-US', uri: 'sam-premium' }),
      fakeVoice({ name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', uri: 'aria-nat' }),
      fakeVoice({ name: 'Microsoft Aria Desktop - English (United States)', lang: 'en-US', uri: 'aria-desk' }),
      fakeVoice({ name: 'Bubbles', lang: 'en-US', uri: 'nov-bubbles' }),
      fakeVoice({ name: 'Zarvox', lang: 'en-US', uri: 'nov-zarvox' }),
      fakeVoice({ name: 'Eddy (English (US))', lang: 'en-US', uri: 'nov-eddy' }),
      fakeVoice({ name: 'Sin-ji (Compact)', lang: 'zh-HK', uri: 'sinji-compact' }),
      fakeVoice({ name: 'Sin-ji (Enhanced)', lang: 'zh-HK', uri: 'sinji-enhanced' }),
    ];

    const curated = listVoices(messy);
    expect(curated.totalRawCount).toBe(10);
    expect(curated.en.map((v) => v.voiceURI)).toEqual(['sam-premium', 'aria-nat']);
    expect(curated.yue.map((v) => v.voiceURI)).toEqual(['sinji-enhanced']);
    expect(curated.yueGroups.map((g) => g.label)).toEqual(['Cantonese (HK/MO)']);
    expect(curated.enGroups.map((g) => g.label)).toEqual(['Recommended']);

    // Saved compact / novelty URIs are preserved even when not includeAll
    saveVoice({ enVoice: 'nov-bubbles', yueVoice: 'sinji-compact', persona: 'os' });
    const withSaved = listVoices(messy);
    expect(withSaved.en.map((v) => v.voiceURI)).toContain('nov-bubbles');
    expect(withSaved.en.map((v) => v.voiceURI)).not.toContain('nov-zarvox');
    expect(withSaved.yue.map((v) => v.voiceURI)).toEqual(['sinji-enhanced', 'sinji-compact']);

    // Explicit preserveUris overrides saved prefs
    const explicit = listVoices(messy, { preserveUris: ['sam-compact'] });
    expect(explicit.en.map((v) => v.voiceURI)).toContain('sam-compact');
    expect(explicit.en.map((v) => v.voiceURI)).toContain('sam-premium');
    expect(explicit.en.map((v) => v.voiceURI)).not.toContain('nov-bubbles');

    // includeAll returns every voice unfiltered
    const all = listVoices(messy, { includeAll: true });
    expect(all.en.length + all.yue.length).toBe(10);
    expect(all.en.map((v) => v.voiceURI)).toContain('nov-zarvox');
    expect(all.en.map((v) => v.voiceURI)).toContain('nov-eddy');
  });

  it('boosts neural/enhanced/natural/siri/google voices and penalizes compact/espeak/festival', () => {
    const pool: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Plain US', lang: 'en-US', uri: 'en-plain' }),
      fakeVoice({ name: 'Alex (Compact)', lang: 'en-US', uri: 'en-compact' }),
      fakeVoice({ name: 'espeak en', lang: 'en-US', uri: 'en-espeak' }),
      fakeVoice({ name: 'Google US English', lang: 'en-US', uri: 'en-google' }),
      fakeVoice({ name: 'Ava (Premium)', lang: 'en-US', uri: 'en-premium' }),
      fakeVoice({ name: 'Siri Female', lang: 'en-US', uri: 'en-siri' }),
    ];
    const cat = listVoices(pool);
    expect(cat.en[0].name).toBe('Ava (Premium)');
    expect(cat.en[1].name).toBe('Google US English');
    expect(cat.en.slice(-2).map((v) => v.name)).toContain('Alex (Compact)');
    expect(cat.en.slice(-2).map((v) => v.name)).toContain('espeak en');
  });

  it('falls back gracefully to zh-TW / zh-CN when no Cantonese voice is installed', () => {
    const noYue = voices.filter((v) => v.lang !== 'zh-HK');
    const cat = listVoices(noYue);
    expect(cat.hasCantonese).toBe(false);
    expect(cat.yueGroups.map((g) => g.label)).toEqual(['Mandarin fallback']);
    expect(pickVoice(noYue, 'yue')?.lang).toBe('zh-TW');
  });

  it('classifies zh-mo (Macau Cantonese) under Cantonese (HK/MO) rather than Mandarin fallback', () => {
    const macau = fakeVoice({ name: 'Macau Voice', lang: 'zh-MO', uri: 'zh-MO:macau' });
    const mandarin = fakeVoice({ name: 'Ting-Ting', lang: 'zh-CN', uri: 'zh-CN:ting' });
    expect(isCantoneseVoice(macau)).toBe(true);
    expect(isCantoneseVoice(fakeVoice({ name: 'Macau Subtag', lang: 'zh-mo-hant' }))).toBe(true);
    expect(isCantoneseVoice(mandarin)).toBe(false);

    const cat = listVoices([macau, mandarin]);
    expect(cat.hasCantonese).toBe(true);
    expect(cat.yueGroups.map((g) => g.label)).toEqual(['Cantonese (HK/MO)', 'Mandarin fallback']);
    expect(cat.yueGroups[0].voices.map((v) => v.voiceURI)).toEqual(['zh-MO:macau']);
    expect(cat.yueGroups[1].voices.map((v) => v.voiceURI)).toEqual(['zh-CN:ting']);
  });

  it('honors an exact preferred voiceURI and deduplicates duplicate/empty URIs', () => {
    expect(pickVoice(voices, 'en', 'en-GB:Daniel')?.name).toBe('Daniel');
    expect(pickVoice(voices, 'yue', 'zh-CN:Ting-Ting')?.name).toBe('Ting-Ting');

    const dirty: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Ghost En', lang: 'en-US', uri: '' }),
      fakeVoice({ name: 'Whitespace En', lang: 'en-US', uri: '   ' }),
      fakeVoice({ name: 'Samantha First', lang: 'en-US', uri: 'dup-en' }),
      fakeVoice({ name: 'Samantha Second', lang: 'en-US', uri: 'dup-en' }),
    ];
    expect(listVoices(dirty).en.map((v) => v.name)).toEqual(['Samantha First']);
  });
});

describe('speech playback, sprite persona tier, BGM ducking & zero sfx chimes', () => {
  it('uses crisp default rates (1.02 en / 1.05 yue), chains both mode, and ducks/unducks BGM', () => {
    const spoken: FakeUtterance[] = [];
    const cancel = vi.fn();
    let speaking = false;
    const voices = [
      fakeVoice({ name: 'Sin-ji', lang: 'zh-HK' }),
      fakeVoice({ name: 'Samantha', lang: 'en-US' }),
    ];

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      get speaking() {
        return speaking;
      },
      pending: false,
      paused: false,
      getVoices: () => voices,
      cancel,
      speak: (u: FakeUtterance) => {
        speaking = true;
        spoken.push(u);
      },
    });

    // Default rate uses 1.05 for yue and 1.02 for en
    saveVoice({ mode: 'both', persona: 'os' });
    cancel.mockClear();
    mocks.duck.mockClear();
    mocks.unduck.mockClear();
    expect(speakCallout('tsumo')).toBe(true);
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(spoken[0].text).toBe('自摸');
    expect(spoken[0].rate).toBe(1.05);

    spoken[0].onend?.();
    expect(spoken[1].text).toBe('Self-draw');
    expect(spoken[1].rate).toBe(1.02);
    expect(mocks.unduck).not.toHaveBeenCalled();

    spoken[1].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Custom rate is honored verbatim
    saveVoice({ mode: 'en', persona: 'os', rate: 1.2 });
    expect(speakCallout('pong')).toBe(true);
    expect(spoken[2].rate).toBe(1.2);
    expect(spoken[2].text).toBe('Pong');

    // Superseding utterance invalidates stale onend so it cannot prematurely unduck
    expect(speakCallout('kong')).toBe(true);
    const unduckBeforeStale = mocks.unduck.mock.calls.length;
    spoken[2].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckBeforeStale);

    spoken[3].onerror?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckBeforeStale + 1);
  });

  it('never calls any sfx chimes for discard or callouts', async () => {
    mocks.playSpriteCue.mockResolvedValue(true);
    saveVoice({ mode: 'en', persona: 'vocaloid' });
    playMahjongCue('discard');
    playMahjongCue('chow');
    playMahjongCue('pong');
    playMahjongCue('win');
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.sfxTap).not.toHaveBeenCalled();
    expect(mocks.sfxCount).not.toHaveBeenCalled();
    expect(mocks.sfxGo).not.toHaveBeenCalled();
    expect(mocks.sfxReveal).not.toHaveBeenCalled();
    expect(mocks.sfxPass).not.toHaveBeenCalled();
    expect(mocks.sfxWin).not.toHaveBeenCalled();
  });

  it('plays 3-tier order: custom clip -> built-in sprite -> pack/OS fallback', async () => {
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

    // Tier 1: custom clip wins over sprite and OS speech
    saveVoice({ mode: 'en', persona: 'vocaloid', useCustomClips: true });
    mocks.hasClip.mockResolvedValueOnce(true);
    mocks.playClip.mockResolvedValueOnce(true);
    expect(await playCallout('pong')).toBe(true);
    expect(mocks.playClip).toHaveBeenCalledWith('pong');
    expect(mocks.playSpriteCue).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Tier 2: built-in sprite wins over OS speech when custom clip is disabled/absent
    mocks.playSpriteCue.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    saveVoice({ mode: 'both', persona: 'arcade', useCustomClips: false });
    mocks.duck.mockClear();
    mocks.unduck.mockClear();
    expect(await playCallout('tsumo')).toBe(true);
    expect(mocks.playSpriteCue.mock.calls).toEqual([
      ['arcade', 'yue', 'tsumo', 1],
      ['arcade', 'en', 'tsumo', 1],
    ]);
    expect(speak).not.toHaveBeenCalled();
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Tier 2 -> Tier 3 fallback when sprite returns false
    mocks.playSpriteCue.mockResolvedValueOnce(false);
    saveVoice({ mode: 'en', persona: 'pa', useCustomClips: false });
    expect(await playCallout('kong')).toBe(true);
    expect(mocks.playSpriteCue).toHaveBeenCalledWith('pa', 'en', 'kong', 1);
    expect(speak).toHaveBeenCalledTimes(1);

    // Tier 3 direct when persona is 'os'
    mocks.playSpriteCue.mockClear();
    saveVoice({ mode: 'en', persona: 'os', useCustomClips: false });
    expect(await playCallout('chow')).toBe(true);
    expect(mocks.playSpriteCue).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('preloads built-in voice sprite(s) only when persona !== os and mode !== off', async () => {
    saveVoice({ mode: 'both', persona: 'vocaloid' });
    await preloadMahjongVoices();
    expect(mocks.preloadVoiceSprite.mock.calls).toEqual([
      ['vocaloid', 'yue'],
      ['vocaloid', 'en'],
    ]);

    mocks.preloadVoiceSprite.mockClear();
    saveVoice({ mode: 'en', persona: 'os' });
    await preloadMahjongVoices();
    expect(mocks.preloadVoiceSprite).not.toHaveBeenCalled();

    saveVoice({ mode: 'off', persona: 'arcade' });
    await preloadMahjongVoices();
    expect(mocks.preloadVoiceSprite).not.toHaveBeenCalled();
  });

  it('fetches static pack manifest at most once when packSource is pack and persona is os', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: false, status: 404 }));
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

    saveVoice({ mode: 'en', persona: 'os', useCustomClips: false, packSource: 'pack' });
    expect(await playCallout('pong')).toBe(true);
    expect(await playCallout('kong')).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith('/audio/mahjong/manifest.json');
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('suppresses speech when muted or off and unlocks iOS speech silently once', () => {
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
    saveVoice({ mode: 'en', persona: 'os' });
    expect(speakCallout('pong')).toBe(false);
    expect(spoken).toHaveLength(0);

    settings.sound = true;
    saveVoice({ mode: 'off', persona: 'os' });
    expect(speakCallout('pong')).toBe(false);
    expect(spoken).toHaveLength(0);
  });

  it('handles missing or throwing speechSynthesis without throwing', () => {
    vi.stubGlobal('speechSynthesis', undefined);
    expect(() => speakCallout('win')).not.toThrow();
    expect(speakCallout('win')).toBe(false);
    expect(() => playMahjongCue('pong')).not.toThrow();
  });
});

describe('playTileCallout & shared playSeq preemption', () => {
  it('respects announceTiles=false, mode=off, settings.sound=false, and invalid tile kinds', async () => {
    saveVoice({ mode: 'en', persona: 'vocaloid', announceTiles: false });
    expect(await playTileCallout(22)).toBe(false);
    expect(mocks.playSpriteCue).not.toHaveBeenCalled();

    saveVoice({ mode: 'off', announceTiles: true });
    expect(await playTileCallout(22)).toBe(false);

    settings.sound = false;
    saveVoice({ mode: 'en', announceTiles: true });
    expect(await playTileCallout(22)).toBe(false);

    settings.sound = true;
    expect(await playTileCallout(-1)).toBe(false);
    expect(await playTileCallout(34)).toBe(false);
    expect(await playTileCallout(2.5)).toBe(false);
    expect(mocks.playSpriteCue).not.toHaveBeenCalled();
  });

  it('uses duckTile() and plays yue only in both mode', async () => {
    mocks.playSpriteCue.mockResolvedValue(true);
    saveVoice({ mode: 'both', persona: 'vocaloid', announceTiles: true });
    mocks.duckTile.mockClear();
    mocks.duck.mockClear();
    mocks.unduck.mockClear();

    expect(await playTileCallout(22)).toBe(true);
    expect(mocks.playSpriteCue).toHaveBeenCalledTimes(1);
    expect(mocks.playSpriteCue).toHaveBeenCalledWith('vocaloid', 'yue', 't22', 1);
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);
    expect(mocks.duck).not.toHaveBeenCalled();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    saveVoice({ mode: 'en', persona: 'pa', announceTiles: true, rate: 1.2 });
    mocks.playSpriteCue.mockClear();
    mocks.duckTile.mockClear();
    mocks.unduck.mockClear();
    expect(await playTileCallout(0)).toBe(true);
    expect(mocks.playSpriteCue).toHaveBeenCalledWith('pa', 'en', 't0', 1.14);
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);
    expect(mocks.duck).not.toHaveBeenCalled();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
  });

  it('falls back to OS speech with duckTile() when sprite fails or persona is os', async () => {
    const spoken: FakeUtterance[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [
        fakeVoice({ name: 'Sin-ji', lang: 'zh-HK' }),
        fakeVoice({ name: 'Samantha', lang: 'en-US' }),
      ],
      cancel: vi.fn(),
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    mocks.playSpriteCue.mockResolvedValueOnce(false);
    saveVoice({ mode: 'both', persona: 'vocaloid', announceTiles: true });
    mocks.duckTile.mockClear();
    mocks.duck.mockClear();
    mocks.unduck.mockClear();
    expect(await playTileCallout(22)).toBe(true);
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('五索');
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);
    expect(mocks.duck).not.toHaveBeenCalled();
    spoken[0].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    saveVoice({ mode: 'en', persona: 'os', announceTiles: true });
    mocks.duckTile.mockClear();
    mocks.unduck.mockClear();
    expect(await playTileCallout(31)).toBe(true);
    expect(spoken[1].text).toBe('Red Dragon');
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);
    spoken[1].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
  });

  it('lets playCallout("pong") immediately preempt an in-flight playTileCallout() via shared playSeq', async () => {
    let resolveTile!: (ok: boolean) => void;
    let resolveClaim!: (ok: boolean) => void;

    mocks.playSpriteCue
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveTile = r; }))
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveClaim = r; }));

    saveVoice({ mode: 'en', persona: 'vocaloid', announceTiles: true, useCustomClips: false });

    const tilePromise = playTileCallout(22);
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);

    const claimPromise = playCallout('pong');
    expect(mocks.stopActiveSprite).toHaveBeenCalled();
    expect(mocks.duck).toHaveBeenCalledTimes(1);

    // Stale tile finishes late -> must NOT unduck active Pong claim!
    resolveTile(true);
    expect(await tilePromise).toBe(false);
    expect(mocks.unduck).not.toHaveBeenCalled();

    // Claim finishes -> unducks cleanly
    resolveClaim(true);
    expect(await claimPromise).toBe(true);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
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

describe('playCallout race safety, mute/cancel, and BASE_URL', () => {
  it('cancels active speech, clip & sprite and unducks BGM even when called while muted or off', async () => {
    const cancel = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: true,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel,
      speak: vi.fn(),
    });

    settings.sound = false;
    saveVoice({ mode: 'en' });
    expect(await playCallout('pong')).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveClip).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveSprite).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    cancel.mockClear();
    mocks.stopActiveClip.mockClear();
    mocks.stopActiveSprite.mockClear();
    mocks.unduck.mockClear();

    settings.sound = true;
    saveVoice({ mode: 'off' });
    cancel.mockClear();
    mocks.stopActiveClip.mockClear();
    mocks.stopActiveSprite.mockClear();
    mocks.unduck.mockClear();
    expect(await playCallout('win')).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveClip).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveSprite).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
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

    saveVoice({ mode: 'en', persona: 'os', useCustomClips: true });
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
    saveVoice({ mode: 'en', useCustomClips: true });

    const p = playCallout('pong');
    settings.sound = false;
    resolveHas(true);
    expect(await p).toBe(false);
    expect(mocks.playClip).not.toHaveBeenCalled();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
  });

  it('saveVoice({ mode: "off" }) immediately cancels in-flight playCallout, unducks BGM, and blocks second language or Tier 3 fallback', async () => {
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

    let resolveYue!: (ok: boolean) => void;
    mocks.playSpriteCue.mockImplementationOnce(
      () => new Promise<boolean>((r) => { resolveYue = r; }),
    );

    saveVoice({ mode: 'both', persona: 'vocaloid', useCustomClips: false });
    const calloutPromise = playCallout('pong');
    expect(mocks.duck).toHaveBeenCalledTimes(1);

    cancel.mockClear();
    mocks.stopActiveClip.mockClear();
    mocks.stopActiveSprite.mockClear();
    mocks.unduck.mockClear();

    saveVoice({ mode: 'off' });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveClip).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveSprite).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Resolving the first language after mode became 'off' must NOT launch English or OS fallback.
    resolveYue(false);
    expect(await calloutPromise).toBe(false);
    expect(mocks.playSpriteCue).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
  });

  it('saveVoice({ announceTiles: false }) mid-flight during playTileCallout prevents fallback to OS speech and resolves false', async () => {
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

    let resolveTileSprite!: (ok: boolean) => void;
    mocks.playSpriteCue.mockImplementationOnce(
      () => new Promise<boolean>((r) => { resolveTileSprite = r; }),
    );

    saveVoice({ mode: 'en', persona: 'vocaloid', announceTiles: true });
    mocks.duckTile.mockClear();
    mocks.unduck.mockClear();

    const tilePromise = playTileCallout(22);
    expect(mocks.duckTile).toHaveBeenCalledTimes(1);

    saveVoice({ announceTiles: false });
    resolveTileSprite(false);

    expect(await tilePromise).toBe(false);
    expect(speak).not.toHaveBeenCalled();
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
    freshVoice.saveVoice({ mode: 'en', persona: 'os', useCustomClips: false, packSource: 'pack' });
    await freshVoice.playCallout('pong');
    expect(fetchSpy).toHaveBeenCalledWith('/party-games/audio/mahjong/manifest.json');
    vi.unstubAllEnvs();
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
