// Whole games at a full table: every seat a phone on a real room link, played by its game's bot,
// and phones keep dropping out and coming back. The game must reach its end by itself, every phone
// must get its own seat back each time, and nobody may be turned away. Then the same without the
// host's device: it dies mid-game, and the room goes on from the next player's (handover.ts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Bot, seeded, type BotView, type Brain } from './bots';
import { readSpare, type Spare } from './handover';
import type { HostLink } from './host-link.svelte';
import { Assembler } from './parts';
import { KeyRing, newKey, proofOf } from './seats';
import { albumEnd } from '../../games/sketch/telephone';
import { FULL_ROOM_GAMES } from '../registry';

type Handlers = Record<string, (x?: unknown) => void>;
vi.mock('./net', async (original) => ({
  ...(await original<typeof import('./net')>()),
  makePeer: () => {
    const peer = { open: true, destroyed: false, disconnected: false, destroy: () => { peer.destroyed = true; }, reconnect: () => {}, on: () => {}, connect: () => { throw new Error('unused'); } };
    return peer;
  },
}));

interface End { open: boolean; on_: Handlers; other?: End; on(e: string, f: Handlers[string]): void; send(m: unknown): void; close(): void }
function end(): End {
  const me: End = {
    open: true, on_: {},
    on: (e, f) => { me.on_[e] = f; },
    send: (m) => { if (me.other?.open) me.other.on_.data?.(JSON.parse(JSON.stringify(m))); },
    close: () => { if (!me.open) return; me.open = false; me.on_.close?.(); me.other?.close(); },
  };
  return me;
}

const realTimeout = setTimeout;
/** No pretend time passes: waits until every phone that is dialling has its seat back (or a second has passed). */
const seated = async (link: HostLink, players: Player[]) => {
  for (let i = 0; i < 200 && players.some((p) => p.conn && !link.online.has(p.pid)); i++) await new Promise((r) => realTimeout(r, i ? 5 : 0));
};

/** A phone at the table: redials under its own id and proves its key, as the app does. */
class Player {
  key?: string;
  conn: End | null = null;
  welcomed = 0;
  readonly trouble: string[] = [];
  backAt = 0;
  readonly bot: Bot<BotView>;
  /** What this phone holds of the room, as first in line. */
  spare: Omit<Spare, 'art'> | null = null;
  readonly art: Record<string, unknown> = {};
  constructor(public link: HostLink, readonly pid: string, readonly name: string, brain: Brain<BotView>) {
    this.bot = new Bot(pid, name, brain, (m) => this.conn?.send(m), () => {});
  }
  dial(): void {
    const [near, far] = [end(), end()];
    near.other = far;
    far.other = near;
    this.conn = near;
    const parts = new Assembler();
    near.on('data', (raw) => {
      const m = parts.take(raw) as { t: string; [k: string]: unknown } | null;
      if (!m || this.conn !== near) return;
      if (m.t === 'ping') near.send({ t: 'pong' });
      else if (m.t === 'spare') this.spare = readSpare(m);
      else if (m.t === 'spareArt') this.art[m.id as string] = m.d;
      else if (m.t === 'enrol') { this.key = newKey(); near.send({ t: 'key', key: this.key }); }
      else if (m.t === 'prove') void proofOf(this.key, { room: m.room as string, nonce: m.nonce as string, host: '', phone: '' }).then((mac) => near.send({ t: 'proof', macs: [mac] }));
      else if (m.t === 'welcome') { if (m.pid !== this.pid) this.trouble.push(`seated as ${String(m.pid)}`); this.welcomed++; }
      else if (m.t === 'sign' || m.t === 'reject') this.trouble.push(`${m.t} ${String(m.why ?? '')}`);
      else this.bot.deliver(m);
    });
    (this.link as unknown as { accept(c: unknown): void }).accept(far);
    near.send({ t: 'hello', pid: this.pid, name: this.name, keys: 1, tickets: 1 });
  }
  drop(until: number): void { this.backAt = until; const c = this.conn; this.conn = null; c?.close(); this.bot.stop(); }
}

