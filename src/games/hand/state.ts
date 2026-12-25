// Bad Hand's game state on the host, and the small reads every other module shares.
import { draw, type Rand } from './deck';

export const NAME_MAX = 20;
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 10;
/** Cards in a full hand, unless the room picks another size. */
export const HAND = 10;
export const HANDS = [7, 10, 12, 15] as const;
export const HAND_MAX = 15;
/** Answers a player may play to one prompt. */
export const EACH = [1, 2, 3] as const;
/** Judges a round; 0: nobody judges, the whole room votes. */
export const JUDGES = [1, 2, 3, 0] as const;
/** Cards a free swap may change. */
export const SWAP_MAX = 3;
/** Seconds to answer; 0 is no limit. */
export const ANSWER_TIMES = [45, 60, 90, 0] as const;
export const TARGETS = [3, 5, 7, 10, 15] as const;
export const VOTE_MS = 30_000;
export const REVEAL_MS = 8_000;
/** How long a judge may be offline during judging before the room votes instead. */
export const JUDGE_AWAY_MS = 20_000;
/** After the host screen opens or changes broker, how long phones get to reconnect before anyone counts as gone (*house*). */
export const RECONNECT_MS = 10_000;
/** The house player's id, in plays and results. */
export const HOUSE = 'house';

export type Settings = { seconds: number; target: number; packs: string[]; trade: boolean; house: boolean; blanks: boolean;
  hand: number; each: number; judges: number;
  /** Swap a few cards for free once a round. */
  swap: boolean;
  /** The round's winner judges the next one. */
  crown: boolean };
export const DEFAULT_SETTINGS: Settings = { seconds: 60, target: 7, packs: ['classic'], trade: false, house: false, blanks: false, hand: HAND, each: 1, judges: 1, swap: false, crown: false };

export type Phase = 'lobby' | 'answer' | 'judge' | 'vote' | 'reveal' | 'over';
export type Player = { pid: string; name: string; score: number };
/** A played answer: its card ids and their texts (a blank card's text is what its player typed). */
export type Play = { cards: number[]; texts: string[] };
export type Round = {
  n: number;
  /** The first judge, whose seat the next round's is counted from ('' when the room votes). */
  judge: string;
  /** Everyone judging this round, the first judge first. */
  judges: string[];
  prompt: string;
  /** Who answers this prompt (everyone dealt in before it, but the judge). */
  players: string[];
  /** By `playKey`: a player's id for their first answer, "id/2" for the second. */
  plays: Record<string, Play>;
  /** Players who said they are done before playing all the answers they may. */
  done: string[];
  /** Players who used this round's free swap. */
  swapped: string[];
  /** The answers' keys in the shuffled order shown, from judging on. */
  order: string[];
  spotlight: number | null;
  votes: Record<string, number>;
  /** Each judge's choice, by player id. */
  picked: Record<string, number>;
  /** When the last judge still choosing dropped. */
  away: number | null;
  /** The answers that scored: several when judges disagree. */
  winners: number[];
  /** The room voted (no judge, or none left). */
  voted: boolean;
};
/** A round's winning answer, for the end screen. */
export type Win = { prompt: string; texts: string[]; by: string };
export type Game = {
  id: string; code: string; settings: Settings; phase: Phase; at: number;
  deadline: number | null;
  /** When the host paused (null: running), and the timer's ms left then (null: no timer). */
  paused: number | null; frozen: number | null;
  /** Until then phones are still reconnecting (host reload, broker change): nobody counts as gone. */
  quiet: number | null;
  players: Player[]; kicked: string[];
  /** Players out by their own choice ("Leave room"), among `kicked` until they come back. */
  left: string[];
  /** Answer card texts by id ('' is a blank card). */
  cards: string[]; deck: number[]; discard: number[]; hands: Record<string, number[]>;
  /** Every prompt of the chosen packs, and those not dealt yet. */
  pool: string[]; prompts: string[];
  round: Round | null; house: number; results: Win[];
  /** Each player's count of point trades, so a re-sent trade is done once. */
  traded: Record<string, number>;
  /** The packs that lent cards to this game after the host said yes, by name. */
  lent?: string[];
};

