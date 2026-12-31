import { StartGate } from './startGate.svelte';
// Shared host session lifecycle for card-table rooms (Big 2, Go Fish, Texas Hold'em, Spoons, …):
// HostLink wiring, local seat management & reload persistence, remote spectators with pruning,
// leader-gated host commands, bot seating, timers, history recording, and optional broadcast coalescing.
import { HostLink } from './host-link.svelte';
import { newCode, newPid } from './code';
import { takeSwitchCode } from './directory';
import { seatIn } from './seats';
import { isSpectatorJoin, leaderPid } from './roles';
import { joinName } from '../username';
import { Bots, isBot, type BotView, type Brain } from './bots';
import type { TableControl, TableTurn } from './table-control';
import type { Joined } from './seating';
import type { SavedWithLocal } from './saved';

export const MAX_SPECTATORS = 16;
export type HostCmd = 'start' | 'pause' | 'skip' | 'rematch';
export type HostMsg = { t: 'host'; cmd: HostCmd };

export interface TableViewOpts {
  spectator?: boolean;
  spectators?: number;
  online?: ReadonlySet<string>;
}

export interface TableGame<S> extends TableTurn {
  code: string;
  paused: number | null;
  players: readonly { pid: string; name: string }[];
  kicked: readonly string[];
  left: readonly string[];
  settings: S;
}

/** Explicit move outcome: `refused: false` suppresses `{ t: 'refused' }` on idempotent/stale simultaneous moves. */
export interface MoveOutcome<G> {
  game: G;
  refused?: boolean;
}

/** Return type of `applyMove`: either a plain next state (`next === g` counts as refused) or a `MoveOutcome`. */
export type MoveResult<G> = G | MoveOutcome<G>;

export interface TableStore<G, S> {
  loadRoom(): SavedWithLocal<G>;
  saveGame(g: G | null, room: string, localPid: string | null): boolean;
  loadSettings(): S;
  saveSettings(s: S): void;
}

export interface TableLogic<G, S> {
  nameMax: number;
  newGame(id: string, code: string, settings: S): G;
  afterReload(g: G, now: number): G;
  isActive(g: G, pid: string): boolean;
  join(g: G, pid: string, name: string, online: ReadonlySet<string>): Joined<G>;
  leave(g: G, pid: string, now: number): G;
  kick(g: G, pid: string, now: number): G;
  canStart(g: G): boolean;
  start(g: G, now: number): G;
  pause(g: G, now: number): G;
  resume(g: G, now: number): G;
  step(g: G, now: number): G;
  tick(g: G, now: number): G;
  rematch(g: G, id: string, settings: S): G;
  quiet(g: G, now: number): G;
}

export interface TableSessionConfig<G extends TableGame<S>, S, V extends BotView, M extends { t: string }> {
  gameId: string;
  brain: () => Brain<V>;
  store: TableStore<G, S>;
  logic: TableLogic<G, S>;
  view(g: G, now: number, pid: string | undefined, opts: TableViewOpts): V;
  readToHost(raw: unknown): M | TableControl | null;
  applyMove(g: G, pid: string, msg: M, now: number): MoveResult<G>;
  history?(g: G, finished: boolean): void;
  /** Coalesce bursts of broadcasts onto the microtask queue (default false for synchronous delivery). */
  coalesce?: boolean;
  /** Tick interval in ms (default 250). */
  tickMs?: number;
  /** Minimum interval between `skip()` calls in ms (default 800). */
  skipDebounceMs?: number;
  /** Automatically seat this device as a local player when opening a brand-new room (default true). */
  autoJoinLocal?: boolean;
}

function isMoveOutcome<G>(res: MoveResult<G>): res is MoveOutcome<G> {
  return typeof res === 'object' && res !== null && 'game' in res && !('phase' in res && 'code' in res);
}

export class TableSession<G extends TableGame<S>, S, V extends BotView, M extends { t: string }> {
  game = $state.raw<G | null>(null);
  now = $state(Date.now());
  /** When the room creator is playing on this device: their local seat pid, view and refusal count. */
  localPid = $state<string | null>(null);
  localView = $state.raw<V | null>(null);
  localRefusals = $state(0);
  saveFailed = $state(false);
  /** Remote spectator connection pids (receive table view only, never take a player seat). */
  spectators = $state.raw<ReadonlySet<string>>(new Set());

  readonly link: HostLink;
  private readonly bots: Bots<V>;
  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  private sentOnline?: ReadonlySet<string>;
  private broadcastQueued = false;
  private openGen = 0;
  private opening = false;
  private lastLocalPid: string | null = null;

