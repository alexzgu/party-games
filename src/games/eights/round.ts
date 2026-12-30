// A game of Last Card (Crazy Eights):
// - 2–5 players: 1 standard 52-card deck, 7 cards each.
// - 6–8 players: 2 shuffled 52-card decks, 5 cards each.
// - Flip top card to start discard pile; active suit starts as that card's suit (no opening penalty).
// - Match active suit or top rank, or play an 8 (Wild) and pick the next suit.
// - Optional action cards (settings.specials): 2 = +2 (stackable), J = Skip, Q = Reverse (Skip in 2P).
// - Draw 1 from stock (reshuffling discard under top card when empty); if drawn card is playable,
//   player may play right away or pass; otherwise turn advances immediately.
// - Empty your hand to win the deal and score points for cards left in opponents' hands
//   (8 = 50, A/J/Q/K = 10, 2–10 = face value). First to target (or single hand) wins!
import { deal, newDeck, rankOf, shuffledDeck, suitOf, type Card, type Suit } from '../../lib/cards/deck';
import { shuffle } from '../../lib/random';
import { active, isActive } from '../../lib/room/seating';
import { canPlayCard, fault, legalPlays } from './moves';
import {
  RESULT_MS, decksFor, enter, hand, handPoints, handSizeFor, newGame, note, playing, resume, topDiscard, total,
  type Game, type NewEvent, type Result, type Settings,
} from './state';

type Rand = () => number;

const inGame = (g: Game) => g.roster.filter((pid) => isActive(g, pid));

function makeDeck(playerCount: number, rand: Rand): Card[] {
  if (decksFor(playerCount) === 2) return shuffle([...newDeck(), ...newDeck()], rand);
  return shuffledDeck(rand);
}

/** Moves `steps` seats around `seats` from `pid` in direction `dir` (1 or -1). */
export function stepSeat(seats: readonly string[], pid: string, dir: 1 | -1, steps = 1): string {
  const n = seats.length;
  const i = seats.indexOf(pid);
  if (i < 0 || n === 0) return seats[0] ?? '';
  return seats[(((i + dir * steps) % n) + n) % n];
}

function turnOf(g: Game, pid: string, now: number, events: NewEvent[]): Game {
  const s = g.settings.seconds;
  return enter({ ...note(g, events), turn: pid }, 'turn', now, s ? s * 1000 : undefined);
}

const finish = (g: Game, now: number, events: NewEvent[] = []): Game =>
  enter({ ...note(g, events), turn: null, drew: false, drawnCard: null, pendingDraw: 0 }, 'over', now);

/**
 * Draws up to `count` cards from `stock`, reshuffling `discard` beneath the top card if needed.
 */
function drawFromStock(
  stock: readonly Card[],
  discard: readonly Card[],
  count: number,
  rand: Rand,
): { drawn: Card[]; stock: Card[]; discard: Card[]; reshuffled: boolean } {
  let s = [...stock];
  let d = [...discard];
  const drawn: Card[] = [];
  let reshuffled = false;

  for (let i = 0; i < count; i++) {
    if (s.length === 0) {
      if (d.length <= 1) break;
      const top = d[d.length - 1];
      s = shuffle(d.slice(0, -1), rand);
      d = [top];
      reshuffled = true;
    }
    const next = s.shift();
    if (next === undefined) break;
    drawn.push(next);
  }
  return { drawn, stock: s, discard: d, reshuffled };
}

