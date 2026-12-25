import { describe, expect, it } from 'vitest';
import { carryOn, newGame, pace, places, ready, shown, tap, valid, winner, type Game, type Pad } from './logic';

const round = { lives: 1, remind: false };
/** The player whose turn it is repeats the pattern and adds `pad`. */
const good = (g: Game, pad: Pad): Game => {
  let s = ready(g);
  if (s.phase === 'show') s = shown(s);
  for (const p of s.pattern) s = tap(s, p);
  return tap(s, pad);
};
const bad = (g: Game): Game => {
  let s = ready(g);
  if (s.phase === 'show') s = shown(s);
  return tap(s, ((s.pattern[0] + 1) % 4) as Pad);
};

describe('passed round', () => {
  it('starts with one tap, then each player repeats it all and adds one', () => {
    let g = good(newGame(['Ana', 'Ben', 'Cy'], round), 2);
    expect(g).toMatchObject({ pattern: [2], turn: 1, phase: 'gate' });
    g = good(good(g, 0), 0);
    expect(g).toMatchObject({ pattern: [2, 0, 0], turn: 0 });
    expect(g.players.map((p) => p.best)).toEqual([0, 1, 2]);
    expect(ready(g).phase).toBe('repeat');
  });
  it('puts a player out on a miss, plays the pattern to the next, and the last one left wins', () => {
    let g = bad(good(newGame(['Ana', 'Ben', 'Cy'], round), 2));
    expect(g).toMatchObject({ phase: 'missed', wrong: 3, out: [1] });
    g = carryOn(g);
    expect(g).toMatchObject({ phase: 'gate', turn: 2, pattern: [2], replay: true });
    expect(ready(g)).toMatchObject({ phase: 'show', replay: false });
    g = good(g, 1); // Cy; Ben is skipped after Ana
    g = good(g, 1);
    expect(g.turn).toBe(2);
    g = carryOn(bad(g));
    expect(g.phase).toBe('over');
    expect(winner(g)).toBe(0);
    expect(places(g)).toEqual([0, 2, 1]);
  });
  it('spends a life before putting anyone out', () => {
    const g = carryOn(bad(good(newGame(['Ana', 'Ben'], { lives: 2, remind: false }), 0)));
    expect(g).toMatchObject({ phase: 'gate', turn: 0, out: [] });
    expect(g.players[1].lives).toBe(1);
  });
  it('plays the pattern before every turn when asked to', () => {
    expect(ready(good(newGame(['Ana', 'Ben'], { lives: 1, remind: true }), 0)).phase).toBe('show');
  });
  it('ignores taps while the phone plays or nobody is ready', () => {
    const g = good(newGame(['Ana', 'Ben'], { lives: 1, remind: true }), 0);
    expect(tap(g, 1)).toBe(g);
    const s = ready(g);
    expect(tap(s, 1)).toBe(s);
  });
});

it('takes back a saved game as it was, and nothing broken', () => {
  const g = carryOn(bad(good(newGame(['Ana', 'Ben', 'Cy'], round), 2)));
  expect(valid(JSON.parse(JSON.stringify(g)))).toEqual(g);
  for (const broken of [null, {}, { ...g, turn: 3 }, { ...g, pattern: [9] }, { ...g, phase: 'repeat', at: 1 }, { ...g, players: [] }]) expect(valid(broken)).toBeNull();
});

describe('solo', () => {
  it('adds a tap by itself after each pattern repeated, and ends on a miss', () => {
    let g = ready(newGame([], round), () => 0.99);
    expect(g).toMatchObject({ pattern: [3], phase: 'show' });
    g = tap(shown(g), 3, () => 0);
    expect(g).toMatchObject({ pattern: [3, 0], phase: 'show' });
    expect(g.players[0].best).toBe(1);
    g = carryOn(tap(shown(g), 1));
    expect(g.phase).toBe('over');
    expect(winner(g)).toBeNull();
  });
});

it('plays longer patterns quicker, down to a pace people can still follow', () => {
  expect(pace(10).lit).toBeLessThan(pace(2).lit);
  expect(pace(80).lit).toBe(200);
});
