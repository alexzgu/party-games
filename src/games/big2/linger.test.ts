import { afterEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../../lib/room/bots';
import { choose } from './bot';
import { lingering, LINGER_MS } from './linger.svelte';
import * as L from './logic';
import { view } from './view';

describe("a deal's last play", () => {
  afterEach(() => { vi.useRealTimers(); });

  it('stays on the table for a moment, then gives way to the result', () => {
    vi.useFakeTimers();
    let g: L.Game = L.start({ ...L.newGame('g', 'BCDF', L.DEFAULT_SETTINGS), players: ['a', 'b', 'c'].map((pid) => ({ pid, name: pid })) }, 0, seeded(9));
    const show = lingering();
    for (let t = 1; g.phase === 'turn' && t < 1000; t++) {
      const v = view(g, t, 'a');
      expect(show(v)).toBe(v);
      const m = choose(view(g, t, g.turn!))!;
      g = m.t === 'play' ? L.play(g, g.turn!, g.at, m.cards, t) : L.pass(g, g.turn!, g.at, t);
    }
    const end = view(g, 1000, 'a'), out = g.result!.out!;
    const held = show(end);
    expect([held.phase, held.table!.by, held.players.find((p) => p.pid === out)!.cards, held.turn]).toEqual(['turn', out, 0, undefined]);
    // The same end again, as the clock ticks.
    expect(show(view(g, 1100, 'a'))).toBe(held);
    vi.advanceTimersByTime(LINGER_MS);
    expect(show(end)).toBe(end);
    // A screen that opens on a result shows it at once.
    expect(lingering()(end)).toBe(end);
  });
});
