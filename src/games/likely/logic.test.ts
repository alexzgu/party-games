import { describe, expect, it } from 'vitest';
import { GAMES } from '../../app.config';
import * as L from './logic';
import { roomPrompts } from './pack';
import { likelyKey } from './rules';
import { view } from './view';

const prompts = Array.from({ length: 25 }, (_, i) => `do thing number ${i}`);
const settings = (patch: Partial<L.Settings> = {}): L.Settings => ({ ...L.DEFAULT_SETTINGS, ...patch });

function lobby(n = 4, patch: Partial<L.Settings> = {}) {
  let g = L.newGame('g', 'BCDF', settings(patch));
  for (let i = 0; i < n; i++) g = (L.join(g, `p${i}`, `P${i}`, new Set()) as { game: L.Game }).game;
  return g;
}
const room = (n = 4, patch: Partial<L.Settings> = {}) => L.start(lobby(n, patch), prompts, 0);
const all = (g: L.Game) => new Set(g.players.map((p) => p.pid));
const vote = (g: L.Game, pid: string, to: string) => L.vote(g, pid, g.at, g.round!.n, to);
/** Votes in order: player i votes for `p${picks[i]}` (undefined: no vote). */
const votes = (g: L.Game, picks: (number | undefined)[]) =>
  picks.reduce((acc, to, i) => to === undefined ? acc : vote(acc, `p${i}`, `p${to}`), g);
const scores = (g: L.Game) => g.players.map((p) => L.scoreOf(g, p.pid));

describe('Most Likely To votes', () => {
  it('counts a vote only for the prompt in play, from and for a player in the game, before the reveal; voting for yourself is allowed', () => {
    const g = room();
    expect(L.vote(g, 'p0', g.at + 1, 1, 'p1')).toBe(g); // another phase
    expect(L.vote(g, 'p0', g.at, 2, 'p1')).toBe(g); // another prompt
    expect(vote(g, 'stranger', 'p1')).toBe(g);
    expect(vote(g, 'p0', 'stranger')).toBe(g);
    expect(vote(L.kick(g, 'p1'), 'p0', 'p1').round!.votes).toEqual({});
    expect(L.vote(L.step(g, 1), 'p0', g.at, 1, 'p1').round!.votes).toEqual({});
    expect(vote(g, 'p0', 'p0').round!.votes).toEqual({ p0: 'p0' });
  });

  it('keeps the last tap', () => {
    const g = vote(vote(room(), 'p0', 'p1'), 'p0', 'p2');
    expect(g.round!.votes.p0).toBe('p2');
    expect(vote(g, 'p0', 'p2')).toBe(g);
  });

  it('reveals when every connected player in the game has voted, or at the deadline, never by itself with no limit', () => {
    const g = room();
    const online = new Set(['p0', 'p1', 'p2']); // p3's phone dropped: nobody waits for it
    expect(L.tick(votes(g, [1, 0]), 1, online).phase).toBe('vote');
    expect(L.tick(votes(g, [1, 0, 0]), 1, online).phase).toBe('reveal');
    expect(L.tick(g, 19_999, online).phase).toBe('vote');
    expect(L.tick(g, 20_000, online).phase).toBe('reveal');
    const none = room(4, { seconds: 0 });
    expect([none.deadline, L.tick(none, 1e9, online).phase]).toEqual([null, 'vote']);
    expect(L.step(none, 1).phase).toBe('reveal');
  });

  it('lets a late joiner vote, and be voted for, on the prompt in play', () => {
    let g = room(3);
    g = (L.join(g, 'late', 'Late', all(g)) as { game: L.Game }).game;
    g = L.step(vote(vote(vote(g, 'late', 'p0'), 'p0', 'late'), 'p1', 'late'), 1);
    expect(g.round!.tally!.counts.slice(0, 2)).toEqual([{ pid: 'late', votes: 2 }, { pid: 'p0', votes: 1 }]);
  });
});

describe('Most Likely To points', () => {
  it('gives a point to each player who voted for the top-voted player, none to the rest or a non-voter', () => {
    const g = L.step(votes(room(), [1, 1, 0]), 1);
    expect(g.round!.tally).toEqual({ counts: [{ pid: 'p1', votes: 2 }, { pid: 'p0', votes: 1 }, { pid: 'p2', votes: 0 }, { pid: 'p3', votes: 0 }], top: ['p1'] });
    expect(scores(g)).toEqual([1, 1, 0, 0]);
  });

  it('lets a tie share the top, and scores nobody when nobody voted', () => {
    const tie = L.step(votes(room(), [1, 0, 3, 2]), 1);
    expect([tie.round!.tally!.top, scores(tie)]).toEqual([['p0', 'p1', 'p2', 'p3'], [1, 1, 1, 1]]);
    const two = L.step(votes(room(), [1, 0, 1, 0]), 1);
    expect([two.round!.tally!.top, scores(two)]).toEqual([['p0', 'p1'], [1, 1, 1, 1]]);
    const nobody = L.step(room(), 1);
    expect([nobody.round!.tally!.top, scores(nobody)]).toEqual([[], [0, 0, 0, 0]]);
  });

  it('drops the votes of, and for, a player removed or gone by the reveal; a gone player is not counted', () => {
    let g = votes(room(), [2, 2, 1, 2]);
    g = L.step(L.kick(g, 'p2'), 1);
    expect(g.round!.tally).toEqual({ counts: [{ pid: 'p0', votes: 0 }, { pid: 'p1', votes: 0 }, { pid: 'p3', votes: 0 }], top: [] });
    expect(scores(g)).toEqual([0, 0, 0, 0]);
  });

  it("still counts as voted, for moving on, a tap for a player who left since, but a fresh tap replaces it", () => {
    const online = new Set(['p0', 'p1', 'p2']);
    const g = L.leave(votes(room(), [3, 0]), 'p3');
    expect(L.tick(g, 1, online).phase).toBe('vote');
    expect(L.tick(vote(g, 'p2', 'p1'), 1, online).phase).toBe('reveal');
    const again = L.step(vote(vote(g, 'p0', 'p1'), 'p2', 'p1'), 1);
    expect(again.round!.tally!.top).toEqual(['p1']);
  });
});

