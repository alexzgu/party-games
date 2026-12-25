import { describe, expect, it } from 'vitest';
import { read } from './words';
import { heard, hop, inTrouble, landing, makeRows, newGame, pace, placeOf, shoved, start, step, trainIn } from './logic';
import { CAM, climbed, COLS, FASTEST, HOP, MILE, VIEW, type Duck, type Game, type Made, type Mode, type Row } from './state';

const DT = 1 / 60;
const run = (g: Game, seconds: number): Game => { for (let t = 0; t < seconds; t += DT) g = step(g, DT); return g; };
const GRASS: Row = { kind: 'grass', lane: null, bushes: [] };
const log = { speed: 0, span: 60, margin: 5, things: [{ at: 0, len: 50, look: 0 }] };
const carAll: Row = { kind: 'road', lane: log, bushes: [] };
const river: Row = { kind: 'water', lane: log, bushes: [] };
/** A field of grass, some rows and ducks changed as given. */
function field(mode: Mode, rows: Record<number, Row> = {}, ...over: Partial<Duck>[]): Game {
  const g = start(newGame(mode, 1));
  return { ...g, rows: g.rows.map((_, i) => rows[i] ?? GRASS), ducks: g.ducks.map((d, i) => ({ ...d, ...over[i], ...(over[i]?.row ? { top: over[i].top ?? over[i].row } : {}) })) };
}
const settled = (g: Game) => run(g, HOP + DT);
const rowsOf = (seed: number, n: number) => makeRows([], { seed, way: 1, last: 'grass' } as Made, n).rows;

describe('the climb', () => {
  it('can be climbed from any seed, up to where everything runs at full speed', () => {
    // Every place a duck could be near the front, a hop at a time (0.12 s), hopping or waiting.
    const DTS = 0.12, GOAL = 190;
    expect(pace(GOAL)).toBe(FASTEST);
    for (let seed = 0; seed < 12; seed++) {
      const rows = rowsOf(seed, GOAL + 1);
      let places = new Map([['0:4', { row: 0, x: 4 }]]);
      let front = 0, since = 0;
      for (let t = 0; front < GOAL && t - since < 20; t += DTS) {
        const next = new Map<string, { row: number; x: number }>();
        for (const p of places.values()) {
          for (const dir of [null, 'up', 'left', 'right', 'down'] as const) {
            const to = dir ? landing({ rows, cam: p.row }, p, dir) : p;
            if (!to) continue;
            const drift = rows[to.row].kind === 'water' ? rows[to.row].lane!.speed * DTS : 0;
            if ([0, 0.5, 1].some((f) => inTrouble(rows[to.row], to.x + drift * f, t + DTS * f))) continue;
            const x = to.x + drift;
            next.set(`${to.row}:${Math.round(x * 4)}`, { row: to.row, x });
          }
        }
        const best = Math.max(...[...next.values()].map((p) => p.row));
        if (best > front) { front = best; since = t; }
        places = new Map([...next].filter(([, p]) => p.row > front - 4));
      }
      expect(front, `seed ${seed}`).toBeGreaterThanOrEqual(GOAL);
    }
  });
  it('is the same climb however it is made, on any phone', () => {
    const first = { seed: 9, way: 1, last: 'grass' } as Made;
    const a = makeRows([], first, 30), b = makeRows(a.rows, a.made, 90);
    expect(b.rows.slice(0, 90)).toEqual(makeRows([], first, 90).rows.slice(0, 90));
  });
  it('gets faster, with roads, rivers and trains', () => {
    const rows = rowsOf(3, 240);
    expect(new Set(rows.map((r) => r.kind))).toEqual(new Set(['grass', 'road', 'water', 'rail']));
    const speed = (part: Row[]) => { const s = part.filter((r) => r.kind === 'road').map((r) => Math.abs(r.lane!.speed)); return s.reduce((a, b) => a + b) / s.length; };
    expect(speed(rows.slice(180))).toBeGreaterThan(1.6 * speed(rows.slice(0, 40)));
  });
  it('brings things round only out of sight, and warns before a train', () => {
    for (const { kind, lane } of rowsOf(7, 120)) {
      if (!lane) continue;
      for (const t of lane.things) for (let c = 0; c < 25; c += 0.02) {
        const a = placeOf(lane, t, c), b = placeOf(lane, t, c + 0.02);
        const seen = (x: number) => x + t.len > 0 && x < COLS;
        if (Math.abs(a - b) > 1) expect(seen(a) || seen(b), `${kind} ${a} to ${b}`).toBe(false);
      }
      if (kind !== 'rail') continue;
      let last = trainIn(lane, 0);
      for (let c = 0.02; c < 12; c += 0.02) {
        const now = trainIn(lane, c);
        if (now === 0) expect(last).toBeLessThan(0.05); // it never arrives early
        last = now;
      }
    }
  });
});

