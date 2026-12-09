// Explicit public projection. Never spread host state or a host round result into a view.
import type { Card } from '../../lib/cards/deck';
import { isBot } from '../../lib/room/bots';
import { leaderPid } from '../../lib/room/roles';
import { lettersFor, standings } from './labels';
import * as L from './logic';

export type Seat = {
  pid: string;
  name: string;
  bot?: true;
  away?: true;
  out?: true;
  watching?: true;
  locked: boolean;
  grabbed: boolean;
  grabOrder: number | null;
  score: number;
  misses: number;
  letters: string;
};

export type ResultView = Omit<L.RoundResult, 'hands'> & { revealed?: Card[] };

export type View = {
  id: string;
  phase: L.Phase;
  at: number;
  left: number | null;
  total: number;
  paused: boolean;
  round: number;
  rounds: number;
  deal: number;
  beat: number;
  spoons: number;
  opener: string | null;
  reason: L.GrabReason | null;
  players: Seat[];
  lastRound?: ResultView;
  hostPid?: string;
  spectator?: true;
  spectators?: number;
};

export type PlayerView = View & {
  you?: { hand: Card[]; picked: string | null; canOpen: boolean; grabbed: boolean };
};

type Options = { spectator?: boolean; spectators?: number; online?: ReadonlySet<string> };

export function view(g: L.Game, now: number): View;
export function view(g: L.Game, now: number, pid: string | undefined, opts?: Options, online?: ReadonlySet<string>): PlayerView;
export function view(g: L.Game, now: number, pid?: string, opts?: Options, online = opts?.online): PlayerView {
  const live = g.phase === 'passing' || g.phase === 'grab';
  const players = g.phase === 'lobby' ? L.active(g) : g.phase === 'over' ? standings(g) : g.players;
  const hostPid = leaderPid(g.players, g.kicked, undefined, online);
  const v: PlayerView = {
    id: g.id, phase: g.phase, at: g.at, left: L.left(g, now), paused: g.paused !== null,
    total: g.phase === 'passing' ? L.beatMs(g.settings) : g.phase === 'grab' ? L.grabMs(g.settings) : g.phase === 'result' ? L.RESULT_MS : 0,
    round: g.round, rounds: g.settings.rounds, deal: g.deal, beat: g.beat, spoons: L.spoonCount(g),
    opener: g.opener, reason: g.reason,
    players: players.map((p) => {
      const grabOrder = g.grabs.find((claim) => claim.pid === p.pid)?.rank ?? null;
      const misses = g.misses[p.pid] ?? 0;
      return {
        pid: p.pid, name: p.name, locked: Object.hasOwn(g.picks, p.pid),
        grabbed: grabOrder !== null, grabOrder, score: g.score[p.pid] ?? 0, misses, letters: lettersFor(misses),
        ...(isBot(p.pid) ? { bot: true } : {}),
        ...(online && !online.has(p.pid) && !L.reconnecting(g, now) ? { away: true } : {}),
        ...(!L.isActive(g, p.pid) ? { out: true } :
          g.phase !== 'lobby' && !g.seats.includes(p.pid) ? { watching: true } : {}),
      };
    }),
  };
  if (hostPid) v.hostPid = hostPid;
  if (opts?.spectator) v.spectator = true;
  if (opts?.spectators) v.spectators = opts.spectators;
  if (!live && g.lastRound && (g.phase === 'result' || g.phase === 'over')) {
    const { round, opener, reason, grabs, losers, hands } = g.lastRound;
    v.lastRound = { round, opener, reason, grabs, losers, ...(opener === null ? {} : { revealed: [...hands[opener]] }) };
  }
  if (live && pid && !opts?.spectator && L.isActive(g, pid) && Object.hasOwn(g.hands, pid)) {
    const hand = g.hands[pid];
    v.you = {
      hand: [...hand], picked: Object.hasOwn(g.picks, pid) ? String(g.picks[pid]) : null,
      canOpen: L.hasFourOfAKind(hand), grabbed: g.grabs.some((claim) => claim.pid === pid),
    };
  }
  return v;
}
