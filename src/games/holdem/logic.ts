// Pure Texas Hold'em game rules: seating, blinds, betting streets, side pots, showdown,
// timeouts, and rematch.
import { shuffledDeck, type Card } from '../../lib/cards/deck';
import * as S from '../../lib/room/seating';
import { evaluateBest } from './eval';
import {
  active, blindAt, canStart, enter, isActive, LOG_SIZE, MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, newGame, note,
  potTotal, SHOWDOWN_MS, stack, standings,
  type Game, type NewEvent, type Settings, type ShowdownRow, type Street,
} from './state';

export * from './state';

export type Move =
  | { t: 'fold' }
  | { t: 'check' }
  | { t: 'call' }
  | { t: 'raise'; to: number };

const STREET_ORDER: readonly Street[] = ['preflop', 'flop', 'turn', 'river'];

/** Joins a player in the lobby, or lets a returning player back in. */
export const join = (g: Game, pid: string, rawName: string, online: ReadonlySet<string>): S.Joined<Game> =>
  S.join(g, pid, rawName, online, MAX_PLAYERS, NAME_MAX);

/** First funded active seat clockwise from `fromIdx` in `seats` (or -1). */
function nextInSeats(g: Game, seats: readonly string[], fromIdx: number, pred: (pid: string) => boolean): string | null {
  if (!seats.length) return null;
  for (let i = 1; i <= seats.length; i++) {
    const pid = seats[(fromIdx + i) % seats.length];
    if (pred(pid)) return pid;
  }
  return null;
}

const canAct = (g: Game, pid: string): boolean =>
  isActive(g, pid) && !g.folded.includes(pid) && stack(g, pid) > 0;

const needsAct = (g: Game, pid: string): boolean =>
  canAct(g, pid) && (!g.acted.includes(pid) || (g.bets[pid] ?? 0) < g.currentBet);

/** A short all-in can require another action without restoring the right to raise. */
export const canRaise = (g: Game, pid: string): boolean =>
  !g.acted.includes(pid) && g.seats.some((other) => other !== pid && canAct(g, other));

function turnMs(g: Game): number | undefined {
  return g.settings.seconds > 0 ? g.settings.seconds * 1000 : undefined;
}

/** Starts the game from the lobby: gives every active player their starting stack and deals hand 1. */
export function start(g: Game, now: number, rand: () => number = Math.random): Game {
  if (!canStart(g)) return g;
  const roster = active(g).map((p) => p.pid);
  const chips: Record<string, number> = {};
  for (const pid of roster) chips[pid] = g.settings.chips;
  const base: Game = { ...g, roster, chips, handNum: 0, dealerIdx: -1, showdown: null };
  return dealHand(base, now, rand);
}

/** Starts a fresh rematch with the same players still in the room; the removed stay out, whoever left may join anew. */
export function rematch(g: Game, id: string, settings: Settings): Game {
  const fresh = newGame(id, g.code, settings);
  return { ...fresh, at: g.at + 1, players: active(g).slice(0, MAX_PLAYERS), kicked: g.kicked.filter((x) => !g.left.includes(x)) };
}

