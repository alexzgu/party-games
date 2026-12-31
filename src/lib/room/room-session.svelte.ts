// Shared host session lifecycle for non-card room games (turn-based and real-time):
// HostLink wiring, online-only spectator cap with bot-ID collision guards, Host & play vs
// Watch only local seat management, fenced phone-leader commands, throttled persistence with
// reactive `saveFailed`, tick/microtask broadcast coalescing, handover hooks, and clean teardown.
import { Bots, isBot as defaultIsBot, type BotView, type Brain } from './bots';
import { newCode, newPid } from './code';
import { takeSwitchCode } from './directory';
import { HostLink, type HostStatus } from './host-link.svelte';
import { HostSeat, type Sitter } from './hostSeat.svelte';
import { isSpectatorJoin, leaderHere } from './roles';
import type { Saved, SavedWithLocal } from './saved';
import type { Joined } from './seating';
import { seatIn } from './seats';
import { StartGate } from './startGate.svelte';
import { joinName } from '../username';

export const DEFAULT_MAX_SPECTATORS = 16;
const DEFAULT_FENCED_COMMANDS = ['skip', 'next', 'advance'] as const;

export interface RoomPlayer {
  pid: string;
  name: string;
  kicked?: boolean;
  left?: boolean;
}

export interface RoomGame<S = unknown> {
  id?: string;
  code: string;
  phase: string;
  at?: number;
  round?: number;
  turn?: number;
  paused?: number | null;
  players: readonly RoomPlayer[];
  kicked?: readonly string[];
  left?: readonly string[];
  settings: S;
  recorded?: boolean;
}

export interface LeaderFence {
  id?: string;
  phase?: string;
  round?: number;
  turn?: number;
  at?: number;
  /** Game-specific encounter/callout/step identifier (e.g., Raid Night callout id). */
  step?: number | string;
}

export interface LeaderCommand extends LeaderFence {
  cmd: string;
}

export interface RoomViewOpts {
  spectator: boolean;
  spectators: number;
  online: ReadonlySet<string>;
  hostPid: string | null;
}

export interface RoomMessageOutcome<G> {
  game: G;
  /** Send `{ t: 'refused' }` (and resync view) when true. */
  refused?: boolean;
  /** Force immediate save + broadcast (`true`) or allow throttled/coalesced update (`false`). */
  urgent?: boolean;
  /** Resync the sender's view even when state did not change (without `{ t: 'refused' }`). */
  resync?: boolean;
}

export type RoomMessageResult<G> = G | RoomMessageOutcome<G> | void;

export interface RoomStore<G, S> {
  loadRoom(): Saved<G> | SavedWithLocal<G>;
  saveGame(g: G | null, room: string, localPid?: string | null): boolean | void;
  loadSettings(): S;
  saveSettings(s: S): void;
}

export interface RoomOpenOpts {
  /** Start a brand-new room in Watch-only mode without seating a local player. */
  watchOnly?: boolean;
}

export interface RoomSessionConfig<G extends RoomGame<S>, S, V, M = unknown> {
  gameId: string;
  nameMax: number;
  store: RoomStore<G, S>;

  newGame(id: string, code: string, settings: S): G;
  afterReload(g: G, now: number): G;
  isActive(g: G, pid: string): boolean;
  activePlayers(g: G): readonly RoomPlayer[];
  join(g: G, pid: string, name: string, online: ReadonlySet<string>): Joined<G>;
  leave(g: G, pid: string, now: number): G;
  kick(g: G, pid: string, now: number): G;
  canStart(g: G): boolean;
  start(g: G, now: number): G;
  pause?(g: G, now: number): G;
  resume?(g: G, now: number): G;
  step?(g: G, now: number): G;
  tick?(g: G, now: number, online: ReadonlySet<string>): G;
  rematch?(g: G, id: string, settings: S): G;
  quiet?(g: G, now: number): G;

  /** Build the view payload sent to a connected phone/spectator/bot/local seat. */
  view(g: G, now: number, pid: string | undefined, opts: RoomViewOpts): V | null;

