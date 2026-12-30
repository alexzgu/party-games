import { StartGate } from '../../lib/room/startGate.svelte';
// The host screen's session: the room link, the saved game and its drawings, and the clock.
import { HostLink } from '../../lib/room/host-link.svelte';
import { HostSeat } from '../../lib/room/hostSeat.svelte';
import { phone } from './player.svelte';
import { newCode, newPid } from '../../lib/room/code';
import { isSpectatorJoin } from '../../lib/room/roles';
import { seatIn } from '../../lib/room/seats';
import { sketchPacks } from '../../lib/packs/sketch';
import { record } from '../../lib/history';
import { Bots, isBot } from '../../lib/room/bots';
import { sketchBrain } from './bot';
import { shuffle } from '../../lib/random';
import type { Drawing } from '../../lib/ink';
import { active, NAME_MAX, newGame, standings, type Game, type Settings } from './core';
import * as L from './logic';
import * as T from './telephone';
import * as G from './guess';
import { latinSquare } from './square';
import { dealItems, roomItems, type RoomItems } from './room';
import { consent, stillAsked } from '../../lib/lend';
import { apply } from './live';
import { artIds, inkId, phoneView } from './view';
import { ink, readToHost, type HostCommand, type Ink } from './protocol';
import * as store from './store';

/** The room's words or ideas for `players` players: the picks', and the packs that would lend when they are too few (room.ts). */
export const content = (s: Settings, players: number): RoomItems => {
  const room = roomItems(sketchPacks(), s, players);
  if (room.ask) room.ask.key = JSON.stringify([room.ask.key, players, s.mode, s.rounds]);
  return room;
};

/** Live ink is saved at most this often (a reload of the host gets the rest from the drawer's phone). */
const SAVE_INK_MS = 1000;

class Session {
  game = $state.raw<Game | null>(null);
  art = $state.raw<Record<string, Drawing>>({});
  now = $state(Date.now());
  /** The question about lending packs the host said yes to in this room (its key), or ''. */
  agreed = $state('');
  /** The question about lending packs put to the host after Start (its key) while it still stands, or ''. */
  asked = $state('');
  /** The number of the last live ink applied, per drawing. */
  private seq = new Map<string, number>();
  private unsaved = false;
  private savedAt = 0;
  private timer?: ReturnType<typeof setInterval>;
  private generation = 0;
  private readonly watchers = new Set<string>();
  private sentOnline?: ReadonlySet<string>;
  private lastSkip = -Infinity;
  /**
   * The room id the game is saved with: the one its drawings are stored under. It becomes the
   * room's id only once the drawings were written under it, so a game never names a room its
   * drawings are not filed under (an old record, or a full storage, keeps the one before).
   */
  private tag = '';
  readonly link: HostLink = new HostLink('sketch', {
    hello: (pid, name, online) => {
      const g = this.game;
      if (!g) return { error: 'Room closed.' };
      if (isSpectatorJoin(name)) {
        if (g.players.some((p) => p.pid === pid) || g.kicked.includes(pid) || g.left?.includes(pid))
          return { error: 'That ID belongs to a player.' };
        if (!this.watchers.has(pid) && this.watchers.size >= 16) return { error: 'Too many spectators.' };
        return { pid, name: 'Spectator', fresh: !this.watchers.has(pid), then: () => {
          this.watchers.add(pid);
          this.broadcast();
        } };
      }
      const joined = L.join(g, pid, name, online);
      if (joined.error !== undefined) return { error: joined.error };
      return { ...seatIn(this.game!.players, joined), then: () => {
        this.watchers.delete(joined.pid);
        if (joined.game === this.game) this.broadcast();
        else this.commit(joined.game);
      } };
    },
    message: (pid, raw) => this.receive(pid, raw),
    known: (pid) => this.watchers.has(pid) || !!this.game && (this.game.players.some((p) => p.pid === pid) || this.game.kicked.includes(pid) || !!this.game.left?.includes(pid)),
    left: (pid) => {
      if (this.watchers.delete(pid)) return this.broadcast();
      if (!this.game) return;
      this.commit(L.leave(this.game, pid));
      this.tick();
    },
    vacant: () => this.game?.phase === 'lobby' && this.game.players.every((p) => isBot(p.pid) || p.pid === this.seat.pid),
    // Not the ink being drawn right now: the drawer's phone sends it whole to a new host.
    art: () => (this.game?.phase === 'guess' ? {} : this.art),
    // A new room: its own game id too, so its drawings' ids are never another room's.
    move: (code) => {
      // An empty lobby has no drawings to file, and a read for its new room returns {}.
      if (!Object.keys(this.art).length) this.tag = this.link.room;
      void this.saveArt();
      this.seat.recode(code);
      this.commit({ ...this.game!, code, id: newPid() });
    },
  });

