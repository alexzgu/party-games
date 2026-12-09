import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import * as L from './logic';
import { view } from './view';

describe('Holdem views privacy', () => {
  it('shows each player only their own hole cards and hides all hole cards from spectators', () => {
    let g = L.newGame('g', 'HOLD', L.DEFAULT_SETTINGS);
    for (const pid of ['a', 'b', 'c']) g = (L.join(g, pid, pid.toUpperCase(), new Set()) as { game: L.Game }).game;
    g = L.start(g, 100, seeded(5));

    const va = view(g, 100, 'a');
    const vb = view(g, 100, 'b');
    const spec = view(g, 100, 'a', { spectator: true });
    const table = view(g, 100);

    expect(va.hole).toEqual(g.holes.a);
    expect(vb.hole).toEqual(g.holes.b);
    expect(va.hostPid).toBe('a');
    expect(view(g, 100, undefined, { online: new Set(['b']) }).hostPid).toBe('b');
    expect(spec.hole).toBeUndefined();
    expect(spec.spectator).toBe(true);
    expect(table.hole).toBeUndefined();
    expect(JSON.stringify(va)).not.toContain('"deck"');
    expect(JSON.stringify(va)).not.toContain('"holes"');
  });
});
