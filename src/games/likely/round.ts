// A Most Likely To game: a prompt, everyone in the game taps a player on their phone (the last tap
// counts; voting for yourself is allowed, *house*), the reveal shows how many votes each player
// got, never who voted for whom (*house*), and each player who voted for a top-voted player scores
// a point (*house*, the same idea as Would You Rather's point for the bigger side; ties share the
// top). Then the next prompt, or the end.
import { freshDeal } from '../../lib/freshDeal';
import { pickOf, scorers, tally, tapOf } from './count';
import { likelyKey } from './rules';
import { REVEAL_MS, active, enter, isActive, newGame, reconnecting, scoreOf, type Game, type Settings } from './state';

/** Starts a game from `pool`, the picked packs' prompts as they are now, shuffled (pack.ts). */
export function start(g: Game, pool: readonly string[], now: number): Game {
  const dealt = freshDeal(pool, g.asked, g.settings.count, likelyKey);
  if (!dealt.items.length) return g;
  return ask({ ...g, scores: {}, prompts: dealt.items, asked: dealt.asked, round: null, results: [] }, 1, now);
}

/** Whether prompt `n` would end the game instead: past the last, or fewer than two players left (as Would You Rather). */
const ends = (g: Game, n: number) => n > g.prompts.length || active(g).length < 2;

/** In the reveal: whether the next step is the end. */
export const lastStep = (g: Game) => g.phase === 'reveal' && !!g.round && ends(g, g.round.n + 1);

function ask(g: Game, n: number, now: number): Game {
  if (ends(g, n)) return enter(g, 'over', now);
  const s = g.settings.seconds;
  const prompt = g.prompts[n - 1];
  return enter({ ...g, asked: [...g.asked, likelyKey(prompt)], round: { n, prompt, votes: {}, tally: null } }, 'vote', now, s ? s * 1000 : undefined);
}

/** A tap on a player: only for the prompt in play (its phase `at` and number `n`), from and for a player in the game, before the reveal. */
export function vote(g: Game, pid: string, at: number, n: number, to: string): Game {
  const r = g.round;
  if (g.phase !== 'vote' || g.at !== at || !r || r.n !== n || !isActive(g, pid) || !isActive(g, to) || tapOf(g, pid) === to) return g;
  return { ...g, round: { ...r, votes: { ...r.votes, [pid]: to } } };
}

/** A phone's tap as the host takes it: the game after it, and whether to tell the phone it did not count (a repeat of a counted tap did). */
export function tap(g: Game, pid: string, at: number, n: number, to: string): { game: Game; refused: boolean } {
  const game = vote(g, pid, at, n, to);
  const counted = g.phase === 'vote' && g.at === at && g.round?.n === n && tapOf(g, pid) === to;
  return { game, refused: game === g && !counted };
}

function reveal(g: Game, now: number): Game {
  const r = g.round!;
  const t = tally(g);
  const won = scorers(g, t);
  const scores = { ...g.scores };
  for (const pid of won) scores[pid] = scoreOf(g, pid) + 1;
  const name = (pid: string) => g.players.find((p) => p.pid === pid)!.name;
  const past = { prompt: r.prompt, top: t.top.map(name), votes: t.counts[0]?.votes ?? 0 };
  // Only the votes that counted are kept, so what a phone is told about its own vote stays as revealed if the player it picked leaves now.
  const votes = Object.fromEntries(active(g).flatMap((p) => { const to = pickOf(g, p.pid); return to === undefined ? [] : [[p.pid, to]]; }));
  return enter({ ...g, scores, round: { ...r, votes, tally: t }, results: [...g.results, past] }, 'reveal', now, REVEAL_MS);
}

/** The host's advance: reveal now, or the next prompt (the end after the last). */
export function step(g: Game, now: number): Game {
  if (g.phase === 'vote' && g.round) return reveal(g, now);
  if (g.phase === 'reveal' && g.round) return ask(g, g.round.n + 1, now);
  return g;
}

/**
 * Moves the game on by itself: the timer, or every connected player in the game has tapped. A tap
 * for a player who has left since still counts as having voted here (it no longer counts in the
 * tally), so nobody's "Voted" ever goes back and gives away whom they picked.
 */
export function tick(g: Game, now: number, online: ReadonlySet<string>): Game {
  if (g.paused !== null || !g.round || (g.phase !== 'vote' && g.phase !== 'reveal')) return g;
  if (g.deadline !== null && g.deadline <= now) return step(g, now);
  if (g.phase !== 'vote' || reconnecting(g, now)) return g;
  const present = active(g).filter((p) => online.has(p.pid));
  return present.length && present.every((p) => tapOf(g, p.pid) !== undefined) ? step(g, now) : g;
}

/** Play again: the same room and players, scores at zero, the prompts the room asked remembered; the removed stay out, whoever left may join anew. */
export function rematch(g: Game, id: string, settings: Settings): Game {
  return {
    ...newGame(id, g.code, settings), at: g.at + 1, players: active(g),
    kicked: g.kicked.filter((x) => !g.left.includes(x)), asked: g.asked,
  };
}
