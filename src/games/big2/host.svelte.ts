import { HostLink } from '../../lib/room/host-link.svelte';
import { newCode, newPid } from '../../lib/room/code';
import { seatIn } from '../../lib/room/seats';
import { isSpectatorJoin, leaderPid } from '../../lib/room/roles';
import { joinName } from '../../lib/username';
import { record } from '../../lib/history';
import { Bots, isBot } from '../../lib/room/bots';
import type { Card } from '../../lib/cards/deck';
import { big2Brain } from './bot';
import * as L from './logic';
import { readToHost } from './protocol';
import { view, type View } from './view';
import * as store from './store';

class Session {
  game = $state.raw<L.Game | null>(null);
  now = $state(Date.now());
  /** When the room creator is playing on this device: their local seat pid, view and refusal count. */
  localPid = $state<string | null>(null);
  localView = $state.raw<View | null>(null);
  localRefusals = $state(0);
  /** Remote spectator connection pids (receive table view only, never take a player seat). */
  spectators = $state.raw<ReadonlySet<string>>(new Set());
  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  readonly link = new HostLink('big2', {
    hello: (pid, name, online) => {
      if (!this.game) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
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
      const joined = L.join(this.game, pid, name, online);
      if (joined.error !== undefined) return { error: joined.error };
      return { ...seatIn(this.game.players, joined), then: () => {
        if (joined.game === this.game) this.send(joined.pid);
        else this.commit(joined.game);
      } };
    },
    message: (pid, raw) => this.receive(pid, raw),
    known: (pid) => this.spectators.has(pid) || (!!this.game && (this.game.players.some((p) => p.pid === pid) || this.game.kicked.includes(pid) || this.game.left.includes(pid))),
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
    vacant: () => this.game?.phase === 'lobby' && this.game.players.every((p) => isBot(p.pid) || p.pid === this.localPid),
    move: (code) => this.commit({ ...this.game!, code }),
  });

  /** Bots among the game's players; one that cannot be seated again leaves the game. */
  private bots = new Bots(this.link, big2Brain, () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
    (pid) => this.kick(pid));

  get online() { return this.link.online; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }

  /** Total spectator screens (remote spectators + this device when not playing). */
  get spectatorCount(): number { return this.spectators.size + (this.localPid === null ? 1 : 0); }

  /** Only in the tab that owns the game's saved room (owner.ts); another tab opens nothing. */
  async open(): Promise<void> {
    if (this.game || !(await this.link.own()) || this.game) return;
    const { game: old, room } = store.loadRoom();
    this.now = Date.now();
    this.game = old ? L.afterReload(old, this.now) : L.newGame(newPid(), newCode(), store.loadSettings());
    this.link.open(this.game.code, room);
    store.saveGame(this.game, this.link.room);
    this.bots.open();
    if (!old) this.joinLocal();
    this.timer = setInterval(() => this.tick(), 250);
  }

  /** Seats this device's player in the room (first player is the host). */
  joinLocal(name = joinName(L.NAME_MAX)): string | null {
    if (!this.game || this.localPid) return null;
    const pid = newPid();
    const res = this.link.seat(pid, name, {
      deliver: (m) => {
        if (m.t === 'view') this.localView = m.v as View;
        else if (m.t === 'refused') this.localRefusals++;
      },
    });
    if ('error' in res) return res.error;
    this.localPid = res.pid;
    this.broadcast();
    return null;
  }

  /** Leaves the local player seat and switches this device to spectator (table) view. */
  leaveLocal(): void {
    const pid = this.localPid;
    if (!pid) return;
    this.localPid = null;
    this.localView = null;
    this.link.act(pid, { t: 'leave' });
    this.broadcast();
  }

  playLocal(at: number, cards: readonly Card[]): void {
    if (this.localPid) this.link.act(this.localPid, { t: 'play', at, cards: [...cards] });
  }

  passLocal(at: number): void {
    if (this.localPid) this.link.act(this.localPid, { t: 'pass', at });
  }

  private send(pid: string) {
    if (!this.game) return;
    const isSpec = this.spectators.has(pid);
    this.link.send(pid, { t: 'view', v: view(this.game, Date.now(), isSpec ? undefined : pid, { spectator: isSpec, spectators: this.spectatorCount }) });
  }

  private broadcast() {
    for (const pid of this.link.pids()) this.send(pid);
  }

  private receive(pid: string, raw: unknown) {
    if (this.spectators.has(pid)) return;
    const m = readToHost(raw);
    const g = this.game;
    if (!m || !g) return;
    if (m.t === 'host') {
      if (leaderPid(g.players, g.kicked) !== pid) return;
      if (m.cmd === 'start') this.start();
      else if (m.cmd === 'pause') this.pause();
      else if (m.cmd === 'skip') this.skip();
      else if (m.cmd === 'rematch') this.rematch();
      return;
    }
    const now = Date.now();
    const game = m.t === 'play' ? L.play(g, pid, m.at, m.cards, now) : L.pass(g, pid, m.at, now);
    if (game !== g) this.commit(game);
    else {
      this.send(pid);
      // The phone showed its move at once: tell it this one did not count.
      this.link.send(pid, { t: 'refused', m: m.t });
    }
  }

  /** One History entry: each player's penalty points, fewest first. */
  private history(g: L.Game, finished: boolean) {
    if (!g.roster.length) return;
    const scores = L.standings(g).map((p) => ({ name: p.name, score: L.total(g, p.pid) }));
    const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
    const details = [`${g.scored} of ${g.settings.deals} ${g.settings.deals === 1 ? 'deal' : 'deals'} played; fewest points wins.`];
    record({ game: 'big2', title: top.join(' & ') + (finished ? ' won' : ' led'), finished, scores, packs: [], details });
  }

  private commit(next: L.Game) {
    if (next === this.game) return;
    const finished = next.phase === 'over' && this.game?.phase !== 'over';
    this.game = next;
    store.saveGame(next, this.link.room);
    if (finished) this.history(next, true);
    for (const pid of this.link.pids()) this.send(pid);
  }

  private tick() {
    this.now = Date.now();
    if (this.game) this.commit(L.tick(this.game, this.now));
  }

  start() {
    const g = this.game;
    if (!g || !L.canStart(g)) return;
    this.commit(L.start(g, Date.now()));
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
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(L.kick(this.game, pid, Date.now()));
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
    if (this.game && this.game.phase !== 'over' && this.game.phase !== 'lobby') this.history(this.game, false);
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.game = null;
    this.localPid = null;
    this.localView = null;
    this.spectators = new Set();
    store.saveGame(null, '');
  }
}

export const host = new Session();
