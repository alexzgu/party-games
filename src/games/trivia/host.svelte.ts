import { StartGate } from '../../lib/room/startGate.svelte';
import { HostLink } from '../../lib/room/host-link.svelte';
import { newCode, newPid } from '../../lib/room/code';
import { isSpectatorJoin, leaderPid } from '../../lib/room/roles';
import { seatIn } from '../../lib/room/seats';
import { triviaPacks } from '../../lib/packs/trivia';
import { record } from '../../lib/history';
import { joinName } from '../../lib/username';
import { Bots, isBot } from '../../lib/room/bots';
import { triviaBrain } from './bot';
import * as L from './logic';
import { pickedPacks, roomQuestions } from './pack';
import { readToHost, type HostCmd } from './protocol';
import { view, type View } from './view';
import * as store from './store';

/** The packs a room with these picks asks from (pack.ts: Classic when none of them exists). */
export const chosenPacks = (ids: string[]) => pickedPacks(triviaPacks(), ids);

/** One History line: "Science: What gas do plants take in from the air? Carbon dioxide (3 of 5 right)". */
const line = (p: L.Past): string => `${p.category}: ${p.question} ${p.right} (${p.correct} of ${p.of} right)`;

class Session {
  game = $state.raw<L.Game | null>(null);
  now = $state(Date.now());
  localPid = $state<string | null>(null);
  localView = $state.raw<View | null>(null);
  private spectators = new Set<string>();
  private sentOnline?: ReadonlySet<string>;
  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  private lastLocalPid: string | null = null;
  private openGen = 0;
  readonly link = new HostLink('trivia', {
    hello: (pid, name, online) => {
      if (!this.game) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
        if (isBot(pid) || this.knownPlayer(pid)) return { error: 'That seat already belongs to a player.' };
        if (!this.spectators.has(pid) && this.spectators.size >= 16) return { error: 'Too many spectators.' };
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
    known: (pid) => this.spectators.has(pid) || this.knownPlayer(pid),
    left: (pid) => {
      if (this.spectators.delete(pid)) { this.broadcast(); return; }
      if (!this.game) return;
      this.commit(L.leave(this.game, pid));
      this.tick();
    },
    vacant: () => this.game?.phase === 'lobby' && this.game.players.every((p) => isBot(p.pid) || p.pid === this.localPid),
    move: (code) => this.commit({ ...this.game!, code }),
  });

  /** Bots among the game's players; one that cannot be seated again leaves the game. The host tells a bot the right answer only to play at its rate (bot.ts). */
  private bots = new Bots(this.link, () => triviaBrain((n) => (this.game?.round?.n === n ? this.game.round.q.right : null)),
    () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
    (pid) => this.kick(pid));

  readonly startGate = new StartGate();
  get online() { return this.link.online; }
  get hostPid() {
    const g = this.game;
    if (!g) return null;
    const pid = leaderPid(g.players, g.kicked, isBot, this.online);
    return pid && this.online.has(pid) ? pid : null;
  }
  get canControlHere() { return this.hostPid === null || this.hostPid === this.localPid; }
  private knownPlayer(pid: string) {
    const g = this.game;
    return !!g && (g.players.some((p) => p.pid === pid) || g.kicked.includes(pid) || g.left.includes(pid));
  }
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
    if (!old) this.joinLocal();
    else if (savedLocalPid && L.isActive(this.game, savedLocalPid)) {
      this.seatLocal(savedLocalPid);
    }
    store.saveGame(this.game, this.link.room, this.localPid);
    this.bots.open();
    this.timer = setInterval(() => this.tick(), 250);
  }

  /** Seats this device as a local player in the room, reclaiming its previous seat if it left mid-game. */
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

  private seatLocal(pid: string, name?: string): string | null {
    if (!this.game) return 'This room is closed.';
    const seatName = name ?? this.game.players.find((p) => p.pid === pid)?.name ?? joinName(L.NAME_MAX);
    // The reserved watcher name must never turn a local seat into a spectator.
    const res = this.link.seat(pid, isSpectatorJoin(seatName) ? 'Host' : seatName, { deliver: () => {} });
    if ('error' in res) return res.error;
    this.localPid = res.pid;
    this.lastLocalPid = res.pid;
    store.saveGame(this.game, this.link.room, this.localPid);
    this.broadcast();
    return null;
  }

