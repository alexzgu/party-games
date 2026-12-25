// Messages a phone sends the host. `at` ties each to the phase it was meant for; a trade carries
// the player's trade count instead, so a re-sent one is done once.
import { BLANK_MAX } from './cards';
import { EACH, HAND_MAX } from './state';

export type HostCommand = 'start' | 'next' | 'pause' | 'resume' | 'rematch';
export type ToHost =
  | { t: 'host'; cmd: HostCommand; at: number }
  /** `n`: which of this player's answers to the prompt it is, from 0. */
  | { t: 'play'; at: number; n: number; cards: number[]; texts: string[] }
  /** No more answers from this player this round. */
  | { t: 'done'; at: number }
  /** The judge shows one answer large on the host. */
  | { t: 'spot'; at: number; i: number }
  | { t: 'pick'; at: number; i: number }
  | { t: 'vote'; at: number; i: number }
  /** `free`: the round's free swap, not a traded point. */
  | { t: 'trade'; n: number; cards: number[]; free: boolean };

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const ids = (x: unknown, max: number): x is number[] => Array.isArray(x) && x.length >= 1 && x.length <= max && x.every(whole);

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'trade') return whole(m.n) && ids(m.cards, HAND_MAX) ? { t: m.t, n: m.n, cards: m.cards, free: m.free === true } : null;
  if (m.t === 'host' && whole(m.at)) {
    const cmd = m.cmd;
    if (cmd === 'start' || cmd === 'next' || cmd === 'pause' || cmd === 'resume' || cmd === 'rematch') return { t: 'host', cmd, at: m.at };
    return null;
  }
  if (!whole(m.at) || m.at < 1) return null;
  const at = m.at;
  if ((m.t === 'spot' || m.t === 'pick' || m.t === 'vote') && whole(m.i)) return { t: m.t, at, i: m.i };
  if (m.t === 'done') return { t: m.t, at };
  const n = m.n ?? 0;
  if (m.t !== 'play' || !whole(n) || n >= Math.max(...EACH) || !ids(m.cards, 2) || !Array.isArray(m.texts) || m.texts.length !== m.cards.length) return null;
  if (!m.texts.every((s) => typeof s === 'string' && s.length <= BLANK_MAX)) return null;
  return { t: m.t, at, n, cards: m.cards, texts: m.texts as string[] };
}