  /** Parse an incoming wire message; return null to ignore invalid shapes. */
  readToHost(raw: unknown): M | null;
  /** Extract a fenced leader command if `msg` is a phone-leader control message, else null. */
  readLeaderCommand?(msg: M): LeaderCommand | null;
  /** Handle a non-leader player message (or return void if handled externally). */
  applyMessage(g: G, pid: string, msg: M, now: number): RoomMessageResult<G>;
  /** Optional handler for custom leader commands beyond start/pause/resume/skip/next/rematch. */
  onLeaderCommand?(cmd: LeaderCommand, pid: string): void;

  /** Optional Sitter (PhoneLink) for games whose local host seat uses HostSeat + Phone UI. */
  seat?: Sitter;
  /** Optional bot configuration; omit for games without bots. */
  bots?: {
    brain: () => Brain<V & BotView>;
    roster?: (g: G) => { pid: string; name: string; out?: boolean }[];
  };

  /** Guard against spectator joins colliding with bot IDs (defaults to `isBot`). */
  isBot?: (pid: string) => boolean;
  /** Additional check for IDs that belong to players (e.g., synthetic house players). */
  knownPlayer?: (g: G, pid: string) => boolean;
  /** Maximum concurrent *online* remote spectators (default 16). */
  maxSpectators?: number;
  /** Include local device in `spectatorCount` when watching (default false). */
  countLocalAsSpectator?: boolean;
  /** Automatically seat this device as a local player when opening a brand-new room (default true). */
  autoJoinLocal?: boolean;
  /** Allow kicking the local host seat (default false — use `leaveLocal()` instead). */
  allowSelfKick?: boolean;

  /** Compute the current leader fence tuple from game state. */
  leaderFence?: (g: G) => LeaderFence;
  /** Require exact `at` equality on fenced commands (default true; set false for real-time games where actions bump `at`). */
  strictLeaderAt?: boolean;
  /** Commands that must carry a valid fence token (default `['skip', 'next', 'advance']`). */
  fencedCommands?: readonly string[];
  /** Custom phone-leader selector (defaults to `leaderHere(activePlayers(g), online)`). */
  leader?: (g: G, online: ReadonlySet<string>) => string | null;

  /** History callback invoked on game over and non-handover early close. */
  history?(g: G, finished: boolean): void;
  /** Mark a finished game as recorded (returns updated state). */
  markRecorded?(g: G): G;

  /** Tick interval in ms (default 250). */
  tickMs?: number;
  /** Minimum interval between `skip()` calls in ms (default 800). */
  skipDebounceMs?: number;
  /** Throttle `localStorage` saves on non-urgent updates (ms, default 0 = immediate). */
  saveThrottleMs?: number;
  /** Broadcast delivery mode on non-urgent updates: `'sync'` (default), `'microtask'`, or `'tick'`. */
  broadcastMode?: 'sync' | 'microtask' | 'tick';
  /** Optional max delay (ms) before flushing a scheduled broadcast. */
  broadcastThrottleMs?: number;
  /** Optional periodic broadcast heartbeat interval (ms) during active play. */
  heartbeatMs?: number;
  /** Whether a heartbeat broadcast should fire on idle ticks (default: active non-lobby, non-over, unpaused). */
  shouldHeartbeat?: (g: G, now: number) => boolean;
  /** Additional predicate for state transitions that must flush save + broadcast immediately. */
  isUrgentTransition?: (prev: G, next: G) => boolean;

  /** Optional async preparation hook before opening link (e.g. loading IndexedDB art). */
  beforeOpen?: (old: G | null) => Promise<void> | void;
  /** Optional HostHooks.art provider for handover of drawing games. */
  art?: () => Readonly<Record<string, unknown>>;
}

function isMessageOutcome<G>(res: RoomMessageResult<G>): res is RoomMessageOutcome<G> {
  return (
    typeof res === 'object' &&
    res !== null &&
    'game' in res &&
    !('phase' in res && 'code' in res)
  );
}

/**
 * Pure monotonic fence check for phone-leader commands.
 * Rejects commands whose `id`, `phase`, `round`, `turn`, `step`, or `at` no longer match
 * the host's current state (or predate the current phase/step floor in real-time mode).
 */
