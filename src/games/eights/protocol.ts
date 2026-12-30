// Messages a phone sends the host: play a card (with optional suit for a Wild 8), draw, pass
// (after drawing a playable card), or a host control command when this phone is the current leader.
import { isCard, type Card, type Suit } from '../../lib/cards/deck';
import { readTableControl, type TableControl } from '../../lib/room/table-control';
import { isSuit } from './state';

export type HostCmd = TableControl['cmd'];

export type ToHost =
  | { t: 'play'; at: number; card: Card; suit?: Suit }
  | { t: 'draw'; at: number }
  | { t: 'pass'; at: number }
  | TableControl;

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'host') return readTableControl(m);
  if (!whole(m.at)) return null;
  if (m.t === 'draw') return { t: 'draw', at: m.at };
  if (m.t === 'pass') return { t: 'pass', at: m.at };
  if (m.t !== 'play' || !isCard(m.card)) return null;
  if (m.suit !== undefined && !isSuit(m.suit)) return null;
  return m.suit !== undefined ? { t: 'play', at: m.at, card: m.card, suit: m.suit } : { t: 'play', at: m.at, card: m.card };
}
