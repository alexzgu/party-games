import { describe, expect, it } from 'vitest';
import * as L from './logic';
import { view, type View } from './view';

const PIDS = ['a', 'b', 'c', 'd'];
function room() {
  let g = L.newGame('g', 'BCDF', L.DEFAULT_SETTINGS);
  for (const pid of PIDS) g = (L.join(g, pid, pid.toUpperCase(), new Set()) as { game: L.Game }).game;
  return L.start(g, ['text the wrong person', 'nap at a party'], 0);
}
const voted = (picks: Record<string, string>) => Object.entries(picks).reduce((g, [pid, to]) => L.vote(g, pid, g.at, g.round!.n, to), room());
/** Every message the host would send: its own screen's view and each phone's, with the phone's own pick and points left out. */
const sent = (g: L.Game): View[] => [view(g, 1), ...PIDS.map((pid) => { const { mine: _m, score: _s, ...rest } = view(g, 1, pid); return rest as View; })];

// Two rooms where the same players voted and the counts match, but different people voted for
// whom (so different people score): every view must be the same, or a view gives a vote away.
const one = { a: 'c', b: 'c', c: 'd' };
const two = { a: 'c', c: 'c', b: 'd' };

describe('Most Likely To views', () => {
  it('never say who voted for whom: while voting, at the reveal, on the next prompt, or after a voted-for player leaves', () => {
    const g1 = voted(one), g2 = voted(two);
    expect(sent(g1)).toEqual(sent(g2));
    expect(sent(L.step(g1, 1))).toEqual(sent(L.step(g2, 1)));
    expect(L.step(g1, 1).scores).not.toEqual(L.step(g2, 1).scores); // the rooms do differ
    expect(sent(L.step(L.step(g1, 1), 2))).toEqual(sent(L.step(L.step(g2, 1), 2)));
    expect(sent(L.leave(g1, 'd'))).toEqual(sent(L.leave(g2, 'd')));
  });

  it("send a phone only its own pick and points, and the reveal's counts", () => {
    const g = voted(one);
    expect([view(g, 1).mine, view(g, 1, 'a').mine, view(g, 1, 'd').mine]).toEqual([undefined, 'c', undefined]);
    expect(view(g, 1).voted).toEqual(['a', 'b', 'c']);
    const r = L.step(g, 1);
    expect(view(r, 1).tally).toEqual({ counts: [{ pid: 'c', votes: 2 }, { pid: 'd', votes: 1 }, { pid: 'a', votes: 0 }, { pid: 'b', votes: 0 }], top: ['c'] });
    expect([view(r, 1, 'a').score, view(r, 1, 'c').score, view(r, 1).score]).toEqual([1, 0, undefined]);
    for (const v of sent(r)) expect(JSON.stringify(v)).not.toMatch(/score|votes":\{/);
  });

  it('keep telling a phone its counted vote when the player it picked leaves during the reveal', () => {
    const r = L.leave(L.step(voted(one), 1), 'c');
    expect([view(r, 2, 'a').mine, view(r, 2, 'a').score]).toEqual(['c', 1]);
  });
});
