import { StartGate } from '../../lib/room/startGate.svelte';
// The host screen's room: one PeerJS peer under the room's id, a link to each phone, the game
// state, and the clock that moves the game on. It lives at module level, so the host can open
// settings or a pack and come back without dropping anyone; only "End game" closes it. Every
// change is saved, so a reload reopens the same room and phones reconnect by themselves.
import { HostLink } from '../../lib/room/host-link.svelte';
import { HostSeat } from '../../lib/room/hostSeat.svelte';
import { phone } from './player.svelte';
import { newCode } from '../../lib/room/code';
import { seatIn } from '../../lib/room/seats';
import * as L from './logic';
import { isSpectatorJoin, leaderHere } from '../../lib/room/roles';
import { controls, playerView, spectatorView } from './view';
import { readToHost } from './protocol';
import { loadRoom, loadSettings, saveGame, saveSettings } from './store';
import { gameRecord } from './record';
import { snarkPacks } from '../../lib/packs/snark';
import { consent, stillAsked } from '../../lib/lend';
import { lending, pools, poolNames, roomPrompts, type RoomPrompts } from './room';
import { drawFinals, drawPrompts } from './deal';
import { record } from '../../lib/history';
import { Bots, isBot } from '../../lib/room/bots';
import { snarkBrain } from './bot';

/** The room's prompts and finals for `players` players: the picks', and the packs that would lend when they are too few (room.ts). */
export const content = (s: L.Settings, players: number): RoomPrompts => {
  const room = roomPrompts(snarkPacks(), s, players);
  if (room.ask) room.ask.key = JSON.stringify([room.ask.key, players]);
  return room;
};

/** The packs a game dealt from, for History: the picks', then the lenders'. */
const names = (g: L.Game) => poolNames(snarkPacks(), g.settings.packIds, g.lent);

class HostSession {
  game = $state.raw<L.Game | null>(null);
  now = $state(Date.now());
  /** The question about lending packs the host said yes to in this room (its key), or ''. */
  agreed = $state('');
  /** The question about lending packs put to the host after Start (its key) while it still stands, or ''. */
  asked = $state('');

  private watchers = new Set<string>();
  private sentOnline?: ReadonlySet<string>;
  private entered = 0;

