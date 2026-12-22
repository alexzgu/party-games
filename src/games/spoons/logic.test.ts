import { describe, expect, it } from 'vitest';
import { GAMES } from '../../app.config';
import type { Card } from '../../lib/cards/deck';
import { cardList } from '../../lib/cards/notation';
import * as L from './logic';
import { readToHost } from './protocol';

import { conservation, table, withFour } from './fixtures.test-helper';

const pick = (g: L.Game, pid: string, now = 10, card: Card = g.hands[pid][0]) =>
  L.pass(g, pid, { t: 'pass', deal: g.deal, beat: g.beat, card: String(card) }, now);
const grab = (g: L.Game, pid: string, now = 10, dt?: number, open = g.phase === 'passing') =>
  L.grab(g, pid, { t: 'grab', deal: g.deal, open, dt }, now);

describe('passing', () => {
  it('requires exactly four of the same rank, irrespective of suit', () => {
    expect(L.hasFourOfAKind(cardList('As Ah Ad Ac'))).toBe(true);
    for (const text of ['', 'As', 'As Ah Ad', 'As Ah Ad 2c', 'As Ah Ad Ac 2c']) {
      expect(L.hasFourOfAKind(cardList(text))).toBe(false);
    }
  });

  it('locks without moving cards, then moves all cards together in clockwise order', () => {
    const g = table();
    let next = g;
    for (const pid of g.seats.slice(0, -1)) {
      next = pick(next, pid).game;
      expect(next.hands).toBe(g.hands);
      conservation(next);
    }
    next = pick(next, 'd').game;
    expect(next).toMatchObject({ beat: 1, beatAt: 6010, picks: {}, discard: [g.hands.d[0]], stock: g.stock.slice(1) });
    expect(next.hands).toEqual({
      a: [...g.hands.a.slice(1), g.stock[0]], b: [...g.hands.b.slice(1), g.hands.a[0]],
      c: [...g.hands.c.slice(1), g.hands.b[0]], d: [...g.hands.d.slice(1), g.hands.c[0]],
    });
    conservation(next);
  });

  it('handles stale and repeated passes silently but refuses illegal cards and changed locks', () => {
    const g = table();
    expect(pick(g, 'a', 10, g.hands.b[0])).toEqual({ game: g, refused: true });
    const locked = pick(g, 'a').game;
    expect(pick(locked, 'a')).toEqual({ game: locked, refused: false });
    expect(pick(locked, 'a', 10, g.hands.a[1])).toEqual({ game: locked, refused: true });
    const next = L.tick(locked, locked.beatAt!);
    expect(L.pass(next, 'a', { t: 'pass', deal: next.deal, beat: 0, card: '51' }, 6010)).toEqual({ game: next, refused: false });
  });

  it('silently ignores a delayed beat-0 pass from a previous round', () => {
    const open = grab(withFour(), 'a').game;
    const result = L.tick(open, open.grabAt!);
    const round2 = L.step(result, result.nextAt!);
    expect(round2).toMatchObject({ round: 2, deal: open.deal + 1, beat: 0, phase: 'passing' });
    const delayed = { t: 'pass' as const, deal: open.deal, beat: 0, card: String(round2.hands.a[0]) };
    expect(L.pass(round2, 'a', delayed, round2.at + 10)).toEqual({ game: round2, refused: false });
  });

  it('auto-picks for stalled and offline seats at the exact deadline', () => {
    const g = withFour();
    const locked = pick(g, 'b').game;
    const deadline = g.beatAt!;
    expect(L.tick(locked, deadline - 1)).toBe(locked);
    const next = L.tick(locked, deadline);
    expect(next.hands.c.at(-1)).toBe(g.hands.b[0]);
    expect(next.hands.d.at(-1)).toBe(L.autoPick(g.hands.c));
    expect(next.discard).toEqual([L.autoPick(g.hands.d)]);
    expect(next.beatAt).toBe(deadline + L.beatMs(g.settings));
    conservation(next);
  });

  it('recycles previous discards deterministically and caps a fully stalled round', () => {
    let g = table(8);
    while (g.stock.length) g = L.tick(g, g.beatAt!);
    const oldDiscard = g.discard;
    const recycled = L.tick(g, g.beatAt!);
    expect(recycled).toEqual(L.tick(JSON.parse(JSON.stringify(g)), g.beatAt!));
    expect(oldDiscard).toContain(recycled.hands.a.at(-1));
    expect(recycled.discard).toHaveLength(1);
    for (g = recycled; g.phase === 'passing'; g = L.tick(g, g.beatAt!)) conservation(g);
    expect(g).toMatchObject({ phase: 'grab', beat: L.MAX_BEATS, reason: 'timeout', opener: null, grabs: [] });
    conservation(g);
  });
});

