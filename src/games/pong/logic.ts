// The paddle game's rules, on a table 100 wide and 150 tall: player 0 at the bottom, player 1 (or the
// bot) at the top. Pure: each step returns a new Game; the screen feeds it where the fingers are.
import { nextRand } from '../snake/logic';

export const W = 100, H = 150, R = 2.4, PAD_W = 24, PAD_H = 3.4;
/** The middle line of each paddle. */
export const PAD_Y = [H - 11, 11] as const;
export const WIN = 7;
export const MODES = ['two', 'easy', 'hard'] as const;
export type Mode = (typeof MODES)[number];
export type Happening = 'hit' | 'wall' | 'point' | 'over';

const START = 74, MAX = 185, FASTER = 1.055;
/** As quick as a finger; the bots are slower. */
const HAND = 420;
const BOT = { easy: { speed: 44, miss: 9 }, hard: { speed: 82, miss: 7 } };

export interface Game {
  mode: Mode;
  phase: 'ready' | 'playing' | 'paused' | 'over';
  ball: { x: number; y: number; vx: number; vy: number };
  pads: [number, number];
  scores: [number, number];
  /** Seconds until the ball moves. */
  wait: number;
  /** Hits since the serve. */
  rally: number;
  longest: number;
  /** How far off the middle of its paddle the bot means to be this time. */
  aim: number;
  happened: Happening[];
  seed: number;
}

/** A ball in the middle, about to go to `to`. */
function serve(g: Game, to: 0 | 1, wait: number): Game {
  const a = nextRand(g.seed), b = nextRand(a.seed);
  const angle = (a.value - 0.5) * 1.1;
  return {
    ...g, seed: b.seed, wait, rally: 0, aim: aimFor(g.mode, 0, b.value),
    ball: { x: W / 2, y: H / 2, vx: Math.sin(angle) * START, vy: Math.cos(angle) * START * (to ? -1 : 1) },
  };
}
/** The longer the rally, the wilder the bot's guess: even the hard one can be worn down. */
const aimFor = (mode: Mode, rally: number, rand: number) => (mode === 'two' ? 0 : (rand - 0.5) * 2 * (BOT[mode].miss + rally * 0.7));

export function newGame(mode: Mode, seed = Math.floor(Math.random() * 4294967296)): Game {
  const g: Game = { mode, phase: 'ready', ball: { x: W / 2, y: H / 2, vx: 0, vy: 0 }, pads: [W / 2, W / 2], scores: [0, 0], wait: 0, rally: 0, longest: 0, aim: 0, happened: [], seed };
  const r = nextRand(seed);
  return serve({ ...g, seed: r.seed }, r.value < 0.5 ? 0 : 1, 1.2);
}
export const start = (g: Game): Game => (g.phase === 'ready' || g.phase === 'paused' ? { ...g, phase: 'playing', wait: Math.max(g.wait, 0.8) } : g);
export const pause = (g: Game): Game => (g.phase === 'playing' ? { ...g, phase: 'paused' } : g);

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const toward = (from: number, to: number, most: number) => clamp(clamp(to, from - most, from + most), PAD_W / 2, W - PAD_W / 2);

/** Where the ball crosses the top paddle's line, walls counted. */
export function landing({ x, y, vx, vy }: Game['ball']): number {
  if (vy >= 0) return W / 2;
  const span = W - 2 * R;
  const far = (((x - R + vx * ((PAD_Y[1] + PAD_H / 2 + R - y) / vy)) % (2 * span)) + 2 * span) % (2 * span);
  return R + (far > span ? 2 * span - far : far);
}

function botTarget(g: Game): number {
  const { ball } = g;
  if (ball.vy >= 0) return W / 2;
  // The easy one only looks at the ball once it is in its half.
  if (g.mode === 'easy') return ball.y < H * 0.62 ? ball.x + g.aim : g.pads[1];
  return landing(ball) + g.aim;
}

/** `hands`: where each player wants the middle of their paddle, or null to stay. */
export function step(g: Game, dt: number, hands: readonly [number | null, number | null]): Game {
  if (g.phase !== 'playing') return g;
  const bot = g.mode === 'two' ? null : BOT[g.mode];
  const want = bot ? botTarget(g) : hands[1];
  const pads: [number, number] = [toward(g.pads[0], hands[0] ?? g.pads[0], HAND * dt), toward(g.pads[1], want ?? g.pads[1], (bot?.speed ?? HAND) * dt)];
  if (g.wait > 0) return { ...g, pads, wait: Math.max(0, g.wait - dt), happened: [] };

  const happened: Happening[] = [];
  let { x, y, vx, vy } = g.ball;
  const was = y;
  x += vx * dt;
  y += vy * dt;
  if (x < R || x > W - R) { x = x < R ? 2 * R - x : 2 * (W - R) - x; vx = -vx; happened.push('wall'); }

  const side = vy > 0 ? 0 : 1, sign = side ? 1 : -1;
  const face = PAD_Y[side] + sign * (PAD_H / 2 + R);
  if ((was - face) * sign >= 0 && (y - face) * sign < 0 && Math.abs(x - pads[side]) <= PAD_W / 2 + R) {
    // Off the edge of the paddle it leaves at a sharp angle, off the middle straight.
    const angle = ((x - pads[side]) / (PAD_W / 2 + R)) * 1.02, speed = Math.min(MAX, Math.hypot(vx, vy) * FASTER);
    const r = nextRand(g.seed), rally = g.rally + 1;
    return { ...g, pads, seed: r.seed, rally, longest: Math.max(g.longest, rally), aim: aimFor(g.mode, rally, r.value), happened: [...happened, 'hit'],
      ball: { x, y: face, vx: Math.sin(angle) * speed, vy: Math.cos(angle) * speed * sign } };
  }
  const next = { ...g, pads, ball: { x, y, vx, vy }, happened };
  if (y > -R && y < H + R) return next;
  const won = y < 0 ? 0 : 1;
  const scores: [number, number] = won ? [g.scores[0], g.scores[1] + 1] : [g.scores[0] + 1, g.scores[1]];
  if (scores[won] >= WIN) return { ...next, scores, phase: 'over', happened: ['over'] };
  // To whoever just scored, so the other gets a breath.
  return { ...serve({ ...next, scores }, won, 1.1), happened: ['point'] };
}

/** Who won, once over. */
export const winner = (g: Game): 0 | 1 | null => (g.phase !== 'over' ? null : g.scores[0] > g.scores[1] ? 0 : 1);