  readonly link: HostLink = new HostLink('snark', {
    hello: (pid, name, online) => {
      if (!this.game) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
        if (pid === L.HOUSE || L.player(this.game, pid)) return { error: 'That seat belongs to a player.' };
        if (!this.watchers.has(pid) && this.watchers.size >= 16) return { error: 'Too many spectators.' };
        return { pid, name: 'Spectator', fresh: !this.watchers.has(pid), then: () => {
          this.watchers.add(pid);
          this.broadcast();
        } };
      }
      const res = L.join(this.game!, pid, name, online);
      if (res.error !== undefined) return { error: res.error };
      return { ...seatIn(this.game!.players, res), then: () => {
        this.watchers.delete(pid);
        if (res.game === this.game) this.broadcast(); else this.commit(res.game);
      } };
    },
    message: (pid, raw) => this.receive(pid, raw),
    known: (pid) => this.watchers.has(pid) || !!this.game?.players.some((p) => p.pid === pid),
    left: (pid) => {
      if (!this.game) return;
      if (this.watchers.delete(pid)) { this.broadcast(); return; }
      this.commit(L.leave(this.game, pid));
      this.tick();
    },
    // A brand-new room whose code is taken simply takes another code.
    vacant: () => this.game?.phase === 'lobby' && L.present(this.game).every((p) => isBot(p.pid) || p.pid === this.seat.pid),
    move: (code) => { this.seat.recode(code); this.commit({ ...this.game!, code }); },
  });
  /** Whoever opened the room plays on this device too, or watches. */
  readonly seat = new HostSeat('snark', this.link, phone, L.NAME_MAX, () => this.game);

  /** Bots among the game's players; one that cannot be seated again leaves the game. */
  private bots = new Bots(this.link, snarkBrain, () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: p.kicked })) ?? [],
    (pid) => this.kick(pid));
  private ticker: ReturnType<typeof setInterval> | null = null;

  get running() { return this.game !== null; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }
  readonly startGate = new StartGate();
  get online() { return this.link.online; }

  /** Reopens the saved room, or opens a new one; only in the tab that owns the game's saved room (owner.ts). Does nothing when already open. */
  async open(): Promise<void> {
    if (this.game || !(await this.link.own()) || this.game) return;
    const { game: saved, room } = loadRoom();
    const g = saved ? L.afterReload(saved, Date.now()) : L.newGame(newCode(), loadSettings());
    this.entered = performance.now();
    this.game = g;
    this.agreed = '';
    this.asked = '';
    this.link.open(g.code, room);
    saveGame(g, this.link.room);
    this.seat.open(!saved);
    this.bots.open();
    this.ticker = setInterval(() => this.tick(), 250);
  }

  private receive(pid: string, raw: unknown): void {
    const msg = readToHost(raw);
    if (!msg || !this.online.has(pid) || this.watchers.has(pid)) return;
    if (msg.t === 'host') this.tick();
    const g = this.game;
    if (!g) return;
    if (msg.t === 'host') {
      if (pid !== this.leader(g) || msg.match !== L.matchOf(g) || msg.round !== g.round ||
          msg.phase !== g.phase || msg.at !== g.at || !controls(g, true, !!this.asked)[msg.cmd]) return;
      switch (msg.cmd) {
        case 'start': return this.start();
        case 'next':
        case 'skip': return this.skip();
        case 'pause': return this.pause();
        case 'resume': return this.resume();
        case 'rematch': return this.rematch();
      }
    }
    const next = L.fromPhone(g, pid, msg);
    if (next === g) this.sendView(pid); // refused: put the phone back in step
    this.commit(next);
    this.tick();
  }

  private leader(g: L.Game): string | null {
    return leaderHere(g.players.filter((p) => !p.kicked && !p.left), this.online);
  }

  private broadcast(): void {
    this.sentOnline = this.online;
    for (const pid of this.watchers) if (!this.online.has(pid)) this.watchers.delete(pid);
    for (const pid of this.link.pids()) this.sendView(pid);
  }

  private sendView(pid: string): void {
    const g = this.game;
    if (!g) return;
    const args = [Date.now(), this.leader(g), this.watchers.size, !!this.asked] as const;
    const v = this.watchers.has(pid) ? spectatorView(g, ...args) : playerView(g, pid, ...args);
    if (v) this.link.send(pid, { t: 'view', v });
  }

  // --- the game ---

  /** Saves and sends every change; records History the moment a game ends. */
  private commit(next: L.Game): void {
    if (next === this.game) return;
    if (next.phase === 'over' && !next.recorded) {
      const entry = gameRecord(next, names(next));
      if (entry) record(entry);
      next = { ...next, recorded: true };
    }
    const prev = this.game;
    if (!prev || L.matchOf(prev) !== L.matchOf(next) || prev.round !== next.round ||
        prev.phase !== next.phase || prev.at !== next.at) this.entered = performance.now();
    this.game = next;
    this.asked = stillAsked(this.asked, next.phase === 'lobby' ? content(next.settings, L.present(next).length).ask : null);
    saveGame(next, this.link.room);
    this.broadcast();
  }

  /** Deals for `g` from its picks and the packs lent to it (each kind on its own), read when a round starts. */
  private draw = (g: L.Game): L.Draw => (n, kind) => {
    const from = pools(snarkPacks(), g.settings.packIds, g.lent);
    return kind === 'lines' ? drawFinals(from, n, g.dealt ?? []) : drawPrompts(from, n, g.dealt ?? []);
  };

  private tick(): void {
    this.now = Date.now();
    if (this.game) this.commit(L.tick(this.game, this.now, this.online, this.draw(this.game)));
    if (this.sentOnline !== this.online) this.broadcast();
  }

  /**
   * Starts the game, unless other packs would lend and the host has not said yes to that question
   * (`yes` is its key, from the popup): then nothing starts and the question is put to the host.
   */
  start(yes = ''): void {
    const g = this.game;
    const c = g && content(g.settings, L.present(g).length);
    if (!g || !c || !L.canStart(g) || c.problem) return;
    if (yes && (yes !== this.asked || yes !== c.ask?.key)) return;
    const agreed = consent(c.ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = c.ask!.key;
      this.broadcast();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(L.present(g), this.online)) {
      if (this.asked) this.dismiss();
      return;
    }
    const next = { ...g, lent: lending(c, !!c.ask) };
    this.commit(L.startRound(next, this.draw(next), Date.now()));
  }

  /** The host closed the question without an answer. */
  dismiss(): void { this.asked = ''; this.broadcast(); }

  skip(): void {
    this.tick();
    if (performance.now() - this.entered < 800 || this.game?.paused !== null) return;
    if (this.game) this.commit(L.step(this.game, Date.now(), this.draw(this.game)));
  }

  pause(): void { if (this.game) this.commit(L.pause(this.game, Date.now())); }
  resume(): void { if (this.game) this.commit(L.resume(this.game, Date.now())); }

  kick(pid: string): void {
    if (!this.game) return;
    this.commit(L.kick(this.game, pid));
    this.link.remove(pid, 'The host removed you from this game.');
  }

  settings(s: L.Settings): void {
    saveSettings(s);
    if (this.game?.phase === 'lobby') this.commit({ ...this.game, settings: s });
  }

  /** Seats a bot (a pretend phone this screen plays); why not, when the room refuses it. */
  addBot(): string | null { return this.game ? this.bots.add() : null; }

  rematch(): void { if (this.game?.phase === 'over') this.commit(L.rematch(this.game)); }

  /** Re-registers the room on the broker now chosen in Connection settings. Phones rejoin through the new QR code. */
  rebroker(): void {
    if (this.game) this.link.rebroker();
  }

  /** Closes the room. A game stopped before its winner goes in History as ended early, if anything was scored. */
  end(): void {
    this.startGate.pending = '';
    const g = this.game;
    if (!g) return;
    if (!this.link.passed && !g.recorded) {
      const entry = gameRecord(L.endEarly(g), names(g));
      if (entry) record(entry);
    }
    this.watchers.clear();
    this.seat.forget();
    this.link.close();
    this.bots.close();
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.game = null;
    this.agreed = '';
    this.asked = '';
    saveGame(null, '');
  }
}

// One per page. In development the instance is kept on window, so a hot module reload (another
// file changing) reuses the live session instead of starting a second one beside it; the
// headless tests read it there too.
const devWindow = (import.meta.env.DEV && typeof window !== 'undefined' ? window : null) as unknown as { snarkHost?: HostSession } | null;
export const host: HostSession = devWindow ? (devWindow.snarkHost ??= new HostSession()) : new HostSession();