export function matchesLeaderFence(
  current: LeaderFence,
  incoming: LeaderFence,
  opts: { strictAt?: boolean; floorAt?: number; requireToken?: boolean } = {},
): boolean {
  const { strictAt = true, floorAt = 0, requireToken = false } = opts;
  const hasToken =
    incoming.id !== undefined ||
    incoming.phase !== undefined ||
    incoming.round !== undefined ||
    incoming.turn !== undefined ||
    incoming.step !== undefined ||
    incoming.at !== undefined;

  if (requireToken && !hasToken) return false;
  if (incoming.id !== undefined && current.id !== undefined && incoming.id !== current.id) return false;
  if (incoming.phase !== undefined && current.phase !== undefined && incoming.phase !== current.phase) return false;
  if (incoming.round !== undefined && current.round !== undefined && incoming.round !== current.round) return false;
  if (incoming.turn !== undefined && current.turn !== undefined && incoming.turn !== current.turn) return false;
  if (incoming.step !== undefined && current.step !== undefined && incoming.step !== current.step) return false;

  if (incoming.at !== undefined && current.at !== undefined) {
    if (strictAt) {
      if (incoming.at !== current.at) return false;
    } else if (incoming.at < floorAt || incoming.at > current.at) {
      return false;
    }
  }

  if (requireToken && strictAt && current.at !== undefined && incoming.at === undefined && incoming.step === undefined) {
    return false;
  }
  if (requireToken && current.step !== undefined && incoming.step === undefined && incoming.at === undefined) {
    return false;
  }
  return true;
}

export class RoomSession<G extends RoomGame<S>, S, V, M = unknown> {
  private _game = $state.raw<G | null>(null);
  now = $state(Date.now());
  /** Local seat pid when using inline local-seat mode (without `HostSeat`). */
  private _localPid = $state<string | null>(null);
  localView = $state.raw<V | null>(null);
  localRefusals = $state(0);
  /** Reactive storage failure flag — true whenever saving to localStorage throws or returns false. */
  saveFailed = $state(false);
  /** Connected remote spectator pids (read-only view, never occupy a player seat). */
  spectators = $state.raw<ReadonlySet<string>>(new Set());

  readonly link: HostLink;
  readonly seat: HostSeat | null;
  readonly startGate = new StartGate();

  private readonly bots: Bots<V & BotView> | null;
  private readonly botCheck: (pid: string) => boolean;
  private readonly maxSpectators: number;
  private readonly fencedCommands: ReadonlySet<string>;

  private timer?: ReturnType<typeof setInterval>;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private broadcastTimer?: ReturnType<typeof setTimeout>;
  private saveDirty = false;
  private broadcastDirty = false;
  private broadcastQueued = false;
  private lastSkip = -Infinity;
  private lastBroadcast = 0;
  private sentOnline?: ReadonlySet<string>;
  private openGen = 0;
  private opening = false;
  private lastLocalPid: string | null = null;
  private fenceKey = '';
  private fenceFloorAt = 0;

  constructor(protected readonly cfg: RoomSessionConfig<G, S, V, M>) {
    this.botCheck = cfg.isBot ?? defaultIsBot;
    this.maxSpectators = cfg.maxSpectators ?? DEFAULT_MAX_SPECTATORS;
    this.fencedCommands = new Set(cfg.fencedCommands ?? DEFAULT_FENCED_COMMANDS);

    this.link = new HostLink(cfg.gameId, {
      hello: (pid, name, online) => this.handleHello(pid, name, online),
      message: (pid, raw) => this.receive(pid, raw),
      known: (pid) => this.spectators.has(pid) || (!!this._game && this.isKnownPlayer(this._game, pid)),
      left: (pid) => this.handleLeft(pid),
      vacant: () => this.isVacant(),
      move: (code) => this.handleMove(code),
      ...(cfg.art ? { art: cfg.art } : {}),
    });

    this.seat = cfg.seat
      ? new HostSeat(cfg.gameId, this.link, cfg.seat, cfg.nameMax, () => this._game)
      : null;

    this.bots = cfg.bots
      ? new Bots<V & BotView>(
          this.link,
          cfg.bots.brain,
          () => {
            const g = this._game;
            if (!g) return [];
            if (cfg.bots?.roster) return cfg.bots.roster(g);
            return g.players.map((p) => ({
              pid: p.pid,
              name: p.name,
              out: p.kicked || !!g.kicked?.includes(p.pid),
            }));
          },
          (pid) => this.kick(pid),
        )
      : null;
  }