  /** Leaves the local player seat while keeping this host screen open for the room. */
  leaveLocal(): void {
    const pid = this.localPid;
    if (!pid) return;
    this.lastLocalPid = pid;
    this.localPid = null;
    this.localView = null;
    this.link.act(pid, { t: 'leave' });
    if (this.game) store.saveGame(this.game, this.link.room, this.localPid);
    this.broadcast();
  }

  /** Submits an answer from the host device's local seat through the normal host link path. */
  answerLocal(choice: L.Choice): void {
    const g = this.game;
    if (!this.localPid || !g || g.phase !== 'answer' || !g.round || g.paused !== null) return;
    this.link.act(this.localPid, { t: 'answer', at: g.at, n: g.round.n, choice });
  }

  private send(pid: string, now = Date.now()) {
    const g = this.game;
    if (!g) return;
    const spectator = this.spectators.has(pid);
    const hostPid = this.hostPid;
    const canStart = pid === hostPid && L.canStart(g) && g.settings.packs.length > 0 && chosenPacks(g.settings.packs).some((p) => p.questions.length > 0);
    const v = view(g, now, spectator ? undefined : pid, { spectator, hostPid, canStart });
    // The shared display and its local answer pad update in the same turn.
    if (pid === this.localPid) this.localView = v;
    else this.link.send(pid, { t: 'view', v });
  }

  private broadcast() {
    if (!this.game) {
      this.localView = null;
      return;
    }
    this.sentOnline = this.online;
    for (const pid of this.spectators) if (!this.online.has(pid)) this.spectators.delete(pid);
    const now = Date.now();
    for (const pid of this.link.pids()) this.send(pid, now);
  }

  private receive(pid: string, raw: unknown) {
    const m = readToHost(raw);
    const g = this.game;
    if (!m || !g || this.spectators.has(pid) || !this.online.has(pid)) return;
    if (m.t === 'host') {
      if (pid === this.hostPid && m.at === g.at) this.command(m.cmd);
      return;
    }
    const { game, refused } = L.tap(g, pid, m.at, m.n, m.choice, Date.now());
    if (game !== g) this.commit(game);
    else this.send(pid);
    // The phone showed its tap at once: tell it this one did not count.
    if (refused) this.link.send(pid, { t: 'refused', m: m.t });
    this.tick();
  }

  /** Gameplay controls on the room-running device, or no-op while a phone leads. */
  controlHere(cmd: HostCmd) {
    const g = this.game;
    // A leading phone can request a start. The screen can only confirm
    // that request for the same roster, without taking leadership.
    if (cmd === 'start' && this.startGate.confirming) return this.start();
    if (!g || !this.canControlHere) return;
    if (this.localPid) this.link.act(this.localPid, { t: 'host', cmd, at: g.at });
    else this.command(cmd); // Keep the table operable when only bots (or no players) are online.
  }

  private command(cmd: HostCmd) {
    if (cmd === 'start') this.start();
    else if (cmd === 'pause') this.pause();
    else if (cmd === 'skip') this.skip();
    else if (cmd === 'rematch' && this.game?.phase === 'over') this.rematch();
  }

  private history(g: L.Game, finished: boolean) {
    if (!g.results.length) return;
    const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
    const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
    record({ game: 'trivia', title: top.join(' & ') + (finished ? ' won' : ' led'), finished, scores,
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
    if (this.game && this.sentOnline !== this.online) this.broadcast();
  }

  private start() {
    const g = this.game;
    if (!g || !g.settings.packs.length || !L.canStart(g)) return;
    if (!this.startGate.allow(L.active(g), this.online)) return;
    this.commit(L.start(g, roomQuestions(triviaPacks(), g.settings.packs), Date.now()));
  }

  settings(settings: L.Settings) {
    store.saveSettings(settings);
    if (this.game?.phase === 'lobby') this.commit({ ...this.game, settings });
  }

  private pause() {
    const g = this.game;
    if (!g) return;
    this.commit(g.paused === null ? L.pause(g, Date.now()) : L.resume(g, Date.now()));
  }

  private skip() {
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

  private rematch() {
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
    this.game = null;
    this.localPid = null;
    this.lastLocalPid = null;
    this.localView = null;
    this.lastSkip = -Infinity;
    this.spectators.clear();
    this.sentOnline = undefined;
    if (hadGame) store.saveGame(null, '', null);
  }
}

export const host = new Session();