interface Host {
  link: HostLink; seat?: { pid: string; join(): unknown; leave(): void }; localPid?: string | null;
  game: { phase: string; players: { pid: string; score?: number }[]; [k: string]: unknown } | null;
  open(): void | Promise<void>; start(): unknown; leaveLocal?(): void; close?(): void; end?(): void; page?(dir: number): void; settings?(s: object): void;
}
interface Table { seats: number; settings?: object; midMs?: number; host(): Promise<Host>; brain(host: Host): Promise<Brain<BotView>> }
const plain = (mod: () => Promise<Record<string, unknown>>, name: string) => async () => ((await mod())[name] as () => Brain<BotView>)();
const table = (seats: number, host: () => Promise<unknown>, brain: Table['brain']): Table => ({ seats, host: async () => ((await host()) as { host: Host }).host, brain });
const TABLES: Record<string, Table> = {
  snark: table(8, () => import('../../games/snark/host.svelte'), plain(() => import('../../games/snark/bot'), 'snarkBrain')),
  salad: table(8, () => import('../../games/salad/host.svelte'), async (h) => (await import('../../games/salad/bot')).saladBrain(() => (h.game?.pool ?? []) as never) as unknown as Brain<BotView>),
  brawl: table(8, () => import('../../games/brawl/host.svelte'), plain(() => import('../../games/brawl/bot'), 'brawlBrain')),
  sketch: table(10, () => import('../../games/sketch/host.svelte'), plain(() => import('../../games/sketch/bot'), 'sketchBrain')),
  'sketch, draw & guess': { ...table(10, () => import('../../games/sketch/host.svelte'), plain(() => import('../../games/sketch/bot'), 'sketchBrain')), settings: { mode: 'guess' } },
  hand: table(10, () => import('../../games/hand/host.svelte'), plain(() => import('../../games/hand/bot'), 'handBrain')),
  reveal: table(10, () => import('../../games/reveal/host.svelte'), async () => (await import('../../games/reveal/bot')).brain as unknown as Brain<BotView>),
  trivia: table(12, () => import('../../games/trivia/host.svelte'), async (h) => (await import('../../games/trivia/bot')).triviaBrain((n) => {
    const r = (h.game as unknown as { round: { n: number; q: { right: 0 } } | null }).round;
    return r?.n === n ? r.q.right : null;
  }) as unknown as Brain<BotView>),
  likely: table(12, () => import('../../games/likely/host.svelte'), plain(() => import('../../games/likely/bot'), 'likelyBrain')),
  rather: table(12, () => import('../../games/rather/host.svelte'), plain(() => import('../../games/rather/bot'), 'ratherBrain')),
  big2: table(4, () => import('../../games/big2/host.svelte'), plain(() => import('../../games/big2/bot'), 'big2Brain')),
  fish: table(6, () => import('../../games/fish/host.svelte'), plain(() => import('../../games/fish/bot'), 'fishBrain')),
  holdem: table(8, () => import('../../games/holdem/host.svelte'), plain(() => import('../../games/holdem/bot'), 'holdemBrain')),
  spoons: table(8, () => import('../../games/spoons/host.svelte'), plain(() => import('../../games/spoons/bot'), 'spoonsBrain')),
  eights: table(8, () => import('../../games/eights/host.svelte'), plain(() => import('../../games/eights/bot'), 'eightsBrain')),
  raid: { ...table(10, () => import('../../games/raid/host.svelte'), plain(() => import('../../games/raid/bot'), 'raidBrain')), midMs: 15_000 },
  mahjong: { ...table(4, () => import('../../games/mahjong/host.svelte'), plain(() => import('../../games/mahjong/bot'), 'mahjongBrain')), midMs: 20_000 },
};

it('enrolls every full room game from the registry', () => {
  const enrolled = new Set(Object.keys(TABLES).map((k) => k.split(',')[0]));
  expect([...enrolled].sort()).toEqual([...FULL_ROOM_GAMES].sort());
});

