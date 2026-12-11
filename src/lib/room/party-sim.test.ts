import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { host as rather } from '../../games/rather/host.svelte';
import { host as likely } from '../../games/likely/host.svelte';
import { host as trivia } from '../../games/trivia/host.svelte';
import type { View as RatherView } from '../../games/rather/view';
import type { View as LikelyView } from '../../games/likely/view';
import type { View as TriviaView } from '../../games/trivia/view';
import { SPECTATOR_JOIN_NAME } from './roles';
import { newKey, proofOf } from './seats';
import { mulberry32 } from './sim';

type View = RatherView | LikelyView | TriviaView;
type Handler = (value?: unknown) => void;
const wire = vi.hoisted(() => ({ peer: {} as Record<string, Handler> }));

vi.mock('./net', async (original) => ({
  ...(await original<typeof import('./net')>()),
  makePeer: () => {
    wire.peer = {};
    return {
      open: true, destroy() {}, reconnect() {},
      on(event: string, handler: Handler) { wire.peer[event] = handler; },
    };
  },
}));

// Resolve on delivery of the first real view, including asynchronous seat proof on rejoin.
async function connectPhone(pid: string, name: string, key = newKey()) {
  const handlers: Record<string, Handler> = {};
  let ready!: () => void;
  const admitted = new Promise<void>((resolve) => { ready = resolve; });
  let view!: View;
  const views: View[] = [];
  let proof = false;
  const say = (message: object) => handlers.data(message);
  const conn = {
    open: true,
    on(event: string, handler: Handler) { handlers[event] = handler; },
    close() { conn.open = false; handlers.close(); },
    send(m: { t: string; room: string; nonce: string; v: View }) {
      if (m.t === 'view') {
        view = structuredClone(m.v);
        views.push(view);
        ready();
      }
      if (m.t === 'ping') say({ t: 'pong' });
      if (m.t === 'enrol') say({ t: 'key', key });
      if (m.t === 'prove') {
        proof = true;
        void proofOf(key, { room: m.room, nonce: m.nonce, host: '', phone: '' })
          .then((mac) => say({ t: 'proof', macs: [mac] }));
      }
    },
  };
  wire.peer.connection(conn);
  say({ t: 'hello', pid, name, keys: 1, tickets: 1 });
  await admitted;
  return { pid, key, conn, say, proof, views, get view() { return view; } };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1700000000000, toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
  });
  vi.stubGlobal('navigator', { locks: {
    request: async (name: string, _: unknown, grant: (lock: object) => unknown) => grant({ name }),
  } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const hosts = { rather, likely, trivia };
for (const game of ['rather', 'likely', 'trivia'] as const) {
  it.each([1021, 8940])(`${game} completes three rounds under seat churn (seed %i)`, async (seed) => {
    const rand = mulberry32(seed);
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed + 1));
    const host = hosts[game];
    await host.open();
    try {
      const creator = host.localPid!;
      expect(creator).toBeTruthy();
      expect(host.addBot()).toBeNull();
      const bot = host.game!.players[1].pid;
      const watchers = [await connectPhone('early', SPECTATOR_JOIN_NAME)];
      const phones = await Promise.all(['sam', 'dan', 'lee'].map((pid) => connectPhone(pid, pid)));
      type Phone = typeof phones[number];
      const online = () => phones.filter((p) => p.conn.open);
      const leader = () => online()[0];
      const cmd = (p: Phone, command: string) => p.say(game === 'trivia'
        ? { t: 'host', cmd: command, at: p.view.at } : { t: 'host', cmd: command });
      const check = () => {
        const g = host.game!;
        const expected = host.localPid ?? leader()?.pid ?? null;
        if (host.localView) expect(host.localView.hostPid).toBe(expected);
        for (const p of [...online(), ...watchers]) {
          expect(p.view.hostPid).toBe(expected);
          expect(p.view.phase).toBe(g.phase);
        }
        for (const p of g.players) {
          const score = 'scores' in g ? g.scores[p.pid] ?? 0 : 'score' in p ? p.score : NaN;
          expect(Number.isInteger(score) && score >= 0 && score <= g.results.length * (game === 'trivia' ? 1000 : 1)).toBe(true);
        }
      };
      const ticks = (n: number) => {
        for (let i = 0; i < n; i++) {
          vi.advanceTimersByTime(250);
          check();
        }
      };
      const rejected = (command: string) => {
        const before = host.game;
        for (const p of [...online(), ...watchers].filter((p) => p.pid !== (host.localPid ?? leader().pid))) {
          cmd(p, command);
          expect(host.game).toBe(before);
        }
      };
      check();
      rejected('start');
      host.leaveLocal();
      host.settings({ count: 3, seconds: 20, packs: [] });
      expect(leader().view.canStart).toBe(false);
      cmd(leader(), 'start');
      expect(host.game!.phase).toBe('lobby');
      host.settings({ count: 3, seconds: 20, packs: ['classic'] });
      expect(leader().view.canStart).toBe(true);
      rejected('start');
      cmd(leader(), 'start');
      for (let n = 1; n <= 3; n++) {
        if (game === 'trivia') {
          expect(host.game!.phase).toBe('category');
          ticks(4);
          cmd(leader(), 'skip');
        }
        const phase = game === 'trivia' ? 'answer' : 'vote';
        expect(host.game!.phase).toBe(phase);
        expect(leader().view.n).toBe(n);
        if (n === 1) watchers.push(await connectPhone('late', SPECTATOR_JOIN_NAME));
        rejected('pause');
        cmd(leader(), 'pause');
        expect(host.game!.paused).not.toBeNull();

        // Drop the oldest one or two humans in seat order, then prove their keys in shuffled order.
        const dropped = phones.slice(0, 1 + Math.floor(rand() * 2));
        for (const p of dropped) {
          p.conn.close();
          ticks(1);
          rejected('pause');
        }
        cmd(leader(), 'pause');
        expect(host.game!.paused).toBeNull();
        cmd(leader(), 'pause');
        if (rand() < 0.5) dropped.reverse();
        for (const p of dropped) {
          const index = phones.indexOf(p);
          phones[index] = await connectPhone(p.pid, p.pid, p.key);
          expect(phones[index].proof).toBe(true);
          check();
        }
        ticks(4);
        expect(host.game!.phase).toBe(phase);
        rejected('pause');
        cmd(leader(), 'pause');
        expect(host.game!.paused).toBeNull();
        const tap = { at: host.game!.at, n };
        const value = game === 'likely' ? 'dan' : Math.floor(rand() * (game === 'rather' ? 2 : 4));
        const move = game === 'trivia' ? { ...tap, t: 'answer', choice: value }
          : game === 'likely' ? { ...tap, t: 'vote', to: value } : { ...tap, t: 'vote', side: value };
        const voter = phones[1];
        voter.say(move);
        expect(voter.view.mine).toBe(value);
        for (const w of watchers) {
          const before = host.game;
          w.say(move);
          expect(host.game).toBe(before);
          expect(w.view).toMatchObject({ spectator: true, [game === 'trivia' ? 'answered' : 'voted']: expect.arrayContaining([voter.pid]) });
        }
        rejected('skip');
        cmd(leader(), 'skip');
        expect(host.game!.phase).toBe('reveal');
        expect(host.game!.results).toHaveLength(n);
        ticks(4);
        cmd(leader(), 'skip');
      }
      expect(host.game!.phase).toBe('over');
      rejected('rematch');
      cmd(leader(), 'rematch');
      expect(host.game!.phase).toBe('lobby');
      expect(host.game!.results).toHaveLength(0);
      expect(host.game!.players.map((p) => p.pid)).toEqual([bot, 'sam', 'dan', 'lee']);
      check();
      for (const watcher of watchers) {
        for (const v of watcher.views) {
          if (v.phase === 'answer' || v.phase === 'vote' || v.phase === 'category') {
            expect(JSON.stringify(v)).not.toMatch(/"(mine|round|tally|result|results|right|choice|gains|voters)"\s*:/);
            if ('answers' in v) expect(v.answers).toEqual(Array.from({ length: 4 }, () => expect.any(String)));
            expect(v).not.toHaveProperty('votes');
          }
        }
      }
    } finally {
      host.close();
    }
  });
}