  /** Whoever opened the room plays on this device too, or watches. */
  readonly seat = new HostSeat('sketch', this.link, phone, NAME_MAX, () => this.game);

  /** Bots among the game's players; one that cannot be seated again leaves the game. */
  private bots = new Bots(this.link, sketchBrain, () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
    (pid) => this.kick(pid));

  readonly startGate = new StartGate();
  get online() { return this.link.online; }
  get trouble() { return this.link.trouble; }

  /** Only in the tab that owns the game's saved room (owner.ts); another tab opens nothing. */
  async open(): Promise<void> {
    const generation = this.generation;
    if (this.game || !(await this.link.own()) || this.game) return;
    const { game: old, room } = store.loadRoom();
    const art = old ? await store.loadArt(room) : {};
    if (this.game || this.generation !== generation) return;
    this.art = art;
    this.now = Date.now();
    this.agreed = '';
    this.asked = '';
    this.game = old ? L.afterReload(old, this.now) : newGame(newPid(), newCode(), store.loadSettings());
    this.link.open(this.game.code, room);
    this.tag = room;
    // Drawings first, under the room's id (new for an old save or a lost seat record).
    await this.saveArt();
    if (!this.game || this.generation !== generation) return;
    // A changed tag was already saved by saveArt. Do not retry that game write here.
    if (this.tag === room) store.saveGame(this.game, this.tag);
    this.seat.open(!old);
    this.bots.open();
    this.timer = setInterval(() => this.tick(), 250);
  }

  private project(g: Game, pid: string) {
    return phoneView(g, Date.now(), pid, this.online, this.watchers, !!this.asked);
  }

  private broadcast() {
    this.sentOnline = this.online;
    for (const pid of this.watchers) if (!this.online.has(pid)) this.watchers.delete(pid);
    for (const pid of this.link.pids()) this.send(pid);
  }

  private send(pid: string) {
    if (this.game) this.link.send(pid, { t: 'view', v: this.project(this.game, pid) });
  }

  private receive(pid: string, raw: unknown) {
    const g = this.game;
    const m = readToHost(raw);
    if (!m || !g || !this.online.has(pid)) return;
    if (m.t === 'art?') return this.lend(g, pid, m.id);
    if (this.watchers.has(pid)) return;
    if (m.t === 'ink') return this.ink(g, pid, m);
    // The clock first (a timer may have run out), then the message on the game as it is now: a
    // hint falling due must not swallow a guess. One meant for an ended phase fails its `at` check.
    this.tick();
    const now = Date.now();
    const cur = this.game!;
    if (m.t === 'host') return this.command(cur, pid, m);
    const id = T.task(cur, pid)?.id;
    const next = L.act(cur, pid, m, now);
    if (m.t === 'draw' && id && next !== cur && m.d.length) this.keep(id, m.d, true);
    if (next === cur) this.send(pid);
    else this.commit(next);
    this.tick();
  }

