import { classify } from './combos';
import type { View } from './view';

/** How long a deal's last play stays on the table before the result takes its place. */
export const LINGER_MS = 1500;

/**
 * What to show for each view as it comes: the view itself, except that the play that ends a deal
 * stays on the table for a moment first, so it is seen landing. Use inside a `$derived`.
 */
export function lingering(): <V extends View | null>(now: V) => V {
  let before: View | null = null, held: View | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  let over = $state(0);
  return <V extends View | null>(now: V): V => {
    void over;
    const was = before;
    before = now;
    const ended = now && (now.phase === 'result' || now.phase === 'over') ? now : null;
    if (!ended || (held && held.id !== ended.id)) { held = null; clearTimeout(timer); return now; }
    if (held) return held as V;
    const e = ended.log.findLast((x) => x.k === 'play');
    if (was?.phase !== 'turn' || was.id !== ended.id || e?.k !== 'play' || e.n <= (was.log.at(-1)?.n ?? 0)) return now;
    held = {
      ...was, log: ended.log, turn: undefined, first: undefined, table: { by: e.by, cards: e.cards, kind: classify(e.cards)!.kind },
      players: was.players.map((p) => (p.pid === e.by ? { ...p, cards: p.cards - e.cards.length } : p)),
      ...(was.hand ? { hand: was.hand.filter((c) => !e.cards.includes(c)) } : {}),
    };
    timer = setTimeout(() => { held = null; over++; }, LINGER_MS);
    return held as V;
  };
}