describe('Most Likely To game', () => {
  it('seats as many players as the Games page says', () => {
    expect(GAMES.find((g) => g.id === 'likely')!.players).toMatch(new RegExp(`^${L.MIN_PLAYERS}–${L.MAX_PLAYERS} players`));
  });

  it('asks the next prompt after the reveal and ends after the last', () => {
    let g = room(3, { count: 10 });
    expect([g.prompts, g.round!.prompt]).toEqual([prompts.slice(0, 10), prompts[0]]);
    g = L.tick(L.step(g, 1), 1 + L.REVEAL_MS, all(g));
    expect([g.phase, g.round!.n, g.round!.prompt]).toEqual(['vote', 2, prompts[1]]);
    for (let n = 2; n <= 10; n++) g = L.step(L.step(g, n), n);
    expect([g.phase, g.results.length]).toEqual(['over', 10]);
  });

  it("asks only the picks' prompts, game after game, new ones first, then starts over with the rest", () => {
    const packs = [{ id: 'mine', name: 'Mine', blurb: '', prompts: prompts.slice(0, 12) }, { id: 'other', name: 'Other', blurb: '', prompts: ['wink at a stranger'] }];
    const play = (g: L.Game) => {
      for (let n = 1; n <= g.prompts.length; n++) g = L.step(L.step(g, n), n);
      return L.rematch(g, 'next', settings());
    };
    let g = lobby(3);
    const games: string[][] = [];
    for (let i = 0; i < 3; i++) {
      g = L.start(g, roomPrompts(packs, ['mine']), 0);
      games.push(g.prompts);
      g = play(g);
    }
    expect(games.flat().every((q) => packs[0].prompts.includes(q))).toBe(true);
    expect(new Set([...games[0], ...games[1].slice(0, 2)]).size).toBe(12);
    expect(g.asked.length).toBeLessThanOrEqual(12);
    expect(L.start(lobby(3), ['nap at a party'], 0).asked).toEqual([likelyKey('nap at a party')]);
  });

  it('records each prompt for History by counts only, and keeps scores apart from seats', () => {
    let g = L.step(votes(room(), [1, 1, 0]), 1);
    expect(g.results).toEqual([{ prompt: prompts[0], top: ['P1'], votes: 2 }]);
    g = L.rematch(L.leave(g, 'p3'), 'g2', settings());
    expect([g.players.map((p) => p.pid), g.scores, g.kicked]).toEqual([['p0', 'p1', 'p2'], {}, []]);
  });

  it('ends when fewer than two players are left, says the step before is the last, and counts the prompts asked', () => {
    let g = L.step(room(3), 1);
    expect(L.lastStep(g)).toBe(false);
    g = L.leave(L.kick(g, 'p1'), 'p2');
    expect(L.lastStep(g)).toBe(true);
    g = L.step(g, 2);
    expect([g.phase, view(g, 2).count]).toEqual(['over', 1]);
  });

  it('lets one who left come back with their score', () => {
    let g = L.step(votes(room(), [1, 1, 1]), 1);
    g = L.leave(g, 'p0');
    g = (L.join(g, 'p0', 'P0', new Set()) as { game: L.Game }).game;
    expect([L.isActive(g, 'p0'), L.scoreOf(g, 'p0')]).toEqual([true, 1]);
  });

  it('tells a phone its tap did not count only when it did not: a late tap, never a repeated one', () => {
    const g = vote(room(), 'p0', 'p1');
    expect(L.tap(g, 'p0', g.at, 1, 'p1')).toEqual({ game: g, refused: false });
    expect(L.tap(g, 'p0', g.at, 1, 'p2').refused).toBe(false);
    const late = L.step(g, 1);
    expect(L.tap(late, 'p0', g.at, 1, 'p2')).toEqual({ game: late, refused: true });
    expect(L.tap(g, 'stranger', g.at, 1, 'p1').refused).toBe(true);
  });

  it('gives phones time to reconnect after a host reload, and stops the clock while paused', () => {
    const g = L.afterReload(vote(room(), 'p0', 'p1'), 1000);
    expect(L.tick(g, 2000, new Set(['p0'])).phase).toBe('vote');
    expect(L.tick(g, 1000 + L.RECONNECT_MS, new Set(['p0'])).phase).toBe('reveal');
    const paused = L.pause(room(), 5000);
    expect(L.tick(paused, 1e9, all(paused)).phase).toBe('vote');
    expect(L.resume(paused, 100_000).deadline).toBe(115_000);
    expect(L.step(paused, 6000).paused).toBeNull(); // the host's step runs the next phase, as Would You Rather's
  });
});
