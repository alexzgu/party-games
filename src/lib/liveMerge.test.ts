// Multi-tab AddMore merge safety: re-reading directly from live storage preserves concurrent edits
// from another tab, deduplicates against newly added items, and refuses to resurrect a deleted pack.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { livePack, mergeIntoLive, mergeListIntoLive } from './liveMerge';
import {
  customDecks, customGibberish, customQuick, customQuiz, customSpectra, customTaboo,
  wordDecks, spectrumPacks, gibberishPacks, quickPacks, tabooPacks,
  type WordDeck, type SpectrumPack, type GibberishPack, type QuickPack, type TabooPack,
} from './content';

function installMemoryStorage(options: { failWrites?: boolean } = {}) {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (options.failWrites) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      mem.set(k, v);
    },
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
  };
  vi.stubGlobal('localStorage', storage);
  return { mem, storage };
}

beforeEach(() => {
  installMemoryStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('livePack and mergeIntoLive (multi-tab AddMore safety)', () => {
  it('preserves concurrent items, renames, and privacy written by another tab in localStorage', () => {
    // Tab A creates and opens a custom Heads Down. deck.
    const initial: WordDeck = {
      id: 'my-animals',
      name: 'Animals',
      emoji: '🐾',
      blurb: 'Creatures',
      words: ['Cat', 'Dog'],
    };
    expect(customDecks.put(initial)).toBe(true);

    // Tab A holds its stale local snapshot while AddMore is open.
    const tabASnapshot = wordDecks().find((d) => d.id === 'my-animals')!;
    expect(tabASnapshot.words).toEqual(['Cat', 'Dog']);

    // Tab B concurrently adds a word, renames the deck, and marks it private directly in localStorage.
    const raw = JSON.parse(localStorage.getItem('hr:custom:decks')!) as WordDeck[];
    raw[0] = {
      ...raw[0],
      name: 'Wild Animals',
      private: true,
      words: ['Fox', 'Cat', 'Dog'],
    };
    localStorage.setItem('hr:custom:decks', JSON.stringify(raw));

    // Tab A finishes AddMore and merges ["Owl", "Fox"] (including a word Tab B just added).
    const res = mergeListIntoLive(customDecks, tabASnapshot.id, 'words', ['Owl', 'Fox'], (w) => w.toLowerCase());
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Both Tab A's new word and Tab B's concurrent word, rename, and privacy mark survive.
    expect(res.pack.name).toBe('Wild Animals');
    expect(res.pack.private).toBe(true);
    expect(res.pack.words).toEqual(['Owl', 'Fox', 'Cat', 'Dog']);

    const persisted = wordDecks().find((d) => d.id === 'my-animals')!;
    expect(persisted.name).toBe('Wild Animals');
    expect(persisted.private).toBe(true);
    expect(persisted.words).toEqual(['Owl', 'Fox', 'Cat', 'Dog']);
  });

  it('preserves concurrent edits across Spectrum, Gibberish, Quick, and Taboo stores', () => {
    const spec: SpectrumPack = {
      id: 'my-dial', name: 'Hot Takes', blurb: '',
      cards: [{ left: 'Cold', right: 'Hot' }],
    };
    const gib: GibberishPack = {
      id: 'my-gib', name: 'Sayings', blurb: '',
      cards: [{ phrase: 'Ice Cream', answer: 'I scream', hint: 'Phrase' }],
    };
    const qk: QuickPack = {
      id: 'my-quick', name: 'Fast', blurb: '',
      prompts: ['red fruits'],
    };
    const tab: TabooPack = {
      id: 'my-taboo', name: 'Words', blurb: '',
      cards: [{ word: 'Pizza', banned: ['Cheese', 'Slice', 'Crust', 'Pie', 'Oven'] }],
    };

    expect(customSpectra.put(spec)).toBe(true);
    expect(customGibberish.put(gib)).toBe(true);
    expect(customQuick.put(qk)).toBe(true);
    expect(customTaboo.put(tab)).toBe(true);

    // Tab B edits every pack directly in localStorage while Tab A has AddMore open.
    const writeDirect = <T extends { id: string }>(key: string, mutate: (p: T) => T) => {
      const list = JSON.parse(localStorage.getItem(key)!) as T[];
      localStorage.setItem(key, JSON.stringify(list.map(mutate)));
    };
    writeDirect<SpectrumPack>('hr:custom:spectra', (p) => ({ ...p, cards: [{ left: 'Loud', right: 'Quiet' }, ...p.cards] }));
    writeDirect<GibberishPack>('hr:custom:gibberish', (p) => ({ ...p, cards: [{ phrase: 'Bee Hive', answer: 'Behave', hint: 'Word' }, ...p.cards] }));
    writeDirect<QuickPack>('hr:custom:quick', (p) => ({ ...p, prompts: ['yellow foods', ...p.prompts] }));
    writeDirect<TabooPack>('hr:custom:taboo', (p) => ({
      ...p,
      cards: [{ word: 'Taco', banned: ['Shell', 'Salsa', 'Cheese', 'Meat', 'Tuesday'] }, ...p.cards],
    }));

    // Tab A merges newly generated cards into each live store.
    const rSpec = mergeListIntoLive(customSpectra, 'my-dial', 'cards', [{ left: 'Fast', right: 'Slow' }], (c) => `${c.left}|${c.right}`.toLowerCase());
    const rGib = mergeListIntoLive(customGibberish, 'my-gib', 'cards', [{ phrase: 'Know Body', answer: 'Nobody', hint: 'Word' }], (c) => c.answer.toLowerCase());
    const rQuick = mergeListIntoLive(customQuick, 'my-quick', 'prompts', ['green veggies'], (q) => q.toLowerCase());
    const rTab = mergeListIntoLive(customTaboo, 'my-taboo', 'cards', [{ word: 'Sushi', banned: ['Fish', 'Rice', 'Roll', 'Soy', 'Seaweed'] }], (c) => c.word.toLowerCase());

    expect([rSpec.ok, rGib.ok, rQuick.ok, rTab.ok]).toEqual([true, true, true, true]);
    expect(spectrumPacks().find((p) => p.id === 'my-dial')!.cards.map((c) => c.left)).toEqual(['Fast', 'Loud', 'Cold']);
    expect(gibberishPacks().find((p) => p.id === 'my-gib')!.cards.map((c) => c.answer)).toEqual(['Nobody', 'Behave', 'I scream']);
    expect(quickPacks().find((p) => p.id === 'my-quick')!.prompts).toEqual(['green veggies', 'yellow foods', 'red fruits']);
    expect(tabooPacks().find((p) => p.id === 'my-taboo')!.cards.map((c) => c.word)).toEqual(['Sushi', 'Taco', 'Pizza']);
  });

  it('refuses to resurrect a custom pack deleted in another tab', () => {
    const initial: WordDeck = {
      id: 'my-deleted',
      name: 'Soon Gone',
      emoji: '👻',
      blurb: 'Temporary',
      words: ['Ghost'],
    };
    expect(customDecks.put(initial)).toBe(true);

    // Tab B deletes the pack directly in localStorage while Tab A's AddMore is open.
    localStorage.setItem('hr:custom:decks', JSON.stringify([]));

    expect(livePack(customDecks, 'my-deleted')).toBeNull();
    const res = mergeListIntoLive(customDecks, 'my-deleted', 'words', ['Phantom'], (w) => w.toLowerCase());
    expect(res).toEqual({ ok: false, reason: 'deleted' });

    // Confirm the deleted pack was NOT resurrected into storage.
    expect(customDecks.saved().find((d) => d.id === 'my-deleted')).toBeUndefined();
    expect(wordDecks().find((d) => d.id === 'my-deleted')).toBeUndefined();
  });

  it('still resolves a built-in pack being overridden (unedited or already edited)', () => {
    const builtinId = customDecks.builtins()[0].id;
    expect(customDecks.isBuiltin(builtinId)).toBe(true);
    expect(customDecks.isEdited(builtinId)).toBe(false);

    const liveOriginal = livePack(customDecks, builtinId);
    expect(liveOriginal?.id).toBe(builtinId);

    // If another tab edits the built-in first, livePack reads the edited version.
    const res = mergeListIntoLive(customDecks, builtinId, 'words', ['Brand New Test Word'], (w) => w.toLowerCase());
    expect(res.ok).toBe(true);
    expect(livePack(customDecks, builtinId)?.words[0]).toBe('Brand New Test Word');
  });

  it('returns null for an empty pack id and reports no-room when storage throws', () => {
    expect(livePack(customQuiz, '')).toBeNull();

    const deck: WordDeck = { id: 'my-full', name: 'Full', emoji: '📦', blurb: '', words: ['One'] };
    expect(customDecks.put(deck)).toBe(true);

    // Simulate quota exceeded on write.
    const prevRaw = localStorage.getItem('hr:custom:decks')!;
    const { mem } = installMemoryStorage({ failWrites: true });
    mem.set('hr:custom:decks', prevRaw);

    const res = mergeIntoLive(customDecks, 'my-full', (live) => ({ ...live, words: ['Two', ...live.words] }));
    expect(res).toEqual({ ok: false, reason: 'no-room' });
    expect(JSON.parse(mem.get('hr:custom:decks')!)[0].words).toEqual(['One']);
  });
});

describe('all 8 pack editors wire live merge and PackThumbPicker context', () => {
  const EDITORS = [
    { path: '../components/ListPackEditor.svelte', livePattern: /packs\(\)\.find\(\(p\) => p\.id === id\)/, emoji: false },
    { path: '../games/forehead/DeckEditor.svelte', livePattern: /livePack\(customDecks,/, emoji: true },
    { path: '../games/dial/PackEditor.svelte', livePattern: /livePack\(customSpectra,/, emoji: false },
    { path: '../games/gibberish/PackEditor.svelte', livePattern: /livePack\(customGibberish,/, emoji: false },
    { path: '../games/quick/PackEditor.svelte', livePattern: /livePack\(customQuick,/, emoji: false },
    { path: '../games/snark/PackEditor.svelte', livePattern: /apply\(add\)/, emoji: false },
    { path: '../games/taboo/PackEditor.svelte', livePattern: /livePack\(customTaboo,/, emoji: false },
    { path: '../games/quiz/BoardEditor.svelte', livePattern: /livePack\(customQuiz,/, emoji: false },
  ] as const;

  it('re-read live storage in every editor AddMore handler and wire PackThumbPicker props', () => {
    for (const ed of EDITORS) {
      const src = readFileSync(new URL(ed.path, import.meta.url), 'utf8');
      expect(src, `${ed.path} live merge`).toMatch(ed.livePattern);
      const pickerMatch = src.match(/<PackThumbPicker[\s\S]*?\/>/);
      expect(pickerMatch, `${ed.path} PackThumbPicker`).not.toBeNull();
      const tag = pickerMatch![0];
      expect(tag, `${ed.path} packName`).toContain('packName=');
      expect(tag, `${ed.path} isPrivate`).toContain('isPrivate=');
      if (ed.emoji) expect(tag, `${ed.path} packEmoji`).toContain('packEmoji=');
    }
  });
});
