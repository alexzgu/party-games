// Counting a Most Likely To vote, pure: only votes from and for players still in the game count.
import { active, isActive, type Game, type Tally } from './state';

/** Whom `pid` last tapped on the prompt in play, while `pid` is in the game (the one they tapped may have left since). */
export function tapOf(g: Game, pid: string): string | undefined {
  const votes = g.round?.votes ?? {};
  return isActive(g, pid) && Object.hasOwn(votes, pid) ? votes[pid] : undefined;
}

/** Whom `pid` voted for, while that vote counts (both still in the game), else undefined. */
export function pickOf(g: Game, pid: string): string | undefined {
  const to = tapOf(g, pid);
  return to !== undefined && isActive(g, to) ? to : undefined;
}

/** Every player still in the game with their votes, most first (seat order among equals), and the top-voted. */
export function tally(g: Game): Tally {
  const players = active(g);
  const votes = new Map(players.map((p) => [p.pid, 0]));
  for (const p of players) {
    const to = pickOf(g, p.pid);
    if (to !== undefined) votes.set(to, votes.get(to)! + 1);
  }
  const counts = players.map((p) => ({ pid: p.pid, votes: votes.get(p.pid)! })).sort((a, b) => b.votes - a.votes);
  const most = counts[0]?.votes ?? 0;
  return { counts, top: most ? counts.filter((c) => c.votes === most).map((c) => c.pid) : [] };
}

/** The players whose vote went to a top-voted player: a point each (*house*). */
export const scorers = (g: Game, t: Tally): string[] =>
  active(g).map((p) => p.pid).filter((pid) => { const to = pickOf(g, pid); return to !== undefined && t.top.includes(to); });
