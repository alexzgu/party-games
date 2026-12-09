import { describe, expect, it, vi } from 'vitest';
import { accepts, finish, formatDuration, isValidSeconds, makeDealer, mark, newRound, openPlay, parseDurationInput, score, stepDuration, toggle, type Round } from './round';
import { cleanLine } from './words';
import { makeBag } from '../../lib/bag';

describe('round results', () => {
  it('scores, toggles mis-tilts, and leaves the word on screen at the end out of the results', () => {
    let r: Round = { ...newRound(['x'], 60, true), current: 'Cat' };
    r = mark(r, true, 'Dog');
    r = mark(r, false, 'Owl');
    r = finish(r, 'time');
    expect(r.shown).toEqual([{ word: 'Cat', ok: true }, { word: 'Dog', ok: false }]);
    expect(r.current).toBeNull();
    expect(score(r.shown)).toBe(1);
    expect(score(toggle(r.shown, 1))).toBe(2);
    expect(r.phase).toBe('results');
  });
});

describe('opening play', () => {
  it('ends the round at once when the decks have no words', () => {
    const empty = makeDealer([{ id: 'e', name: 'E', emoji: '', blurb: '', words: [] }]);
    const opened = openPlay(newRound(['e'], 60, true), empty.next);
    expect(opened.out).toBe(true);
    expect(finish(opened.round, 'out')).toMatchObject({ phase: 'results', shown: [] });
  });

  it('deals the first word, and keeps a word already on screen after a reload', () => {
    expect(openPlay(newRound(['x'], 60, true), () => 'Cat').round.current).toBe('Cat');
    const r = { ...newRound(['x'], 60, true), current: 'Dog' };
    expect(openPlay(r, () => 'Cat')).toEqual({ round: r, out: false });
  });
});

describe('dealer', () => {
  it('never repeats a word within a round and runs dry when every word was shown', () => {
    const decks = [
      { id: 'a', name: 'A', emoji: '', blurb: '', words: ['One', 'Two', 'Shared'] },
      { id: 'b', name: 'B', emoji: '', blurb: '', words: ['shared', 'Three'] },
    ];
    const d = makeDealer(decks, ['Two']);
    const got: string[] = [];
    for (let w = d.next(); w; w = d.next()) got.push(w.toLowerCase());
    expect(got.sort()).toEqual(['one', 'shared', 'three']);
  });

  it('puts the word left on screen back in its deck, unseen, even after a reload', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) });
    try {
      const deck = { id: 'back', name: 'B', emoji: '', blurb: '', words: ['One', 'Two', 'Three'] };
      const unseen = () => makeBag('forehead:back', deck.words, (w) => w.trim().toLowerCase()).remaining;
      const dealer = makeDealer([deck]);
      const w = dealer.next()!;
      expect(unseen()).toBe(2);
      dealer.putBack(w);
      expect(unseen()).toBe(3);
      const before = makeDealer([deck]).next()!;
      makeDealer([deck], [before]).putBack(before); // dealt before a reload: the new dealer has no record of it
      expect(unseen()).toBe(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('cleanLine', () => {
  it('strips list markers and quotes and rejects chatter', () => {
    expect(cleanLine('1. "Moon Landing"')).toBe('Moon Landing');
    expect(cleanLine('- **Taylor Swift**')).toBe('Taylor Swift');
    expect(cleanLine('pumpkin spice latte')).toBe('Pumpkin Spice Latte');
    expect(cleanLine('Here are some great party words for you:')).toBeNull();
    expect(cleanLine('Movies: Titanic')).toBeNull();
    expect(cleanLine('A Very Long Item With Too Many Words')).toBeNull();
  });
});

describe('accepts', () => {
  it('takes only the input the players chose', () => {
    expect(accepts(newRound(['x'], 60, true, false), true)).toEqual({ tilt: true, tap: false });
    expect(accepts(newRound(['x'], 60, false, true), true)).toEqual({ tilt: false, tap: true });
    expect(accepts(newRound(['x'], 60, true, true), true)).toEqual({ tilt: true, tap: true });
  });

  it('takes taps in a tilt-only round when the phone cannot feel tilts', () => {
    expect(accepts(newRound(['x'], 60, true, false), false)).toEqual({ tilt: false, tap: true });
  });

  it('keeps taps for a round saved before the choice existed', () => {
    const { tap: _, ...old } = newRound(['x'], 60, true);
    expect(accepts(old, true)).toEqual({ tilt: true, tap: true });
  });
});

describe('round durations', () => {
  it('accepts only unlimited or whole custom seconds in range', () => {
    for (const value of [0, 5, 97, 10800]) expect(isValidSeconds(value)).toBe(true);
    for (const value of [-1, 4, 5.5, 10801, Infinity, NaN, null, '45']) expect(isValidSeconds(value)).toBe(false);
  });

  it('parses seconds, colon notation and unit notation', () => {
    for (const [raw, seconds] of Object.entries({
      '0': 0, '5': 5, '45': 45, '45s': 45, '2m30s': 150, '2:30': 150,
      '1h30m': 5400, '1:30:00': 5400, ' 1h 15m ': 4500, '3:00:00': 10800,
    })) expect(parseDurationInput(raw), raw).toBe(seconds);
    for (const raw of ['', ' ', '4', '5.5', '-20', '2:', '1:60', '1h2h', 'm', '10801', '3h1s']) {
      expect(parseDurationInput(raw), raw).toBeNull();
    }
  });

  it('formats short, long and unlimited durations', () => {
    expect([0, 45, 90, 120, 150, 3665].map(formatDuration)).toEqual(['∞', '45s', '90s', '2 min', '2:30', '1:01:05']);
  });

  it('steps in either direction through the time bands and clamps at the ends', () => {
    expect(stepDuration(0, 1)).toBe(15);
    expect(stepDuration(15, -1)).toBe(15);
    expect(stepDuration(30, 1)).toBe(45);
    expect(stepDuration(300, -1)).toBe(285);
    expect(stepDuration(300, 1)).toBe(360);
    expect(stepDuration(1800, -1)).toBe(1740);
    expect(stepDuration(1800, 1)).toBe(2100);
    expect(stepDuration(10799, 1)).toBe(10800);
  });

  it('keeps an unlimited round JSON-safe and distinguishes manual completion from exhaustion', () => {
    const { round } = openPlay(newRound(['x'], 0, false), () => 'Cat');
    const restored: Round = JSON.parse(JSON.stringify(round));
    expect(restored).toMatchObject({ seconds: 0, remainingMs: 0, current: 'Cat' });
    expect(finish(restored, 'done')).toMatchObject({ phase: 'results', ended: 'done', current: null, shown: [] });
    const exhausted = mark(restored, true, null);
    expect(finish(exhausted, 'out')).toMatchObject({ ended: 'out', shown: [{ word: 'Cat', ok: true }] });
  });
});

describe('showImages', () => {
  it('shows card pictures by default, keeps the choice through play, and treats older rounds as showing them', () => {
    expect(newRound(['x'], 60, true).showImages).toBe(true);
    const off = newRound(['x'], 60, true, true, false);
    expect(off.showImages).toBe(false);
    const played = finish(mark(openPlay(off, () => 'Cat').round, true, 'Dog'), 'time');
    expect(played.showImages).toBe(false);
    const { showImages: _, ...old } = newRound(['x'], 60, true);
    expect((old as Round).showImages !== false).toBe(true);
  });
});
