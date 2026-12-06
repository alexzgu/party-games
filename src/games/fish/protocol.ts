// The messages a phone sends the host: an ask (a rank from another player), or (when this phone
// is the current host) a host control command. `at` ties asks to the turn they were meant for.
import { isRank, type Rank } from '../../lib/cards/deck';

export type HostCmd = 'start' | 'pause' | 'skip' | 'rematch';
const HOST_CMDS: readonly HostCmd[] = ['start', 'pause', 'skip', 'rematch'];

export type ToHost =
  | { t: 'ask'; at: number; to: string; rank: Rank }
  | { t: 'host'; cmd: HostCmd };

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;
const PID = /^[\w-]{1,64}$/;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'host') {
    return typeof m.cmd === 'string' && HOST_CMDS.includes(m.cmd as HostCmd) ? { t: 'host', cmd: m.cmd as HostCmd } : null;
  }
  if (m.t !== 'ask' || !whole(m.at) || typeof m.to !== 'string' || !PID.test(m.to) || !isRank(m.rank)) return null;
  return { t: 'ask', at: m.at, to: m.to, rank: m.rank };
}
