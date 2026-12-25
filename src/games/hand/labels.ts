import { HOUSE, HAND, type Settings } from './logic';
import type { View } from './view';

/** A player's name in a view, or the house's. */
export const nameIn = (v: View) => (pid: string) => pid === HOUSE ? 'The house' : v.players.find((p) => p.pid === pid)?.name ?? 'A player who left';

/** The rules a room changed, named: the settings row and the lobby. */
export const ruleNames = (s: Pick<Settings, 'hand' | 'each' | 'judges' | 'swap' | 'trade' | 'house' | 'blanks' | 'crown'>): string[] => [
  ...(s.hand !== HAND ? [`${s.hand} cards in hand`] : []), ...(s.each > 1 ? [`Up to ${s.each} answers each`] : []),
  ...(s.judges > 1 ? [`${s.judges} judges`] : s.judges ? [] : ['Everyone votes']), ...(s.crown && s.judges ? ['Winner judges next'] : []),
  ...(s.swap ? ['Free swap'] : []), ...(s.trade ? ['Trade point'] : []), ...(s.house ? ['House player'] : []), ...(s.blanks ? ['Blank cards'] : []),
];

/** "Maya", "Maya and Theo", "Maya, Theo and Sage". */
export const listed = (names: readonly string[]): string => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** Where a seat stands this phase, in words (never colour alone). */
export function seatStatus(v: View, pid: string, online?: ReadonlySet<string>): string {
  if (v.phase === 'lobby') return online && !online.has(pid) ? 'Away' : '';
  if (v.judges?.includes(pid)) return v.phase === 'judge' && v.judges.length > 1 && v.progress?.includes(pid) ? 'Picked' : 'Judge';
  if (v.phase === 'answer' && !v.answering?.includes(pid)) return 'Plays next prompt';
  if (v.progress?.includes(pid)) return v.phase === 'vote' ? 'Voted' : 'Played';
  if (online && !online.has(pid)) return 'Away';
  return v.phase === 'answer' ? 'Choosing' : '';
}