  private command(g: Game, pid: string, m: HostCommand) {
    const v = this.project(g, pid);
    if (!this.online.has(pid) || v.hostPid !== pid || m.id !== g.id || m.at !== g.at || m.phase !== g.phase) return;
    switch (m.cmd) {
      case 'start': if (v.canStart) this.start(); break;
      case 'next': if (v.canNext) this.skip(); break;
      case 'skip': if (v.canSkip) this.skip(); break;
      case 'pause': if (v.canPause) this.commit(L.pause(g, Date.now())); break;
      case 'resume': if (v.canResume) this.commit(L.resume(g, Date.now())); break;
      case 'rematch': if (v.canRematch) this.rematch(); break;
      case 'page': if (m.dir === 1 ? v.canPageNext : v.canPagePrev) this.page(m.dir); break;
    }
  }

  /** A phone asks for a drawing it shows. */
  private lend(g: Game, pid: string, id: string) {
    // A drawing not here yet (live, nothing drawn) or lost (storage full) goes out blank, so no
    // phone waits on "Loading drawing…" for ever.
    if (artIds(this.project(g, pid)).includes(id)) this.link.send(pid, { t: 'art', id, d: this.art[id] ?? [], n: this.seq.get(id) });
  }

  /** The drawer's live ink: kept, shown here and passed on to every other phone. */
  private ink(g: Game, pid: string, m: Ink) {
    // Paused: dropped; the next ink then misses a number and the host asks for the whole drawing.
    if (g.phase !== 'guess' || !g.dg || g.dg.drawer !== pid || m.at !== g.at || g.frozen !== null) return;
    const id = inkId(g);
    const known = this.seq.get(id);
    if (!('all' in m) && known !== m.n - 1) return this.link.send(pid, { t: 'ink?' });
    const d = 'all' in m ? m.all : ink(apply(this.art[id] ?? [], m));
    if (!d) return;
    this.seq.set(id, m.n);
    this.keep(id, d, false);
    const out = 'all' in m ? { t: 'art', id, d, n: m.n } : { t: 'ink', id, n: m.n, i: m.i, o: m.o, d: m.d };
    for (const other of this.link.pids()) if (other !== pid) this.link.send(other, out);
  }

  private keep(id: string, d: Drawing, now: boolean) {
    this.art = { ...this.art, [id]: d };
    this.unsaved = true;
    if (now) void this.saveArt();
  }

  private async saveArt(): Promise<boolean> {
    const room = this.link.room;
    const generation = this.generation;
    this.unsaved = false;
    this.savedAt = Date.now();
    const saved = await store.saveArt(this.art, room);
    if (saved && this.generation === generation && this.game && this.link.room === room && room !== this.tag) {
      this.tag = room;
      store.saveGame(this.game, this.tag);
    }
    return saved;
  }

  private history(g: Game, finished: boolean) {
    const all = sketchPacks();
    const lent = all.filter((p) => g.lent?.includes(p.id)).map((p) => p.name);
    const packs = [...content(g.settings, 0).packs.map((p) => p.name), ...lent];
    if (g.tel) {
      if (finished) record({ game: 'sketch', title: `Telephone · ${g.tel.order.length} chains`, scores: [], packs, details: T.chainLines(g.tel) });
      return;
    }
    if (!g.dg || (!finished && !g.players.some((p) => p.score))) return;
    const scores = standings(g).map(({ name, score }) => ({ name, score }));
    const leaders = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
    record({ game: 'sketch', title: `Draw & guess: ${leaders.join(' & ')}${finished ? ' won' : ' led'}`, finished, scores, packs });
  }

