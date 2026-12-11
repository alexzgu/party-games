import { describe, expect, it } from 'vitest';
import { GAMES } from '../../app.config';
import * as L from './logic';
import { ink, photos, room } from './fixtures.test-helper';
import { readToHost } from './protocol';

describe('Picture Reveal rules', () => {
  it.each([0, 1, 2, 3, 4])('scores stage %i plus exactly one first-solver bonus', (stage) => {
    let g = L.start(room(), photos, 0);
    for (let i = 0; i < stage; i++) g = L.sharpen(g, i + 1);
    const item = L.pictureAt(g)!;
    g = L.guess(g, 'a', item.also![0].toUpperCase(), 100).game;
    g = L.guess(g, 'b', item.answer, 200).game;
    expect(g.solved.a).toEqual({ stage, points: 550 - stage * 100, at: 100 });
    expect(g.solved.b.points).toBe(500 - stage * 100);
    expect(g.players.map((p) => p.score)).toEqual([550 - stage * 100, 500 - stage * 100, 0]);
    expect(L.guess(g, 'a', item.answer, 201)).toEqual({ game: g, refused: true });
    expect(g.guesses).toEqual([]);
    expect(g.phase).toBe('reveal');
    g = L.guess(g, 'c', item.answer, 300).game;
    expect(g.phase).toBe('roundEnd');
    expect(L.tick(g, 300 + L.ROUND_END_MS)).toMatchObject({ phase: 'reveal', round: 2, stage: 0, solved: {} });
  });

  it('retains only safe, capped public guesses and private notes for a near miss', () => {
    let g = L.start(room(), photos, 0);
    const item = L.pictureAt(g)!;
    g = L.guess(g, 'a', item.also![0].slice(1), 1).game;
    expect(g.notes.a).toBe('close');
    expect(g.guesses.at(-1)).toEqual({ pid: 'a', text: 'Close!', close: true, at: 1 });
    g = L.guess(g, 'a', `it has to be ${item.answer} surely`, 2).game;
    expect(g.notes.a).toBe('miss');
    expect(g.guesses).toHaveLength(1);
    for (let i = 0; i < 45; i++) g = L.guess(g, 'b', `banana ${i}`, 3 + i).game;
    expect(g.guesses).toHaveLength(L.FEED_MAX);
    expect(g.guesses.at(-1)?.text).toBe('banana 44');
  });

  it('uses the stage clock, settles a late guess at the new stage and ends after stage four', () => {
    let g = L.start(room(), photos, 0);
    const answer = L.pictureAt(g)!.answer;
    expect(L.tick(g, 9999)).toBe(g);
    g = L.guess(g, 'a', answer, 10000).game;
    expect(g.solved.a.points).toBe(450);
    for (const stage of [2, 3, 4]) {
      g = L.tick(g, stage * 10000);
      expect(g).toMatchObject({ stage, stageAt: (stage + 1) * 10000, phase: 'reveal' });
    }
    const late = L.guess(g, 'b', answer, 50000);
    expect(late.refused).toBe(true);
    expect(late.game.phase).toBe('roundEnd');
    expect(late.game.stageAt).toBeNull();
    const catchup = L.tick(L.start(room(), photos, 0), 45000);
    expect(catchup).toMatchObject({ phase: 'reveal', stage: 4, stageAt: 50000 });
  });

  it('starts draw, accepts validated drawings once, and excludes each picture author', () => {
    let g = L.start(room('draw'), [], 0);
    expect(g.phase).toBe('draw');
    expect(new Set(Object.values(g.drawPrompts)).size).toBe(3);
    expect(L.submitDraw(g, 'a', [], 1)).toBe(g);
    g = L.submitDraw(g, 'a', ink, 1);
    expect(L.submitDraw(g, 'a', ink, 2)).toBe(g);
    g = L.submitDraw(g, 'b', ink, 3);
    g = L.submitDraw(g, 'c', ink, 4);
    expect(g.items).toHaveLength(3);
    expect(g.drawPrompts).toEqual({});
    const item = L.pictureAt(g)!;
    expect(item.ref.kind).toBe('ink');
    expect(L.guess(g, item.authorPid!, item.answer, 5)).toEqual({ game: g, refused: true });
    for (const pid of g.roster.filter((pid) => pid !== item.authorPid)) g = L.guess(g, pid, item.answer, 6).game;
    expect(g.phase).toBe('roundEnd');
    expect(g.players.find((p) => p.pid === item.authorPid)?.score).toBe(0);
  });

  it('uses partial drawings at timeout, and ends cleanly when no one drew', () => {
    const draw = L.start(room('draw'), [], 0);
    const g = L.tick(L.submitDraw(draw, 'a', ink, 1), L.DRAW_MS);
    expect(g.phase).toBe('reveal');
    expect(g.items.map((p) => p.authorPid)).toEqual(['a']);
    expect(L.step(L.tick(g, L.DRAW_MS + 50000), L.DRAW_MS + 50001).phase).toBe('over');
    expect(L.tick(draw, L.DRAW_MS).phase).toBe('over');
  });

  it('honors pause and reload grace, reconnects seats, and can rematch without kicked players', () => {
    let g = L.start(room(), photos, 0);
    const answer = L.pictureAt(g)!.answer;
    g = L.pause(g, 4000);
    expect(L.left(g, 20000)).toBe(6000);
    expect(L.tick(g, 20000)).toBe(g);
    expect(L.guess(g, 'a', answer, 20000).refused).toBe(true);
    g = L.resume(L.afterReload(g, 20000), 21000);
    expect(g.stageAt).toBe(27000);
    g = L.afterReload(g, 30000);
    expect(g.stageAt).toBe(42000);
    g = L.guess(g, 'a', answer, 31000, new Set(['a'])).game;
    expect(g.phase).toBe('reveal');
    g = L.kick(g, 'b', 40001);
    expect(L.join(g, 'b', 'B').error).toBeTruthy();
    g = L.leave(g, 'c', 40002);
    expect(g.phase).toBe('roundEnd');
    expect(L.join(g, 'c', 'C')).toMatchObject({ pid: 'c' });
    // Rematch is ignored while the game is still in progress.
    expect(L.rematch(g, 'again')).toBe(g);
    let t = 40003;
    while (g.phase !== 'over') g = L.step(g, t++);
    const reset = L.rematch(g, 'again');
    expect(reset).toMatchObject({ phase: 'lobby', items: [], players: [{ pid: 'a', score: 0 }], kicked: ['b'] });
  });

  it('ignores rematch unless phase is over', () => {
    const lobby = room();
    expect(L.rematch(lobby, 'r1')).toBe(lobby);
    const draw = L.start(room('draw'), [], 0);
    expect(L.rematch(draw, 'r2')).toBe(draw);
    const reveal = L.start(lobby, photos, 0);
    expect(L.rematch(reveal, 'r3')).toBe(reveal);
    const roundEnd = L.revealAnswer(reveal, 10);
    expect(roundEnd.phase).toBe('roundEnd');
    expect(L.rematch(roundEnd, 'r4')).toBe(roundEnd);
  });

  it('ignores round-mismatched guesses silently without scoring or polluting the feed', () => {
    let g = L.start(room(), photos, 0);
    const r1 = L.pictureAt(g)!;
    // Advance to round 2.
    g = L.step(L.revealAnswer(g, 10), 20);
    expect(g.round).toBe(2);
    const r2 = L.pictureAt(g)!;
    // A late guess from round 1 carrying round 2's answer (or any text) is ignored silently.
    expect(L.guess(g, 'a', r2.answer, 21, undefined, 1)).toEqual({ game: g, refused: false });
    expect(L.guess(g, 'a', r1.answer, 22, undefined, 1)).toEqual({ game: g, refused: false });
    expect(L.guess(g, 'a', r2.answer, 23, undefined, 3)).toEqual({ game: g, refused: false });
    expect(g.solved).toEqual({});
    expect(g.guesses).toEqual([]);
    expect(g.notes).toEqual({});
    // Matching round scores normally.
    const ok = L.guess(g, 'a', r2.answer, 24, undefined, 2);
    expect(ok.refused).toBe(false);
    expect(ok.game.solved.a).toBeDefined();
  });

  it('runs on one screen without a seat and shows the answer on demand', () => {
    const lobby = L.newGame('local', '', { ...L.defaultSettings('photos'), rounds: 4 });
    expect(L.start(lobby, photos, 0)).toBe(lobby);
    const playing = L.startSolo(lobby, photos, 0);
    expect(playing).toMatchObject({ phase: 'reveal', roster: [], round: 1 });
    expect(L.revealAnswer(playing, 1).phase).toBe('roundEnd');
    expect(L.step(L.revealAnswer(playing, 1), 2).round).toBe(2);
  });

  it('does not silently borrow unselected drawing prompts', () => {
    const lobby = room('draw');
    expect(L.start(lobby, photos.slice(0, 2), 0)).toBe(lobby);
    const game = L.start(lobby, photos, 0);
    expect(Object.values(game.drawPrompts).every((p) => photos.some((item) => item.answer === p))).toBe(true);
  });

  it('requires seats and enough selected pictures, with deterministic no-repeat deals', () => {
    const solo = room('photos', 1);
    expect(L.canStart(solo, photos)).toBe(false);
    const g = room();
    expect(L.start(g, photos.slice(1), 0)).toBe(g);
    expect(L.start(g, photos, 0)).toEqual(L.start(g, photos, 0));
    expect(new Set(L.start(g, photos, 0).items.map((p) => p.id)).size).toBe(4);
    expect(L.join(room('photos', 10), 'extra', 'Extra').error).toBeTruthy();
  });
});

