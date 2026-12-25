import { describe, expect, it } from 'vitest';
import { H, landing, newGame, PAD_Y, pause, start, step, W, WIN, winner, type Game } from './logic';

const DT = 1 / 120;
const live = (g: Partial<Game> = {}): Game => ({ ...start(newGame('two', 5)), wait: 0, ...g });
/** Steps until `stop` or 20 seconds. */
function until(g: Game, stop: (g: Game) => boolean, hands: (g: Game) => [number | null, number | null] = () => [null, null]): Game {
  for (let i = 0; i < 20 / DT && !stop(g); i++) g = step(g, DT, hands(g));
  return g;
}

describe('the ball', () => {
  it('comes back off a paddle a little faster, leaning the way it was hit off centre', () => {
    const g = until(live({ ball: { x: 58, y: 100, vx: 0, vy: 80 } }), (s) => s.happened.includes('hit'));
    expect(g.ball.vy).toBeLessThan(0);
    expect(g.ball.vx).toBeGreaterThan(0);
    expect(Math.hypot(g.ball.vx, g.ball.vy)).toBeGreaterThan(80);
    expect(g).toMatchObject({ rally: 1, longest: 1 });
  });
  it('bounces off the sides and stays on the table', () => {
    const g = until(live({ ball: { x: 90, y: 75, vx: 90, vy: 10 } }), (s) => s.happened.includes('wall'));
    expect(g.ball.vx).toBeLessThan(0);
    expect(g.ball.x).toBeLessThanOrEqual(W);
  });
  it('never slips through a paddle at top speed', () => {
    const g = until(live({ ball: { x: 50, y: 20, vx: 0, vy: 185 } }), (s) => s.happened.length > 0);
    expect(g.happened).toEqual(['hit']);
  });
  it('past a paddle is a point for the other side, and the next ball waits', () => {
    const g = until(live({ pads: [12, 50], ball: { x: 80, y: 100, vx: 0, vy: 90 } }), (s) => s.happened.includes('point'));
    expect(g).toMatchObject({ scores: [0, 1], rally: 0 });
    expect(g.wait).toBeGreaterThan(0.5);
    expect(g.ball).toMatchObject({ x: W / 2, y: H / 2 });
  });
});

it('the game ends at the winning score', () => {
  const g = until(live({ scores: [WIN - 1, 3], pads: [50, 12], ball: { x: 80, y: 40, vx: 0, vy: -90 } }), (s) => s.phase === 'over');
  expect(g.scores).toEqual([WIN, 3]);
  expect(winner(g)).toBe(0);
});

it('a pause stops everything, and resuming gives a moment to get ready', () => {
  const g = pause(live());
  expect(step(g, DT, [10, 10])).toBe(g);
  expect(start(g).wait).toBeGreaterThan(0.5);
});

it('knows where the ball will land, walls and all', () => {
  const ball = { x: 70, y: 130, vx: 95, vy: -60 };
  const g = until(live({ pads: [50, 50], ball }), (s) => s.ball.y <= PAD_Y[1] + 4.2);
  expect(landing(ball)).toBeCloseTo(g.ball.x, 0);
});

describe('the bots', () => {
  /** Points out of the bot's games against someone who follows the ball at `speed`. */
  function share(mode: 'easy' | 'hard', speed: number): number {
    let mine = 0, all = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let g = start(newGame(mode, seed)), hand = 50;
      for (let i = 0; i < 600 / DT && g.phase === 'playing'; i++) {
        hand += Math.max(-speed * DT, Math.min(speed * DT, (g.ball.vy > 0 ? g.ball.x + ((g.rally * 37) % 19) - 9 : 50) - hand));
        g = step(g, DT, [hand, null]);
      }
      expect(g.phase).toBe('over');
      mine += g.scores[0];
      all += g.scores[0] + g.scores[1];
    }
    return mine / all;
  }
  it('easy loses to an average player, hard is a much tougher game but not a wall', () => {
    const easy = share('easy', 85), hard = share('hard', 85);
    expect(easy).toBeGreaterThan(0.6);
    expect(hard).toBeLessThan(easy - 0.15);
    expect(share('hard', 160)).toBeGreaterThan(0.25);
  });
});
