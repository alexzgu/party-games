// Messages a phone sends the host in Texas Hold'em: betting actions (tied to turn `at`)
// or host control commands when this phone is the current host.
export type HostCmd = 'start' | 'pause' | 'skip' | 'rematch';
const HOST_CMDS: readonly HostCmd[] = ['start', 'pause', 'skip', 'rematch'];

export type BetMsg =
  | { t: 'fold'; at: number }
  | { t: 'check'; at: number }
  | { t: 'call'; at: number }
  | { t: 'raise'; at: number; to: number };

export type ToHost = BetMsg | { t: 'host'; cmd: HostCmd };

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'host') {
    return typeof m.cmd === 'string' && HOST_CMDS.includes(m.cmd as HostCmd) ? { t: 'host', cmd: m.cmd as HostCmd } : null;
  }
  if (!whole(m.at)) return null;
  if (m.t === 'fold') return { t: 'fold', at: m.at };
  if (m.t === 'check') return { t: 'check', at: m.at };
  if (m.t === 'call') return { t: 'call', at: m.at };
  if (m.t === 'raise' && whole(m.to)) return { t: 'raise', at: m.at, to: m.to };
  return null;
}
