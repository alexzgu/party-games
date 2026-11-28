import { describe, expect, it } from 'vitest';
import { enter, left, pause, resume, type Clocked } from './table';

const turn: Clocked = { phase: 'turn', at: 3, deadline: 30_000, paused: null, frozen: null, quiet: null };

describe('table clock', () => {
  it('a new phase entered while paused stays paused, its clock held at full length until resumed', () => {
    const paused = pause(turn, 10_000);
    const next = enter(paused, 'turn', 50_000, 30_000);
    expect([next.at, next.paused, next.frozen, left(next, 1e9)]).toEqual([4, 10_000, 30_000, 30_000]);
    expect(resume(next, 80_000).deadline).toBe(110_000);
    const untimed = enter(paused, 'turn', 50_000);
    expect([untimed.paused, untimed.frozen, resume(untimed, 80_000).deadline]).toEqual([10_000, null, null]);
  });

  it('the end is never paused, and a running game enters a running phase', () => {
    expect(enter(pause(turn, 10_000), 'over', 50_000)).toMatchObject({ phase: 'over', paused: null, frozen: null, deadline: null });
    expect(enter(turn, 'turn', 50_000, 30_000)).toMatchObject({ paused: null, frozen: null, deadline: 80_000 });
  });
});
