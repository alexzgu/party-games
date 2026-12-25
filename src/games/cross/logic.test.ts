import { describe, expect, it } from 'vitest';
import { hop, inTrouble, makeLanes, newGame, placeOf, start, step, tempo } from './logic';
import { COLS, DOWN_FOR, FASTEST, HEARTS, HOP, LANES, ROWS, STRIP, WIN, type Duck, type Game, type Mode } from './state';

const DT = 1 / 60;
const run = (g: Game, seconds: number): Game => { for (let t = 0; t < seconds; t += DT) g = step(g, DT); return g; };
/** A game with no traffic (logs everywhere), its ducks changed as given. */
function quiet(mode: Mode, ...over: Partial<Duck>[]): Game {
  const g = start(newGame(mode, 1));
  const log = { speed: 0, span: 40, things: [{ at: 0, len: 40, look: 0 }] };
  return { ...g, lanes: LANES.map((k) => (k === 'water' ? log : k === 'road' ? { speed: 0, span: 40, things: [] } : null)), ducks: g.ducks.map((d, i) => ({ ...d, ...over[i] })) };
}
/** A car parked over the whole of a row. */
const block = (g: Game, row: number): Game => ({ ...g, lanes: g.lanes.map((l, i) => (i === row ? { speed: 0, span: 40, things: [{ at: 0, len: 30, look: 0 }] } : l)) });
const settled = (g: Game) => run(g, HOP + DT);

describe('the road and river', () => {
  it('can be crossed from any seed, at the start and at full speed', () => {
    // Every place a duck could be, a hop at a time (0.12 s), hopping or waiting.
    const DTS = 0.12;
    for (let seed = 0; seed < 40; seed++) {
      for (const speed of [1, FASTEST]) {
        const lanes = makeLanes(seed);
        let places = new Map([[`${ROWS - 1}:4`, { row: ROWS - 1, x: 4 }]]);
        let crossed = false;
        for (let t = 0; t < 25 && !crossed; t += DTS) {
          const clock = t * speed, later = (t + DTS) * speed;
          const next = new Map<string, { row: number; x: number }>();
          for (const p of places.values()) {
            for (const [dx, dr] of [[0, 0], [0, -1], [-1, 0], [1, 0], [0, 1]]) {
              const row = p.row + dr;
              let x = p.x + dx;
              if (row < 0 || row >= ROWS) continue;
              if (LANES[row] !== 'water') x = Math.round(x);
              if (x < -0.6 || x > COLS - 0.4 || (LANES[row] !== 'water' && x > COLS - 1)) continue;
              if (row === 0) { crossed = true; continue; }
              const drift = LANES[row] === 'water' ? lanes[row]!.speed * (later - clock) : 0;
              if ([0, 0.5, 1].some((f) => inTrouble(lanes, row, x + drift * f, clock + (later - clock) * f))) continue;
              const at = x + drift;
              next.set(`${row}:${Math.round(at * 4)}`, { row, x: at });
            }
          }
          places = next;
        }
        expect(crossed, `seed ${seed} at ${speed}`).toBe(true);
      }
    }
  });
  it('keeps traffic moving without a jump in sight as things come round', () => {
    const lanes = makeLanes(7);
    for (const lane of lanes) {
      if (!lane) continue;
      for (const t of lane.things) {
        for (let c = 0; c < 40; c += 0.05) {
          const a = placeOf(lane, t, c), b = placeOf(lane, t, c + 0.05);
          const seen = (x: number) => x + t.len > 0 && x < COLS;
          if (Math.abs(a - b) > 1) expect(seen(a) || seen(b), `${a} to ${b}`).toBe(false);
        }
      }
    }
  });
});

describe('crossing', () => {
  it('counts at the bank ahead, then turns the duck round, and traffic speeds up', () => {
    let g = quiet('solo', { row: 1 });
    expect(tempo(g)).toBe(1);
    g = hop(g, 0, 'up');
    expect(g.ducks[0]).toMatchObject({ row: 0, crossings: 1, goal: 'near' });
    expect(g.happened).toContain('cross');
    expect(tempo(g)).toBeGreaterThan(1);
    g = settled(hop(settled(g), 0, 'down'));
    expect(hop(g, 0, 'up').ducks[0].crossings).toBe(1); // back on the same bank is no crossing
  });
  it('takes one hop pressed in the air, and none off the board', () => {
    let g = quiet('solo');
    expect(hop(g, 0, 'down').ducks[0].row).toBe(ROWS - 1);
    g = hop(hop(g, 0, 'up'), 0, 'up');
    expect(g.ducks[0].row).toBe(ROWS - 2);
    expect(settled(g).ducks[0].row).toBe(ROWS - 3);
  });
  it('rides a log, and falls in with none under it or off the side', () => {
    const g = quiet('solo', { row: 2, x: 4 });
    const ride = { ...g, lanes: g.lanes.map((l, i) => (i === 2 ? { ...l!, speed: 1 } : l)) };
    expect(run(ride, 1).ducks[0].x).toBeCloseTo(5, 1);
    expect(run(ride, 6).hearts).toBe(HEARTS - 1);
    const open = { ...g, lanes: g.lanes.map((l, i) => (i === 2 ? { ...l!, things: [] } : l)) };
    expect(step(open, DT).ducks[0].down).toBe(DOWN_FOR);
  });
});

describe('the three ways to play', () => {
  it('Solo: back to the bank it left, over after the last heart', () => {
    let g = step(block(quiet('solo', { row: 6, goal: 'near' }), 6), DT);
    expect(g.hearts).toBe(HEARTS - 1);
    expect(run(g, DOWN_FOR + DT).ducks[0]).toMatchObject({ row: 0, down: null });
    g = step(block({ ...quiet('solo', { row: 6 }), hearts: 1 }, 6), DT);
    expect(g.phase).toBe('over');
  });
  it('Together: a duck down waits on the strip for its friend; both down ends it', () => {
    let g = step(block(quiet('together', { row: 6, x: 3 }, { row: STRIP, x: 6 }), 6), DT);
    expect(g.ducks[0]).toMatchObject({ row: STRIP, x: 3, down: Infinity });
    expect(hop(g, 0, 'up').ducks[0].row).toBe(STRIP); // it cannot move by itself
    g = settled(hop(settled(hop(g, 1, 'left')), 1, 'left'));
    expect(g.ducks[0].down).toBeNull();
    g = step(block(quiet('together', { row: 6, x: 3 }, { row: 6, x: 6 }), 6), DT);
    expect(g.phase).toBe('over');
  });
  it('Versus: a hop into the other shoves it on, never off the board, and the first to five wins', () => {
    const g = hop(quiet('versus', { row: 6, x: 3 }, { row: 6, x: 4 }), 0, 'right');
    expect(g.ducks.map((d) => d.x)).toEqual([4, 5]);
    expect(g.happened).toContain('shove');
    const edge = hop(quiet('versus', { row: 6, x: COLS - 2 }, { row: 6, x: COLS - 1 }), 0, 'right');
    expect(edge.ducks.map((d) => d.x)).toEqual([COLS - 2, COLS - 1]);
    const last = hop(quiet('versus', { row: 1, crossings: WIN - 1 }, { crossings: WIN - 1 }), 0, 'up');
    expect(last).toMatchObject({ phase: 'over', winner: 0 });
  });
});
