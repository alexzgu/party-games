import type { View } from './view';

/** A player's name in a view. */
export const nameIn = (v: View) => (pid: string) => v.players.find((p) => p.pid === pid)?.name ?? 'A player who left';

export { shortNames } from '../../lib/room/names';

const votes = (n: number) => `${n} ${n === 1 ? 'vote' : 'votes'}`;

/** The reveal's headline: "Maya: 4 votes", "Maya & Sam: 2 votes each", or nobody. */
export function headline(v: View): string {
  const t = v.tally;
  if (!t || !t.top.length) return 'Nobody voted.';
  const n = t.counts[0].votes;
  return `${t.top.map(nameIn(v)).join(' & ')}: ${votes(n)}${t.top.length > 1 ? ' each' : ''}`;
}

/** One player's votes in words: "4 votes". */
export const voteCount = votes;