  get game(): G | null {
    return this._game;
  }

  set game(next: G | null) {
    this._game = next;
    this.syncFence(next);
  }

  /** True while `open()` is asynchronously acquiring the lock or preparing room state. */
  protected get isOpening(): boolean {
    return this.opening;
  }

  /** Local player pid when this device is playing (`Host & play`), or `null` when watching (`Watch only`). */
  get localPid(): string | null {
    return this.seat ? (this.seat.pid || null) : this._localPid;
  }

  /** True when this device is hosting in Watch-only mode (no local player seat). */
  get watchOnly(): boolean {
    return this.localPid === null;
  }

  get online(): ReadonlySet<string> {
    return this.link.online;
  }

  get status(): HostStatus {
    return this.link.status;
  }

  get trouble(): string {
    return this.link.trouble;
  }

  /** Current online phone-leader pid (or local host seat pid when playing here), else null. */
  get hostPid(): string | null {
    const g = this._game;
    if (!g) return null;
    if (this.cfg.leader) return this.cfg.leader(g, this.online);
    return leaderHere(this.cfg.activePlayers(g), this.online);
  }

  /** True when this device can invoke gameplay controls directly. */
  get canControlHere(): boolean {
    return this.hostPid === null || this.hostPid === this.localPid;
  }

  /** Number of currently online remote spectators (plus 1 if watching and `countLocalAsSpectator` is true). */
  get spectatorCount(): number {
    const remote = this.onlineSpectators(this.online).length;
    return remote + (this.cfg.countLocalAsSpectator && this.localPid === null ? 1 : 0);
  }

  private onlineSpectators(online: ReadonlySet<string>): string[] {
    return [...this.spectators].filter((pid) => online.has(pid));
  }

  private isKnownPlayer(g: G, pid: string): boolean {
    if (this.cfg.knownPlayer?.(g, pid)) return true;
    return (
      g.players.some((p) => p.pid === pid) ||
      !!g.kicked?.includes(pid) ||
      !!g.left?.includes(pid)
    );
  }

  private isVacant(): boolean {
    const g = this._game;
    if (!g || g.phase !== 'lobby') return false;
    const local = this.localPid;
    return this.cfg.activePlayers(g).every((p) => this.botCheck(p.pid) || p.pid === local);
  }

  private handleMove(code: string): void {
    this.seat?.recode(code);
    if (this._game) this.commit({ ...this._game, code }, { urgent: true });
  }

