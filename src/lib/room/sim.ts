// Seeded chaos-simulation runner for card-table games: drives Bot `Brain`s on private views
// with a deterministic PRNG and fake clock while injecting disconnects/rejoins, pauses across
// deadlines, stale/duplicate moves, fuzzed invalid raw payloads, and JSON + afterReload round-trips.
import type { BotView, Brain } from './bots';

/** Deterministic 32-bit PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimGame {
  phase: string;
  at: number;
  paused: number | null;
  deadline: number | null;
  players: readonly { pid: string; name: string }[];
  kicked: readonly string[];
  left: readonly string[];
  /** Optional active-turn hint: when set, the simulator asks that player's brain first. */
  turn?: string | null;
}

export interface SimChaos {
  /** Probability per step of toggling a player's online status (default 0.1). */
  disconnectRate?: number;
  /** Probability per step of pausing across a deadline and resuming (default 0.08). */
  pauseRate?: number;
  /** Probability per step of replaying a stale/duplicate message (default 0.2). */
  staleRate?: number;
  /** Probability per step of feeding an invalid raw payload into `readToHost` (default 0.15). */
  invalidRate?: number;
  /** Probability per step of JSON stringify/parse + `afterReload` round-trip (default 0.08). */
  reloadRate?: number;
  /** Probability per step of a mid-game leave or rejoin when `leave` is provided (default 0.03). */
  leaveRate?: number;
  /** Probability of letting a timed turn expire instead of having the bot act (default 0.05). */
  timeoutRate?: number;
}

export interface SimContext<G extends SimGame, V extends BotView> {
  seed: number;
  step: number;
  now: number;
  game: G;
  prev: G | null;
  pids: readonly string[];
  online: ReadonlySet<string>;
  /** Builds serialized (JSON round-tripped) views for each player and a spectator. */
  views(): { byPid: Record<string, V>; spectator: V };
}

export interface SimConfig<G extends SimGame, V extends BotView, M extends { t: string }> {
  seed: number;
  players: number;
  maxSteps?: number;
  chaos?: SimChaos;
  create(rand: () => number): G;
  join(g: G, pid: string, name: string, online: ReadonlySet<string>): { error?: string; game?: G };
  start(g: G, now: number, rand: () => number): G;
  view(g: G, now: number, pid: string | undefined, opts: { spectator?: boolean; online: ReadonlySet<string> }): V;
  brain(): Brain<V>;
  readToHost(raw: unknown): (M | { t: 'host'; cmd: string }) | null;
  applyMove(g: G, pid: string, msg: M, now: number, rand: () => number): G;
  tick(g: G, now: number, rand: () => number): G;
  pause(g: G, now: number): G;
  resume(g: G, now: number): G;
  afterReload(g: G, now: number): G;
  leave?: (g: G, pid: string, now: number, rand: () => number) => G;
  validGame?: (raw: unknown) => G | null;
  assertInvariants(ctx: SimContext<G, V>): void;
}

export interface SimCounts {
  moves: number;
  ticks: number;
  disconnects: number;
  pauses: number;
  stales: number;
  invalids: number;
  reloads: number;
  leaves: number;
  rejoins: number;
}

export interface SimResult<G> {
  seed: number;
  game: G;
  steps: number;
  terminated: boolean;
  counts: SimCounts;
}

const INVALID_SAMPLES: readonly (() => unknown)[] = [
  () => null,
  () => undefined,
  () => 42,
  () => 'not-an-object',
  () => [],
  () => ({}),
  () => ({ t: '__proto__' }),
  () => ({ t: 'host', cmd: 'explode' }),
  () => ({ t: 'play', at: -1, cards: [0] }),
  () => ({ t: 'play', at: 1, cards: [] }),
  () => ({ t: 'play', at: 1, cards: [999] }),
  () => ({ t: 'play', at: 1.5, cards: [0] }),
  () => ({ t: 'pass', at: 0 }),
  () => ({ t: 'ask', at: 1, to: 'bad pid!', rank: 1 }),
  () => ({ t: 'ask', at: 1, to: 'p1', rank: 99 }),
  () => ({ t: 'ask', at: NaN, to: 'p1', rank: 1 }),
  () => ({ t: 'raise', at: 1, to: -10 }),
  () => ({ t: 'raise', at: 1, to: Number.NaN }),
  () => ({ t: 'raise', at: 1, to: Number.POSITIVE_INFINITY }),
  () => ({ t: 'call', at: '1' }),
  () => ({ t: 'fold', at: 0 }),
  () => ({ t: 'grab', at: -5 }),
  () => ({ t: 'pass', at: 1, card: 'Ace' }),
];

/** Picks a fuzzed malformed raw wire payload for `readToHost`. */
export function garbagePayload(rand: () => number): unknown {
  return INVALID_SAMPLES[Math.floor(rand() * INVALID_SAMPLES.length)]();
}