describe('hopping', () => {
  it('counts the highest row once, and takes one hop pressed in the air', () => {
    let g = field('solo');
    g = hop(hop(g, 0, 'up'), 0, 'up');
    expect(g.ducks[0].row).toBe(1);
    g = settled(g);
    expect(g.ducks[0]).toMatchObject({ row: 2, top: 2 });
    g = settled(hop(g, 0, 'down'));
    expect([g.ducks[0].row, climbed(g), hop(g, 0, 'up').ducks[0].top]).toEqual([1, 2, 2]);
    expect(hop(field('solo', {}, { row: MILE - 1 }), 0, 'up').happened).not.toContain('mile'); // off the top of the screen
    expect(hop({ ...field('solo', {}, { row: MILE - 9 + 8 }), cam: MILE - 5, rows: Array(60).fill(GRASS) }, 0, 'up').happened).toContain('mile');
  });
  it('stops at bushes, the sides, the start and the top of the screen', () => {
    const g = field('solo', { 1: { ...GRASS, bushes: [4] } });
    expect(hop(g, 0, 'up').ducks[0].row).toBe(0);
    expect(hop(g, 0, 'down').ducks[0].row).toBe(0);
    expect(hop(field('solo', {}, { x: 0 }), 0, 'left').ducks[0].x).toBe(0);
    expect(hop(field('solo', {}, { row: CAM + VIEW - 1 }), 0, 'up').ducks[0].row).toBe(CAM + VIEW - 1);
  });
  it('rides a log, and falls in with none under it or off the side', () => {
    const ride = field('solo', { 2: { ...river, lane: { ...log, speed: 1 } } }, { row: 2, x: 4 });
    expect(run(ride, 1).ducks[0].x).toBeCloseTo(5, 1);
    expect(run(ride, 6).ducks[0].out).toBe('splash');
    expect(step(field('solo', { 2: { ...river, lane: { ...log, things: [] } } }, { row: 2 }), DT).ducks[0].out).toBe('splash');
  });
  it('leaves behind a duck that waits too long, and never one that has just begun', () => {
    let g = field('solo');
    expect(run(g, 2).cam).toBe(CAM);
    g = run(g, 14);
    expect([g.ducks[0].out, g.phase]).toEqual(['behind', 'over']);
  });
});