export const newGame = (id: string, code: string, settings: Settings): Game => ({
  id, code, settings, phase: 'lobby', at: 0, deadline: null, paused: null, frozen: null, quiet: null, players: [], kicked: [], left: [],
  cards: [], deck: [], discard: [], hands: {}, pool: [], prompts: [], round: null, house: 0, results: [], traded: {},
});

export const active = (g: Game) => g.players.filter((p) => !g.kicked.includes(p.pid));
export const isActive = (g: Game, pid: string) => g.players.some((p) => p.pid === pid) && !g.kicked.includes(pid);
export const standings = (g: Game) => [...active(g)].sort((a, b) => b.score - a.score);
export const left = (g: Game, now: number) => g.paused !== null ? g.frozen : g.deadline === null ? null : Math.max(0, g.deadline - now);
export const reconnecting = (g: Game, now: number) => g.quiet !== null && now < g.quiet;
export const canStart = (g: Game) => g.phase === 'lobby' && active(g).length >= MIN_PLAYERS;
export const isBlank = (g: Game, id: number) => g.cards[id] === '';

export function enter(g: Game, phase: Phase, now: number, ms?: number): Game {
  return { ...g, phase, at: g.at + 1, deadline: ms === undefined ? null : now + ms, paused: null, frozen: null };
}

/** What an answer is kept under: a player may play several to one prompt. Ids never hold a slash. */
export const playKey = (pid: string, n: number): string => (n ? `${pid}/${n + 1}` : pid);
export const author = (key: string): string => key.split('/')[0];
/** How many answers this player has played to the round's prompt. */
export const playCount = (r: Round, pid: string): number => Object.keys(r.plays).filter((k) => author(k) === pid).length;

/** Tops a player's hand back up. */
export function deal(g: Game, pid: string, rand: Rand): Game {
  const hand = g.hands[pid] ?? [];
  const full = g.settings.hand;
  if (hand.length >= full) return g;
  const { pile, cards } = draw(g, full - hand.length, rand);
  return { ...g, ...pile, hands: { ...g.hands, [pid]: [...hand, ...cards] } };
}

/** Stops the clock in any phase of play, the missing judge's 20 s included. */
export const pause = (g: Game, now: number): Game =>
  g.paused !== null || g.phase === 'lobby' || g.phase === 'over' ? g : { ...g, paused: now, frozen: left(g, now) };

export function resume(g: Game, now: number): Game {
  if (g.paused === null) return g;
  const away = g.round?.away;
  const round = g.round && away !== null && away !== undefined ? { ...g.round, away: away + now - g.paused } : g.round;
  return { ...g, round, paused: null, frozen: null, deadline: g.frozen !== null ? now + g.frozen : g.deadline };
}

/** Phones get a moment to find the room again before anyone counts as gone. */
export const quiet = (g: Game, now: number): Game => ({ ...g, quiet: now + RECONNECT_MS });

/** A game saved before a setting or a round's field existed, brought up to date. */
function upgrade(g: Game): Game {
  const old = g.round as (Partial<Round> & { winner?: number | null }) | null;
  const round = old && ({
    ...old, judges: old.judges ?? [old.judge], picked: old.picked ?? {}, done: old.done ?? [], swapped: old.swapped ?? [],
    winners: old.winners ?? (typeof old.winner === 'number' ? [old.winner] : []),
  } as Round);
  return { ...g, settings: { ...DEFAULT_SETTINGS, ...g.settings }, round };
}

/** After the host screen reloads: a timer that ran out meanwhile gets 12 s, the judge's absence starts over, and phones get time to reconnect. */
export function afterReload(saved: Game, now: number): Game {
  const g = upgrade(saved);
  const round = g.round && { ...g.round, away: null };
  return quiet({ ...g, round, deadline: g.deadline !== null && g.deadline <= now ? now + 12_000 : g.deadline }, now);
}