it('validates wire commands and strips extra fields', () => {
  expect(readToHost({ t: 'guess', text: '  banana ', answer: 'ignored' })).toEqual({ t: 'guess', text: 'banana' });
  expect(readToHost({ t: 'guess', text: '  banana ', round: 2 })).toEqual({ t: 'guess', text: 'banana', round: 2 });
  expect(readToHost({ t: 'draw', drawing: ink })).toEqual({ t: 'draw', drawing: ink });
  for (const cmd of ['start', 'pause', 'skip', 'rematch']) expect(readToHost({ t: 'host', cmd })).toEqual({ t: 'host', cmd });
  for (const raw of [null, [], 'guess', { t: 'guess', text: 42 }, { t: 'guess', text: ' ' }, { t: 'guess', text: 'a'.repeat(81) },
    { t: 'guess', text: 'banana', round: 0 }, { t: 'guess', text: 'banana', round: -1 },
    { t: 'guess', text: 'banana', round: 1.5 }, { t: 'guess', text: 'banana', round: '1' }, { t: 'guess', text: 'banana', round: null },
    { t: 'host', cmd: 'kick' }, { t: 'draw', drawing: [] }, { t: 'draw', drawing: [{ c: 100, w: 5, p: [0, 0] }] }]) {
    expect(readToHost(raw)).toBeNull();
  }
});

