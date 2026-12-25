// Where Sweet Tooth keeps its last mode and best scores (localStorage via lib/storage).
import { load, save } from '../../lib/storage';
import { MODES, type Mode } from './match';

const MODE = 'sweet:mode', BEST = 'sweet:best';

export const loadMode = (): Mode => { const m = load<unknown>(MODE, null); return MODES.find((x) => x === m) ?? 'moves'; };
export const saveMode = (m: Mode): void => save(MODE, m);

const bests = (): Partial<Record<Mode, number>> => {
  const raw = load<Record<string, unknown> | null>(BEST, null);
  return Object.fromEntries(MODES.flatMap((m) => { const n = raw?.[m]; return Number.isInteger(n) && (n as number) > 0 ? [[m, n]] : []; }));
};
/** A duel has none. */
export const loadBest = (m: Mode): number => bests()[m] ?? 0;
export function recordBest(m: Mode, score: number): boolean {
  if (m === 'duel' || score <= loadBest(m)) return false;
  save(BEST, { ...bests(), [m]: score });
  return true;
}
