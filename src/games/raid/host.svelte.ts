import { record } from '../../lib/history';
import { Bots, isBot } from '../../lib/room/bots';
import { newCode, newPid } from '../../lib/room/code';
import { HostLink } from '../../lib/room/host-link.svelte';
import { HostSeat } from '../../lib/room/hostSeat.svelte';
import { isSpectatorJoin } from '../../lib/room/roles';
import { seatIn } from '../../lib/room/seats';
import { StartGate } from '../../lib/room/startGate.svelte';
import { bossById } from './bosses';
import { raidBrain } from './bot';
import * as L from './logic';
import { phone } from './player.svelte';
import { readToHost } from './protocol';
import { MAX_SPECTATORS, NAME_MAX, type Game, type Role, type Settings } from './state';
import * as store from './store';
import { phoneLeader, phoneView, type PhoneView } from './view';

const TICK_MS = 200;
const HEARTBEAT_MS = 500;

class HostSession {
  game = $state.raw<Game | null>(null);
  now = $state(Date.now());
  spectators = $state.raw<ReadonlySet<string>>(new Set());

  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  private lastBroadcast = 0;
  private sentOnline?: ReadonlySet<string>;
  private openGen = 0;
  private opening = false;

  readonly link: HostLink = new HostLink('raid', {
    hello: (pid, name, online) => {
      const g = this.game;
      if (!g) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
        if (
          isBot(pid) ||
          g.players.some((p) => p.pid === pid) ||
          g.kicked.includes(pid) ||
          g.left.includes(pid)
        ) {
          return { error: 'That seat already belongs to a player.' };
        }
        if (!this.spectators.has(pid) && this.spectators.size >= MAX_SPECTATORS) {
          return { error: 'Too many spectators.' };
        }
        return {
          pid,
          name: 'Spectator',
          fresh: !this.spectators.has(pid),
          then: () => {
            if (!this.spectators.has(pid)) {
              const next = new Set(this.spectators);
              next.add(pid);
              this.spectators = next;
              this.broadcast();
            } else {
              this.send(pid);
            }
          },
        };
      }
      const joined = L.join(g, pid, name, online);
      if (joined.error !== undefined) return { error: joined.error };
      return {
        ...seatIn(g.players, joined),
        then: () => {
          if (this.spectators.has(pid) || this.spectators.has(joined.pid)) {
            const next = new Set(this.spectators);
            next.delete(pid);
            next.delete(joined.pid);
            this.spectators = next;
          }
          if (joined.game === this.game) this.broadcast();
          else this.commit(joined.game);
        },
      };
    },
    message: (pid, raw) => this.receive(pid, raw),
    known: (pid) =>
      this.spectators.has(pid) ||
      (!!this.game &&
        (this.game.players.some((p) => p.pid === pid) ||
          this.game.kicked.includes(pid) ||
          this.game.left.includes(pid))),
    left: (pid) => {
      if (this.spectators.has(pid)) {
        const next = new Set(this.spectators);
        next.delete(pid);
        this.spectators = next;
        this.broadcast();
        return;
      }
      if (!this.game) return;
      this.commit(L.leave(this.game, pid, Date.now()));
      this.tick();
    },
    vacant: () =>
      this.game?.phase === 'lobby' &&
      L.activePlayers(this.game).every((p) => isBot(p.pid) || p.pid === this.seat.pid),
    move: (code) => {
      this.seat.recode(code);
      if (this.game) this.commit({ ...this.game, code });
    },
  });

  /** Whoever opened the room plays on this device too, or watches. */
  readonly seat = new HostSeat('raid', this.link, phone, NAME_MAX, () => this.game);

  private bots = new Bots<PhoneView>(
    this.link,
    () => raidBrain(),
    () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
    (pid) => this.kick(pid),
  );

  readonly startGate = new StartGate();
  get online() { return this.link.online; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }
  get spectatorCount(): number {
    return [...this.spectators].filter((pid) => this.online.has(pid)).length;
  }

  /** Reopens the saved room, or opens a new one; only in the tab that owns the game's saved room. */
  async open(): Promise<void> {
    if (this.game || this.opening) return;
    const gen = ++this.openGen;
    this.opening = true;
    let owned = false;
    try {
      owned = await this.link.own();
    } finally {
      if (gen === this.openGen) this.opening = false;
    }
    if (!owned) return;
    if (gen !== this.openGen || this.game) {
      if (!this.opening && !this.game) this.link.close();
      return;
    }
    const { game: old, room } = store.loadRoom();
    this.now = Date.now();
    this.game = old ? L.afterReload(old, this.now) : L.newGame(newPid(), newCode(), store.loadSettings());
    this.link.open(this.game.code, room);
    store.saveGame(this.game, this.link.room);
    this.seat.open(!old);
    this.bots.open();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.broadcast();
  }

  private send(pid: string, now = Date.now()): void {
    const g = this.game;
    if (!g) return;
    const spectator = this.spectators.has(pid);
    this.link.send(pid, {
      t: 'view',
      v: phoneView(g, now, spectator ? undefined : pid, {
        spectator,
        spectators: this.spectatorCount,
        online: this.online,
      }),
    });
  }

  private broadcast(): void {
    if (!this.game) return;
    this.sentOnline = this.online;
    const now = Date.now();
    this.lastBroadcast = now;
    const connected = [...this.spectators].filter((pid) => this.online.has(pid));
    if (connected.length !== this.spectators.size) this.spectators = new Set(connected);
    for (const pid of this.link.pids()) this.send(pid, now);
  }

  private receive(pid: string, raw: unknown): void {
    if (this.spectators.has(pid) || !this.online.has(pid)) return;
    const m = readToHost(raw);
    const g = this.game;
    if (!m || !g) return;

    if (m.t === 'host') {
      if (phoneLeader(g, this.online) !== pid) return;
      if (m.cmd === 'start') this.start();
      else if (m.cmd === 'pause') this.pause();
      else if (m.cmd === 'skip') this.skip();
      else if (m.cmd === 'rematch' && g.phase === 'over') this.rematch();
      return;
    }

    if (m.t === 'role') {
      const next = L.setRole(g, pid, m.role);
      if (next !== g) this.commit(next);
      return;
    }

    const now = Date.now();
    const res = L.applyAction(g, pid, m.act, now, m.count ?? 1);
    if (res.game !== g) this.commit(res.game);
    else if (res.refused) this.send(pid, now);
  }

  private history(g: Game, finished: boolean): void {
    if (!g.boss) return;
    const list = L.standings(g);
    if (!list.length) return;
    if (!finished && g.boss.hp === g.boss.maxHp && list.every((p) => p.score === 0)) return;
    const def = bossById(g.boss.id);
    const diff = g.settings.difficulty === 'heroic' ? 'Heroic' : 'Normal';
    const title = !finished
      ? `Ended vs ${def.name}`
      : g.outcome === 'victory'
        ? `Beat ${def.name}!`
        : `Fell to ${def.name}`;
    const awards = L.mvpAwards(g).map((a) => `${a.emoji} ${a.title}: ${a.name} (${a.detail})`);
    const dur = L.battleDurationSecs(g, Date.now());
    const hpPct = Math.ceil((g.boss.hp / Math.max(1, g.boss.maxHp)) * 100);
    const details = [
      `${def.emoji} ${def.name} (${diff}) · ${dur}s${g.outcome === 'victory' ? '' : ` · ${hpPct}% HP left`}`,
      ...awards,
    ];
    record({
      game: 'raid',
      title,
      finished,
      scores: list.map(({ name, score }) => ({ name, score })),
      packs: [def.name, diff],
      details,
    });
  }

  private commit(next: Game): void {
    if (next === this.game) return;
    let updated = next;
    const finished = updated.phase === 'over' && this.game?.phase !== 'over';
    if (finished && !updated.recorded) {
      this.history(updated, true);
      updated = { ...updated, recorded: true };
    }
    this.game = updated;
    store.saveGame(updated, this.link.room);
    this.broadcast();
  }

  private tick(): void {
    this.now = Date.now();
    const g = this.game;
    if (!g) return;
    const next = L.tick(g, this.now);
    if (next !== g) {
      this.commit(next);
      return;
    }
    if (
      this.sentOnline !== this.online ||
      (g.phase === 'battle' && g.paused === null && this.now - this.lastBroadcast >= HEARTBEAT_MS)
    ) {
      this.broadcast();
    }
  }

  start(): void {
    const g = this.game;
    if (!g || !L.canStart(g)) return;
    if (!this.startGate.allow(L.activePlayers(g), this.online)) return;
    this.commit(L.start(g, Date.now()));
  }

  setMyRole(role: Role): void {
    const g = this.game;
    if (!g || !this.seat.pid || g.phase !== 'lobby') return;
    const next = L.setRole(g, this.seat.pid, role);
    if (next !== g) this.commit(next);
  }

  settings(settings: Settings): void {
    store.saveSettings(settings);
    if (this.game?.phase === 'lobby') this.commit({ ...this.game, settings });
  }

  pause(): void {
    const g = this.game;
    if (!g || g.phase !== 'battle') return;
    this.commit(g.paused === null ? L.pause(g, Date.now()) : L.resume(g, Date.now()));
  }

  skip(): void {
    const now = Date.now();
    if (!this.game || this.game.phase !== 'battle' || now - this.lastSkip < 800) return;
    this.lastSkip = now;
    this.commit(L.step(this.game, now));
  }

  /** Kicks another player from the room; host self-kick is never permitted (use `seat.leave()` instead). */
  kick(pid: string): void {
    if (!this.game || pid === this.seat.pid) return;
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(L.kick(this.game, pid, Date.now()));
  }

  addBot(): string | null {
    return this.game ? this.bots.add() : null;
  }

  rematch(): void {
    if (this.game?.phase === 'over') {
      this.commit(L.rematch(this.game, newPid(), store.loadSettings()));
    }
  }

  rebroker(): void {
    this.link.rebroker();
    if (this.game) this.commit(L.quiet(this.game, Date.now()));
  }

  close(): void {
    this.startGate.pending = '';
    this.openGen++;
    this.opening = false;
    const owned = this.game !== null;
    if (!this.link.passed && this.game && this.game.phase === 'battle' && !this.game.recorded) {
      this.history(this.game, false);
    }
    this.seat.forget();
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.timer = undefined;
    this.game = null;
    this.spectators = new Set();
    this.sentOnline = undefined;
    this.lastSkip = -Infinity;
    this.lastBroadcast = 0;
    if (owned) store.saveGame(null, '');
  }
}

const devWindow = (import.meta.env.DEV && typeof window !== 'undefined' ? window : null) as unknown as {
  raidHost?: HostSession;
} | null;
export const host: HostSession = devWindow ? (devWindow.raidHost ??= new HostSession()) : new HostSession();