describe('the three ways to play', () => {
  it('Solo: one hit and it is over', () => {
    expect(step(field('solo', { 1: carAll }, { row: 1 }), DT)).toMatchObject({ phase: 'over', ducks: [{ out: 'hit' }] });
  });
  it('Together: whoever is left plays on alone, and both climbs count', () => {
    let g = step(field('together', { 3: carAll }, { row: 3 }, { row: 2 }), DT);
    expect([g.phase, g.ducks.map((d) => d.out)]).toEqual(['playing', ['hit', null]]);
    expect(hop(g, 0, 'up').ducks[0].row).toBe(3); // out is out
    g = settled(hop(g, 1, 'left'));
    expect(climbed(g)).toBe(5);
    g = step({ ...g, rows: g.rows.map((r, i) => (i === 2 ? carAll : r)) }, DT);
    expect(g.phase).toBe('over');
  });
  it('Together on one phone keeps the one behind on screen', () => {
    const g = run(field('together', {}, { row: 7 }, { row: 0 }), 1);
    expect(g.ducks[1].out).toBeNull();
  });
  it('Versus: the one left must climb past the other; as high is a draw', () => {
    let g = step(field('versus', { 3: carAll }, { row: 3 }, { row: 2 }), DT);
    expect(g.phase).toBe('playing');
    const up = { ...g, rows: g.rows.map(() => GRASS) };
    g = settled(hop(settled(hop(up, 1, 'up')), 1, 'up'));
    expect(g).toMatchObject({ phase: 'over', winner: 1 });
    expect(step(field('versus', { 3: carAll }, { row: 3, x: 1 }, { row: 3, x: 6 }), DT)).toMatchObject({ phase: 'over', winner: null });
    expect(step(field('versus', { 3: carAll }, { row: 3 }, { row: 5 }), DT)).toMatchObject({ phase: 'over', winner: 1 });
  });
  it('Versus: a hop into the other shoves it on, never off the board or into a bush', () => {
    const g = hop(field('versus', {}, { x: 3 }, { x: 4 }), 0, 'right');
    expect(g.ducks.map((d) => d.x)).toEqual([4, 5]);
    expect(g.happened).toContain('shove');
    expect(hop(field('versus', {}, { x: COLS - 2 }, { x: COLS - 1 }), 0, 'right').ducks.map((d) => d.x)).toEqual([COLS - 2, COLS - 1]);
  });
});

describe('a phone each', () => {
  const pair = (over: [Partial<Duck>, Partial<Duck>], rows = {}): [Game, Game] =>
    [0, 1].map((mine) => ({ ...field('versus', rows, ...over), mine })) as [Game, Game];
  const word = (g: Game, i: number) => { const { x, row, top, out, facing } = g.ducks[i]; return { x, row, top, out, facing }; };

  it('each phone judges only its own duck, and follows it', () => {
    const [a, b] = pair([{ row: 3 }, { row: 5 }], { 3: carAll });
    expect(step(b, DT).ducks[0].out).toBeNull();
    const hit = step(a, DT);
    expect(hit).toMatchObject({ phase: 'over', winner: 1 });
    expect(heard(b, 0, word(hit, 0))).toMatchObject({ phase: 'over', winner: 1, happened: ['out'] });
  });
  it('a shove is told to the other phone, which moves its own duck', () => {
    const [a, b] = pair([{ x: 3 }, { x: 4 }]);
    const pushed = hop(a, 0, 'right');
    expect([pushed.happened.includes('shove'), pushed.ducks.map((d) => d.x)]).toEqual([true, [4, 4]]);
    const took = shoved(heard(b, 0, word(pushed, 0)), 1, 'right');
    expect(took.ducks[1].x).toBe(5);
    expect(heard(pushed, 1, word(took, 1)).ducks.map((d) => d.x)).toEqual([4, 5]);
  });

  it('reads what the other phone says, and nothing else', () => {
    const duck = { x: 4, row: 7, top: 8, out: null, facing: 'up' };
    const all = [{ t: 'hi', run: 0 }, { t: 'go', run: 1, seed: 5, mode: 'versus' }, { t: 'duck', run: 1, clock: 2.5, duck }, { t: 'shove', run: 1, dir: 'left' }, { t: 'pause' }];
    for (const m of all) expect(read(JSON.parse(JSON.stringify(m)))).toEqual(m);
    const bad = [{ t: 'go', run: 1, seed: 5, mode: 'solo' }, { t: 'duck', run: 1, clock: 1, duck: { ...duck, row: 1e9 } }, { t: 'duck', run: 1, clock: 1, duck: null }, { t: 'shove', run: 1, dir: 'in' }, { t: 'x' }];
    for (const m of bad) expect(read(m)).toBeNull();
  });
});