describe('race and room lifecycle', () => {
  it('refuses bluffs and awards the opener and other claims in host arrival order', () => {
    const g = withFour();
    expect(grab(g, 'b')).toEqual({ game: g, refused: true });
    const open = grab(g, 'a').game;
    expect(open).toMatchObject({ phase: 'grab', opener: 'a', reason: 'four', grabAt: 5010, grabs: [{ pid: 'a', at: 10, rank: 1 }] });
    expect(pick(open, 'b').refused).toBe(true);
    expect(grab(open, 'a')).toEqual({ game: open, refused: false });
    const claim = grab(open, 'd', 10, 500).game;
    expect(grab(claim, 'd')).toEqual({ game: claim, refused: false });
    const done = grab(claim, 'b', 10, 0).game;
    expect(done).toMatchObject({ phase: 'result', score: { a: 1, d: 1, b: 1 }, misses: { c: 1 }, lastRound: { losers: ['c'] } });
    expect(done.lastRound?.grabs.map((c) => c.pid)).toEqual(['a', 'd', 'b']);
    expect(done.lastRound?.hands).toEqual(g.hands);
    expect(grab(done, 'c')).toEqual({ game: done, refused: false });
    expect(L.tick(done, done.nextAt!)).toMatchObject({ round: 2, beat: 0, seats: ['b', 'c', 'd', 'a'] });
  });

  it('closes at the deadline before a late claim and scores every missing seat', () => {
    const open = grab(withFour(), 'a').game;
    const done = grab(open, 'b', open.grabAt!).game;
    expect(done).toMatchObject({ phase: 'result', score: { a: 1 }, misses: { b: 1, c: 1, d: 1 } });
    const next = L.step(done, done.nextAt!);
    expect(L.grab(next, 'b', { t: 'grab', deal: open.deal, open: false }, done.nextAt!)).toEqual({ game: next, refused: false });
  });

  it('ignores a second concurrent open:true grab during grab phase until the player reacts with open:false, and refuses pre-armed open:false during passing', () => {
    const base = table();
    const fourA = cardList('7s 7h 7d 7c');
    const fourB = cardList('9s 9h 9d 9c');
    const rest = base.stock.concat(Object.values(base.hands).flat()).filter((c) => !fourA.includes(c) && !fourB.includes(c));
    const g: L.Game = {
      ...base,
      hands: { a: fourA, b: fourB, c: rest.splice(0, 4), d: rest.splice(0, 4) },
      stock: rest,
      discard: [],
    };
    // Pre-armed reaction grab (open: false) during passing is refused even with 4-of-a-kind.
    expect(L.grab(g, 'a', { t: 'grab', deal: g.deal, open: false }, 10)).toEqual({ game: g, refused: true });
    expect(L.grab(g, 'c', { t: 'grab', deal: g.deal, open: false }, 10)).toEqual({ game: g, refused: true });

    // Player A opens the race with open: true.
    const opened = L.grab(g, 'a', { t: 'grab', deal: g.deal, open: true }, 10);
    expect(opened.refused).toBe(false);
    expect(opened.game.phase).toBe('grab');
    expect(opened.game.grabs).toEqual([{ pid: 'a', at: 10, rank: 1 }]);

    // Player B's concurrent open: true arrives after A opened: silently ignored, does NOT win Spoon #2!
    const concurrentOpen = L.grab(opened.game, 'b', { t: 'grab', deal: g.deal, open: true }, 11);
    expect(concurrentOpen).toEqual({ game: opened.game, refused: false });
    expect(concurrentOpen.game.grabs).toHaveLength(1);

    // Once Player B reacts to the open race with open: false, they win Spoon #2!
    const reaction = L.grab(opened.game, 'b', { t: 'grab', deal: g.deal, open: false }, 20);
    expect(reaction.refused).toBe(false);
    expect(reaction.game.grabs).toEqual([
      { pid: 'a', at: 10, rank: 1 },
      { pid: 'b', at: 20, rank: 2 },
    ]);
  });

  it('holds and restores every clock across its deadline', () => {
    const passing = withFour(table(4, { rounds: 3, speed: 'chill' }));
    expect(passing.beatAt).toBe(10_000);
    const race = grab(passing, 'a').game;
    expect(race.grabAt).toBe(7010);
    const result = L.tick(race, race.grabAt!);
    for (const g of [passing, race, result]) {
      const at = g.deadline! - 800;
      const paused = L.pause(g, at);
      expect(L.left(paused, at + 90_000)).toBe(800);
      expect(L.tick(paused, at + 90_000)).toBe(paused);
      expect(L.step(paused, at + 90_000)).toBe(paused);
      const resumed = L.resume(paused, at + 90_000);
      expect(resumed.deadline).toBe(at + 90_800);
      const alias = g.phase === 'passing' ? 'beatAt' : g.phase === 'grab' ? 'grabAt' : 'nextAt';
      expect(resumed[alias]).toBe(resumed.deadline);
      expect(L.tick(resumed, resumed.deadline! - 1)).toBe(resumed);
      expect(L.tick(resumed, resumed.deadline!)).not.toBe(resumed);
    }
  });

  it('voids a reloaded race with reconnect grace, rejects old-deal beat-0 passes, and preserves frozen when paused', () => {
    const open = grab(withFour(), 'a').game;
    const reload = L.afterReload(JSON.parse(JSON.stringify(open)), 80_000);
    expect(reload).toMatchObject({
      phase: 'passing', round: open.round, beat: 0, deal: open.deal + 1,
      dealerIdx: open.dealerIdx, grabs: [], opener: null, score: open.score, misses: open.misses,
      beatAt: 80_000 + L.RECONNECT_MS + L.beatMs(open.settings),
    });
    expect(reload.hands).not.toEqual(open.hands);
    expect(L.reconnecting(reload, 80_001)).toBe(true);
    // Delayed beat-0 pass from the pre-reload deal is silently ignored even though round and beat match.
    const oldDealPass = { t: 'pass' as const, deal: open.deal, beat: 0, card: String(reload.hands.a[0]) };
    expect(L.pass(reload, 'a', oldDealPass, 80_050)).toEqual({ game: reload, refused: false });
    // Reloading a running passing beat adds RECONNECT_MS + beatMs grace.
    const runningReload = L.afterReload(reload, 90_000);
    expect(runningReload.beatAt).toBe(90_000 + L.RECONNECT_MS + L.beatMs(open.settings));
    // Reloading a paused passing beat preserves g.frozen untouched.
    const paused = L.pause(reload, reload.beatAt! - 1_234);
    expect(paused.frozen).toBe(1_234);
    const pausedReload = L.afterReload(JSON.parse(JSON.stringify(paused)), 120_000);
    expect(pausedReload.paused).toBe(paused.paused);
    expect(pausedReload.frozen).toBe(1_234);
    expect(L.left(pausedReload, 125_000)).toBe(1_234);
    expect(L.reconnecting(pausedReload, 120_001)).toBe(true);
    conservation(reload);
  });

  it('scores awarded spoons and populates lastRound when leaving or kicking mid-grab drops below MIN_PLAYERS', () => {
    const open = grab(withFour(table(3)), 'a', 10).game;
    expect(open).toMatchObject({ phase: 'grab', opener: 'a', grabs: [{ pid: 'a', at: 10, rank: 1 }] });

    const leftOver = L.leave(open, 'c', 25);
    expect(leftOver).toMatchObject({
      phase: 'over',
      deadline: null,
      score: { a: 1 },
      misses: { b: 1, c: 1 },
      lastRound: {
        round: open.round,
        opener: 'a',
        reason: 'four',
        grabs: [{ pid: 'a', at: 10, rank: 1 }],
        losers: ['b', 'c'],
      },
    });
    conservation(leftOver);

    // Works even if paused mid-grab when a player is kicked.
    const pausedGrab = L.pause(open, 20);
    const kickedOver = L.kick(pausedGrab, 'c', 30);
    expect(kickedOver).toMatchObject({
      phase: 'over',
      score: { a: 1 },
      misses: { b: 1, c: 1 },
      lastRound: { opener: 'a', losers: ['b', 'c'] },
    });
  });

  it('returns departed cards to the discard, and ends cleanly below three', () => {
    const g = table();
    const left = L.leave(g, 'a', 10);
    expect(left).toMatchObject({ phase: 'passing', seats: ['b', 'c', 'd'], discard: g.hands.a });
    conservation(left);
    const joined = L.join(left, 'a', 'A', new Set());
    if (!('game' in joined)) throw new Error(joined.error);
    expect(pick(joined.game, 'b').refused).toBe(false);
    const over = L.kick(joined.game, 'c', 11);
    expect(over).toMatchObject({ phase: 'over', deadline: null });
    conservation(over);
    expect(L.kick(table(3), 'c', 10).phase).toBe('over');
  });

  it('shows the last result before ending and rematches with a clean score and active players', () => {
    const g = grab(withFour(), 'a').game;
    const final = L.tick({ ...g, round: g.settings.rounds }, g.grabAt!);
    expect(final.phase).toBe('result');
    const over = L.step(final, final.nextAt!);
    expect(over.phase).toBe('over');
    const fresh = L.rematch(L.kick(over, 'd', 10_000), 'new');
    expect(fresh).toMatchObject({ phase: 'lobby', id: 'new', code: 'ROOM', score: {}, misses: {}, round: 0, deal: over.deal + 1 });
    expect(fresh.players.map((p) => p.pid)).toEqual(['a', 'b', 'c']);
    conservation(fresh);
  });
});

