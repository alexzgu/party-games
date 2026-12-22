// Messages a phone sends the host in Texas Hold'em: betting actions (tied to turn `at`)
// or host control commands when this phone is the current host.
import { readTableControl, type TableControl } from '../../lib/room/table-control';

export type HostCmd = TableControl['cmd'];

export type BetMsg =
  | { t: 'fold'; at: number }
  | { t: 'check'; at: number }
  | { t: 'call'; at: number }
  | { t: 'raise'; at: number; to: number };

export type ToHost = BetMsg | TableControl;

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'host') return readTableControl(m);
  if (!whole(m.at)) return null;
  if (m.t === 'fold') return { t: 'fold', at: m.at };
  if (m.t === 'check') return { t: 'check', at: m.at };
  if (m.t === 'call') return { t: 'call', at: m.at };
  if (m.t === 'raise' && whole(m.to)) return { t: 'raise', at: m.at, to: m.to };
  return null;
}