/** Deals the next hand, or ends the game if fewer than 2 active players have chips left. */
export function dealHand(g: Game, now: number, rand: () => number = Math.random): Game {
  const funded = g.roster.filter((pid) => isActive(g, pid) && stack(g, pid) > 0);
  if (funded.length < MIN_PLAYERS) {
    return enter({ ...g, seats: funded, turn: null, board: g.board }, 'over', now);
  }

  // Advance dealer button clockwise along `roster` to the next funded seat
  let nextDealerRosterIdx = 0;
  if (g.dealerIdx < 0) {
    nextDealerRosterIdx = g.roster.indexOf(funded[0]);
  } else {
    for (let i = 1; i <= g.roster.length; i++) {
      const idx = (g.dealerIdx + i) % g.roster.length;
      if (funded.includes(g.roster[idx])) { nextDealerRosterIdx = idx; break; }
    }
  }
  const dealerPid = g.roster[nextDealerRosterIdx];
  const dSeat = funded.indexOf(dealerPid);

  const deck = shuffledDeck(rand);
  const holes: Record<string, [Card, Card]> = {};
  let cursor = 0;
  for (const pid of funded) {
    holes[pid] = [deck[cursor], deck[cursor + 1]];
    cursor += 2;
  }

  const chips = { ...g.chips };
  const bets: Record<string, number> = {};
  const contrib: Record<string, number> = {};
  const post = (pid: string, amt: number): number => {
    const paid = Math.min(amt, chips[pid] ?? 0);
    chips[pid] = (chips[pid] ?? 0) - paid;
    bets[pid] = (bets[pid] ?? 0) + paid;
    contrib[pid] = (contrib[pid] ?? 0) + paid;
    return paid;
  };

  // Heads-up: dealer posts SB, other posts BB; 3+: left of dealer posts SB, next posts BB
  const headsUp = funded.length === 2;
  const sbIdx = headsUp ? dSeat : (dSeat + 1) % funded.length;
  const bbIdx = (sbIdx + 1) % funded.length;
  const sbPid = funded[sbIdx];
  const bbPid = funded[bbIdx];
  const handNum = g.handNum + 1;
  const sbAmt = blindAt(g.settings, handNum);
  const bbAmt = sbAmt * 2;
  post(sbPid, sbAmt);
  post(bbPid, bbAmt);

  const currentBet = Math.max(bets[sbPid] ?? 0, bets[bbPid] ?? 0);
  const events: NewEvent[] = [
    { k: 'hand', hand: handNum },
    { k: 'blinds', sb: sbPid, bb: bbPid, amount: bbAmt },
  ];

  let next: Game = {
    ...g,
    seats: funded,
    chips,
    handNum,
    dealerIdx: nextDealerRosterIdx,
    street: 'preflop',
    board: [],
    deck: deck.slice(cursor),
    holes,
    bets,
    contrib,
    folded: [],
    acted: [],
    currentBet,
    minRaise: bbAmt,
    turn: null,
    showdown: null,
  };
  next = note(next, events);

  // If fewer than 2 players have chips left after blinds, run straight to showdown
  const able = funded.filter((pid) => canAct(next, pid));
  if (able.length < 2 && funded.every((pid) => (next.bets[pid] ?? 0) >= next.currentBet || stack(next, pid) === 0)) {
    return runoutToShowdown(next, now);
  }

  // First to act preflop: left of BB (in heads-up, that's SB/dealer)
  const firstTurn = nextInSeats(next, funded, bbIdx, (pid) => needsAct(next, pid));
  if (!firstTurn) return runoutToShowdown(next, now);
  return enter({ ...next, turn: firstTurn }, 'bet', now, turnMs(next));
}