/** Scores a finished deal (`out`: winner pid, or null if too few remained; `deadlock`: true if ended by impasse). */
function score(g: Game, out: string | null, now: number, events: NewEvent[], deadlock = false): Game {
  const dealt = g.roster.filter((p) => g.seats.includes(p) || p in g.gone);
  const rows = dealt.map((pid) => {
    const cards = g.seats.includes(pid) ? hand(g, pid).length : g.gone[pid].cards;
    const leftPoints = g.seats.includes(pid) ? handPoints(hand(g, pid)) : g.gone[pid].points;
    return { pid, cards, leftPoints, points: 0 };
  });

  const winnerRow = out ? rows.find((r) => r.pid === out) : undefined;
  if (winnerRow) {
    winnerRow.points = rows.reduce((sum, r) => (r.pid === winnerRow.pid ? sum : sum + r.leftPoints), 0);
  }

  const totals = { ...g.totals };
  for (const r of rows) totals[r.pid] = total(g, r.pid) + r.points;

  const result: Result = { out: out ?? '', ...(deadlock ? { deadlock: true as const } : {}), rows };
  const next: Game = {
    ...g,
    totals,
    result,
    scored: g.scored + 1,
    pendingDraw: 0,
    drew: false,
    drawnCard: null,
    stalePasses: 0,
  };

  const singleHand = g.settings.target === 0;
  const reachedTarget = g.settings.target > 0 && Object.values(totals).some((pts) => pts >= g.settings.target);
  if (singleHand || reachedTarget || inGame(g).length < 2) return finish(next, now, events);
  return enter({ ...note(next, events), turn: null }, 'result', now, RESULT_MS);
}

/** Breaks a rare stock-exhausted deadlock: active player with fewest hand points wins the deal. */
function scoreDeadlock(g: Game, now: number, events: NewEvent[]): Game {
  let winner = g.seats[0] ?? null;
  let best = Infinity;
  for (const pid of g.seats) {
    const pts = handPoints(hand(g, pid));
    if (pts < best) {
      best = pts;
      winner = pid;
    }
  }
  return score(g, winner, now, events, true);
}

/** Deals a fresh hand to all active players in the game. */
function dealOut(g: Game, now: number, rand: Rand): Game {
  const seats = inGame(g);
  if (seats.length < 2) return finish(g, now);
  const deck = makeDeck(seats.length, rand);
  const dealt = deal(deck, seats.length, handSizeFor(seats.length));
  const hands = Object.fromEntries(seats.map((p, i) => [p, dealt.hands[i]]));
  const top = dealt.rest[0];
  const stock = dealt.rest.slice(1);
  const activeSuit = suitOf(top);
  const dealNum = g.deal + 1;
  const starter = seats[(dealNum - 1) % seats.length];

  const next: Game = {
    ...g,
    seats,
    hands,
    gone: {},
    deal: dealNum,
    stock,
    discard: [top],
    activeSuit,
    dir: 1,
    pendingDraw: 0,
    drew: false,
    drawnCard: null,
    lastPlay: null,
    stalePasses: 0,
  };
  return turnOf(next, starter, now, [{ k: 'deal', deal: dealNum, top }]);
}

/** Starts a new game from the lobby; active players' order becomes the game's roster. */
export function start(g: Game, now: number, rand: Rand = Math.random): Game {
  const roster = active(g).map((p) => p.pid);
  const game: Game = {
    ...g,
    roster,
    totals: Object.fromEntries(roster.map((p) => [p, 0])),
    deal: 0,
    scored: 0,
    result: null,
    log: [],
    count: 0,
  };
  return dealOut(game, now, rand);
}

const onTurn = (g: Game, pid: string, at: number) =>
  g.phase === 'turn' && g.paused === null && g.at === at && g.turn === pid && playing(g, pid);

/**
 * Plays `card` from `pid`'s hand (with `suit` when playing a Wild 8).
 * Invalid moves return `g` unchanged.
 */