const wireCopy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function runSim<G extends SimGame, V extends BotView, M extends { t: string }>(
  cfg: SimConfig<G, V, M>,
): SimResult<G> {
  const rand = mulberry32(cfg.seed);
  const maxSteps = cfg.maxSteps ?? 1200;
  const chaos: Required<SimChaos> = {
    disconnectRate: cfg.chaos?.disconnectRate ?? 0.1,
    pauseRate: cfg.chaos?.pauseRate ?? 0.08,
    staleRate: cfg.chaos?.staleRate ?? 0.2,
    invalidRate: cfg.chaos?.invalidRate ?? 0.15,
    reloadRate: cfg.chaos?.reloadRate ?? 0.08,
    leaveRate: cfg.chaos?.leaveRate ?? 0.03,
    timeoutRate: cfg.chaos?.timeoutRate ?? 0.05,
  };

  let now = 1_700_000_000_000;
  let step = 0;
  let g = cfg.create(rand);
  let prev: G | null = null;

  const pids: string[] = [];
  const names = new Map<string, string>();
  const online = new Set<string>();
  const bots = new Map<string, { brain: Brain<V>; rand: () => number; mem: Record<string, unknown> }>();

  for (let i = 1; i <= cfg.players; i++) {
    const pid = `p${i}`;
    const name = `P${i}`;
    pids.push(pid);
    names.set(pid, name);
    online.add(pid);
    const joined = cfg.join(g, pid, name, online);
    if (joined.error !== undefined || !joined.game) {
      throw new Error(`[seed=${cfg.seed}] failed to join ${pid}: ${joined.error}`);
    }
    g = joined.game;
    bots.set(pid, {
      brain: cfg.brain(),
      rand: mulberry32((cfg.seed ^ Math.imul(i, 0x9e3779b1)) >>> 0),
      mem: {},
    });
  }

  const counts: SimCounts = {
    moves: 0, ticks: 0, disconnects: 0, pauses: 0, stales: 0, invalids: 0, reloads: 0, leaves: 0, rejoins: 0,
  };
  const recentMoves: { pid: string; raw: unknown }[] = [];

  const check = () => {
    const onlineSnap: ReadonlySet<string> = new Set(online);
    const ctx: SimContext<G, V> = {
      seed: cfg.seed,
      step,
      now,
      game: g,
      prev,
      pids,
      online: onlineSnap,
      views: () => {
        const byPid: Record<string, V> = {};
        for (const pid of pids) {
          byPid[pid] = cfg.view(g, now, pid, { online: onlineSnap });
        }
        const spectator = cfg.view(g, now, undefined, { spectator: true, online: onlineSnap });
        return wireCopy({ byPid, spectator });
      },
    };
    cfg.assertInvariants(ctx);
  };

  const transition = (next: G, forceCheck = false) => {
    const changed = next !== g;
    if (changed) {
      prev = g;
      g = next;
    }
    if (changed || forceCheck) check();
  };

  try {
    transition(cfg.start(g, now, rand), true);

    for (step = 1; step <= maxSteps && g.phase !== 'over'; step++) {
      let checkedThisStep = false;
      const onTransition = (next: G, forceCheck = false) => {
        if (next !== g || forceCheck) checkedThisStep = true;
        transition(next, forceCheck);
      };

      // 1. Chaos: invalid raw payloads through readToHost
      if (rand() < chaos.invalidRate) {
        counts.invalids++;
        const raw = garbagePayload(rand);
        const parsed = cfg.readToHost(raw);
        if (parsed && parsed.t !== 'host') {
          const pid = pids[Math.floor(rand() * pids.length)];
          onTransition(cfg.applyMove(g, pid, parsed as M, now, rand));
        }
      }

      // 2. Chaos: stale / duplicate move replay
      if (recentMoves.length > 0 && rand() < chaos.staleRate) {
        counts.stales++;
        const pick = recentMoves[Math.floor(rand() * recentMoves.length)];
        const parsed = cfg.readToHost(wireCopy(pick.raw));
        if (parsed && parsed.t !== 'host') {
          onTransition(cfg.applyMove(g, pick.pid, parsed as M, now, rand));
        }
      }

      // 3. Chaos: pause across deadline, verify tick & moves are blocked, then resume
      if (g.phase !== 'over' && g.deadline !== null && g.paused === null && rand() < chaos.pauseRate) {
        counts.pauses++;
        const origDeadline = g.deadline;
        onTransition(cfg.pause(g, now), true);
        if (g.paused === null) throw new Error('expected game to be paused');
        now = Math.max(now + 1000, origDeadline + 5000);
        const tickedWhilePaused = cfg.tick(g, now, rand);
        if (tickedWhilePaused !== g) throw new Error('tick advanced game while paused');
        if (recentMoves.length > 0) {
          const sample = recentMoves[recentMoves.length - 1];
          const parsed = cfg.readToHost(wireCopy(sample.raw));
          if (parsed && parsed.t !== 'host') {
            const movedWhilePaused = cfg.applyMove(g, sample.pid, parsed as M, now, rand);
            if (movedWhilePaused !== g) throw new Error('applyMove mutated game while paused');
          }
        }
        onTransition(cfg.resume(g, now), true);
        if (g.paused !== null) throw new Error('expected game to resume');
        if (g.deadline !== null && g.deadline < now) throw new Error('resumed deadline fell behind current time');
      }

      // 4. Chaos: JSON stringify/parse + afterReload round-trip
      if (g.phase !== 'over' && rand() < chaos.reloadRate) {
        counts.reloads++;
        const roundTripped = wireCopy(g);
        if (cfg.validGame && !cfg.validGame(roundTripped)) {
          throw new Error('validGame rejected serialized game state');
        }
        if (g.deadline !== null && g.paused === null && rand() < 0.5) {
          now = Math.max(now + 500, g.deadline + 3000);
        }
        onTransition(cfg.afterReload(roundTripped, now), true);
      }

      // 5. Chaos: disconnect / rejoin (online set flapping)
      if (g.phase !== 'over' && rand() < chaos.disconnectRate) {
        counts.disconnects++;
        const pid = pids[Math.floor(rand() * pids.length)];
        if (online.has(pid) && online.size > 1) online.delete(pid);
        else online.add(pid);
        check();
        checkedThisStep = true;
      }

      // 6. Chaos: mid-game leave and rejoin
      if (cfg.leave && g.phase !== 'over' && rand() < chaos.leaveRate) {
        if (g.left.length > 0) {
          const pid = g.left[Math.floor(rand() * g.left.length)];
          const name = names.get(pid) ?? pid;
          online.add(pid);
          const rejoined = cfg.join(g, pid, name, online);
          if (rejoined.error === undefined && rejoined.game) {
            counts.rejoins++;
            onTransition(rejoined.game, true);
          }
        } else {
          const activePids = g.players.filter((p) => !g.kicked.includes(p.pid)).map((p) => p.pid);
          if (activePids.length > 2 && counts.leaves < 2) {
            const pid = activePids[Math.floor(rand() * activePids.length)];
            counts.leaves++;
            online.delete(pid);
            onTransition(cfg.leave(g, pid, now, rand), true);
          }
        }
      }

      if (g.phase === 'over') break;

      // 7. Drive bots on their private views (check `g.turn` first when present; simultaneous games scan all)
      let acted = false;
      const startOffset = Math.floor(rand() * pids.length);
      const order: string[] = [];
      if (g.turn && bots.has(g.turn)) order.push(g.turn);
      for (let i = 0; i < pids.length; i++) {
        const pid = pids[(startOffset + i) % pids.length];
        if (pid !== g.turn) order.push(pid);
      }
      for (const pid of order) {
        const bot = bots.get(pid)!;
        const v = cfg.view(g, now, pid, { online });
        const plan = bot.brain.decide({ view: v, me: pid, left: v.left, rand: bot.rand, mem: bot.mem });
        if (!plan) continue;

        // Occasionally let a timed turn expire via timeout instead of acting.
        if (g.deadline !== null && rand() < chaos.timeoutRate) break;

        const wait = Math.max(200, Math.min(plan.wait, g.deadline !== null ? Math.max(200, g.deadline - now - 50) : plan.wait));
        now += wait;
        const msgs = plan.act();
        for (const msg of msgs) {
          const raw = wireCopy(msg);
          const parsed = cfg.readToHost(raw);
          if (!parsed || parsed.t === 'host') {
            throw new Error(`bot ${pid} emitted message rejected by readToHost: ${JSON.stringify(raw)}`);
          }
          recentMoves.push({ pid, raw });
          if (recentMoves.length > 20) recentMoves.shift();
          const before = g;
          onTransition(cfg.applyMove(g, pid, parsed as M, now, rand));
          if (g !== before) {
            counts.moves++;
            acted = true;
            // Occasionally replay an immediate duplicate of the applied move.
            if (rand() < 0.3) {
              counts.stales++;
              onTransition(cfg.applyMove(g, pid, parsed as M, now, rand));
            }
          }
        }
        if (acted || g.phase === 'over') break;
      }

      // 8. Advance clock and tick when no bot acted (transitions like result/show/showdown or timeouts)
      if (!acted && g.phase !== 'over') {
        if (g.deadline !== null) now = Math.max(now + 250, g.deadline + 10);
        else now += 1000;
        const before = g;
        onTransition(cfg.tick(g, now, rand));
        if (g !== before) counts.ticks++;
      }

      if (!checkedThisStep) check();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`[seed=${cfg.seed} step=${step} phase=${g.phase} at=${g.at}] ${msg}`, { cause: err });
  }

  return { seed: cfg.seed, game: g, steps: step, terminated: g.phase === 'over', counts };
}
