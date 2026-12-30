import { StartGate } from '../../lib/room/startGate.svelte';
import { isSpectatorJoin, leaderPid } from '../../lib/room/roles';
import { HostLink } from '../../lib/room/host-link.svelte';
import { newCode, newPid } from '../../lib/room/code';
import { seatIn } from '../../lib/room/seats';
import { likelyPacks } from '../../lib/packs/likely';
import { record } from '../../lib/history';
import { joinName } from '../../lib/username';
import { Bots, isBot } from '../../lib/room/bots';
import { likelyBrain } from './bot';
import * as L from './logic';
import { pickedPacks, roomPrompts } from './pack';
import { readToHost } from './protocol';
import { view, type View } from './view';
import * as store from './store';

/** The packs a room with these picks asks from (pack.ts: Classic when none of them exists). */
export const chosenPacks = (ids: string[]) => pickedPacks(likelyPacks(), ids);

/** One History line, counts only: "forget their own birthday: Maya (4)", or "… : nobody voted". */
const line = (p: L.Past): string => `${p.prompt}: ${p.top.length ? `${p.top.join(' & ')} (${p.votes})` : 'nobody voted'}`;

const MAX_SPECTATORS = 16;

class Session {
  game = $state.raw<L.Game | null>(null);
  now = $state(Date.now());
  /** When the host is also playing on this device: their local seat pid and view. */
  localPid = $state<string | null>(null);
  localView = $state.raw<View | null>(null);
  private spectators = new Set<string>();
  private sentOnline?: ReadonlySet<string>;
  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  private lastLocalPid: string | null = null;
  private openGen = 0;
  readonly link = new HostLink('likely', {
    hello: (pid, name, online) => {
      if (!this.game) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
        if (isBot(pid) || this.game.players.some((p) => p.pid === pid) || this.game.kicked.includes(pid) || this.game.left.includes(pid)) {
          return { error: 'That seat already belongs to a player.' };
        }
        const connected = [...this.spectators].filter((watcher) => online.has(watcher));
        if (!connected.includes(pid) && connected.length >= MAX_SPECTATORS) {
          return { error: 'Too many spectators.' };
        }
        return { pid, name: 'Spectator', fresh: !this.spectators.has(pid), then: () => {
          this.spectators.add(pid);
          this.broadcast();
        } };
      }
      const joined = L.join(this.game, pid, name, online);
      if (joined.error !== undefined) return { error: joined.error };
      return { ...seatIn(this.game.players, joined), then: () => {
        this.spectators.delete(pid);
        this.spectators.delete(joined.pid);
        if (joined.game === this.game) this.broadcast();
        else this.commit(joined.game);
      } };
    },
    message: (pid, raw) => this.receive(pid, raw),
    known: (pid) => this.spectators.has(pid) || !!this.game && (this.game.players.some((p) => p.pid === pid) || this.game.kicked.includes(pid) || this.game.left.includes(pid)),
    left: (pid) => {
      if (this.spectators.delete(pid)) return;
      if (!this.game) return;
      this.commit(L.leave(this.game, pid));
      this.tick();
    },
    vacant: () => this.game?.phase === 'lobby' && this.game.players.every((p) => isBot(p.pid) || p.pid === this.localPid),
    move: (code) => this.commit({ ...this.game!, code }),
  });

  /** Bots among the game's players; one that cannot be seated again leaves the game. */
  private bots = new Bots(this.link, likelyBrain, () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
    (pid) => this.kick(pid));

  readonly startGate = new StartGate();
  get online() { return this.link.online; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }

  /** Only in the tab that owns the game's saved room (owner.ts); another tab opens nothing. */
  async open(): Promise<void> {
    if (this.game) return;
    const gen = ++this.openGen;
    if (!(await this.link.own()) || gen !== this.openGen || this.game) return;
    const { game: old, room, localPid: savedLocalPid } = store.loadRoom();
    this.now = Date.now();
    this.game = old ? L.afterReload(old, this.now) : L.newGame(newPid(), newCode(), store.loadSettings());
    this.link.open(this.game.code, room);
    if (gen !== this.openGen) return;
    if (!old) {
      this.joinLocal();
    } else if (savedLocalPid && L.isActive(this.game, savedLocalPid)) {
      const player = this.game.players.find((p) => p.pid === savedLocalPid);
      if (player) this.seatLocal(player.pid, player.name);
    }
    store.saveGame(this.game, this.link.room, this.localPid);
    this.bots.open();
    this.timer = setInterval(() => this.tick(), 250);
  }

  /** Seats this device's player in the room. */
  joinLocal(name = joinName(L.NAME_MAX)): string | null {
    if (!this.game || this.localPid) return null;
    const matchLeft = !this.lastLocalPid
      ? this.game.players.find((p) => this.game!.left.includes(p.pid) && p.name.toLowerCase() === name.trim().toLowerCase())?.pid
      : null;
    const pid = this.lastLocalPid && this.game.left.includes(this.lastLocalPid)
      ? this.lastLocalPid
      : matchLeft ?? newPid();
    return this.seatLocal(pid, name);
  }

  private seatLocal(pid: string, name: string): string | null {
    if (isSpectatorJoin(name)) return 'Choose a player name to take a seat.';
    const res = this.link.seat(pid, name, {
      deliver: (m) => {
        if (this.localPid !== pid) return;
        if (m.t === 'view') this.localView = m.v as View;
      },
    });
    if ('error' in res) return res.error;
    this.localPid = res.pid;
    this.lastLocalPid = res.pid;
    store.saveGame(this.game, this.link.room, this.localPid);
    this.broadcast();
    return null;
  }

  /** Leaves the local player seat while keeping the host screen open. */
  leaveLocal(): void {
    const pid = this.localPid;
    if (!pid) return;
    this.lastLocalPid = pid;
    this.localPid = null;
    this.localView = null;
    this.link.act(pid, { t: 'leave' });
    store.saveGame(this.game, this.link.room, this.localPid);
    this.broadcast();
  }

  /** Sends a vote from this device's local player seat, if seated and voting. */
  voteLocal(targetPid: string): void {
    const g = this.game;
    if (!this.localPid || !g || g.paused !== null || g.phase !== 'vote' || !g.round) return;
    this.link.act(this.localPid, { t: 'vote', at: g.at, n: g.round.n, to: targetPid });
  }

  private get leader() {
    return this.game ? leaderPid(this.game.players, this.game.kicked, undefined, this.online) : null;
  }

  private send(pid: string) {
    const g = this.game;
    if (!g) return;
    const spectator = this.spectators.has(pid);
    const hostPid = this.leader;
    const canStart = pid === hostPid && L.canStart(g) && g.settings.packs.length > 0
      && chosenPacks(g.settings.packs).some((p) => p.prompts.length > 0);
    const v = view(g, Date.now(), spectator ? undefined : pid);
    this.link.send(pid, { t: 'view', v: { ...v, spectator, hostPid, canStart } });
  }

  private broadcast() {
    this.sentOnline = this.online;
    for (const pid of this.spectators) if (!this.online.has(pid)) this.spectators.delete(pid);
    for (const pid of this.link.pids()) this.send(pid);
  }

  private receive(pid: string, raw: unknown) {
    if (this.spectators.has(pid) || !this.online.has(pid)) return;
    const m = readToHost(raw);
    const g = this.game;
    if (!m || !g) return;
    if (m.t === 'host') {
      if (pid !== this.leader) return;
      if (m.cmd === 'start') this.start();
      else if (m.cmd === 'rematch' && g.phase === 'over') this.rematch();
      else if (g.phase === 'vote' || g.phase === 'reveal') {
        if (m.cmd === 'pause') this.pause();
        if (m.cmd === 'skip') this.skip();
      }
      return;
    }
    const { game, refused } = L.tap(g, pid, m.at, m.n, m.to);
    if (game !== g) this.commit(game);
    else this.send(pid);
    // The phone showed its tap at once: tell it this one did not count.
    if (refused) this.link.send(pid, { t: 'refused', m: m.t });
    this.tick();
  }

  private history(g: L.Game, finished: boolean) {
    if (!g.results.length) return;
    const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
    const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
    record({ game: 'likely', title: top.join(' & ') + (finished ? ' won' : ' led'), finished, scores,
      packs: chosenPacks(g.settings.packs).map((p) => p.name), details: g.results.map(line) });
  }

  private commit(next: L.Game) {
    if (next === this.game) return;
    const finished = next.phase === 'over' && this.game?.phase !== 'over';
    this.game = next;
    store.saveGame(next, this.link.room, this.localPid);
    if (finished) this.history(next, true);
    this.broadcast();
  }

  private tick() {
    this.now = Date.now();
    if (this.game) this.commit(L.tick(this.game, this.now, this.online));
    if (this.sentOnline !== this.online) this.broadcast();
  }

  start() {
    const g = this.game;
    if (!g || !g.settings.packs.length || !L.canStart(g)) return;
    if (!this.startGate.allow(L.active(g), this.online)) return;
    this.commit(L.start(g, roomPrompts(likelyPacks(), g.settings.packs), Date.now()));
  }

  settings(settings: L.Settings) {
    store.saveSettings(settings);
    if (this.game?.phase === 'lobby') this.commit({ ...this.game, settings });
  }

  pause() {
    const g = this.game;
    if (!g) return;
    this.commit(g.paused === null ? L.pause(g, Date.now()) : L.resume(g, Date.now()));
  }

  skip() {
    const now = Date.now();
    if (!this.game || now - this.lastSkip < 800) return;
    this.lastSkip = now;
    this.commit(L.step(this.game, now));
  }

  kick(pid: string) {
    if (!this.game) return;
    if (pid === this.localPid) {
      this.localPid = null;
      this.localView = null;
    }
    if (pid === this.lastLocalPid) this.lastLocalPid = null;
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(L.kick(this.game, pid));
    this.tick();
  }

  /** Seats a bot (a pretend phone this screen plays); why not, when the room refuses it. */
  addBot(): string | null { return this.game ? this.bots.add() : null; }

  rematch() {
    if (this.game) this.commit(L.rematch(this.game, newPid(), store.loadSettings()));
  }

  rebroker() {
    this.link.rebroker();
    if (this.game) this.commit(L.quiet(this.game, Date.now()));
  }

  close() {
    this.startGate.pending = '';
    this.openGen++;
    const hadGame = this.game !== null;
    if (!this.link.passed && this.game && this.game.phase !== 'over') this.history(this.game, false);
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.timer = undefined;
    this.spectators.clear();
    this.sentOnline = undefined;
    this.game = null;
    this.localPid = null;
    this.lastLocalPid = null;
    this.localView = null;
    this.lastSkip = -Infinity;
    if (hadGame) store.saveGame(null, '', null);
  }
}

export const host = new Session();
