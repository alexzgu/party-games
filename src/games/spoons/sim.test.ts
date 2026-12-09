import { expect, it } from 'vitest';
import { seeded, type Plan } from '../../lib/room/bots';
import { spoonsBrain } from './bot';
import { conservation } from './fixtures.test-helper';
import * as L from './logic';
import { readToHost } from './protocol';
import { view } from './view';
import { secrecy } from './view.test-helper';

it('terminates under seeded clock, bot, transport and membership chaos', () => {
  const coverage = new Set<string>();
  for (let seed = 1; seed <= 120; seed++) {
    const rand = seeded(seed);
    const count = 3 + (seed % 6);
    const roster = Array.from({ length: count }, (_, i) => `p${i}`);
    const settings: L.Settings = { rounds: [3, 5, 7][Math.floor(seed / 6) % 3], speed: seed % 2 ? 'normal' : 'chill' };
    let g = L.newGame('sim', 'ROOM', settings);
    let now = 0;
    const online = new Set<string>();
    const brain = spoonsBrain();
    const done = new Map<string, string>();
    const pending = new Map<string, { plan: Plan; at: number }>();
    let reloadBudget = 2;
    let pauseBudget = 3;
    let departureBudget = 1;
    const verify = () => {
      conservation(g);
      secrecy(g, now);
      const owners = g.grabs.map((claim) => claim.pid);
      if (new Set(owners).size !== owners.length || owners.length > L.spoonCount(g) ||
          g.grabs.some((claim, i) => claim.rank !== i + 1)) throw new Error('Invalid spoon claims');
      if (g.phase === 'result') {
        const result = g.lastRound!;
        expect([...owners, ...result.losers].sort()).toEqual([...g.seats].sort());
        expect(result.round).toBe(g.round);
      }
    };
    const update = (next: L.Game) => { g = next; verify(); };
    const send = (pid: string, raw: object) => {
      const move = readToHost(raw);
      if (!move || move.t === 'host') throw new Error('Invalid simulated message');
      const result = L.act(g, pid, move, now);
      update(result.game);
      return result;
    };

    try {
      for (const pid of roster) {
        const joined = L.join(g, pid, pid, online);
        if (!('game' in joined)) throw new Error(joined.error);
        online.add(pid);
        update(joined.game);
      }
      update(L.start(g, now, rand));
      let events = 0;
      while (g.phase !== 'over' && events++ < 4000) {
        if (pauseBudget && rand() < 0.014 && g.deadline !== null) {
          pauseBudget--;
          coverage.add('pause');
          const before = g;
          const timeLeft = L.left(g, now);
          update(L.pause(g, now));
          now = before.deadline! + 500;
          expect(L.tick(g, now)).toBe(g);
          verify();
          update(L.resume(g, now));
          expect(L.left(g, now)).toBe(timeLeft);
          pending.clear();
        }
        if (reloadBudget && ((g.phase === 'grab' && rand() < 0.10) || rand() < 0.007)) {
          reloadBudget--;
          coverage.add(`reload-${g.phase}`);
          now += 15_000;
          update(L.afterReload(JSON.parse(JSON.stringify(g)), now));
          pending.clear();
        }
        if (rand() < 0.06) {
          const pid = roster[Math.floor(rand() * roster.length)];
          if (online.delete(pid)) {
            coverage.add('disconnect');
            pending.delete(pid);
          } else {
            const joined = L.join(g, pid, pid, online);
            if ('game' in joined) {
              coverage.add('rejoin');
              online.add(pid);
              update(joined.game);
            }
          }
        }
        if (count >= 5 && departureBudget && g.phase === 'passing' && rand() < 0.006) {
          departureBudget--;
          coverage.add('leave');
          const pid = g.seats.at(-1)!;
          online.delete(pid);
          update(L.leave(g, pid, now));
        }
        if (g.phase === 'passing') {
          const stale = { t: 'pass', deal: g.deal, beat: g.beat + 1, card: '0' };
          const before = g;
          const sent = send(g.seats[0], stale);
          if (sent.game !== before || sent.refused) throw new Error('Stale pass was not a silent no-op');
          coverage.add('stale');
        }
        if (g.phase === 'grab' && rand() < 0.24) {
          coverage.add('simultaneous');
          const deal = g.deal;
          for (const pid of g.seats.filter((p) => online.has(p))) send(pid, { t: 'grab', deal, open: false, dt: rand() * 1000 });
          continue;
        }

        // Some rooms deliberately stall at least one seat. Plans are scheduled on a fake clock
        // and keyed exactly as real bot jobs are, with independent per-seat done memory.
        for (const [i, pid] of roster.entries()) {
          const v = view(g, now, pid, { online });
          const plan = online.has(pid) && !(i === count - 1 && seed % 3 === 0)
            ? brain.decide({ view: v, me: pid, left: v.left, rand, mem: {} }) : null;
          if (!plan || done.get(pid) === plan.key) pending.delete(pid);
          else if (pending.get(pid)?.plan.key !== plan.key) pending.set(pid, { plan, at: now + plan.wait });
        }

        const first = [...pending].sort((a, b) => a[1].at - b[1].at)[0];
        if (first && first[1].at < g.deadline!) {
          const [pid, { plan, at }] = first;
          now = at;
          pending.delete(pid);
          done.set(pid, plan.key);
          for (const raw of plan.act()) {
            send(pid, raw);
            if (rand() < 0.3) {
              coverage.add('duplicate');
              send(pid, raw);
            }
          }
        } else {
          now = g.deadline!;
          if (g.phase === 'passing' && g.seats.some((pid) => !Object.hasOwn(g.picks, pid))) coverage.add('autopick');
          update(L.tick(g, now));
          if (g.phase === 'grab' && g.reason === 'timeout') coverage.add('cap');
        }
      }
      expect(g.phase).toBe('over');
      expect(g.round).toBe(settings.rounds);
      expect(now).toBeLessThan(7 * (L.MAX_BEATS * L.beatMs(settings) + L.grabMs(settings) + L.RESULT_MS) + 100_000);
      for (const pid of g.seats) expect((g.score[pid] ?? 0) + (g.misses[pid] ?? 0)).toBeLessThanOrEqual(g.round);
    } catch (error) {
      throw new Error(`Spoons seed ${seed}, ${count} seats, round ${g.round}, beat ${g.beat}, ${g.phase}, clock ${now}`, { cause: error });
    }
  }
  expect([...coverage]).toEqual(expect.arrayContaining([
    'pause', 'reload-passing', 'reload-grab', 'disconnect', 'rejoin', 'leave',
    'stale', 'simultaneous', 'duplicate', 'autopick', 'cap',
  ]));
}, 45_000);
