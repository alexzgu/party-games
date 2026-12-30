// What the host screen and each phone are sent. Every player gets only their own hand (and own
// freshly drawn card when applicable); spectators get no hands at all. Nobody sees the face-down
// stock or buried discard cards.
import type { Card, Suit } from '../../lib/cards/deck';
import { leaderPid } from '../../lib/room/roles';
import * as L from './logic';

/** A player at the table. */
export type Seat = {
  pid: string;
  name: string;
  cards: number;
  /** Cumulative points won so far. */
  points: number;
  /** Dealt in, then removed or left. */
  out?: true;
  /** In the room but waiting for the next deal or game. */
  watching?: 'deal' | 'game';
};

export type View = {
  id: string;
  phase: L.Phase;
  at: number;
  left: number | null;
  total: number;
  paused: boolean;
  /** Current deal number (from 1). */
  deal: number;
  /** Target score to win (0 = single hand). */
  target: number;
  /** Whether action cards (2/J/Q) are enabled. */
  specials: boolean;
  /** How many deals have been scored. */
  scored: number;
  /** Lobby: room players; play: seat order + watchers; over: standings. */
  players: Seat[];
  turn?: string;
  /** Top face-up card on the discard pile. */
  top?: Card;
  /** Up to the last 3 discard cards (oldest first, top last) for visual stack depth. */
  pile?: Card[];
  /** Current suit to match (may differ from top card's suit after a Wild 8). */
  suit?: Suit;
  /** Who played the top card (absent right after deal flip). */
  lastBy?: string;
  /** Cards remaining in the face-down stock pile. */
  stock: number;
  /** Play direction: 1 = clockwise, -1 = counter-clockwise. */
  dir: 1 | -1;
  /** Active stacked +2 draw penalty (0 when none). */
  pendingDraw: number;
  /** True when the player on turn already drew 1 playable card and may play or pass. */
  drew?: true;
  /** Result and over: last deal's breakdown. */
  result?: L.Result;
  /** Recent events, oldest first. */
  log: L.Event[];
  /** Current host player id (oldest active human player), if any. */
  hostPid?: string;
  /** Number of connected spectator screens watching the table. */
  spectators?: number;
  /** True when this view is for a read-only spectator screen (no private hand). */
  spectator?: true;
  // Private to this player's phone only:
  /** This player's own hand, sorted by suit then rank with 8s on the right. */
  hand?: Card[];
  /** The card this player just drew when it is immediately playable. */
  drawnCard?: Card;
};

function seat(g: L.Game, p: L.Player): Seat {
  const s: Seat = { pid: p.pid, name: p.name, cards: L.hand(g, p.pid).length, points: L.total(g, p.pid) };
  if (!L.isActive(g, p.pid)) s.out = true;
  else if (g.phase !== 'lobby' && !g.seats.includes(p.pid)) s.watching = g.roster.includes(p.pid) ? 'deal' : 'game';
  return s;
}

function table(g: L.Game): L.Player[] {
  if (g.phase === 'lobby') return L.active(g);
  if (g.phase === 'over') return L.standings(g);
  const byPid = (pid: string) => g.players.find((p) => p.pid === pid)!;
  return [...g.roster.map(byPid), ...L.active(g).filter((p) => !g.roster.includes(p.pid))];
}

export function view(
  g: L.Game,
  now: number,
  pid?: string,
  opts?: { spectator?: boolean; spectators?: number; online?: ReadonlySet<string> },
): View {
  const v: View = {
    id: g.id,
    phase: g.phase,
    at: g.at,
    left: L.left(g, now),
    total: g.phase === 'turn' ? g.settings.seconds * 1000 : g.phase === 'result' ? L.RESULT_MS : 0,
    paused: g.paused !== null,
    deal: g.deal,
    target: g.settings.target,
    specials: g.settings.specials,
    scored: g.scored,
    players: table(g).map((p) => seat(g, p)),
    stock: g.stock.length,
    dir: g.dir,
    pendingDraw: g.pendingDraw,
    log: g.log,
  };

  const leader = leaderPid(g.players, g.kicked, undefined, opts?.online);
  if (leader) v.hostPid = leader;
  if (opts?.spectators) v.spectators = opts.spectators;
  if (opts?.spectator) v.spectator = true;

  if (g.phase === 'turn') {
    if (g.turn) v.turn = g.turn;
    const top = L.topDiscard(g);
    if (top !== undefined) {
      v.top = top;
      v.pile = g.discard.slice(-3);
      v.suit = g.activeSuit;
    }
    if (g.lastPlay) v.lastBy = g.lastPlay.by;
    if (g.drew) v.drew = true;
  }

  if ((g.phase === 'result' || g.phase === 'over') && g.result) v.result = g.result;

  if (pid && !opts?.spectator && g.phase === 'turn' && L.playing(g, pid)) {
    v.hand = L.sortHandEights(L.hand(g, pid));
    if (g.turn === pid && g.drew && g.drawnCard !== null) v.drawnCard = g.drawnCard;
  }
  return v;
}
