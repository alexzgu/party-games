// Jaywalkers rules. Every function is pure: it returns a new Game and never touches the old one,
// and the rows come from a seed, so a seed gives the same climb every time, on every phone.
import { nextRand } from '../snake/logic';
import {
  CAM, COLS, CREEP, CREEP_AFTER, CREEP_MOST, FASTER, FASTEST, HALF, HOP, MILE, TOES, VIEW,
  type Dir, type Duck, type Game, type Happening, type Kind, type Lane, type Made, type Mode, type Out, type Row, type Thing,
} from './state';

const STEP: Record<Dir, { x: number; row: number }> = {
  up: { x: 0, row: 1 }, down: { x: 0, row: -1 }, left: { x: -1, row: 0 }, right: { x: 1, row: 0 },
};
/** Grass to set out from. */
const START_ROWS = 3;
/** Trains first come at this row. */
const RAILS_FROM = 18;

const randomSeed = (): number => (Math.floor(Math.random() * 4294967296) ^ Date.now()) >>> 0;

/** How fast things run in a row: faster the higher it is. */
export const pace = (row: number): number => Math.min(FASTEST, 1 + FASTER * row);

/** Adds whole stretches (a road, a river, a railway, then grass) until there are at least `upTo` rows. */
export function makeRows(rows: readonly Row[], made: Made, upTo: number): { rows: Row[]; made: Made } {
  const out = [...rows];
  let { seed, way, last } = made;
  const rand = (from: number, to: number): number => {
    const r = nextRand(seed);
    seed = r.seed;
    return from + r.value * (to - from);
  };
  const lane = (kind: Kind): Lane => {
    way = way === 1 ? -1 : 1;
    const fast = pace(out.length);
    // 0 at the start, 1 from about row 175: longer stretches, shorter logs.
    const hard = (fast - 1) / (FASTEST - 1);
    if (kind === 'rail') {
      const speed = 15, len = 13;
      return { speed: way * speed, span: speed * rand(4.6 - hard, 7.5 - 2 * hard), margin: len + 1, things: [{ at: rand(0, 60), len, look: 0 }] };
    }
    const road = kind === 'road';
    const margin = 5;
    const things: Thing[] = [];
    let at = 0;
    while (at < COLS + margin) {
      const len = road ? (rand(0, 1) < 0.3 ? 2 : 1.3) : rand(2.6 - 0.7 * hard, 4 - 1.2 * hard);
      things.push({ at, len, look: Math.floor(rand(0, 4)) });
      at += len + (road ? rand(2.6, 5) : rand(1.2, 2.2));
    }
    return { speed: way * fast * (road ? rand(1, 2) : rand(0.6, 1.1)), span: at, margin, things };
  };
  const grass = (n: number, bushes: boolean) => {
    // One column stays clear through the whole stretch, so there is always a way on.
    const clear = Math.floor(rand(0, COLS));
    for (let i = 0; i < n; i++) {
      const taken = new Set<number>();
      if (bushes) for (let k = Math.floor(rand(0, 4)); k > 0; k--) taken.add(Math.floor(rand(0, COLS)));
      taken.delete(clear);
      out.push({ kind: 'grass', lane: null, bushes: [...taken].sort((a, b) => a - b) });
    }
  };
  if (!out.length) grass(START_ROWS, false);
  while (out.length < upTo) {
    const kinds: Kind[] = ['road', 'road', 'water', ...(out.length >= RAILS_FROM ? ['rail' as const] : [])];
    let kind = kinds[Math.floor(rand(0, kinds.length))];
    if (kind === last && kind !== 'road') kind = 'road'; // two rivers or railways in a row get dull
    last = kind;
    const most = kind === 'rail' ? 2 : Math.min(kind === 'road' ? 5 : 4, 2.5 + out.length / 35);
    const n = Math.floor(rand(1, most + 0.99));
    for (let i = 0; i < n; i++) out.push({ kind, lane: lane(kind), bushes: [] });
    grass(rand(0, 1) < 0.35 ? 2 : 1, true);
  }
  return { rows: out, made: { seed, way, last } };
}

const freshDuck = (x: number): Duck => ({ x, row: 0, top: 0, out: null, facing: 'up', from: { x, row: 0 }, hop: HOP, next: null });

