// Where Jaywalkers keeps its last mode and best scores (localStorage via lib/storage).
import { load, save } from '../../lib/storage';
import { MODES, type Mode } from './state';

const MODE_KEY = 'cross:mode';
/** Rows; `cross:best` held crossings, from when the game went back and forth. */
const BEST_KEY = 'cross:rows';

export function loadMode(): Mode {
  const m = load<unknown>(MODE_KEY, null);
  return MODES.find((x) => x === m) ?? 'solo';
}
export const saveMode = (m: Mode): void => save(MODE_KEY, m);

const bests = (): Record<string, number> => {
  const raw = load<unknown>(BEST_KEY, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) >= 0));
};
/** Most rows in one run; Versus has none. */
export const loadBest = (m: Mode): number => bests()[m] ?? 0;

/** Keeps `score` if it beats the mode's best; says whether it did. */
export function recordBest(m: Mode, score: number): boolean {
  if (m === 'versus' || score <= loadBest(m)) return false;
  save(BEST_KEY, { ...bests(), [m]: score });
  return true;
}
