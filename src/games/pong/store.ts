// Where Paddle Battle keeps its last mode and longest rally (localStorage via lib/storage).
import { load, save } from '../../lib/storage';
import { MODES, type Mode } from './logic';

const MODE = 'pong:mode', RALLY = 'pong:rally';
export const loadMode = (): Mode => { const m = load<unknown>(MODE, null); return MODES.find((x) => x === m) ?? 'two'; };
export const saveMode = (m: Mode): void => save(MODE, m);
export const loadRally = (): number => { const n = load<unknown>(RALLY, 0); return Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0; };
export function recordRally(n: number): boolean {
  if (n <= loadRally()) return false;
  save(RALLY, n);
  return true;
}
