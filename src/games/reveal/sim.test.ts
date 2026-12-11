import { expect, it } from 'vitest';
import { builtinItems } from '../../lib/pictures/builtin';
import { seeded } from '../../lib/pictures/seed';
import { botView, brain } from './bot';
import { photo, room } from './fixtures.test-helper';
import * as L from './logic';
import { readToHost } from './protocol';
import { phoneView } from './view';

const scenarios = (['builtin', 'draw'] as const).flatMap((mode) =>
  [undefined, 'a'].flatMap((localPid) =>
    Array.from({ length: localPid ? 12 : 36 }, (_, i) => ({ mode, seed: i + 1, localPid }))));

it.each(scenarios)('finishes $mode seed $seed (TV seat: $localPid) without leaks or score regressions', ({ mode, seed, localPid }) => {
  const rand = seeded(seed);
  let now = 0;
  let game = L.start(room(mode, 2 + Math.floor(rand() * 9), `sim-${seed}`),
    mode === 'builtin' ? builtinItems(['landmarks', 'nature']) : seed % 2 ? [] : Array.from({ length: 10 }, (_, i) => photo(i)), now, localPid);
  if (localPid) {
    expect(game.roster).toContain(localPid);
    expect(game.drawPrompts).not.toHaveProperty(localPid);
  }
  const online = new Set(game.roster);
  const memory = Object.fromEntries(game.roster.map((pid) => [pid, {}]));
  let scores = new Map<string, number>();
  let prevRound = 0, prevStage = 0;
  let iterations = 0;
  for (; iterations < 180 && game.phase !== 'over'; iterations++) {
    now += 600 + Math.floor(rand() * 3600);
    const pid = game.roster[Math.floor(rand() * game.roster.length)];
    // Random faults are bounded; unreliable connections eventually stop disrupting progress.
    if (iterations < 65) {
      const event = rand();
      if (event < 0.09) {
        if (online.has(pid)) online.delete(pid);
        else online.add(pid);
      } else if (event < 0.13) game = L.pause(game, now);
      else if (event < 0.18) game = L.afterReload(JSON.parse(JSON.stringify(game)) as L.Game, now);
      else if (event < 0.205) { game = L.kick(game, pid, now, online); online.delete(pid); }
      else if (event < 0.24) game = L.step(game, now);
    }
    if (iterations >= 65 || rand() < 0.48) game = L.resume(game, now);
    game = L.tick(game, now, online);
    const item = L.pictureAt(game);
    for (const viewer of [...game.roster, undefined]) {
      const view = phoneView(game, now, viewer);
      const wire = JSON.stringify(view);
      expect(wire).not.toMatch(/"(ref|albumId|itemId|drawing|picture|drawPrompts)":/);
      if (game.phase === 'draw') {
        for (const [owner, prompt] of Object.entries(game.drawPrompts)) {
          if (owner !== viewer && prompt.startsWith('Qz')) expect(wire).not.toContain(prompt);
        }
      }
      if (view.phase === 'reveal') {
        expect(wire).not.toMatch(/"(answer|also)":/);
        expect(wire).not.toContain(`"${item!.answer}"`);
        for (const alias of item!.also ?? []) expect(wire).not.toContain(`"${alias}"`);
      }
    }
    for (const p of game.players) expect(p.score).toBeGreaterThanOrEqual(scores.get(p.pid) ?? 0);
    scores = new Map(game.players.map((p) => [p.pid, p.score]));
    expect(game.round).toBeGreaterThanOrEqual(prevRound);
    if (game.round === prevRound) expect(game.stage).toBeGreaterThanOrEqual(prevStage);
    prevRound = game.round;
    prevStage = game.stage;

    const bad = [null, 255, { t: 'guess', text: {} }, { t: 'draw', drawing: [{ c: 0, w: 5, p: [0, -2] }] }];
    expect(readToHost(bad[Math.floor(rand() * bad.length)])).toBeNull();
    if (online.has(pid) && game.paused === null) {
      const view = botView(phoneView(game, now, pid), false);
      const plan = brain.decide({ view, me: pid, rand, left: view.left, mem: memory[pid] });
      // Deliver in the current stage, when the next clock still permits the scheduled action.
      if (plan && (view.left ?? 0) > plan.wait) for (const raw of plan.act()) {
        const action = readToHost(raw);
        expect(action).not.toBeNull();
        now += plan.wait;
        if (action?.t === 'draw') game = L.submitDraw(game, pid, action.drawing, now);
        if (action?.t === 'guess') game = L.guess(game, pid, action.text, now, online, action.round, pid === localPid).game;
      } else if (view.phase === 'reveal' && item && rand() < 0.16) {
        // Model a human who recognized the picture, independent of the phone-only bot.
        game = L.guess(game, pid, item.also?.[0] ?? item.answer, now, online, game.round, pid === localPid).game;
      }
    }
  }
  expect(game.phase).toBe('over');
  expect(iterations).toBeLessThan(180);
  for (const p of game.players) expect(p.score).toBeGreaterThanOrEqual(scores.get(p.pid) ?? 0);
});
