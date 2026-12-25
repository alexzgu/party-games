import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../room/bots';
import { choose as big2Move } from '../../games/big2/bot';
import { cues as big2Cues } from '../../games/big2/cues';
import * as B from '../../games/big2/logic';
import { view as big2View } from '../../games/big2/view';
import { cues as fishCues } from '../../games/fish/cues';
import * as F from '../../games/fish/logic';
import { view as fishView } from '../../games/fish/view';
import { cues as holdemCues } from '../../games/holdem/cues';
import * as H from '../../games/holdem/logic';
import { view as holdemView } from '../../games/holdem/view';
import { cues as spoonCues } from '../../games/spoons/cues';
import { demo as spoons } from '../../games/spoons/demo';
import { cardSfx, sound, type Cue } from './sounds';

const names = (cues: Cue[]) => cues.map((c) => c.s);
const seats = ['a', 'b', 'c'].map((pid) => ({ pid, name: pid.toUpperCase() }));

describe('what the card tables sound like', () => {
  it('Big 2: every play and pass of a whole game once, my turn to me alone, and the end', () => {
    let g = B.start({ ...B.newGame('g', 'BCDF', B.DEFAULT_SETTINGS), players: seats }, 0, seeded(9));
    const heard: Cue[] = [];
    let plays = 0, passes = 0, turns = 0, mine = 0;
    for (let t = 1; g.phase !== 'over' && t < 3000; t++) {
      const was = g;
      if (g.phase === 'turn') {
        const m = big2Move(big2View(g, t, g.turn!))!;
        if (m.t === 'play') plays++; else passes++;
        g = m.t === 'play' ? B.play(g, g.turn!, g.at, m.cards, t) : B.pass(g, g.turn!, g.at, t);
      } else g = B.step(g, t, seeded(t));
      // A play that ends the deal gives way to the result's own sound.
      if (g.phase !== 'turn' && was.phase === 'turn') plays--;
      if (g.phase === 'turn' && g.turn === 'a' && (was.turn !== 'a' || was.phase !== 'turn')) turns++;
      const table = big2Cues(big2View(was, t), big2View(g, t));
      heard.push(...table);
      expect(names(table)).not.toContain('turn');
      mine += names(big2Cues(big2View(was, t, 'a'), big2View(g, t, 'a'), 'a')).filter((s) => s === 'turn').length;
      // The same moment again, as when only the clock moved on.
      expect(big2Cues(big2View(g, t), big2View(g, t + 1))).toEqual([]);
    }
    const count = (s: string) => names(heard).filter((x) => x === s).length;
    expect([count('slap'), count('knock'), count('win'), mine]).toEqual([plays, passes, g.settings.deals, turns]);
  });

  it('Big 2: the deal is won by whoever went out, and lost by the rest', () => {
    let g = B.start({ ...B.newGame('g', 'BCDF', B.DEFAULT_SETTINGS), players: seats }, 0, seeded(9));
    let was = g;
    for (let t = 1; g.phase === 'turn' && t < 1000; t++) {
      was = g;
      const m = big2Move(big2View(g, t, g.turn!))!;
      g = m.t === 'play' ? B.play(g, g.turn!, g.at, m.cards, t) : B.pass(g, g.turn!, g.at, t);
    }
    const end = seats.map(({ pid }) => names(big2Cues(big2View(was, 1, pid), big2View(g, 1, pid), pid)).join());
    expect(end).toEqual(seats.map(({ pid }) => (pid === g.result!.out ? 'win' : 'lose')));
  });

  it('Go Fish: cards handed over, or a splash and a draw', () => {
    const room = { ...F.newGame('g', 'BCDF', F.DEFAULT_SETTINGS), players: seats };
    const g = F.start(room, 0, seeded(4));
    expect(names(fishCues(fishView(room, 0), fishView(g, 0)))).toEqual(['shuffle']);
    const by = g.turn!, from = seats.find((p) => p.pid !== by)!.pid;
    const ranks = [...new Set(g.hands[by].map((c) => (c % 13) + 1))] as (1 | 2)[];
    const has = (r: number) => g.hands[from].some((c) => (c % 13) + 1 === r);
    const outcomes = ranks.map((r) => ({ r, got: has(r), s: names(fishCues(fishView(g, 1), fishView(F.ask(g, by, g.at, from, r, 1), 1))) }));
    expect(outcomes.length).toBeGreaterThan(1);
    for (const o of outcomes) expect(o.s.slice(0, o.got ? 1 : 2)).toEqual(o.got ? ['slap'] : ['plop', 'draw']);
  });

  it("Hold'em: a call is chips, a check a knock, the flop three cards, a fold a sweep", () => {
    let g = H.start({ ...H.newGame('g', 'HOLD', H.DEFAULT_SETTINGS), players: seats }, 0, seeded(12));
    const heard: string[][] = [];
    const act = (t: 'call' | 'check' | 'fold') => {
      const was = g;
      g = H.act(g, g.turn!, g.at, { t } as H.Move, 1);
      const cues = holdemCues(holdemView(was, 1), holdemView(g, 1));
      heard.push(cues.map((c) => c.s + (c.s === 'slap' ? c.n : '')));
    };
    act('call'); act('call'); act('check'); act('fold'); act('fold');
    expect(heard.slice(0, 4)).toEqual([['chips'], ['chips'], ['knock', 'slap3'], ['sweep']]);
    expect(heard[4]).toEqual(['sweep', 'chips', 'flourish']);
  });

  it('Spoons: an alarm and a clink as the grab opens, and a sad note for who missed', () => {
    const [open, grab, result] = ['open', 'grab', 'result'].map((k) => spoons(k, true));
    expect(names(spoonCues(open, grab, '1'))).toEqual(['alarm', 'spoon']);
    const lost = result.lastRound!.losers[0];
    expect(names(spoonCues(grab, result, lost))).toContain('lose');
    expect(names(spoonCues(grab, result, '1'))).not.toContain('lose');
  });
});

describe('playing them', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("plays only the last three, others' moves fainter on a player's own phone", () => {
    const slap = vi.spyOn(cardSfx, 'slap').mockImplementation(() => {});
    const five: Cue[] = [1, 2, 3, 4, 5].map((n) => ({ s: 'slap', n, by: n === 5 ? 'me' : 'x' }));
    sound(five, 'me', true);
    vi.runAllTimers();
    expect(slap.mock.calls).toEqual([[0.35, 3], [0.35, 4], [1, 5]]);
    slap.mockClear();
    sound(five.slice(0, 1), 'me');
    expect(slap.mock.calls).toEqual([[1, 1]]);
  });
});