  private handleHello(pid: string, name: string, online: ReadonlySet<string>) {
    const g = this._game;
    if (!g) return { error: 'This room is closed.' };

    if (isSpectatorJoin(name)) {
      if (this.botCheck(pid) || pid === this.localPid || this.isKnownPlayer(g, pid)) {
        return { error: 'That seat already belongs to a player.' };
      }
      const connected = this.onlineSpectators(online);
      if (!connected.includes(pid) && connected.length >= this.maxSpectators) {
        return { error: 'Too many spectators.' };
      }
      const already = this.spectators.has(pid);
      return {
        pid,
        name: 'Spectator',
        fresh: !already,
        then: () => {
          const next = new Set(this.onlineSpectators(this.online));
          const changed = !next.has(pid) || next.size !== this.spectators.size;
          next.add(pid);
          if (changed) {
            this.spectators = next;
            this.broadcastNow();
          } else {
            this.send(pid);
          }
        },
      };
    }

    const joined = this.cfg.join(g, pid, name, online);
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
        if (joined.game === this._game) this.broadcastNow();
        else this.commit(joined.game, { urgent: true });
      },
    };
  }

  private handleLeft(pid: string): void {
    if (this.spectators.has(pid)) {
      const next = new Set(this.spectators);
      next.delete(pid);
      this.spectators = next;
      this.broadcastNow();
      return;
    }
    if (!this._game) return;
    this.commit(this.cfg.leave(this._game, pid, Date.now()), { urgent: true });
    this.tick();
  }

  /**
   * Reopens the saved room, or opens a brand-new room (only in the tab that owns the lock).
   * Pass `{ watchOnly: true }` to start a new room in Watch-only mode without seating a local player.
   */
  async open(opts?: RoomOpenOpts): Promise<void> {
    if (this._game || this.opening) return;
    const gen = ++this.openGen;
    this.opening = true;
    try {
      const owned = await this.link.own();
      if (!owned) return;
      if (gen !== this.openGen || this._game) {
        if (!this.opening && !this._game) this.link.close();
        return;
      }

      try {
        const switchedCode = takeSwitchCode(this.cfg.gameId);
        let old: G | null = null;
        let room = '';
        let savedLocalPid: string | null = null;
        if (switchedCode) {
          try {
            this.cfg.store.saveGame(null, '', null);
          } catch {
            // Ignore storage cleanup errors before opening the switched room.
          }
        } else {
          const loaded = this.cfg.store.loadRoom();
          old = loaded.game;
          room = loaded.room;
          savedLocalPid = 'localPid' in loaded ? loaded.localPid : null;
        }

        if (this.cfg.beforeOpen) {
          await this.cfg.beforeOpen(old);
          if (gen !== this.openGen || this._game) {
            if (!this.opening && !this._game) this.link.close();
            return;
          }
        }

        this.now = Date.now();
        const next = old
          ? this.cfg.afterReload(old, this.now)
          : this.cfg.newGame(newPid(), switchedCode ?? newCode(), this.cfg.store.loadSettings());
        this.game = next;
        this.link.open(next.code, room);
        if (gen !== this.openGen) return;

        const shouldAutoJoin = opts?.watchOnly !== undefined ? !opts.watchOnly : (this.cfg.autoJoinLocal ?? true);
        if (this.seat) {
          if (!old) {
            if (shouldAutoJoin) this.seat.open(true);
            else this.seat.forget();
          } else {
            this.seat.open(false);
          }
        } else if (!old) {
          if (shouldAutoJoin) this.joinLocal();
        } else if (savedLocalPid && this.cfg.isActive(next, savedLocalPid)) {
          const p = next.players.find((x) => x.pid === savedLocalPid);
          if (p) this.seatInlineLocal(p.pid, p.name);
        }

        this.flushSave();
        this.bots?.open();
        this.timer = setInterval(() => this.tick(), this.cfg.tickMs ?? 250);
        this.broadcastNow();
      } catch (err) {
        if (gen === this.openGen || (!this.opening && !this._game)) {
          this.game = null;
          this.link.close();
        }
        throw err;
      }
    } finally {
      if (gen === this.openGen) this.opening = false;
    }
  }

  /** Seats this device as a local player (`Host & play`). Returns an error message if refused, else `null`. */
  joinLocal(name = joinName(this.cfg.nameMax)): string | null {
    if (!this._game) return 'This room is closed.';
    if (this.localPid) return null;
    if (isSpectatorJoin(name)) return 'Choose a player name to join.';
    if (this.seat) return this.seat.join(name);

    const matchLeft = !this.lastLocalPid
      ? this._game.players.find(
          (p) => this._game!.left?.includes(p.pid) && p.name.toLowerCase() === name.trim().toLowerCase(),
        )?.pid
      : null;
    const pid =
      this.lastLocalPid && this._game.left?.includes(this.lastLocalPid)
        ? this.lastLocalPid
        : (matchLeft ?? newPid());
    return this.seatInlineLocal(pid, name);
  }

  private seatInlineLocal(pid: string, name: string): string | null {
    if (isSpectatorJoin(name)) return 'Choose a player name to join.';
    const res = this.link.seat(pid, name, {
      deliver: (m) => {
        if (this._localPid !== pid) return;
        if (m.t === 'view') this.localView = m.v as V;
        else if (m.t === 'refused') this.localRefusals++;
      },
    });
    if ('error' in res) return res.error;
    this._localPid = res.pid;
    this.lastLocalPid = res.pid;
    this.flushSave();
    this.broadcastNow();
    return null;
  }

  /** Leaves the local player seat and switches this device to `Watch only` mode. */
  leaveLocal(): void {
    const pid = this.localPid;
    if (!pid) return;
    if (this.seat) {
      this.seat.leave();
      this.flushSave();
      this.broadcastNow();
      return;
    }
    this.lastLocalPid = pid;
    this._localPid = null;
    this.localView = null;
    this.link.act(pid, { t: 'leave' });
    this.flushSave();
    this.broadcastNow();
  }

  /** Explicit toggle between `Host & play` (`watch = false`) and `Watch only` (`watch = true`). */
  setWatchOnly(watch: boolean, name?: string): string | null {
    if (watch) {
      this.leaveLocal();
      return null;
    }
    return this.joinLocal(name);
  }

  /** Sends a game message from this device's local player seat, if seated. */
  sendLocal(msg: object): void {
    const pid = this.localPid;
    if (pid) this.link.act(pid, msg);
  }

  /** Persists immediately, updating `saveFailed` on failure or exception. */
  flushSave(): boolean {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    this.saveDirty = false;
    if (!this._game) return true;
    return this.saveNow();
  }

  /** Schedules a throttled save (or flushes immediately when `ms <= 0`). */
  scheduleSave(ms = this.cfg.saveThrottleMs ?? 0): void {
    if (!this._game) return;
    if (ms <= 0) {
      this.flushSave();
      return;
    }
    this.saveDirty = true;
    if (!this.saveTimer) {
      this.saveTimer = setTimeout(() => {
        this.saveTimer = undefined;
        if (this.saveDirty && this._game) {
          this.saveDirty = false;
          this.saveNow();
        }
      }, ms);
    }
  }

  private saveNow(): boolean {
    try {
      const ok = this.cfg.store.saveGame(this._game, this.link.room, this.localPid);
      this.saveFailed = ok === false;
      return !this.saveFailed;
    } catch {
      this.saveFailed = true;
      return false;
    }
  }

  protected send(pid: string, now = Date.now()): void {
    const g = this._game;
    if (!g) return;
    const spectator = this.spectators.has(pid);
    const v = this.cfg.view(g, now, spectator ? undefined : pid, {
      spectator,
      spectators: this.spectatorCount,
      online: this.online,
      hostPid: this.hostPid,
    });
    if (v === null) return;
    if (!this.seat && pid === this._localPid) {
      this.localView = v;
    } else {
      this.link.send(pid, { t: 'view', v });
    }
  }

  /** Immediately sends views to all connected phones/spectators and clears any pending coalesced broadcast. */
  broadcastNow(): void {
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = undefined;
    }
    this.broadcastDirty = false;
    this.broadcastQueued = false;
    if (!this._game) {
      this.localView = null;
      return;
    }
    this.sentOnline = this.online;
    const now = Date.now();
    this.lastBroadcast = now;
    const connected = this.onlineSpectators(this.online);
    if (connected.length !== this.spectators.size) {
      this.spectators = new Set(connected);
    }
    for (const pid of this.link.pids()) this.send(pid, now);
  }

  /** Schedules a coalesced broadcast according to `broadcastMode` (or explicit `delayMs`). */
  scheduleBroadcast(delayMs?: number): void {
    if (!this._game) return;
    const mode = this.cfg.broadcastMode ?? 'sync';
    if (delayMs === undefined && mode === 'sync') {
      this.broadcastNow();
      return;
    }
    this.broadcastDirty = true;
    if (delayMs === undefined && mode === 'microtask') {
      if (this.broadcastQueued) return;
      this.broadcastQueued = true;
      queueMicrotask(() => {
        this.broadcastQueued = false;
        if (this._game && this.broadcastDirty) this.broadcastNow();
      });
      return;
    }
    const wait = delayMs ?? this.cfg.broadcastThrottleMs;
    if (wait !== undefined && wait > 0 && !this.broadcastTimer) {
      this.broadcastTimer = setTimeout(() => {
        this.broadcastTimer = undefined;
        if (this._game && this.broadcastDirty) this.broadcastNow();
      }, wait);
    }
  }

  protected currentFence(g: G): LeaderFence {
    if (this.cfg.leaderFence) return this.cfg.leaderFence(g);
    return {
      ...(g.id !== undefined ? { id: g.id } : {}),
      phase: g.phase,
      ...(g.round !== undefined ? { round: g.round } : {}),
      ...(g.turn !== undefined ? { turn: g.turn } : {}),
      ...(g.at !== undefined ? { at: g.at } : {}),
    };
  }

  private syncFence(g: G | null): void {
    if (!g) {
      this.fenceKey = '';
      this.fenceFloorAt = 0;
      return;
    }
    const f = this.currentFence(g);
    const key = JSON.stringify([f.id ?? null, f.phase ?? null, f.round ?? null, f.turn ?? null, f.step ?? null]);
    if (key !== this.fenceKey) {
      this.fenceKey = key;
      this.fenceFloorAt = f.at ?? 0;
    }
  }

  protected receive(pid: string, raw: unknown): void {
    if (this.spectators.has(pid) || !this.online.has(pid)) return;
    const g = this._game;
    const m = this.cfg.readToHost(raw);
    if (!m || !g) return;

    const leaderCmd = this.cfg.readLeaderCommand?.(m) ?? null;
    if (leaderCmd) {
      this.handleLeaderCommand(pid, leaderCmd);
      return;
    }

    const now = Date.now();
    const res = this.cfg.applyMessage(g, pid, m, now);
    if (res === undefined) return;
    const next = isMessageOutcome(res) ? res.game : res;
    const refused = isMessageOutcome(res) ? (res.refused ?? false) : false;
    const urgent = isMessageOutcome(res) ? res.urgent : undefined;
    const resync = isMessageOutcome(res) ? (res.resync ?? false) : false;

    if (next !== g) {
      this.commit(next, urgent !== undefined ? { urgent } : undefined);
    } else if (refused || resync) {
      this.send(pid, now);
    }
    if (refused) {
      const msgType = typeof m === 'object' && m !== null && 't' in m ? (m as { t: unknown }).t : undefined;
      this.link.send(pid, { t: 'refused', ...(msgType !== undefined ? { m: msgType } : {}) });
    }
  }

  protected handleLeaderCommand(pid: string, cmd: LeaderCommand): void {
    const g = this._game;
    if (!g || this.hostPid !== pid) return;
    const cur = this.currentFence(g);
    const ok = matchesLeaderFence(cur, cmd, {
      strictAt: this.cfg.strictLeaderAt ?? true,
      floorAt: this.fenceFloorAt,
      requireToken: this.fencedCommands.has(cmd.cmd),
    });
    if (!ok) return;

    if (this.cfg.onLeaderCommand) {
      this.cfg.onLeaderCommand(cmd, pid);
      return;
    }
    switch (cmd.cmd) {
      case 'start':
        this.start();
        break;
      case 'pause':
        this.pause();
        break;
      case 'resume':
        if (g.paused !== null) this.pause();
        break;
      case 'skip':
      case 'next':
      case 'advance':
        this.skip();
        break;
      case 'rematch':
        if (g.phase === 'over') this.rematch();
        break;
    }
  }

  private isPhaseOrRosterChange(prev: G | null, next: G): boolean {
    if (!prev) return true;
    if (
      prev.phase !== next.phase ||
      prev.paused !== next.paused ||
      prev.code !== next.code ||
      prev.id !== next.id ||
      prev.players.length !== next.players.length ||
      (prev.kicked?.length ?? 0) !== (next.kicked?.length ?? 0) ||
      (prev.left?.length ?? 0) !== (next.left?.length ?? 0)
    ) {
      return true;
    }
    return this.cfg.isUrgentTransition?.(prev, next) ?? false;
  }

  protected commit(next: G, opts?: { urgent?: boolean }): void {
    const prev = this._game;
    if (next === prev) return;
    let updated = next;
    const finished = updated.phase === 'over' && prev?.phase !== 'over';
    if (finished && !updated.recorded) {
      this.cfg.history?.(updated, true);
      if (this.cfg.markRecorded) updated = this.cfg.markRecorded(updated);
    }
    const urgent = opts?.urgent === true || this.isPhaseOrRosterChange(prev, updated) || opts?.urgent === undefined;
    this.game = updated;
    if (urgent) {
      this.flushSave();
      this.broadcastNow();
    } else {
      this.scheduleSave();
      this.scheduleBroadcast();
    }
  }

  protected tick(): void {
    this.now = Date.now();
    const g = this._game;
    if (!g) return;
    if (this.cfg.tick) {
      const next = this.cfg.tick(g, this.now, this.online);
      if (next !== g) {
        this.commit(next);
        return;
      }
    }
    const cur = this._game;
    if (!cur) return;
    const shouldBeat =
      !!this.cfg.heartbeatMs &&
      (this.cfg.shouldHeartbeat
        ? this.cfg.shouldHeartbeat(cur, this.now)
        : cur.phase !== 'lobby' && cur.phase !== 'over' && cur.paused === null) &&
      this.now - this.lastBroadcast >= this.cfg.heartbeatMs;

    if (this.broadcastDirty || this.sentOnline !== this.online || shouldBeat) {
      this.broadcastNow();
    }
  }

  start(): void {
    const g = this._game;
    if (!g || !this.cfg.canStart(g)) return;
    if (!this.startGate.allow(this.cfg.activePlayers(g), this.online)) return;
    this.commit(this.cfg.start(g, Date.now()), { urgent: true });
  }

  settings(settings: S): void {
    this.cfg.store.saveSettings(settings);
    if (this._game?.phase === 'lobby') {
      this.commit({ ...this._game, settings }, { urgent: true });
    }
  }

  pause(): void {
    const g = this._game;
    if (!g) return;
    const next =
      g.paused === null
        ? (this.cfg.pause?.(g, Date.now()) ?? g)
        : (this.cfg.resume?.(g, Date.now()) ?? g);
    if (next !== g) this.commit(next, { urgent: true });
  }

  skip(): void {
    const g = this._game;
    const now = Date.now();
    if (!g || !this.cfg.step || now - this.lastSkip < (this.cfg.skipDebounceMs ?? 800)) return;
    this.lastSkip = now;
    const next = this.cfg.step(g, now);
    if (next !== g) this.commit(next, { urgent: true });
  }

  kick(pid: string): void {
    const g = this._game;
    if (!g) return;
    if (pid === this.localPid && !this.cfg.allowSelfKick) return;
    if (pid === this._localPid) {
      this._localPid = null;
      this.localView = null;
    }
    if (pid === this.lastLocalPid) this.lastLocalPid = null;
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(this.cfg.kick(g, pid, Date.now()), { urgent: true });
  }

  addBot(): string | null {
    return this._game && this.bots ? this.bots.add() : null;
  }

  rematch(): void {
    const g = this._game;
    if (!g || !this.cfg.rematch) return;
    this.commit(this.cfg.rematch(g, newPid(), this.cfg.store.loadSettings()), { urgent: true });
  }

  rebroker(): void {
    this.link.rebroker();
    if (this._game && this.cfg.quiet) {
      this.commit(this.cfg.quiet(this._game, Date.now()), { urgent: true });
    }
  }

  /** Flushes any throttled state to storage before handing the room to the next player in line. */
  passOn(): void {
    this.flushSave();
    this.link.passOn();
  }

  close(): void {
    this.startGate.pending = '';
    this.openGen++;
    this.opening = false;

    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = undefined;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    const g = this._game;
    const hadGame = g !== null;
    if (!this.link.passed && g && g.phase !== 'lobby' && g.phase !== 'over' && !g.recorded) {
      this.cfg.history?.(g, false);
    }

    this.seat?.forget();
    this.link.close();
    this.bots?.close();

    this.game = null;
    this._localPid = null;
    this.lastLocalPid = null;
    this.localView = null;
    this.localRefusals = 0;
    this.spectators = new Set();
    this.sentOnline = undefined;
    this.lastSkip = -Infinity;
    this.lastBroadcast = 0;
    this.saveDirty = false;
    this.broadcastDirty = false;
    this.broadcastQueued = false;
    this.saveFailed = false;

    if (hadGame) {
      try {
        this.cfg.store.saveGame(null, '', null);
      } catch {
        // Closing room; ignore storage errors during cleanup.
      }
    }
  }
}