export function newGame(mode: Mode, seed: number = randomSeed(), mine: number | null = null): Game {
  const xs = mode === 'solo' ? [(COLS - 1) / 2] : [2, COLS - 3];
  const first: Made = { seed: seed >>> 0, way: seed % 2 ? 1 : -1, last: 'grass' };
  return {
    mode, phase: 'ready', ...makeRows([], first, VIEW * 2), clock: 0, cam: CAM,
    ducks: xs.map(freshDuck), mine, winner: null, happened: [],
  };
}

export const start = (g: Game): Game => (g.phase === 'ready' ? { ...g, phase: 'playing' } : g);
export const pause = (g: Game): Game => (g.phase === 'playing' ? { ...g, phase: 'paused' } : g);
export const resume = (g: Game): Game => (g.phase === 'paused' ? { ...g, phase: 'playing' } : g);

/** The left end of a thing on its lane at a time. */
export function placeOf(lane: Lane, t: Thing, clock: number): number {
  const x = (t.at + lane.speed * clock) % lane.span;
  return (x < 0 ? x + lane.span : x) - lane.margin;
}

/** Seconds until a railway's train reaches the board; 0 while it is on it. */
export function trainIn(lane: Lane, clock: number): number {
  const t = lane.things[0];
  const at = placeOf(lane, t, clock);
  if (at < COLS && at + t.len > 0) return 0;
  const gap = lane.speed > 0 ? (at >= COLS ? lane.span : 0) - at - t.len : at + t.len <= 0 ? lane.span + at - COLS : at - COLS;
  return Math.max(0, gap / Math.abs(lane.speed));
}

/** Whether a duck at `x` in this row is in trouble: hit, or in the water with no log under it. */
export function inTrouble(row: Row | undefined, x: number, clock: number): Out | null {
  const lane = row?.lane;
  if (!lane) return null;
  const mid = x + 0.5;
  const over = (slack: number) => lane.things.some((t) => {
    const at = placeOf(lane, t, clock);
    return mid > at - slack && mid < at + t.len + slack;
  });
  if (row.kind !== 'water') return over(HALF) ? 'hit' : null;
  return !over(TOES) || mid < 0 || mid > COLS ? 'splash' : null;
}

const near = (a: Duck, b: Duck): boolean => a.row === b.row && Math.abs(a.x - b.x) < 0.7;

/** Where a hop lands, or null: off the board, into a bush, or above the screen. On land a duck stands in a whole cell. */
export function landing(g: Pick<Game, 'rows' | 'cam'>, d: Pick<Duck, 'x' | 'row'>, dir: Dir): { x: number; row: number } | null {
  const row = d.row + STEP[dir].row;
  const x = d.x + STEP[dir].x;
  const to = g.rows[row];
  if (!to || row > g.cam + VIEW - 1) return null;
  if (to.kind === 'water') return x > -0.6 && x < COLS - 0.4 ? { x, row } : null;
  const whole = Math.round(x);
  return whole >= 0 && whole < COLS && !to.bushes.includes(whole) ? { x: whole, row } : null;
}

const moved = (d: Duck, to: { x: number; row: number }, dir: Dir): Duck =>
  ({ ...d, ...to, top: Math.max(d.top, to.row), from: { x: d.x, row: d.row }, hop: 0, facing: dir, next: null });

const swap = (ducks: readonly Duck[], i: number, d: Duck): Duck[] => ducks.map((x, j) => (j === i ? d : x));

/**
 * Whether it is over. Solo and Together: everyone is out, so whoever is left in Together plays on
 * alone. Versus: the one left goes on until they have climbed past the other, or are out too.
 */
function settle(g: Game): Game {
  if (g.phase !== 'playing') return g;
  const [a, b] = g.ducks;
  if (g.mode !== 'versus') return g.ducks.every((d) => d.out) ? { ...g, phase: 'over' } : g;
  if (!a.out && !b.out) return g;
  const winner = a.top > b.top && b.out ? 0 : b.top > a.top && a.out ? 1 : null;
  return winner !== null || (a.out && b.out) ? { ...g, phase: 'over', winner } : g;
}

/**
 * Duck `i` hops. A hop pressed while the last is in the air waits for it; one with nowhere to land
 * does nothing. In Versus, hopping into the other duck shoves it a cell further (into whatever is
 * there); if it has nowhere to go, neither moves. With a phone each, the shove is only reported
 * (`happened`): the other phone moves its own duck (`shoved`).
 */
