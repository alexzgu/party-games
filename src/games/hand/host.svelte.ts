import { StartGate } from '../../lib/room/startGate.svelte';
import { isSpectatorJoin, leaderPid } from '../../lib/room/roles';
import { HostLink } from '../../lib/room/host-link.svelte';
import { HostSeat } from '../../lib/room/hostSeat.svelte';
import { phone } from './player.svelte';
import { newCode, newPid } from '../../lib/room/code';
import { seatIn } from '../../lib/room/seats';
import { handPacks } from '../../lib/packs/hand';
import { record } from '../../lib/history';
import { consent, stillAsked } from '../../lib/lend';
import { Bots, isBot } from '../../lib/room/bots';
import { handBrain } from './bot';
import { filled } from './cards';
import * as L from './logic';
import { spectatorView, view } from './view';
import { readToHost, type ToHost } from './protocol';
import * as store from './store';
import { deal, roomCards, type RoomCards } from './pack';

/** The room's cards for `players` players: the picks', and the packs that would lend when they would stall (pack.ts). */
export const content = (ids: string[], players: number, hand?: number): RoomCards => roomCards(handPacks(), ids, players, hand);

const MAX_SPECTATORS = 16;

class Session {
  private readonly spectators = new Set<string>();
  private sentOnline?: ReadonlySet<string>;
  game = $state.raw<L.Game | null>(null);
  now = $state(Date.now());
  /** The question about lending packs the host said yes to in this room (its key), or ''. */
  agreed = $state('');
  /** The question about lending packs put to the host after Start (its key) while it still stands, or ''. */
  asked = $state('');
  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  readonly link: HostLink = new HostLink('hand', {
    hello: (pid, name, online) => {
      const g = this.game;
      if (!g) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
        if (pid === L.HOUSE || isBot(pid) || pid in Object.prototype || g.players.some((p) => p.pid === pid) || g.kicked.includes(pid) || g.left.includes(pid)) {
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
            this.spectators.add(pid);
            this.broadcast();
          },
        };
      }
      const joined = L.join(g, pid, name, online);
      if (joined.error !== undefined) return { error: joined.error };
      return {
        ...seatIn(g.players, joined),
        then: () => {
          this.spectators.delete(joined.pid);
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
      if (this.spectators.delete(pid)) {
        this.broadcast();
        return;
      }
      if (!this.game) return;
      this.commit(L.leave(this.game, pid));
      this.tick();
    },
    vacant: () => this.game?.phase === 'lobby' && !this.spectators.size && this.game.players.every((p) => isBot(p.pid) || p.pid === this.seat.pid),
    move: (code) => { this.seat.recode(code); this.commit({ ...this.game!, code }); },
  });

  /** Whoever opened the room plays on this device too, or watches. */
  readonly seat = new HostSeat('hand', this.link, phone, L.NAME_MAX, () => this.game);

  /** Bots among the game's players; one that cannot be seated again leaves the game. */
  private bots = new Bots(this.link, handBrain, () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
    (pid) => this.kick(pid));

  readonly startGate = new StartGate();
  get online() { return this.link.online; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }

  /** Only in the tab that owns the game's saved room (owner.ts); another tab opens nothing. */
  async open(): Promise<void> {
    if (this.game || !(await this.link.own()) || this.game) return;
    const { game: old, room } = store.loadRoom();
    this.now = Date.now();
    this.agreed = '';
    this.asked = '';
    this.game = old ? L.afterReload(old, this.now) : L.newGame(newPid(), newCode(), store.loadSettings());
    this.link.open(this.game.code, room);
    store.saveGame(this.game, this.link.room);
    this.seat.open(!old);
    this.bots.open();
    this.timer = setInterval(() => this.tick(), 250);
  }

  private leader(g: L.Game) {
    return leaderPid(g.players, [...g.kicked, ...g.left], (pid) => pid === L.HOUSE || isBot(pid), this.online);
  }

  private send(pid: string) {
    const g = this.game;
    if (!g) return;
    const spectator = this.spectators.has(pid);
    const v = spectator ? spectatorView(g, Date.now()) : view(g, Date.now(), pid);
    const hostPid = this.leader(g);
    this.link.send(pid, { t: 'view', v: { ...v, spectator, spectators: this.spectators.size, hostPid,
      confirmPacks: pid === hostPid && !!this.asked } });
  }

  private broadcast() {
    this.sentOnline = this.online;
    for (const pid of this.spectators) if (!this.online.has(pid)) this.spectators.delete(pid);
    for (const pid of this.link.pids()) this.send(pid);
  }

