// Pure host transitions. The only external inputs are messages, time and start's seed source.
import { deal, newDeck, rankOf, type Card } from '../../lib/cards/deck';
import { shuffle } from '../../lib/random';
import { seeded } from '../../lib/room/bots';
import * as S from '../../lib/room/seating';
import * as T from '../../lib/room/table';
import { readCard, type GrabMsg, type Move, type PassMsg } from './protocol';
import {
  active, beatMs, canStart, enter, grabMs, isActive, MAX_BEATS, MAX_PLAYERS, MIN_PLAYERS,
  NAME_MAX, newGame, RESULT_MS, timed, type Game, type GrabReason, type Settings,
} from './state';

export * from './state';
export type { Move } from './protocol';
export type Acted = { game: Game; refused: boolean };

export const join = (g: Game, pid: string, name: string, online: ReadonlySet<string>): S.Joined<Game> =>
  S.join(g, pid, name, online, MAX_PLAYERS, NAME_MAX);

export const hasFourOfAKind = (hand: readonly Card[]): boolean =>
  hand.length === 4 && hand.every((card) => rankOf(card) === rankOf(hand[0]));

/** Sacrifice a least-common rank, breaking ties by keeping the higher ranks (ace high). */
export function autoPick(hand: readonly Card[]): Card {
  const frequency = (card: Card) => hand.filter((c) => rankOf(c) === rankOf(card)).length;
  const rank = (card: Card) => rankOf(card) === 1 ? 14 : rankOf(card);
  return hand.reduce((a, b) => frequency(a) < frequency(b) ||
    (frequency(a) === frequency(b) && (rank(a) < rank(b) || (rank(a) === rank(b) && a < b))) ? a : b);
}

/** Persist the next PRNG seed, rather than a closure, so save/reload preserves future shuffles. */
function shuffled(cards: readonly Card[], seed: number) {
  const rand = seeded(seed);
  return { cards: shuffle(cards, rand), seed: Math.floor(rand() * 0x100000000) };
}

function dealRound(g: Game, now: number, redeal = false): Game {
  const eligible = g.roster.filter((pid) => isActive(g, pid));
  if (eligible.length < MIN_PLAYERS) return enter(g, 'over', now);
  const n = g.roster.length;
  const offset = g.dealerIdx + (redeal ? 0 : 1);
  const clockwise = g.roster.map((_, i) => (offset + i) % n).filter((idx) => eligible.includes(g.roster[idx]));
  const seats = clockwise.map((idx) => g.roster[idx]);
  const pack = shuffled(newDeck(), g.seed);
  const { hands, rest } = deal(pack.cards, seats.length, 4);
  return enter({
    ...g, seats, seed: pack.seed, dealerIdx: clockwise[0], round: g.round + (redeal ? 0 : 1),
    deal: g.deal + 1, beat: 0, hands: Object.fromEntries(seats.map((pid, i) => [pid, hands[i]])),
    stock: rest, discard: [], picks: {}, opener: null, reason: null, grabs: [], lastRound: null,
  }, 'passing', now, beatMs(g.settings));
}

export function start(g: Game, now: number, rand: () => number = Math.random): Game {
  if (!canStart(g)) return g;
  return dealRound({ ...g, roster: active(g).map((p) => p.pid), seed: Math.floor(rand() * 0x100000000) }, now);
}

export const rematch = (g: Game, id: string, settings: Settings = g.settings): Game => ({
  ...newGame(id, g.code, settings),
  at: g.at + 1,
  deal: g.deal + 1,
  players: active(g).slice(0, MAX_PLAYERS),
  kicked: g.kicked.filter((x) => !g.left.includes(x)),
});

const eligible = (g: Game, pid: string) => g.seats.includes(pid) && isActive(g, pid);
export const spoonCount = (g: Game): number => Math.max(0, g.seats.length - 1);

function openRace(g: Game, now: number, opener: string | null, reason: GrabReason): Game {
  return enter({
    ...g, picks: {}, opener, reason, grabs: opener === null ? [] : [{ pid: opener, at: now, rank: 1 }],
  }, 'grab', now, grabMs(g.settings));
}

export function resolveBeat(g: Game, now: number): Game {
  if (g.phase !== 'passing' || g.paused !== null || g.beatAt === null) return g;
  if (now < g.beatAt && !g.seats.every((pid) => Object.hasOwn(g.picks, pid))) return g;
  return rotate(g, now);
}

function rotate(g: Game, now: number): Game {
  const sent = g.seats.map((pid) => g.picks[pid] ?? autoPick(g.hands[pid]));
  // Recycle the previous discards before adding this beat's outlet card.
  const recycled = g.stock.length ? null : shuffled(g.discard, g.seed);
  const [draw, ...stock] = recycled?.cards ?? g.stock;
  const hands = Object.fromEntries(g.seats.map((pid, i) => [
    pid, [...g.hands[pid].filter((card) => card !== sent[i]), i === 0 ? draw : sent[i - 1]],
  ]));
  const next: Game = {
    ...g, hands, stock, discard: [...(recycled ? [] : g.discard), sent[sent.length - 1]],
    seed: recycled?.seed ?? g.seed, picks: {}, beat: g.beat + 1,
  };
  return next.beat >= MAX_BEATS ? openRace(next, now, null, 'timeout') : enter(next, 'passing', now, beatMs(g.settings));
}