it('strictly parses only canonical wire messages and clamps advisory reaction time', () => {
  expect(readToHost({ t: 'pass', deal: 1, beat: 0, card: '0' })).toEqual({ t: 'pass', deal: 1, beat: 0, card: '0' });
  expect(readToHost({ t: 'pass', deal: 2, beat: 3, card: '51' })).toEqual({ t: 'pass', deal: 2, beat: 3, card: '51' });
  expect(readToHost({ t: 'grab', deal: 1, open: true })).toEqual({ t: 'grab', deal: 1, open: true });
  expect(readToHost({ t: 'grab', deal: 1, open: false, dt: -1 })).toEqual({ t: 'grab', deal: 1, open: false, dt: 0 });
  expect(readToHost({ t: 'grab', deal: 1, open: false, dt: 8000 })).toEqual({ t: 'grab', deal: 1, open: false, dt: 7000 });
  const skip = { t: 'host', cmd: 'skip', id: 'game', at: 1, phase: 'passing' };
  expect(readToHost(skip)).toEqual(skip);
  expect(readToHost({ t: 'host', cmd: 'skip' })).toBeNull();
  expect(readToHost({ ...skip, extra: true })).toBeNull();
  for (const raw of [null, [],
    { t: 'pass', beat: 0, card: '0' },
    { t: 'pass', deal: 0, beat: 0, card: '0' },
    { t: 'pass', deal: '1', beat: 0, card: '0' },
    { t: 'pass', round: 1, beat: 0, card: '0' },
    { t: 'pass', deal: 1, beat: -1, card: '0' },
    { t: 'pass', deal: 1, beat: 0, card: '00' },
    { t: 'pass', deal: 1, beat: 1, card: '0'.repeat(4096) },
    { t: 'pass', deal: 1, beat: Infinity, card: '51' },
    { t: 'grab', deal: 1 },
    { t: 'grab', deal: 1, open: 'true' },
    { t: 'grab', round: 1, open: true },
    { t: 'grab', deal: 0, open: false },
    { t: 'grab', deal: 1, open: false, dt: Infinity },
    { t: 'grab', deal: 1, open: false, dt: NaN },
    { t: 'grab', deal: 2, open: false, dt: '1' },
    { t: 'host', cmd: 'kick' },
    { t: 'host', cmd: 'pause', extra: {} }]) {
    expect(readToHost(raw)).toBeNull();
  }
});

it('advertises a player range in app.config matching MIN_PLAYERS–MAX_PLAYERS', () => {
  const info = GAMES.find((g) => g.id === 'spoons');
  expect(info?.players).toContain(`${L.MIN_PLAYERS}–${L.MAX_PLAYERS}`);
});