  private apply(g: L.Game, pid: string, m: Exclude<ToHost, { t: 'host' }>): L.Game {
    const now = Date.now();
    switch (m.t) {
      case 'play': return L.play(g, pid, m.at, m.cards, m.texts, m.n);
      case 'done': return L.finish(g, pid, m.at);
      case 'spot': return L.spot(g, pid, m.at, m.i);
      case 'pick': return L.pick(g, pid, m.at, m.i, now);
      case 'vote': return L.vote(g, pid, m.at, m.i);
      case 'trade': return L.trade(g, pid, m.n, m.cards, Math.random, m.free);
    }
  }

  private receive(pid: string, raw: unknown) {
    if (!this.online.has(pid) || this.spectators.has(pid)) return;
    const m = readToHost(raw);
    if (!m || !this.game || !L.isActive(this.game, pid)) return;
    const g = this.game;
    if (m.t === 'host') {
      if (m.at !== g.at || pid !== this.leader(g)) return;
      if (g.phase === 'lobby' && m.cmd === 'start') this.start();
      else if (g.phase === 'over' && m.cmd === 'rematch') this.rematch();
      else if (g.phase !== 'lobby' && g.phase !== 'over') {
        if (m.cmd === 'next' && g.paused === null) this.skip();
        if (m.cmd === 'pause') this.commit(L.pause(g, Date.now()));
        if (m.cmd === 'resume') this.commit(L.resume(g, Date.now()));
      }
      return;
    }
    const next = this.apply(this.game, pid, m);
    if (next !== this.game) this.commit(next);
    else {
      this.send(pid);
      // The phone showed its play, pick, vote or trade at once: tell it this one did not count.
      if (m.t !== 'spot') this.link.send(pid, { t: 'refused', m: m.t });
    }
    this.tick();
  }

  private history(g: L.Game, finished: boolean) {
    if (!g.results.length) return;
    const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
    const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
    const title = g.house >= g.settings.target ? 'The house won: everyone lost' : top.join(' & ') + (finished ? ' won' : ' led');
    const name = (pid: string) => pid === L.HOUSE ? 'The house' : g.players.find((p) => p.pid === pid)?.name ?? 'Player';
    record({ game: 'hand', title, finished, scores, packs: [...content(g.settings.packs, 0).packs.map((p) => p.name), ...(g.lent ?? [])],
      details: g.results.map((w) => `${name(w.by)}: ${filled(w.prompt, w.texts)}`) });
  }

  private commit(next: L.Game) {
    if (next === this.game) return;
    const finished = next.phase === 'over' && this.game?.phase !== 'over';
    if (next.players !== this.game?.players || next.settings !== this.game?.settings) this.asked = '';
    this.game = next;
    this.asked = stillAsked(this.asked, next.phase === 'lobby' ? content(next.settings.packs, L.active(next).length, next.settings.hand).ask : null);
    store.saveGame(next, this.link.room);
    if (finished) this.history(next, true);
    this.broadcast();
  }

  private tick() {
    this.now = Date.now();
    if (this.game) this.commit(L.tick(this.game, this.now, this.online));
    if (this.sentOnline !== this.online) this.broadcast();
  }

  /**
   * Starts the game, unless other packs would lend and the host has not said yes to that question
   * (`yes` is its key, from the popup): then nothing starts and the question is put to the host.
   */
  start(yes = '') {
    const g = this.game;
    const c = g && content(g.settings.packs, L.active(g).length, g.settings.hand);
    if (!g || !c || !L.canStart(g) || c.problem) return;
    if (yes && yes !== this.asked) return;
    const agreed = consent(c.ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = c.ask!.key;
      this.broadcast();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(L.active(g), this.online)) {
      if (this.asked) this.dismiss();
      return;
    }
    this.commit({ ...L.start(g, deal(c, !!c.ask), Date.now()), lent: c.ask?.lenders });
  }

  /** The host closed the question without an answer. */
  dismiss() { this.asked = ''; this.broadcast(); }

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
    this.commit(L.step(this.game, now, this.online));
  }

  kick(pid: string) {
    if (!this.game) return;
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(L.kick(this.game, pid));
    this.tick();
  }

  /** Seats a bot (a pretend phone this screen plays); why not, when the room refuses it. */
  addBot(): string | null { return this.game ? this.bots.add() : null; }

  rematch() {
    const g = this.game;
    if (!g) return;
    const fresh = L.newGame(newPid(), g.code, store.loadSettings());
    this.commit({ ...fresh, at: g.at + 1, players: L.active(g).map((p) => ({ ...p, score: 0 })), kicked: g.kicked.filter((x) => !g.left.includes(x)) });
  }

  rebroker() {
    this.link.rebroker();
    if (this.game) this.commit(L.quiet(this.game, Date.now()));
  }

  close() {
    this.startGate.pending = '';
    if (!this.link.passed && this.game && this.game.phase !== 'over') this.history(this.game, false);
    this.seat.forget();
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.spectators.clear();
    this.sentOnline = undefined;
    this.lastSkip = -Infinity;
    this.game = null;
    this.agreed = '';
    this.asked = '';
    store.saveGame(null, '');
  }
}

export const host = new Session();
