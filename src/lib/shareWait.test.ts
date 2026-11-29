// A pack editor's Share waits while the editor holds anything not in storage (shareWait.ts):
// an edit open, or a change a save could not store, until that change itself is stored or the
// pack is shown as saved again. Fake storage only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customDecks, customSpectra, type SpectrumPack, type WordDeck } from './content';
import { packWrites } from './packWrites.svelte';
import { NO_ROOM } from './packfile';
import { FINISH_EDITING, heldShare, shareWait, shareWaitNow, waitNote } from './shareWait';

let full = false;
beforeEach(() => {
  const mem = new Map<string, string>();
  full = false;
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error('full'); mem.set(k, v); }, removeItem: (k: string) => mem.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const scale = (left: string) => ({ left, right: 'Hot' });
const saved = () => customSpectra.all().find((p) => p.id === 'my-scales')!;

describe('Share in a pack editor', () => {
  it('waits while an edit is open, and not once it is closed', () => {
    const pack: SpectrumPack = { id: 'my-scales', name: 'Scales', blurb: '', cards: [scale('Cold')] };
    expect(customSpectra.put(pack)).toBe(true);
    expect(shareWaitNow('dial', { editing: true, shown: saved(), failed: false })).toBe('editing');
    expect(shareWaitNow('dial', { editing: false, shown: saved(), failed: false })).toBe('');
  });

  it('still waits after a failed edit when a rename then saves, until the pack is shown as saved', () => {
    expect(customSpectra.put({ id: 'my-scales', name: 'Scales', blurb: '', cards: [scale('Cold')] })).toBe(true);
    // The scale's edit finds no room: its form stays open with the replacement.
    full = true;
    expect(customSpectra.put({ ...saved(), cards: [scale('Freezing')] })).toBe(false);
    expect(shareWaitNow('dial', { editing: true, shown: saved(), failed: true })).toBe('noRoom');
    // A rename saves; the form still holds the scale that was never stored.
    full = false;
    expect(customSpectra.put({ ...saved(), name: 'Renamed' })).toBe(true);
    expect(shareWaitNow('dial', { editing: true, shown: saved(), failed: false })).toBe('editing');
    // Discarded (or reloaded): the screen shows the pack as saved.
    expect(shareWaitNow('dial', { editing: false, shown: saved(), failed: false })).toBe('');
  });

  it('is read again after every save that stored something (packWrites)', () => {
    const before = packWrites();
    expect(customDecks.put({ id: 'my-deck', name: 'Deck', emoji: '🎉', blurb: '', words: ['Pizza'] })).toBe(true);
    expect(packWrites()).toBe(before + 1);
    full = true;
    expect(customDecks.put({ id: 'my-deck', name: 'Deck', emoji: '🎉', blurb: '', words: ['Tacos'] })).toBe(false);
    expect(packWrites()).toBe(before + 1);
  });

  it('waits while a change bound on screen is not the one saved, whatever was saved after it', () => {
    const deck: WordDeck = { id: 'my-deck', name: 'Deck', emoji: '🎉', blurb: '', words: ['Pizza'] };
    expect(customDecks.put(deck)).toBe(true);
    const stored = customDecks.all()[0];
    const shown = { ...stored, name: 'Renamed', words: ['Pizza', 'Tacos'] };
    // Only the name reached storage: the word on screen did not.
    const renamed = { ...stored, name: 'Renamed' };
    expect(shareWait('forehead', { editing: false, shown, stored: renamed, failed: false })).toBe('editing');
    expect(shareWait('forehead', { editing: false, shown: renamed, stored: renamed, failed: true })).toBe('');
    // A pack not saved as the player's own has no Share to wait.
    expect(shareWait('forehead', { editing: true, shown, stored: undefined, failed: false })).toBe('');
  });
});

describe('A share asked for while Share waits', () => {
  it('says why under the button only once the player asked; no room always', () => {
    expect(waitNote('editing', false)).toBe('');
    expect(waitNote('editing', true)).toBe(FINISH_EDITING);
    expect(waitNote('noRoom', false)).toBe(NO_ROOM);
    expect(waitNote('', true)).toBe('');
  });

  it('is held while the edit is open, sent once it ends, dropped for another pack', () => {
    expect(heldShare(null, 'my-deck', 'editing')).toBe('none');
    expect(heldShare('my-deck', 'my-deck', 'editing')).toBe('hold');
    expect(heldShare('my-deck', 'my-deck', 'noRoom')).toBe('hold');
    expect(heldShare('my-deck', 'my-deck', '')).toBe('send');
    expect(heldShare('my-deck', 'my-other', '')).toBe('drop');
  });
});