export function hop(g: Game, i: number, dir: Dir): Game {
  const started = start(g);
  const me = started.ducks[i];
  if (started.phase !== 'playing' || !me || me.out) return g;
  if (me.hop < HOP) return { ...started, ducks: swap(started.ducks, i, { ...me, next: dir }) };
  const to = landing(started, me, dir);
  if (!to) return started.ducks[i].facing === dir ? started : { ...started, ducks: swap(started.ducks, i, { ...me, facing: dir }) };
  const happened: Happening[] = [...started.happened, 'hop'];
  const landed = moved(me, to, dir);
  let ducks = swap(started.ducks, i, landed);
  const o = 1 - i, other = ducks[o];
  if (g.mode === 'versus' && other && !other.out && near(landed, other)) {
    const away = landing(started, other, dir);
    if (!away) return started;
    if (g.mine === null) ducks = swap(ducks, o, { ...moved(other, away, dir), facing: other.facing });
    happened.push('shove');
  }
  if (Math.floor(landed.top / MILE) > Math.floor(me.top / MILE)) happened.push('mile');
  return settle({ ...started, ducks, happened });
}

/** The other phone's duck hopped into this one: it goes a cell further, if it can. */
export function shoved(g: Game, i: number, dir: Dir): Game {
  const d = g.ducks[i];
  const to = g.phase === 'playing' && !d.out ? landing(g, d, dir) : null;
  return to ? settle({ ...g, ducks: swap(g.ducks, i, { ...moved(d, to, dir), facing: d.facing }), happened: [...g.happened, 'shove'] }) : g;
}

/** What one phone tells the other about its duck. */
export type Word = Pick<Duck, 'x' | 'row' | 'top' | 'out' | 'facing'>;

/** The other phone's duck, as that phone last said. */
export function heard(g: Game, i: number, w: Word): Game {
  const d = g.ducks[i];
  const hopped = w.row !== d.row || Math.abs(w.x - d.x) > 0.6;
  const next: Duck = { ...d, ...w, ...(hopped ? { from: { x: d.x, row: d.row }, hop: 0 } : {}) };
  return settle({ ...g, ducks: swap(g.ducks, i, next), happened: w.out && !d.out ? [...g.happened, 'out'] : g.happened });
}

/** The row the screen wants at its bottom edge: one duck a few rows up; Together the one behind stays in sight; Versus follows the leader. */
function wanted(g: Game): number {
  const up = g.ducks.filter((d) => !d.out);
  if (!up.length) return g.cam;
  const own = g.mine === null ? null : g.ducks[g.mine];
  if (own) return (own.out ? up[0] : own).row - 3;
  const rows = up.map((d) => d.row);
  const lead = Math.max(...rows);
  return g.mode === 'versus' ? lead - 4 : Math.min(lead - 3, Math.min(...rows) - 1);
}

/** Moves everything on by `dt` seconds (small: a sixtieth). `happened` holds only this step's. */
export function step(g: Game, dt: number): Game {
  if (g.phase !== 'playing') return g;
  const clock = g.clock + dt;
  const here = (i: number) => g.mine === null || g.mine === i;
  let next: Game = {
    ...g, clock, happened: [],
    ducks: g.ducks.map((d) => {
      const lane = !d.out && g.rows[d.row]?.kind === 'water' ? g.rows[d.row].lane : null;
      return { ...d, hop: Math.min(HOP, d.hop + dt), x: lane ? d.x + lane.speed * dt : d.x };
    }),
  };
  next.ducks.forEach((d, i) => {
    if (d.next && d.hop >= HOP && !d.out && here(i)) next = hop(next, i, d.next);
  });
  // The screen climbs by itself, faster the higher it is, and after the ducks.
  const creep = clock > CREEP_AFTER || g.ducks.some((d) => d.top > 0) ? Math.min(CREEP_MOST, CREEP * pace(Math.max(0, g.cam)) ** 1.4) : 0;
  const to = wanted(next);
  next = { ...next, cam: Math.max(g.cam + creep * dt, to > g.cam ? g.cam + (to - g.cam) * Math.min(1, dt * 6) : g.cam) };
  const happened = [...next.happened];
  next.ducks.forEach((d, i) => {
    if (d.out || !here(i)) return;
    const out = d.row < next.cam - 0.5 ? 'behind' : inTrouble(next.rows[d.row], d.x, clock);
    if (!out) return;
    happened.push('out');
    next = { ...next, ducks: swap(next.ducks, i, { ...d, out, next: null }) };
  });
  const highest = Math.max(next.cam, ...next.ducks.map((d) => d.row));
  if (next.rows.length < highest + VIEW * 2) next = { ...next, ...makeRows(next.rows, next.made, next.rows.length + VIEW) };
  return { ...settle(next), happened };
}