it('advertises MIN_PLAYERS–MAX_PLAYERS in app.config.ts', () => {
  const info = GAMES.find((g) => g.id === 'reveal')!;
  expect(info.players).toContain(`${L.MIN_PLAYERS}–${L.MAX_PLAYERS}`);
});

describe('guess-only TV seat', () => {
  it('needs two players but only enough distinct prompts for the phone drawers', () => {
    const items = photos.slice(0, 1);
    expect(L.canStart(room('draw', 1), items, 'a')).toBe(false);
    expect(L.canStart(room('draw', 2), items)).toBe(false);
    expect(L.canStart(room('draw', 2), items, 'a')).toBe(true);
    expect(L.canStart(room('draw'), [items[0], { ...items[0], id: 'duplicate' }], 'a')).toBe(false);
    let g = L.start(room('draw', 2), items, 0, 'a');
    expect(g.roster).toEqual(['a', 'b']);
    expect(g.drawPrompts).toEqual({ b: items[0].answer });
    expect(L.submitDraw(g, 'a', ink, 1)).toBe(g);
    g = L.submitDraw(g, 'b', ink, 2);
    expect(g.phase).toBe('reveal');
    expect(L.guess(g, 'b', items[0].answer, 3).refused).toBe(true);
    g = L.guess(g, 'a', items[0].answer, 4).game;
    expect(g).toMatchObject({ phase: 'roundEnd', solved: { a: { points: 550 } } });
  });

  it('waits only for phone drawers, even if the TV seat steps out', () => {
    let g = L.start(room('draw'), [], 0, 'a');
    expect(Object.keys(g.drawPrompts)).toEqual(['b', 'c']);
    expect(L.tick(g, L.DRAW_MS)).toMatchObject({ phase: 'over', items: [] });
    g = L.submitDraw(g, 'b', ink, 1);
    expect(g.phase).toBe('draw');
    g = L.leave(g, 'a', 2);
    expect(g.phase).toBe('draw');
    g = L.submitDraw(g, 'c', ink, 3);
    expect(g.phase).toBe('reveal');
    expect(L.guess(g, 'a', L.pictureAt(g)!.answer, 4).refused).toBe(true);
  });
});