/** Settles the pot before the next hand can check whether the game is over. */
function resolveShowdown(g: Game, now: number, byFold: boolean): Game {
  const contenders = g.seats.filter((pid) => !g.folded.includes(pid));
  const chips = { ...g.chips };
  const pot = potTotal(g);

  if (byFold || contenders.length === 1) {
    const winPid = contenders[0];
    if (winPid) chips[winPid] = (chips[winPid] ?? 0) + pot;
    else for (const [pid, amount] of Object.entries(g.contrib)) chips[pid] = stack(g, pid) + amount;
    const rows: ShowdownRow[] = winPid ? [{ pid: winPid, won: pot, label: 'Won by fold' }] : [];
    const logged = note({ ...g, chips, turn: null, showdown: { pot, byFold: true, rows } }, [
      { k: 'win', winners: rows.map((r) => ({ pid: r.pid, amount: r.won, label: r.label })) },
    ]);
    return enter(logged, 'showdown', now, SHOWDOWN_MS);
  }

  // Evaluate each contender's best 5-card hand
  const ranks = new Map(contenders.map((pid) => [pid, evaluateBest([...g.holes[pid], ...g.board])]));

  // Build side-pot slices from positive contribution levels
  const levels = [...new Set(Object.values(g.contrib).filter((c) => c > 0))].sort((a, b) => a - b);
  const wonBy = new Map<string, number>();
  const dealerPid = g.roster[g.dealerIdx];
  const dSeat = Math.max(0, g.seats.indexOf(dealerPid));
  // Clockwise order starting left of dealer (for odd-chip tie breaks)
  const oddOrder = g.seats.map((_, i) => g.seats[(dSeat + 1 + i) % g.seats.length]);

  let prev = 0;
  for (const lvl of levels) {
    const amount = lvl - prev;
    prev = lvl;
    const contributors = Object.keys(g.contrib).filter((pid) => g.contrib[pid] >= lvl);
    const slice = amount * contributors.length;
    const eligible = contenders.filter((pid) => (g.contrib[pid] ?? 0) >= lvl);
    if (!eligible.length) {
      for (const pid of contributors) chips[pid] = (chips[pid] ?? 0) + amount;
      continue;
    }
    const bestScore = Math.max(...eligible.map((pid) => ranks.get(pid)!.score));
    const winners = oddOrder.filter((pid) => eligible.includes(pid) && ranks.get(pid)!.score === bestScore);
    const share = Math.floor(slice / winners.length);
    let rem = slice - share * winners.length;
    for (const w of winners) {
      const extra = rem > 0 ? 1 : 0;
      if (rem > 0) rem--;
      wonBy.set(w, (wonBy.get(w) ?? 0) + share + extra);
    }
  }

  for (const [pid, amt] of wonBy) chips[pid] = (chips[pid] ?? 0) + amt;

  const rows: ShowdownRow[] = contenders
    .map((pid) => ({
      pid,
      won: wonBy.get(pid) ?? 0,
      label: ranks.get(pid)!.label,
      cards: g.holes[pid],
    }))
    .sort((a, b) => b.won - a.won || ranks.get(b.pid)!.score - ranks.get(a.pid)!.score);

  const winners = rows.filter((r) => r.won > 0).map((r) => ({ pid: r.pid, amount: r.won, label: r.label }));
  const logged = note({ ...g, chips, turn: null, showdown: { pot, byFold: false, rows } }, [{ k: 'win', winners }]);
  return enter(logged, 'showdown', now, SHOWDOWN_MS);
}

/** Deals any remaining community cards up to 5 and resolves showdown. */
function runoutToShowdown(g: Game, now: number): Game {
  const need = Math.max(0, 5 - g.board.length);
  const board = [...g.board, ...g.deck.slice(0, need)];
  const deck = g.deck.slice(need);
  return resolveShowdown({ ...g, board, deck, street: 'river', acted: [] }, now, false);
}

/** Advances to the next actor, next street, or showdown after a betting action. */
function advance(g: Game, fromPid: string, now: number): Game {
  const contenders = g.seats.filter((pid) => !g.folded.includes(pid));
  if (contenders.length <= 1) return resolveShowdown(g, now, true);

  const fromIdx = Math.max(0, g.seats.indexOf(fromPid));
  const nextTurn = nextInSeats(g, g.seats, fromIdx, (pid) => needsAct(g, pid));
  if (nextTurn) return enter({ ...g, turn: nextTurn }, 'bet', now, turnMs(g));

  // Street betting is complete
  const idx = STREET_ORDER.indexOf(g.street);
  if (idx >= STREET_ORDER.length - 1) return resolveShowdown(g, now, false);

  const ableToBet = contenders.filter((pid) => canAct(g, pid));
  if (ableToBet.length < 2) return runoutToShowdown(g, now);

  const nextStreet = STREET_ORDER[idx + 1];
  const dealCount = nextStreet === 'flop' ? 3 : 1;
  const board = [...g.board, ...g.deck.slice(0, dealCount)];
  const deck = g.deck.slice(dealCount);

  const dealerPid = g.roster[g.dealerIdx];
  const dSeat = Math.max(0, g.seats.indexOf(dealerPid));

  let next: Game = {
    ...g,
    street: nextStreet,
    board,
    deck,
    bets: {},
    acted: [],
    currentBet: 0,
    minRaise: blindAt(g.settings, g.handNum) * 2,
    turn: null,
  };
  next = note(next, [{ k: 'street', street: nextStreet }]);

  const firstTurn = nextInSeats(next, next.seats, dSeat, (pid) => needsAct(next, pid));
  if (!firstTurn) return runoutToShowdown(next, now);
  return enter({ ...next, turn: firstTurn }, 'bet', now, turnMs(next));
}

