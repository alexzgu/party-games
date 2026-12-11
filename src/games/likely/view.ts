// What the host screen and each phone are sent. Nobody is ever sent who voted for whom: the host
// screen and the phones learn who has voted, and at the reveal only how many votes each player got.
// No view carries another player's score before the end either, since a point is a vote for the top.
import * as L from './logic';

export type Seat = { pid: string; name: string };
export type View = {
  spectator?: boolean;
  hostPid?: string | null;
  canStart?: boolean;
  phase: L.Phase; at: number; left: number | null; total: number; paused: boolean;
  /** The prompt in play (from 1) and how many this game has (at the end: how many it asked). */
  n: number; count: number;
  /** The reveal: the next step ends the game. */
  last?: boolean;
  /** The players in the game, in seat order. */
  players: Seat[];
  prompt?: string;
  /** Voting: who has tapped (never whom; a tap for someone who left since still shows as voted). */
  voted?: string[];
  /** The reveal: votes per player and the top-voted. */
  tally?: L.Tally;
  /** The end: everyone's points, highest first, and what was asked. */
  standings?: L.Scored[];
  results?: L.Past[];
  /** This phone only: whom it voted for on the prompt in play (while that vote counts), and its own points. */
  mine?: string;
  score?: number;
};

function own(g: L.Game, pid: string): Partial<View> {
  if (!L.isActive(g, pid)) return {};
  const mine = g.phase === 'vote' ? L.pickOf(g, pid) : g.phase === 'reveal' ? L.tapOf(g, pid) : undefined;
  return { score: L.scoreOf(g, pid), ...(mine === undefined ? {} : { mine }) };
}

export function view(g: L.Game, now: number, pid?: string): View {
  const r = g.round;
  const playing = g.phase === 'vote' || g.phase === 'reveal';
  const v: View = {
    phase: g.phase, at: g.at, left: L.left(g, now), paused: g.paused !== null,
    total: g.phase === 'vote' ? g.settings.seconds * 1000 : g.phase === 'reveal' ? L.REVEAL_MS : 0,
    n: r?.n ?? 0, count: g.phase === 'lobby' ? g.settings.count : g.phase === 'over' ? g.results.length : g.prompts.length,
    players: L.active(g).map(({ pid: id, name }) => ({ pid: id, name })),
  };
  if (r && playing) v.prompt = r.prompt;
  if (r && g.phase === 'vote') v.voted = L.active(g).filter((p) => L.tapOf(g, p.pid) !== undefined).map((p) => p.pid);
  if (r?.tally && g.phase === 'reveal') Object.assign(v, { tally: r.tally, last: L.lastStep(g) });
  if (g.phase === 'over') Object.assign(v, { standings: L.standings(g), results: g.results });
  return pid ? { ...v, ...own(g, pid) } : v;
}