export function play(g: Game, pid: string, at: number, card: Card, suit: Suit | undefined, now: number): Game {
  if (!onTurn(g, pid, at)) return g;
  const top = topDiscard(g);
  if (top === undefined) return g;
  const held = hand(g, pid);
  const idx = held.indexOf(card);
  if (idx < 0) return g;
  if (fault(card, suit, top, g.activeSuit, g.pendingDraw, g.settings.specials, held.length === 1) !== null) return g;

  const rest = [...held.slice(0, idx), ...held.slice(idx + 1)];
  const r = rankOf(card);
  const nextSuit: Suit = r === 8 && suit ? suit : suitOf(card);
  const discard = [...g.discard, card];
  const specials = g.settings.specials;

  let dir = g.dir;
  let pendingDraw = 0;
  let steps = 1;
  let skipped: string | undefined;
  let reversed: true | undefined;

  if (rest.length > 0 && specials) {
    if (r === 2) {
      pendingDraw = g.pendingDraw + 2;
    } else if (r === 11) {
      skipped = stepSeat(g.seats, pid, dir, 1);
      steps = 2;
    } else if (r === 12) {
      dir = dir === 1 ? -1 : 1;
      reversed = true;
      if (g.seats.length === 2) {
        skipped = stepSeat(g.seats, pid, dir, 1);
        steps = 2;
      }
    }
  }

  const events: NewEvent[] = [
    {
      k: 'play',
      by: pid,
      card,
      ...(r === 8 && rest.length > 0 ? { suit: nextSuit } : {}),
      ...(pendingDraw > 0 ? { stack: pendingDraw } : {}),
      ...(skipped ? { skipped } : {}),
      ...(reversed ? { reversed: true as const } : {}),
    },
  ];

  const next: Game = {
    ...g,
    hands: { ...g.hands, [pid]: rest },
    discard,
    activeSuit: nextSuit,
    dir,
    pendingDraw,
    drew: false,
    drawnCard: null,
    lastPlay: { by: pid, card, suit: nextSuit },
    stalePasses: 0,
  };

  if (rest.length === 0) {
    events.push({ k: 'done', by: pid });
    return score(next, pid, now, events);
  }
  if (rest.length === 1) events.push({ k: 'last', by: pid });

  const nextPid = stepSeat(g.seats, pid, dir, steps);
  return turnOf(next, nextPid, now, events);
}

/**
 * Draws from the stock for `pid`:
 * - Under a +2 stack (`pendingDraw > 0`): draws `pendingDraw` penalty cards and ends turn.
 * - Normal turn (`pendingDraw === 0` and `!g.drew`): draws 1 card (reshuffling discard under top
 *   card if stock is empty). If the drawn card is immediately playable, keeps turn with `drew = true`
 *   so the player can play it right away or tap Pass; otherwise advances turn cleanly.
 */
export function draw(g: Game, pid: string, at: number, now: number, rand: Rand = Math.random): Game {
  if (!onTurn(g, pid, at) || g.drew) return g;
  const top = topDiscard(g);
  if (top === undefined) return g;

  if (g.pendingDraw > 0) {
    const res = drawFromStock(g.stock, g.discard, g.pendingDraw, rand);
    const events: NewEvent[] = [];
    if (res.reshuffled) events.push({ k: 'reshuffle' });
    events.push({ k: 'draw', by: pid, count: res.drawn.length, penalty: true });
    const next: Game = {
      ...g,
      hands: { ...g.hands, [pid]: [...hand(g, pid), ...res.drawn] },
      stock: res.stock,
      discard: res.discard,
      pendingDraw: 0,
      drew: false,
      drawnCard: null,
      stalePasses: 0,
    };
    const nextPid = stepSeat(g.seats, pid, g.dir, 1);
    return turnOf(next, nextPid, now, events);
  }

  const res = drawFromStock(g.stock, g.discard, 1, rand);
  const events: NewEvent[] = [];
  if (res.reshuffled) events.push({ k: 'reshuffle' });

  if (res.drawn.length === 0) {
    // Stock and recyclable discard are both empty — pass cleanly (and break full-table deadlock).
    const stalePasses = g.stalePasses + 1;
    events.push({ k: 'pass', by: pid });
    const next: Game = { ...g, stock: res.stock, discard: res.discard, stalePasses };
    if (stalePasses >= g.seats.length) return scoreDeadlock(next, now, events);
    return turnOf(next, stepSeat(g.seats, pid, g.dir, 1), now, events);
  }

  const card = res.drawn[0];
  events.push({ k: 'draw', by: pid, count: 1 });
  const updatedHand = [...hand(g, pid), card];
  const playable = canPlayCard(card, top, g.activeSuit, 0, g.settings.specials);
  const next: Game = {
    ...g,
    hands: { ...g.hands, [pid]: updatedHand },
    stock: res.stock,
    discard: res.discard,
    stalePasses: 0,
  };

  if (playable) {
    return turnOf({ ...next, drew: true, drawnCard: card }, pid, now, events);
  }
  return turnOf({ ...next, drew: false, drawnCard: null }, stepSeat(g.seats, pid, g.dir, 1), now, events);
}

