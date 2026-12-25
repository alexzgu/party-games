import { beforeEach, expect, it, vi } from 'vitest';
import { newBoard } from './logic';
import { moved, newMatch, scored } from './match';
import { loadGame, saveGame } from './store';

beforeEach(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
});

it.each(['moves', 'rush', 'duel'] as const)('brings a %s game back after a reload', (mode) => {
  const board = newBoard(), match = moved(scored(newMatch(mode), 90), false);
  saveGame({ board, match, seconds: 41.5 });
  const back = loadGame()!;
  expect(back.match).toEqual(match);
  expect(back.board.map((t) => t.kind)).toEqual(board.map((t) => t.kind));
  if (mode === 'rush') expect(back.seconds).toBe(41.5);
  saveGame(null);
  expect(loadGame()).toBeNull();
});