/** A device's own storage. */
function device(): void {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  device();
  vi.stubGlobal('navigator', { locks: { request: async (_n: string, _o: unknown, grant: (l: object) => unknown) => { await grant({}); } } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const STEP = 500;
/** Longest a phone stays away; the whole game may take an hour of pretend time. */
const AWAY = 20_000, LIMIT = 60 * 60_000;

it.each(Object.keys(TABLES))('%s: a full table plays to the end while phones drop out and come back', async (game) => {
  vi.resetModules();
  const t = TABLES[game], rand = seeded(7 + game.length);
  const host = await t.host();
  await host.open();
  if (host.seat?.pid) host.seat.leave();
  if (host.localPid) host.leaveLocal?.();
  const brain = await t.brain(host);
  const players = Array.from({ length: t.seats }, (_, i) => new Player(host.link, `p${i}`, `Player ${i + 1}`, brain));
  for (const p of players) p.dial();
  await seated(host.link, players);
  expect(players.flatMap((p) => p.trouble)).toEqual([]);
  if (t.settings) host.settings!({ ...(host.game!.settings as object), ...t.settings });
  await host.start();
  expect(host.game!.phase).not.toBe('lobby');

  const began = Date.now();
  let drops = 0, same = '', since = began, longest = 0;
  /** A Telephone game is told once its album is on the last page. */
  const ended = () => host.game!.phase === 'over' || (host.game!.phase === 'album' && albumEnd(host.game!.tel as Parameters<typeof albumEnd>[0]));
  while (!ended() && Date.now() - began < LIMIT) {
    vi.advanceTimersByTime(STEP);
    const now = Date.now();
    if (host.game!.phase === 'album') host.page!(1); // somebody turns the pages
    let dialled = false;
    for (const p of players) {
      if (!p.conn && now >= p.backAt) { p.dial(); dialled = true; }
      else if (p.conn && rand() < 0.008 && players.filter((x) => !x.conn).length < t.seats / 3) { p.drop(now + 1000 + rand() * AWAY); drops++; }
    }
    if (dialled) await seated(host.link, players);
    const look = JSON.stringify([host.game!.phase, host.game!.at, host.game!.serial]);
    if (look !== same) { same = look; since = now; }
    longest = Math.max(longest, now - since);
  }
  const minutes = Math.round((Date.now() - began) / 6000) / 10;
  if (process.env.ROOM_LOG) console.log(game, { minutes, drops, longest: longest / 1000, scores: host.game!.players.map((p) => p.score) });
  expect(ended(), `still ${host.game!.phase} after ${minutes} min`).toBe(true);
  for (const p of players) if (!p.conn) p.dial();
  await seated(host.link, players);
  expect(players.flatMap((p) => p.trouble)).toEqual([]);
  expect(drops).toBeGreaterThan(0);
  expect(players.every((p) => host.link.online.has(p.pid))).toBe(true);
  for (const p of players) p.bot.stop();
  (host.end ?? host.close)!.call(host);
}, 60_000);

it.each(Object.keys(TABLES))('%s: the host goes for good mid-game, the next in line has the room, and it is played to the end', async (name) => {
  vi.resetModules();
  const t = TABLES[name], rand = seeded(3 + name.length);
  const old = await t.host();
  await old.open();
  const game = old.link.game;
  const hostPid = (old.seat?.pid || old.localPid)!;
  expect(hostPid).toBeTruthy();
  const brain = await t.brain(old);
  const others = Array.from({ length: t.seats - 1 }, (_, i) => new Player(old.link, `p${i}`, `Player ${i + 1}`, brain));
  for (const p of others) p.dial();
  await seated(old.link, others);
  if (t.settings) old.settings!({ ...(old.game!.settings as object), ...t.settings });
  await old.start();
  /** Its own player, played by a bot too: straight to the room, as its page does. */
  const sitting = (link: HostLink, bot: Bot<BotView>) =>
    (link as unknown as { locals: Map<string, unknown> }).locals.set(bot.pid, { deliver: (m: { t: string }) => bot.deliver(m) });
  const own = new Bot(hostPid, 'Host', brain, (m) => old.link.act(hostPid, m), () => {});
  sitting(old.link, own);

  const ended = (host: Host) => host.game!.phase === 'over' || (host.game!.phase === 'album' && albumEnd(host.game!.tel as Parameters<typeof albumEnd>[0]));
  const mid = t.midMs ?? 40_000 + rand() * 30_000;
  for (const until = Date.now() + mid; Date.now() < until && !ended(old);) await vi.advanceTimersByTimeAsync(STEP);
  expect(ended(old)).toBe(false);
  const before = JSON.parse(JSON.stringify(old.game)) as NonNullable<Host['game']>;
  const heir = others.find((p) => p.pid === old.link.heir)!;
  expect(heir).toBe(others[0]);
  expect(others.filter((p) => p.spare).map((p) => [p.pid, p.spare!.rank])).toEqual([['p0', 0], ['p1', 1]]);
  const key = new KeyRing(game).get(old.link.room).at(-1);

  // The host's device is gone: nothing of it runs any more.
  for (const p of others) p.drop(0);
  own.stop();
  vi.clearAllTimers();

  // The first in line opens the room on its own device.
  device();
  vi.resetModules();
  expect(await (await import('./handover')).settleIn(game, heir.pid, { ...heir.spare!, art: heir.art })).toBe(true);
  const host = await t.host();
  await host.open();
  expect(host.game).toMatchObject({ code: before.code });
  expect(host.game!.phase).not.toBe('lobby');
  expect(host.game!.players.map((p) => p.pid)).toEqual(before.players.map((p) => p.pid));
  expect(host.seat?.pid || host.localPid).toBe(heir.pid);
  const mine = new Bot(heir.pid, heir.name, await t.brain(host), (m) => host.link.act(heir.pid, m), () => {});
  sitting(host.link, mine);

  // Everyone else redials, the old host too, now a phone like any other: with the key it kept.
  const back = new Player(host.link, hostPid, 'Host', await t.brain(host));
  back.key = key;
  const players = [...others.filter((p) => p !== heir), back];
  for (const p of players) { p.link = host.link; p.dial(); }
  await seated(host.link, players);
  expect(players.flatMap((p) => p.trouble)).toEqual([]);
  expect(players.every((p) => host.link.online.has(p.pid))).toBe(true);
  expect(host.link.heir).not.toBe(heir.pid);
  // One host: the player on the device that runs the room, whoever sat down first.
  await vi.advanceTimersByTimeAsync(STEP);
  const { leaderPid } = await import('./roles');
  expect(leaderPid(host.game!.players, [], undefined, host.link.online)).toBe(heir.pid);

  for (const until = Date.now() + LIMIT; !ended(host) && Date.now() < until;) {
    await vi.advanceTimersByTimeAsync(STEP); // what a player on this device hears comes a moment later
    if (host.game!.phase === 'album') host.page!(1);
    if (host.game!.paused != null) (host as unknown as { pause(): void }).pause(); // a room back from its save may wait for the host
  }
  expect(ended(host), `still ${host.game!.phase}`).toBe(true);
  for (const p of players) p.bot.stop();
  mine.stop();
  (host.end ?? host.close)!.call(host);
}, 60_000);
