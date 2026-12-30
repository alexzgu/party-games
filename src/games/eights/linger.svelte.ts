import { suitOf } from '../../lib/cards/deck';
import type { View } from './view';

/** How long a deal's winning last play stays on the table before the result appears. */
export const LINGER_MS = 1400;

/**
 * Holds the winning play on the table for a brief beat before showing DealResult/Standings,
 * so everyone sees the last card land. Use inside a `$derived`.
 */
export function lingering(): <V extends View | null>(now: V, me?: string) => V {
  let before: View | null = null;
  let held: View | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = $state(0);

  return <V extends View | null>(now: V, me?: string): V => {
    void over;
    const was = before;
    before = now;
    const ended = now && (now.phase === 'result' || now.phase === 'over') ? now : null;
    if (!ended || (held && held.id !== ended.id)) {
      held = null;
      clearTimeout(timer);
      return now;
    }
    if (held) return held as V;
    const e = ended.log.findLast((x) => x.k === 'play');
    if (was?.phase !== 'turn' || was.id !== ended.id || e?.k !== 'play' || e.n <= (was.log.at(-1)?.n ?? 0)) {
      return now;
    }
    const nextPile = [...(was.pile ?? []), e.card].slice(-3);
    const removeOne = (cards: readonly number[], c: number) => {
      const i = cards.indexOf(c);
      return i < 0 ? [...cards] : [...cards.slice(0, i), ...cards.slice(i + 1)];
    };
    held = {
      ...was,
      log: ended.log,
      turn: undefined,
      top: e.card,
      pile: nextPile,
      suit: e.suit ?? suitOf(e.card),
      lastBy: e.by,
      pendingDraw: 0,
      drew: undefined,
      drawnCard: undefined,
      players: was.players.map((p) => (p.pid === e.by ? { ...p, cards: Math.max(0, p.cards - 1) } : p)),
      ...(was.hand ? { hand: e.by === me ? removeOne(was.hand, e.card) : was.hand } : {}),
    };
    timer = setTimeout(() => {
      held = null;
      over++;
    }, LINGER_MS);
    return held as V;
  };
}
