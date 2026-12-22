import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { load, save } from './storage';
import { history, record } from './history';
import { resetGame } from './resetGame';

beforeEach(() => {
  const data: Record<string, string> = Object.create(null);
  vi.stubGlobal('localStorage', Object.assign(data, {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => { data[key] = value; },
    removeItem: (key: string) => { delete data[key]; },
  }));
});
afterEach(() => vi.unstubAllGlobals());

it('rejects mismatched containers but preserves untyped reads and merges saved preferences', () => {
  save('a', { value: 1 });
  save('b', [1]);
  expect(load('a', [])).toEqual([]);
  expect(load('b', { value: 0 })).toEqual({ value: 0 });
  expect(load('a', { value: 0, other: true })).toEqual({ value: 1, other: true });
  expect(load<unknown>('b', null)).toEqual([1]);
});

it('keeps healthy scores across a write when other records are unreadable', () => {
  save('history', {});
  expect(history()).toEqual([]);
  const good = { id: 'old', game: 'quick', at: 1, title: 'Maya won', scores: [{ name: 'Maya', score: 2 }], packs: [] };
  save('history', [null, {}, { ...good, scores: [null] }, { ...good, packs: {} }, good, { ...good, title: 'Duplicate' }, { ...good, id: 'bad', details: [42] }]);
  expect(history()).toEqual([good]);
  record({ game: 'quick', title: 'Sam won', scores: [], packs: [] });
  expect(history()[1]).toEqual(good);
});

it('initializes all stores together, ignoring bad packs without overwriting other games', async () => {
  const good = { id: 'mine', name: 'Food', blurb: '', words: ['Pasta'], emoji: '🍝', custom: true };
  save('custom:quick', {});
  save('custom:decks', [null, { ...good, words: [null] }, good, { ...good, id: 3 }, good]);
  save('custom:quiz', [{ ...good, categories: [{ name: 'Food', clues: [null] }] }]);
  const { customDecks, customQuick, customQuiz } = await import('./packs/stores');
  expect(customQuick.all()).toEqual([]);
  expect(customQuiz.saved()).toEqual([]);
  expect(customDecks.saved()).toEqual([good]);
  expect(customDecks.put({ ...good, id: 'new' })).toBe(true);
  expect(customDecks.all().map(p => p.id)).toEqual(['new', 'mine']);
  expect(load<unknown>('custom:quick', null)).toEqual({});
});

it('clears only the selected game, leaving custom content and other games alone', async () => {
  save('custom:decks', ['mine']);
  save('quick:players', ['Maya']);
  save('forehead:session', { rounds: [] });
  await resetGame('forehead');
  await resetGame('custom');
  expect(load('forehead:session', null)).toBeNull();
  expect(load('quick:players', [])).toEqual(['Maya']);
  expect(load('custom:decks', [])).toEqual(['mine']);
});
