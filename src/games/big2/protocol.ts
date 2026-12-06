// The messages a phone sends the host: a play (the cards it puts down), a pass, or (when this
// phone is the current host) a host control command. `at` ties plays/passes to the turn it was
// meant for, so one that arrives late counts for nothing.
import { HAND_SIZE } from './state';
import { isCard, type Card } from '../../lib/cards/deck';

export type HostCmd = 'start' | 'pause' | 'skip' | 'rematch';
const HOST_CMDS: readonly HostCmd[] = ['start', 'pause', 'skip', 'rematch'];

export type ToHost =
  | { t: 'play'; at: number; cards: Card[] }
  | { t: 'pass'; at: number }
  | { t: 'host'; cmd: HostCmd };

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'host') {
    return typeof m.cmd === 'string' && HOST_CMDS.includes(m.cmd as HostCmd) ? { t: 'host', cmd: m.cmd as HostCmd } : null;
  }
  if (!whole(m.at)) return null;
  if (m.t === 'pass') return { t: 'pass', at: m.at };
  if (m.t !== 'play' || !Array.isArray(m.cards) || !m.cards.length || m.cards.length > HAND_SIZE || !m.cards.every(isCard)) return null;
  return { t: 'play', at: m.at, cards: [...m.cards] };
}