function scoreGrab(g: Game): Game {
  if (g.reason === null) return g;
  const score = { ...g.score }, misses = { ...g.misses };
  const losers = g.seats.filter((pid) => !g.grabs.some((claim) => claim.pid === pid));
  for (const { pid } of g.grabs) score[pid] = (score[pid] ?? 0) + 1;
  for (const pid of losers) misses[pid] = (misses[pid] ?? 0) + 1;
  return {
    ...g, score, misses,
    lastRound: { round: g.round, opener: g.opener, reason: g.reason, grabs: g.grabs, losers, hands: g.hands },
  };
}

export function finishRound(g: Game, now: number): Game {
  if (g.phase !== 'grab' || g.paused !== null || g.reason === null) return g;
  return enter(scoreGrab(g), 'result', now, RESULT_MS);
}

const accepted = (game: Game): Acted => ({ game, refused: false });
const refused = (game: Game): Acted => ({ game, refused: true });

export function pass(g: Game, pid: string, msg: PassMsg, now: number): Acted {
  if (msg.deal !== g.deal || msg.beat !== g.beat) return accepted(g);
  if (g.phase !== 'passing' || !eligible(g, pid)) return refused(g);
  const card = readCard(msg.card);
  if (card === null || !g.hands[pid].includes(card)) return refused(g);
  if (g.picks[pid] === card) return accepted(g);
  if (g.paused !== null) return refused(g);
  if (g.beatAt !== null && now >= g.beatAt) return accepted(resolveBeat(g, now));
  if (Object.hasOwn(g.picks, pid)) return refused(g);
  return accepted(resolveBeat({ ...g, picks: { ...g.picks, [pid]: card } }, now));
}

export function grab(g: Game, pid: string, msg: GrabMsg, now: number): Acted {
  if (msg.deal !== g.deal || g.grabs.some((claim) => claim.pid === pid)) return accepted(g);
  if (!eligible(g, pid) || g.paused !== null) return refused(g);
  if (g.phase === 'passing') {
    if (!msg.open || !hasFourOfAKind(g.hands[pid])) return refused(g);
    if (g.beatAt !== null && now >= g.beatAt) return accepted(resolveBeat(g, now));
    return accepted(openRace(g, now, pid, 'four'));
  }
  if (g.phase === 'result' || g.phase === 'over') return accepted(g);
  if (g.phase !== 'grab') return refused(g);
  if (msg.open) return accepted(g);
  if (g.grabAt !== null && now >= g.grabAt) return accepted(finishRound(g, now));
  // Reaction time is advisory only. Host arrival order awards spoons.
  const next = { ...g, grabs: [...g.grabs, { pid, at: now, rank: g.grabs.length + 1 }] };
  return accepted(next.grabs.length === spoonCount(g) ? finishRound(next, now) : next);
}

export function act(g: Game, pid: string, move: Move, now: number): Acted {
  return move.t === 'pass' ? pass(g, pid, move, now) : grab(g, pid, move, now);
}

/** Host skip: fill the beat, close the race, or advance the result. */
export function step(g: Game, now: number): Game {
  if (g.paused !== null) return g;
  if (g.phase === 'passing') return rotate(g, now);
  if (g.phase === 'grab') return finishRound(g, now);
  if (g.phase === 'result') return g.round >= g.settings.rounds ? enter(g, 'over', now) : dealRound(g, now);
  return g;
}

export const tick = (g: Game, now: number): Game =>
  g.deadline !== null && now >= g.deadline ? step(g, now) : g;

export function afterReload(g: Game, now: number): Game {
  if (g.phase === 'grab') {
    const next = dealRound(g, now, true);
    const paced = next.phase === 'passing' && next.paused === null
      ? timed({ ...next, deadline: now + T.RECONNECT_MS + beatMs(g.settings) })
      : next;
    return T.quiet(paced, now);
  }
  if (g.phase === 'passing') {
    if (g.paused !== null) return T.quiet(timed(g), now);
    return T.quiet(timed({ ...g, deadline: now + T.RECONNECT_MS + beatMs(g.settings), frozen: null }), now);
  }
  return timed(T.afterReload(g, now));
}

function out(g: Game, pid: string, now: number): Game {
  if (g.phase === 'lobby' || g.phase === 'over') return g;
  const participants = g.phase === 'result' ? g.roster : g.seats;
  if (participants.filter((seat) => isActive(g, seat)).length < MIN_PLAYERS) {
    const base = g.phase === 'grab' ? scoreGrab(g) : g;
    return enter({ ...base, picks: {} }, 'over', now);
  }
  // Once spoons are on the table the available count and awarded spoons stay fixed.
  // A departed seat can't claim again, but an already awarded spoon still counts.
  if (g.phase !== 'passing' || !g.seats.includes(pid)) return g;
  const hands = { ...g.hands }, picks = { ...g.picks };
  delete hands[pid];
  delete picks[pid];
  return resolveBeat({
    ...g, seats: g.seats.filter((seat) => seat !== pid), hands, picks, discard: [...g.discard, ...g.hands[pid]],
  }, now);
}

export const leave = (g: Game, pid: string, now: number): Game => S.leave(g, pid, (x) => out(x, pid, now));
export const kick = (g: Game, pid: string, now: number): Game =>
  isActive(g, pid) || g.left.includes(pid) ? S.kick(g, pid, (x) => out(x, pid, now)) : g;