/** Ends `pid`'s turn after drawing a playable card they chose not to play. */
export function pass(g: Game, pid: string, at: number, now: number): Game {
  if (!onTurn(g, pid, at) || !g.drew) return g;
  const next: Game = { ...g, drew: false, drawnCard: null };
  return turnOf(next, stepSeat(g.seats, pid, g.dir, 1), now, [{ k: 'pass', by: pid }]);
}

/**
 * Automatic fallback move when a turn times out or the host taps "Play for them":
 * - If already drew a playable card: pass.
 * - If facing a +2 stack: draw the penalty.
 * - Otherwise draw 1 card (and if it happens to be playable, pass so 1 step always advances turn);
 *   if no cards remain to draw, play a legal card if one exists, else pass.
 */
export function anyMove(g: Game, now: number, rand: Rand = Math.random): Game {
  const pid = g.turn;
  if (g.phase !== 'turn' || !pid) return g;
  const free = resume(g, now);
  if (free.drew) return pass(free, pid, free.at, now);
  if (free.pendingDraw > 0) return draw(free, pid, free.at, now, rand);
  const canDraw = free.stock.length > 0 || free.discard.length > 1;
  if (!canDraw) {
    const top = topDiscard(free);
    if (top !== undefined) {
      const legal = legalPlays(hand(free, pid), top, free.activeSuit, 0, free.settings.specials);
      if (legal.length > 0) {
        const c = legal[0];
        return play(free, pid, free.at, c, rankOf(c) === 8 ? suitOf(c) : undefined, now);
      }
    }
    return draw(free, pid, free.at, now, rand);
  }
  const afterDraw = draw(free, pid, free.at, now, rand);
  if (afterDraw.phase === 'turn' && afterDraw.turn === pid && afterDraw.drew) {
    return pass(afterDraw, pid, afterDraw.at, now);
  }
  return afterDraw;
}

/** Host advance (ends pause): takes an automatic turn or starts the next deal after a result. */
export function step(g: Game, now: number, rand: Rand = Math.random): Game {
  if (g.phase === 'turn') return anyMove(g, now, rand);
  if (g.phase === 'result') return dealOut(resume(g, now), now, rand);
  return g;
}

/** Advances the game when a timer expires (never while paused). */
export function tick(g: Game, now: number, rand: Rand = Math.random): Game {
  if (g.paused !== null || (g.phase !== 'turn' && g.phase !== 'result')) return g;
  return g.deadline !== null && g.deadline <= now ? step(g, now, rand) : g;
}

/**
 * Handles a player leaving or being removed mid-game: their cards are set aside (scoring for the
 * deal winner if the deal finishes), and their turn moves to the next seat.
 */
export function out(g: Game, pid: string, now: number): Game {
  if (g.phase !== 'turn' && g.phase !== 'result') return g;
  if (inGame(g).length < 2) return finish(g, now, g.seats.includes(pid) ? [{ k: 'gone', by: pid }] : []);
  if (g.phase !== 'turn' || !g.seats.includes(pid)) return g;

  const held = hand(g, pid);
  const events: NewEvent[] = [{ k: 'gone', by: pid }];
  const nextSeats = g.seats.filter((p) => p !== pid);
  const next: Game = {
    ...g,
    seats: nextSeats,
    hands: { ...g.hands, [pid]: [] },
    gone: { ...g.gone, [pid]: { cards: held.length, points: handPoints(held) } },
  };
  if (nextSeats.length < 2) return score(next, null, now, events);
  if (g.turn === pid) {
    // Advance from the departed player's seat in the old seat order to the next remaining seat.
    let candidate = stepSeat(g.seats, pid, g.dir, 1);
    while (!nextSeats.includes(candidate)) candidate = stepSeat(g.seats, candidate, g.dir, 1);
    return turnOf({ ...next, drew: false, drawnCard: null, pendingDraw: 0 }, candidate, now, events);
  }
  return note(next, events);
}

/** Back to the lobby with the same room and active players for a fresh game. */
export function rematch(g: Game, id: string, settings: Settings): Game {
  return {
    ...newGame(id, g.code, settings),
    at: g.at + 1,
    players: active(g),
    kicked: g.kicked.filter((x) => !g.left.includes(x)),
  };
}
