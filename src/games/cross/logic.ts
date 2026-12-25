// Jaywalkers rules. Every function is pure: it returns a new Game and never touches the old one,
// and the lanes come from a seed, so a seed gives the same road every time.
import { nextRand } from '../snake/logic';
import {
  COLS, crossings, DOWN_FOR, FASTER, FASTEST, HALF, HEARTS, HOP, LANES, ROWS, SAFE_FOR, STRIP, TOES, WIN,
  type Dir, type Duck, type Game, type Happening, type Lane, type Mode, type Thing,
} from './state';

const STEP: Record<Dir, { x: number; row: number }> = {
  up: { x: 0, row: -1 }, down: { x: 0, row: 1 }, left: { x: -1, row: 0 }, right: { x: 1, row: 0 },
};
/** Room past each side of the board where things come round unseen. */
const MARGIN = 5;

const randomSeed = (): number => (Math.floor(Math.random() * 4294967296) ^ Date.now()) >>> 0;

/** The road and river for a seed: neighbouring lanes run opposite ways, each at its own speed. */
export function makeLanes(seed: number): (Lane | null)[] {
  let s = seed >>> 0;
  const rand = (from: number, to: number): number => {
    const r = nextRand(s);
    s = r.seed;
    return from + r.value * (to - from);
  };
  let way = rand(0, 1) < 0.5 ? 1 : -1;
  return LANES.map((kind) => {
    if (kind !== 'road' && kind !== 'water') return null;
    way = -way;
    const road = kind === 'road';
    const things: Thing[] = [];
    let at = 0;
    while (at < COLS + MARGIN) {
      const len = road ? (rand(0, 1) < 0.3 ? 2 : 1.3) : rand(2.6, 4);
      things.push({ at, len, look: Math.floor(rand(0, 4)) });
      at += len + (road ? rand(2.4, 4.6) : rand(1.2, 2.2));
    }
    return { speed: way * (road ? rand(1, 2.3) : rand(0.6, 1.3)), span: at, things };
  });
}

const freshDuck = (x: number, row: number): Duck =>
  ({ x, row, goal: row ? 'far' : 'near', crossings: 0, down: null, safe: 0, facing: row ? 'up' : 'down', from: { x, row }, hop: HOP, next: null });

export function newGame(mode: Mode, seed: number = randomSeed()): Game {
  const xs = mode === 'solo' ? [(COLS - 1) / 2] : [2, COLS - 3];
  return {
    mode, phase: 'ready', lanes: makeLanes(seed), clock: 0,
    ducks: xs.map((x) => freshDuck(x, ROWS - 1)),
    hearts: mode === 'solo' ? HEARTS : 0, winner: null, happened: [],
  };
}

export const start = (g: Game): Game => (g.phase === 'ready' ? { ...g, phase: 'playing' } : g);
export const pause = (g: Game): Game => (g.phase === 'playing' ? { ...g, phase: 'paused' } : g);
export const resume = (g: Game): Game => (g.phase === 'paused' ? { ...g, phase: 'playing' } : g);

/** How fast traffic runs: by all crossings, or in Versus by the leader's. */
export const tempo = (g: Pick<Game, 'mode' | 'ducks'>): number =>
  Math.min(FASTEST, 1 + FASTER * (g.mode === 'versus' ? 2 * Math.max(...g.ducks.map((d) => d.crossings)) : crossings(g)));

/** The left end of a thing on its lane at a time. */
export function placeOf(lane: Lane, t: Thing, clock: number): number {
  const x = (t.at + lane.speed * clock) % lane.span;
  return (x < 0 ? x + lane.span : x) - MARGIN;
}

/** Whether a duck at `x` in `row` is in trouble: hit on the road, or in the water with no log under it. */
export function inTrouble(lanes: readonly (Lane | null)[], row: number, x: number, clock: number): boolean {
  const lane = lanes[row];
  if (!lane) return false;
  const mid = x + 0.5;
  const over = (slack: number) => lane.things.some((t) => {
    const at = placeOf(lane, t, clock);
    return mid > at - slack && mid < at + t.len + slack;
  });
  return LANES[row] === 'road' ? over(HALF) : !over(TOES) || mid < 0 || mid > COLS;
}

const clampX = (x: number): number => Math.max(0, Math.min(COLS - 1, x));
const near = (a: Duck, b: Duck): boolean => a.row === b.row && Math.abs(a.x - b.x) < 0.7;
/** In range of a friend waiting on the strip: its own cell or one beside it. */
const reaches = (a: Duck, b: Duck): boolean => a.row === b.row && Math.abs(a.x - b.x) < 1.2;

/** Where a hop lands, or null for off the board. On land a duck stands in a whole cell. */
function landing(d: Pick<Duck, 'x' | 'row'>, dir: Dir): { x: number; row: number } | null {
  const row = d.row + STEP[dir].row;
  const x = d.x + STEP[dir].x;
  if (row < 0 || row >= ROWS) return null;
  if (LANES[row] === 'water') return x > -0.6 && x < COLS - 0.4 ? { x, row } : null;
  const whole = Math.round(x);
  return whole >= 0 && whole < COLS ? { x: whole, row } : null;
}