  private commit(next: Game) {
    if (next === this.game) return;
    const ends = (x: Game | null) => x?.phase === 'over' || x?.phase === 'album';
    const finished = ends(next) && !ends(this.game);
    this.game = next;
    this.asked = stillAsked(this.asked, next.phase === 'lobby' ? content(next.settings, active(next).length).ask : null);
    store.saveGame(next, this.tag);
    if (finished) this.history(next, true);
    // Draw & guess shows a turn's drawing until the reveal ends; then it is dropped.
    if (next.dg && next.phase !== 'guess' && next.phase !== 'reveal' && Object.keys(this.art).length) {
      this.art = {};
      this.seq.clear();
      void this.saveArt();
    }
    this.broadcast();
  }

  private tick() {
    this.now = Date.now();
    if (this.game) this.commit(L.tick(this.game, this.now, this.online));
    if (this.sentOnline !== this.online) this.broadcast();
    if (this.unsaved && this.now - this.savedAt >= SAVE_INK_MS) void this.saveArt();
  }

  /**
   * Starts the game, unless other packs would lend and the host has not said yes to that question
   * (`yes` is its key, from the popup): then nothing starts and the question is put to the host.
   */
  start(yes = '') {
    const g = this.game;
    const c = g && content(g.settings, active(g).length);
    if (!g || !c || !L.canStart(g) || c.problem) return;
    if (yes && (yes !== this.asked || yes !== c.ask?.key)) return;
    const agreed = consent(c.ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = c.ask!.key;
      this.broadcast();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(active(g), this.online)) {
      if (this.asked) this.dismiss();
      return;
    }
    const order = active(g).map((p) => p.pid);
    const items = dealItems(c, !!c.ask, shuffle), now = Date.now();
    const next = { ...g, lent: c.ask ? c.lent.map((p) => p.id) : undefined };
    this.commit(g.settings.mode === 'telephone'
      ? T.startTelephone(next, order, latinSquare(order.length), items, now)
      : G.startGuess(next, items, now));
  }

  /** The host closed the question without an answer. */
  dismiss() { this.asked = ''; this.broadcast(); }

  settings(settings: Settings) {
    store.saveSettings(settings);
    if (this.game?.phase === 'lobby') this.commit({ ...this.game, settings });
  }

  pause() {
    const g = this.game;
    if (!g || g.deadline === null) return;
    this.commit(g.frozen === null ? L.pause(g, Date.now()) : L.resume(g, Date.now()));
  }

  skip() {
    const now = Date.now();
    if (!this.game || now - this.lastSkip < 800) return;
    this.lastSkip = now;
    this.commit(L.skip(this.game, now, this.online));
  }

  /** The album's next (1) or previous (-1) entry. */
  page(dir: 1 | -1) {
    if (this.game) this.commit(T.turnPage(this.game, dir));
  }

  kick(pid: string) {
    if (!this.game) return;
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(L.kick(this.game, pid));
  }

  /** Seats a bot (a pretend phone this screen plays); why not, when the room refuses it. */
  addBot(): string | null { return this.game ? this.bots.add() : null; }

  /** Play again: the same room and players, back in the lobby with the settings now chosen. */
  rematch() {
    const g = this.game;
    if (!g) return;
    this.art = {};
    this.seq.clear();
    void this.saveArt();
    this.commit({ ...newGame(newPid(), g.code, store.loadSettings()), at: g.at + 1,
      players: active(g).map((p) => ({ ...p, score: 0 })), kicked: g.kicked, left: g.left });
  }

  /** A new broker: phones rejoin through the new QR code, so they get the reconnect grace. */
  rebroker() {
    this.link.rebroker();
    if (this.game) this.commit(L.regrace(this.game, Date.now()));
  }

  close() {
    this.startGate.pending = '';
    this.generation++;
    this.watchers.clear();
    if (!this.link.passed && this.game && this.game.phase !== 'over' && this.game.phase !== 'album') this.history(this.game, false);
    this.seat.forget();
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.game = null;
    this.agreed = '';
    this.asked = '';
    this.art = {};
    this.seq.clear();
    store.saveGame(null, '');
    void store.clearArt();
  }
}

export const host = new Session();
