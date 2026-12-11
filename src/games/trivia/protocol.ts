// Tie answers and leader commands to the phase shown on the sending device.
import type { Choice } from './state';

export type HostCmd = 'start' | 'pause' | 'skip' | 'rematch';
export type ToHost = { t: 'answer'; at: number; n: number; choice: Choice } | { t: 'host'; cmd: HostCmd; at: number };

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;
const isChoice = (x: unknown): x is Choice => x === 0 || x === 1 || x === 2 || x === 3;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'host' && (m.cmd === 'start' || m.cmd === 'pause' || m.cmd === 'skip' || m.cmd === 'rematch')
    && typeof m.at === 'number' && Number.isSafeInteger(m.at) && m.at >= 0) {
    return { t: 'host', cmd: m.cmd, at: m.at };
  }
  if (m.t !== 'answer' || !whole(m.at) || !whole(m.n) || !isChoice(m.choice)) return null;
  return { t: 'answer', at: m.at, n: m.n, choice: m.choice };
}