const moved = (d: Duck, to: { x: number; row: number }, dir: Dir): Duck =>
  ({ ...d, ...to, from: { x: d.x, row: d.row }, hop: 0, facing: dir, next: null });

/** Knocked over: Solo and Versus wait a moment, Together lies on the middle strip until its friend comes. */
function knock(g: Game, i: number, happened: Happening[]): Game {
  happened.push('down');
  const together = g.mode === 'together';
  const ducks = g.ducks.map((d, j) => {
    if (j !== i) return d;
    const at = together ? { x: Math.round(clampX(d.x)), row: STRIP } : { x: d.x, row: d.row };
    return { ...d, ...at, from: at, hop: HOP, next: null, down: together ? Infinity : DOWN_FOR };
  });
  const hearts = g.mode === 'solo' ? g.hearts - 1 : 0;
  const over = together ? ducks.every((d) => d.down !== null) : g.mode === 'solo' && hearts <= 0;
  return { ...g, ducks, hearts, phase: over ? 'over' : g.phase };
}

/**
 * Duck `i` hops. A hop pressed while the last is in the air waits for it; one off the board does
 * nothing. In Versus, hopping into the other duck shoves it a cell further (into whatever is there);
 * if it has nowhere to go, neither moves. Reaching the bank ahead counts a crossing and turns the duck round.
 */
export function hop(g: Game, i: number, dir: Dir): Game {
  const started = start(g);
  const me = started.ducks[i];
  if (started.phase !== 'playing' || !me || me.down !== null) return g;
  if (me.hop < HOP) return { ...started, ducks: started.ducks.map((d, j) => (j === i ? { ...d, next: dir } : d)) };
  const to = landing(me, dir);
  if (!to) return started;
  const happened: Happening[] = [...started.happened, 'hop'];
  let ducks = started.ducks.map((d, j) => (j === i ? moved(d, to, dir) : d));
  if (g.mode === 'versus') {
    const o = 1 - i;
    const other = ducks[o];
    if (other && other.down === null && near(ducks[i], other)) {
      const away = other.safe > 0 ? null : landing(other, dir);
      if (!away) return started;
      ducks = ducks.map((d, j) => (j === o ? { ...moved(d, away, dir), facing: d.facing } : d));
      happened.push('shove');
    }
  }
  let next: Game = { ...started, ducks, happened };
  // Both may have landed on a bank: the hopper's crossing counts first.
  for (const j of [i, 1 - i]) next = arrive(next, j);
  return next;
}

function arrive(g: Game, i: number): Game {
  const d = g.ducks[i];
  if (!d || g.phase !== 'playing' || d.row !== (d.goal === 'far' ? 0 : ROWS - 1)) return g;
  const done: Duck = { ...d, crossings: d.crossings + 1, goal: d.goal === 'far' ? 'near' : 'far' };
  const won = g.mode === 'versus' && done.crossings >= WIN;
  return { ...g, ducks: g.ducks.map((x, j) => (j === i ? done : x)), happened: [...g.happened, 'cross'], ...(won ? { winner: i, phase: 'over' as const } : {}) };
}

/** Moves everything on by `dt` seconds (small: a sixtieth). `happened` holds only this step's. */
export function step(g: Game, dt: number): Game {
  if (g.phase !== 'playing') return g;
  const clock = g.clock + dt * tempo(g);
  const flow = clock - g.clock;
  let next: Game = {
    ...g, clock, happened: [],
    ducks: g.ducks.map((d) => {
      const hopTime = Math.min(HOP, d.hop + dt);
      const safe = Math.max(0, d.safe - dt);
      if (d.down !== null) {
        const left = d.down - dt;
        if (left > 0) return { ...d, down: left };
        // Back on the bank it set out from.
        const row = d.goal === 'far' ? ROWS - 1 : 0;
        return { ...freshDuck(Math.round(clampX(d.x)), row), crossings: d.crossings, safe: SAFE_FOR };
      }
      const lane = LANES[d.row] === 'water' ? g.lanes[d.row] : null;
      return { ...d, hop: hopTime, safe, x: lane ? d.x + lane.speed * flow : d.x };
    }),
  };
  next.ducks.forEach((d, i) => {
    if (d.next && d.hop >= HOP && d.down === null) next = hop(next, i, d.next);
  });
  const happened = [...next.happened];
  next.ducks.forEach((d, i) => {
    if (d.down === null && next.phase === 'playing' && inTrouble(next.lanes, d.row, d.x, clock)) next = knock(next, i, happened);
  });
  // Together: a friend beside a duck on the strip helps it up.
  if (next.mode === 'together' && next.phase === 'playing') {
    const [a, b] = next.ducks;
    const lying = a.down !== null ? 0 : b.down !== null ? 1 : -1;
    if (lying >= 0 && next.ducks[1 - lying].down === null && reaches(next.ducks[1 - lying], next.ducks[lying])) {
      next = { ...next, ducks: next.ducks.map((d, i) => (i === lying ? { ...d, down: null, safe: SAFE_FOR } : d)) };
      happened.push('help');
    }
  }
  return { ...next, happened };
}