  constructor(protected readonly cfg: TableSessionConfig<G, S, V, M>) {
    this.link = new HostLink(cfg.gameId, {
      hello: (pid, name, online) => {
        if (!this.game) return { error: 'This room is closed.' };
        if (isSpectatorJoin(name)) {
          if (
            isBot(pid) ||
            pid === this.localPid ||
            this.game.players.some((p) => p.pid === pid) ||
            this.game.kicked.includes(pid) ||
            this.game.left.includes(pid)
          ) {
            return { error: 'That seat already belongs to a player.' };
          }
          const onlineSpectators = [...this.spectators].filter((s) => online.has(s)).length;
          if (!this.spectators.has(pid) && onlineSpectators >= MAX_SPECTATORS) {
            return { error: 'Too many spectators.' };
          }
          return {
            pid,
            name: 'Spectator',
            fresh: !this.spectators.has(pid),
            then: () => {
              const live = [...this.spectators].filter((s) => this.online.has(s));
              if (!this.spectators.has(pid) || live.length !== this.spectators.size) {
                const next = new Set(live);
                next.add(pid);
                this.spectators = next;
                this.broadcast();
              } else {
                this.send(pid);
              }
            },
          };
        }
        const joined = this.cfg.logic.join(this.game, pid, name, online);
        if (joined.error !== undefined) return { error: joined.error };
        return {
          ...seatIn(this.game.players, joined),
          then: () => {
            if (this.spectators.has(joined.pid) || this.spectators.has(pid)) {
              const next = new Set(this.spectators);
              next.delete(joined.pid);
              next.delete(pid);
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
        (!!this.game && (
          this.game.players.some((p) => p.pid === pid) ||
          this.game.kicked.includes(pid) ||
          this.game.left.includes(pid)
        )),
      left: (pid) => {
        if (this.spectators.has(pid)) {
          const next = new Set(this.spectators);
          next.delete(pid);
          this.spectators = next;
          this.broadcast();
          return;
        }
        if (!this.game) return;
        this.commit(this.cfg.logic.leave(this.game, pid, Date.now()));
        this.tick();
      },
      vacant: () => this.game?.phase === 'lobby' && this.game.players.every((p) => isBot(p.pid) || p.pid === this.localPid),
      move: (code) => this.commit({ ...this.game!, code }),
    });

    this.bots = new Bots<V>(
      this.link,
      cfg.brain,
      () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
      (pid) => this.kick(pid),
    );
  }

  readonly startGate = new StartGate();
  get online() { return this.link.online; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }

  /** Total spectator screens (remote spectators + this device when not playing). */
  get spectatorCount(): number {
    return [...this.spectators].filter((pid) => this.online.has(pid)).length + (this.localPid === null ? 1 : 0);
  }

  /** Only in the tab that owns the game's saved room (owner.ts); another tab opens nothing. */
  async open(): Promise<void> {
    if (this.game || this.opening) return;
    this.opening = true;
    const gen = ++this.openGen;
    let owned = false;
    try {
      owned = await this.link.own();
    } finally {
      this.opening = false;
    }
    if (!owned) return;
    if (gen !== this.openGen || this.game) {
      this.link.close();
      return;
    }
    const switched = takeSwitchCode(this.cfg.gameId);
    const { game: old, room, localPid: savedLocalPid } = switched
      ? { game: null, room: '', localPid: null }
      : this.cfg.store.loadRoom();
    this.now = Date.now();
    this.game = old
      ? this.cfg.logic.afterReload(old, this.now)
      : this.cfg.logic.newGame(newPid(), switched ?? newCode(), this.cfg.store.loadSettings());
    this.link.open(this.game.code, room);
    if (gen !== this.openGen) {
      this.link.close();
      return;
    }
    if (!old) {
      if (this.cfg.autoJoinLocal !== false) this.joinLocal();
    } else if (savedLocalPid && this.cfg.logic.isActive(this.game, savedLocalPid)) {
      const player = this.game.players.find((p) => p.pid === savedLocalPid);
      if (player) this.seatLocal(player.pid, player.name);
    }
    this.save();
    this.bots.open();
    this.timer = setInterval(() => this.tick(), this.cfg.tickMs ?? 250);
  }

  /** Seats this device's player in the room (first player is the host). */
  joinLocal(name = joinName(this.cfg.logic.nameMax)): string | null {
    if (!this.game || this.localPid) return null;
    const pid = this.lastLocalPid && this.game.left.includes(this.lastLocalPid)
      ? this.lastLocalPid
      : newPid();
    return this.seatLocal(pid, name);
  }

  protected seatLocal(pid: string, name: string): string | null {
    if (isSpectatorJoin(name)) return 'Choose a player name to join.';
    const res = this.link.seat(pid, name, {
      deliver: (m) => {
        if (this.localPid !== pid) return;
        if (m.t === 'view') this.localView = m.v as V;
        else if (m.t === 'refused') this.localRefusals++;
      },
    });
    if ('error' in res) return res.error;
    this.localPid = res.pid;
    this.lastLocalPid = res.pid;
    this.save();
    this.broadcast();
    return null;
  }

  /** Leaves the local player seat and switches this device to spectator (table) view. */
  leaveLocal(): void {
    const pid = this.localPid;
    if (!pid) return;
    this.lastLocalPid = pid;
    this.localPid = null;
    this.localView = null;
    this.link.act(pid, { t: 'leave' });
    this.save();
    this.broadcast();
  }

  /** Sends a game message from this device's local player seat, if seated. */
  sendLocal(msg: M): void {
    if (this.localPid) this.link.act(this.localPid, msg);
  }

  protected send(pid: string): void {
    if (!this.game) return;
    const isSpec = this.spectators.has(pid);
    this.link.send(pid, {
      t: 'view',
      v: this.cfg.view(this.game, Date.now(), isSpec ? undefined : pid, {
        spectator: isSpec,
        spectators: this.spectatorCount,
        online: this.online,
      }),
    });
  }

  protected broadcast(): void {
    if (this.cfg.coalesce) {
      if (this.broadcastQueued) return;
      this.broadcastQueued = true;
      queueMicrotask(() => {
        this.broadcastQueued = false;
        if (this.game) this.flushBroadcast();
      });
      return;
    }
    this.flushBroadcast();
  }

  private flushBroadcast(): void {
    this.sentOnline = this.online;
    const connected = [...this.spectators].filter((pid) => this.online.has(pid));
    if (connected.length !== this.spectators.size) this.spectators = new Set(connected);
    for (const pid of this.link.pids()) this.send(pid);
  }

  protected receive(pid: string, raw: unknown): void {
    if (this.spectators.has(pid)) return;
    const m = this.cfg.readToHost(raw);
    const g = this.game;
    if (!m || !g) return;
    if (m.t === 'host') {
      if (leaderPid(g.players, g.kicked, undefined, this.online) !== pid) return;
      const control = m as TableControl;
      const { cmd } = control;
      if (cmd === 'start') this.start();
      else if (cmd === 'pause') this.pause();
      else if (cmd === 'skip' && control.id === g.id && control.at === g.at && control.phase === g.phase) this.skip();
      else if (cmd === 'rematch' && g.phase === 'over') this.rematch();
      return;
    }
    const res = this.cfg.applyMove(g, pid, m as M, Date.now());
    const next = isMoveOutcome(res) ? res.game : res;
    const refused = isMoveOutcome(res) ? (res.refused ?? next === g) : next === g;
    if (next !== g) this.commit(next);
    if (refused) {
      if (next === g) this.send(pid);
      // The phone showed its move at once: tell it this one did not count.
      this.link.send(pid, { t: 'refused', m: m.t });
    }
  }

  private save(): void {
    this.saveFailed = !this.cfg.store.saveGame(this.game, this.link.room, this.localPid);
  }

  protected commit(next: G): void {
    if (next === this.game) return;
    const finished = next.phase === 'over' && this.game?.phase !== 'over';
    this.game = next;
    this.save();
    if (finished) this.cfg.history?.(next, true);
    this.broadcast();
  }

  protected tick(): void {
    this.now = Date.now();
    if (this.game) this.commit(this.cfg.logic.tick(this.game, this.now));
    if (this.sentOnline !== this.online) this.broadcast();
  }

  start(): void {
    const g = this.game;
    if (!g || !this.cfg.logic.canStart(g)) return;
    if (!this.startGate.allow(g.players.filter(p => !g.kicked.includes(p.pid)), this.online)) return;
    this.commit(this.cfg.logic.start(g, Date.now()));
  }

  settings(settings: S): void {
    this.cfg.store.saveSettings(settings);
    if (this.game?.phase === 'lobby') this.commit({ ...this.game, settings });
  }

  pause(): void {
    const g = this.game;
    if (!g) return;
    this.commit(g.paused === null ? this.cfg.logic.pause(g, Date.now()) : this.cfg.logic.resume(g, Date.now()));
  }

  skip(): void {
    const now = Date.now();
    if (!this.game || now - this.lastSkip < (this.cfg.skipDebounceMs ?? 800)) return;
    this.lastSkip = now;
    this.commit(this.cfg.logic.step(this.game, now));
  }

  kick(pid: string): void {
    if (!this.game) return;
    if (pid === this.localPid) {
      this.localPid = null;
      this.localView = null;
    }
    if (pid === this.lastLocalPid) this.lastLocalPid = null;
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(this.cfg.logic.kick(this.game, pid, Date.now()));
    this.tick();
  }

  /** Seats a bot (a pretend phone this screen plays); why not, when the room refuses it. */
  addBot(): string | null { return this.game ? this.bots.add() : null; }

  rematch(): void {
    if (this.game) this.commit(this.cfg.logic.rematch(this.game, newPid(), this.cfg.store.loadSettings()));
  }

  rebroker(): void {
    this.link.rebroker();
    if (this.game) this.commit(this.cfg.logic.quiet(this.game, Date.now()));
  }

  close(): void {
    this.startGate.pending = '';
    this.openGen++;
    const hadGame = this.game !== null;
    if (!this.link.passed && this.game && this.game.phase !== 'over' && this.game.phase !== 'lobby') {
      this.cfg.history?.(this.game, false);
    }
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.timer = undefined;
    this.game = null;
    this.localPid = null;
    this.lastLocalPid = null;
    this.localView = null;
    this.localRefusals = 0;
    this.lastSkip = -Infinity;
    this.sentOnline = undefined;
    this.broadcastQueued = false;
    this.spectators = new Set();
    this.saveFailed = false;
    if (hadGame) this.cfg.store.saveGame(null, '', null);
  }
}
