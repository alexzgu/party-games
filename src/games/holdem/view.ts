// Privacy-strict views for Texas Hold'em: each player receives only their own 2 hole cards;
// spectators and the table never see hidden hole cards or the remaining deck.
import type { Card } from '../../lib/cards/deck';
import { leaderPid } from '../../lib/room/roles';
import { evaluateBest } from './eval';
import * as L from './logic';

export type Seat = {
  pid: string;
  name: string;
  chips: number;
  bet: number;
  dealer?: true;
  folded?: true;
  allin?: true;
  out?: true;
  watching?: true;
  /** Revealed hole cards at showdown (only for non-folded contenders when not won by fold). */
  revealed?: [Card, Card];
};

export type View = {
  id: string;
  phase: L.Phase;
  at: number;
  left: number | null;
  total: number;
  paused: boolean;
  handNum: number;
  street: L.Street;
  pot: number;
  currentBet: number;
  minRaise: number;
  /** The small blind now, and in how many hands it doubles (absent: it stays). */
  blind: number;
  risesIn?: number;
  board: Card[];
  players: Seat[];
  turn?: string;
  showdown?: L.Showdown;
  log: L.Event[];
  /** Current host player id (oldest active human player), if any. */
  hostPid?: string;
  /** Number of connected spectator screens. */
  spectators?: number;
  /** True when this view is for a read-only spectator screen (no private hole cards). */
  spectator?: true;
  // This phone only:
  /** Its own 2 hole cards (only while dealt in this hand). */
  hole?: [Card, Card];
  /** Live hint of this player's current best hand once community cards are out. */
  handLabel?: string;
  raiseLocked?: true;
};

function seat(g: L.Game, p: L.Player): Seat {
  const dealerPid = g.dealerIdx >= 0 ? g.roster[g.dealerIdx] : undefined;
  const s: Seat = {
    pid: p.pid,
    name: p.name,
    chips: L.stack(g, p.pid),
    bet: g.bets[p.pid] ?? 0,
  };
  if (dealerPid === p.pid && g.phase !== 'lobby') s.dealer = true;
  if (!L.isActive(g, p.pid)) s.out = true;
  else if (g.phase !== 'lobby' && !g.seats.includes(p.pid)) s.watching = true;
  else if (g.phase === 'bet' && g.folded.includes(p.pid)) s.folded = true;
  else if (g.phase === 'bet' && s.chips === 0 && (g.contrib[p.pid] ?? 0) > 0) s.allin = true;
  if (g.phase === 'showdown' && g.showdown && !g.showdown.byFold) {
    const row = g.showdown.rows.find((r) => r.pid === p.pid);
    if (row?.cards) s.revealed = row.cards;
  }
  return s;
}

function table(g: L.Game): L.Player[] {
  if (g.phase === 'lobby') return L.active(g);
  if (g.phase === 'over') return L.standings(g);
  const byPid = (pid: string) => g.players.find((p) => p.pid === pid)!;
  return [...g.roster.map(byPid), ...L.active(g).filter((p) => !g.roster.includes(p.pid))];
}

export function view(g: L.Game, now: number, pid?: string, opts?: { spectator?: boolean; spectators?: number; online?: ReadonlySet<string> }): View {
  const v: View = {
    id: g.id,
    phase: g.phase,
    at: g.at,
    left: L.left(g, now),
    total: g.phase === 'bet' ? g.settings.seconds * 1000 : g.phase === 'showdown' ? L.SHOWDOWN_MS : 0,
    paused: g.paused !== null,
    handNum: g.handNum,
    street: g.street,
    pot: L.potTotal(g),
    currentBet: g.currentBet,
    minRaise: g.minRaise,
    blind: L.blindAt(g.settings, g.handNum),
    ...(g.settings.rise && g.phase !== 'lobby' ? { risesIn: g.settings.rise - ((g.handNum - 1) % g.settings.rise) } : {}),
    board: [...g.board],
    players: table(g).map((p) => seat(g, p)),
    log: g.log,
  };
  const leader = leaderPid(g.players, g.kicked, undefined, opts?.online);
  if (leader) v.hostPid = leader;
  if (opts?.spectators) v.spectators = opts.spectators;
  if (opts?.spectator) v.spectator = true;
  if (g.phase === 'bet' && g.turn) v.turn = g.turn;
  if ((g.phase === 'showdown' || g.phase === 'over') && g.showdown) v.showdown = g.showdown;
  if (pid && !opts?.spectator && (g.phase === 'bet' || g.phase === 'showdown') && g.holes[pid]) {
    v.hole = g.holes[pid];
    if (g.turn === pid && !L.canRaise(g, pid)) v.raiseLocked = true;
    if (g.board.length >= 3) v.handLabel = evaluateBest([...g.holes[pid], ...g.board]).label;
  }
  return v;
}