/** Applies a player's betting action on turn `at`. Returns `g` unchanged if invalid. */
export function act(g: Game, pid: string, at: number, move: Move, now: number): Game {
  if (g.phase !== 'bet' || g.paused !== null || g.at !== at || g.turn !== pid) return g;
  if (!canAct(g, pid)) return g;

  const myBet = g.bets[pid] ?? 0;
  const myStack = stack(g, pid);
  const toCall = Math.max(0, g.currentBet - myBet);

  if (move.t === 'fold') {
    const next = note({ ...g, folded: [...g.folded, pid], acted: [...g.acted, pid] }, [{ k: 'fold', by: pid }]);
    return advance(next, pid, now);
  }

  if (move.t === 'check') {
    if (toCall > 0) return g;
    const next = note({ ...g, acted: [...new Set([...g.acted, pid])] }, [{ k: 'check', by: pid }]);
    return advance(next, pid, now);
  }

  if (move.t === 'call') {
    if (toCall <= 0) return g;
    const paid = Math.min(toCall, myStack);
    const chips = { ...g.chips, [pid]: myStack - paid };
    const bets = { ...g.bets, [pid]: myBet + paid };
    const contrib = { ...g.contrib, [pid]: (g.contrib[pid] ?? 0) + paid };
    const next = note({ ...g, chips, bets, contrib, acted: [...new Set([...g.acted, pid])] }, [{ k: 'call', by: pid, amount: paid }]);
    return advance(next, pid, now);
  }

  // raise to `move.to` (total street bet)
  if (!canRaise(g, pid)) return g;
  const target = Math.floor(move.to);
  const maxTo = myBet + myStack;
  if (!Number.isFinite(target) || target <= g.currentBet || target > maxTo) return g;
  const isAllIn = target === maxTo;
  const minTarget = g.currentBet + g.minRaise;
  if (!isAllIn && target < minTarget) return g;

  const paid = target - myBet;
  const chips = { ...g.chips, [pid]: myStack - paid };
  const bets = { ...g.bets, [pid]: target };
  const contrib = { ...g.contrib, [pid]: (g.contrib[pid] ?? 0) + paid };
  const raiseBy = target - g.currentBet;
  const minRaise = raiseBy >= g.minRaise ? raiseBy : g.minRaise;
  const next = note(
    { ...g, chips, bets, contrib, currentBet: target, minRaise, acted: raiseBy < g.minRaise ? [...g.acted, pid] : [pid] },
    [{ k: 'raise', by: pid, to: target, ...(isAllIn ? { allin: true as const } : {}) }],
  );
  return advance(next, pid, now);
}

/** Auto-advances a timed-out turn (checks if free, else folds) or deals the next hand after showdown. */
export function step(g: Game, now: number, rand: () => number = Math.random): Game {
  if (g.phase === 'showdown') return dealHand(g, now, rand);
  if (g.phase !== 'bet' || !g.turn) return g;
  const pid = g.turn;
  const toCall = Math.max(0, g.currentBet - (g.bets[pid] ?? 0));
  return act(g, pid, g.at, toCall === 0 ? { t: 'check' } : { t: 'fold' }, now);
}

export function tick(g: Game, now: number, rand: () => number = Math.random): Game {
  if (g.paused !== null || g.deadline === null || now < g.deadline) return g;
  return step(g, now, rand);
}

function out(g: Game, pid: string, now: number): Game {
  let next: Game = note(g, [{ k: 'gone', by: pid }]);
  if (next.phase === 'bet' && next.seats.includes(pid) && !next.folded.includes(pid)) {
    next = { ...next, folded: [...next.folded, pid], acted: [...next.acted, pid] };
    const contenders = next.seats.filter((p) => !next.folded.includes(p));
    if (contenders.length <= 1) return resolveShowdown(next, now, true);
    if (next.turn === pid) return advance(next, pid, now);
  }
  // All-in contenders have their chips in the pot. Only check stacks after settlement.
  if (next.phase === 'bet') return next;
  const funded = next.roster.filter((p) => isActive(next, p) && stack(next, p) > 0);
  if (funded.length < MIN_PLAYERS && next.phase !== 'showdown') {
    return enter({ ...next, turn: null }, 'over', now);
  }
  return next;
}

export const leave = (g: Game, pid: string, now: number): Game => S.leave(g, pid, (x) => out(x, pid, now));
export const kick = (g: Game, pid: string, now: number): Game => S.kick(g, pid, (x) => out(x, pid, now));

export { LOG_SIZE, standings };
