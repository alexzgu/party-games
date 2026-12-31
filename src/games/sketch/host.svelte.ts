// The host screen's session: the room link, the saved game and its drawings, and the clock.
import { record } from '../../lib/history';
import type { Drawing } from '../../lib/ink';
import { consent, stillAsked } from '../../lib/lend';
import { sketchPacks } from '../../lib/packs/sketch';
import { shuffle } from '../../lib/random';
import { newPid } from '../../lib/room/code';
import type { HostSeat } from '../../lib/room/hostSeat.svelte';
import { leaderHere } from '../../lib/room/roles';
import { RoomSession, type RoomOpenOpts } from '../../lib/room/room-session.svelte';
import { sketchBrain } from './bot';
import { active, NAME_MAX, newGame, standings, type Game, type Settings } from './core';
import * as G from './guess';
import { apply } from './live';
import * as L from './logic';
import { phone } from './player.svelte';
import { ink, readToHost, type Ink, type PhoneMessage } from './protocol';
import { dealItems, roomItems, type RoomItems } from './room';
import { latinSquare } from './square';
import * as store from './store';
import * as T from './telephone';
import { artIds, inkId, phoneView, type PhoneView } from './view';

/** The room's words or ideas for `players` players: the picks', and the packs that would lend when they are too few (room.ts). */
export const content = (s: Settings, players: number): RoomItems => {
  const room = roomItems(sketchPacks(), s, players);
  if (room.ask) room.ask.key = JSON.stringify([room.ask.key, players, s.mode, s.rounds]);
  return room;
};

/** Live ink is saved at most this often (a reload of the host gets the rest from the drawer's phone). */
const SAVE_INK_MS = 1000;

function recordHistory(g: Game, finished: boolean): void {
  const all = sketchPacks();
  const lent = all.filter((p) => g.lent?.includes(p.id)).map((p) => p.name);
  const packs = [...content(g.settings, 0).packs.map((p) => p.name), ...lent];
  if (g.tel) {
    if (finished) {
      record({
        game: 'sketch',
        title: `Telephone · ${g.tel.order.length} chains`,
        scores: [],
        packs,
        details: T.chainLines(g.tel),
      });
    }
    return;
  }
  if (!g.dg || (!finished && !g.players.some((p) => p.score))) return;
  const scores = standings(g).map(({ name, score }) => ({ name, score }));
  const leaders = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  record({
    game: 'sketch',
    title: `Draw & guess: ${leaders.join(' & ')}${finished ? ' won' : ' led'}`,
    finished,
    scores,
    packs,
  });
}

class Session extends RoomSession<Game, Settings, PhoneView, PhoneMessage> {
  /** Whoever opened the room plays on this device too (`Host & play`), or watches (`Watch only`). */
  declare readonly seat: HostSeat;
  art = $state.raw<Record<string, Drawing>>({});
  /** The question about lending packs the host said yes to in this room (its key), or ''. */
  agreed = $state('');
  /** The question about lending packs put to the host after Start (its key) while it still stands, or ''. */
  asked = $state('');
  /** The number of the last live ink applied, per drawing. */
  private seq = new Map<string, number>();
  private unsaved = false;
  private savedAt = 0;
  private artGen = 0;
  /**
   * The room id the game is saved with: the one its drawings are stored under. It becomes the
   * room's id only once the drawings were written under it, so a game never names a room its
   * drawings are not filed under (an old record, or a full storage, keeps the one before).
   */
  private tag = '';
  private openingArt = false;
  private openArtToken = 0;

  constructor() {
    super({
      gameId: 'sketch',
      nameMax: NAME_MAX,
      seat: phone,
      bots: {
        brain: () => sketchBrain(),
        roster: (g) => g.players.map((p) => ({ pid: p.pid, name: p.name, out: g.kicked.includes(p.pid) })),
      },
      store: {
        loadRoom: store.loadRoom,
        saveGame: (g) => (g && this.openingArt ? true : store.saveGame(g, g ? this.tag : '')),
        loadSettings: store.loadSettings,
        saveSettings: store.saveSettings,
      },
      newGame,
      afterReload: L.afterReload,
      isActive: (g, pid) => active(g).some((p) => p.pid === pid),
      activePlayers: active,
      join: L.join,
      leave: (g, pid) => L.leave(g, pid),
      kick: (g, pid) => L.kick(g, pid),
      canStart: L.canStart,
      start: (g) => g,
      pause: L.pause,
      resume: L.resume,
      step: (g, now) => L.skip(g, now, this.online),
      tick: (g, now, online) => L.tick(g, now, online),
      quiet: L.regrace,
      leader: (g, online) => leaderHere(active(g).filter((p) => !g.left?.includes(p.pid)), online),
      leaderFence: (g) => ({ id: g.id, phase: g.phase, at: g.at }),
      fencedCommands: ['start', 'next', 'skip', 'pause', 'resume', 'rematch', 'page'],
      readToHost,
      readLeaderCommand: (m) =>
        m.t === 'host'
          ? {
              cmd: m.cmd,
              id: m.id,
              phase: m.phase,
              at: m.at,
              ...(m.cmd === 'page' ? { step: m.dir } : {}),
            }
          : null,
      onLeaderCommand: (cmd, pid) => {
        const g = this.game;
        if (!g) return;
        const v = this.project(g, pid);
        switch (cmd.cmd) {
          case 'start': if (v.canStart) this.start(); break;
          case 'next': if (v.canNext) this.skip(); break;
          case 'skip': if (v.canSkip) this.skip(); break;
          case 'pause': if (v.canPause) this.commit(L.pause(g, Date.now()), { urgent: true }); break;
          case 'resume': if (v.canResume) this.commit(L.resume(g, Date.now()), { urgent: true }); break;
          case 'rematch': if (v.canRematch) this.rematch(); break;
          case 'page': {
            const dir = cmd.step as -1 | 1;
            if (dir === 1 ? v.canPageNext : v.canPagePrev) this.page(dir);
            break;
          }
        }
      },
      applyMessage: (g, pid, m, now) => {
        if (m.t === 'art?' || m.t === 'ink' || m.t === 'host') return;
        const id = T.task(g, pid)?.id;
        const next = L.act(g, pid, m, now);
        if (m.t === 'draw' && id && next !== g && m.d.length) this.keep(id, m.d, true);
        if (next === g) return { game: g, resync: true };
        return { game: L.tick(next, now, this.online), urgent: true };
      },
      view: (g, now, pid, opts) => {
        const viewPid = opts.spectator ? ([...this.spectators][0] ?? '') : (pid ?? '');
        return phoneView(g, now, viewPid, opts.online, this.spectators, !!this.asked);
      },
      history: recordHistory,
      isUrgentTransition: (prev, next) => prev.frozen !== next.frozen,
      beforeOpen: async (old) => {
        const gen = ++this.artGen;
        const { room } = store.loadRoom();
        const loaded = old ? await store.loadArt(room) : {};
        if (gen !== this.artGen) return;
        this.art = loaded;
        this.tag = room;
        this.agreed = '';
        this.asked = '';
      },
      // Not the ink being drawn right now: the drawer's phone sends it whole to a new host.
      art: () => (this.game?.phase === 'guess' ? {} : this.art),
    });
  }

  override async open(opts?: RoomOpenOpts): Promise<void> {
    if (this.game || this.isOpening || this.openingArt) return;
    const before = this.artGen;
    const token = ++this.openArtToken;
    this.openingArt = true;
    try {
      await super.open(opts);
      if (this.game && this.artGen === before + 1) {
        const prevTag = this.tag;
        await this.saveArt();
        if (this.game && this.artGen === before + 1 && this.tag === prevTag) {
          this.openingArt = false;
          this.flushSave();
        }
      }
    } finally {
      if (this.openArtToken === token) this.openingArt = false;
    }
  }

  private project(g: Game, pid: string): PhoneView {
    return phoneView(g, Date.now(), pid, this.online, this.spectators, !!this.asked);
  }

  protected override receive(pid: string, raw: unknown): void {
    const g = this.game;
    const m = readToHost(raw);
    if (!m || !g || !this.online.has(pid)) return;
    if (m.t === 'art?') return this.lend(g, pid, m.id);
    if (this.spectators.has(pid)) return;
    if (m.t === 'ink') return this.ink(g, pid, m);
    // The clock first (a timer may have run out), then the message on the game as it is now: a
    // hint falling due must not swallow a guess. One meant for an ended phase fails its `at` check.
    this.tick();
    super.receive(pid, raw);
  }

  /** A phone asks for a drawing it shows. */
  private lend(g: Game, pid: string, id: string): void {
    // A drawing not here yet (live, nothing drawn) or lost (storage full) goes out blank, so no
    // phone waits on "Loading drawing…" for ever.
    if (artIds(this.project(g, pid)).includes(id)) {
      this.link.send(pid, { t: 'art', id, d: this.art[id] ?? [], n: this.seq.get(id) });
    }
  }

  /** The drawer's live ink: kept, shown here and passed on to every other phone. */
  private ink(g: Game, pid: string, m: Ink): void {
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

  private keep(id: string, d: Drawing, now: boolean): void {
    this.art = { ...this.art, [id]: d };
    this.unsaved = true;
    if (now) void this.saveArt();
  }

  private async saveArt(): Promise<boolean> {
    const room = this.link.room;
    const gen = this.artGen;
    this.unsaved = false;
    this.savedAt = Date.now();
    const saved = await store.saveArt(this.art, room);
    if (saved && this.artGen === gen && this.game && this.link.room === room && room !== this.tag) {
      this.tag = room;
      this.openingArt = false;
      this.flushSave();
    }
    return saved;
  }

  protected override commit(next: Game, opts?: { urgent?: boolean }): void {
    const prev = this.game;
    if (next === prev) return;
    if (prev && next.code !== prev.code) {
      // A new room: its own game id too, so its drawings' ids are never another room's.
      if (!Object.keys(this.art).length) this.tag = this.link.room;
      void this.saveArt();
      next = { ...next, id: newPid() };
    }
    const albumJustEnded = next.phase === 'album' && prev?.phase !== 'album';
    this.asked = stillAsked(
      this.asked,
      next.phase === 'lobby' ? content(next.settings, active(next).length).ask : null,
    );
    super.commit(next, opts);
    if (albumJustEnded) recordHistory(next, true);
    // Draw & guess shows a turn's drawing until the reveal ends; then it is dropped.
    if (next.dg && next.phase !== 'guess' && next.phase !== 'reveal' && Object.keys(this.art).length) {
      this.art = {};
      this.seq.clear();
      void this.saveArt();
    }
  }

  protected override tick(): void {
    super.tick();
    if (this.unsaved && this.now - this.savedAt >= SAVE_INK_MS) void this.saveArt();
  }

  /**
   * Starts the game, unless other packs would lend and the host has not said yes to that question
   * (`yes` is its key, from the popup): then nothing starts and the question is put to the host.
   */
  override start(yes = ''): void {
    const g = this.game;
    const c = g && content(g.settings, active(g).length);
    if (!g || !c || !L.canStart(g) || c.problem) return;
    if (yes && (yes !== this.asked || yes !== c.ask?.key)) return;
    const agreed = consent(c.ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = c.ask!.key;
      this.broadcastNow();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(active(g), this.online)) {
      if (this.asked) this.dismiss();
      return;
    }
    const order = active(g).map((p) => p.pid);
    const items = dealItems(c, !!c.ask, shuffle);
    const now = Date.now();
    const next = { ...g, lent: c.ask ? c.lent.map((p) => p.id) : undefined };
    this.commit(
      g.settings.mode === 'telephone'
        ? T.startTelephone(next, order, latinSquare(order.length), items, now)
        : G.startGuess(next, items, now),
      { urgent: true },
    );
  }

  /** The host closed the question without an answer. */
  dismiss(): void {
    this.asked = '';
    this.broadcastNow();
  }

  override pause(): void {
    const g = this.game;
    if (!g || g.deadline === null) return;
    this.commit(g.frozen === null ? L.pause(g, Date.now()) : L.resume(g, Date.now()), { urgent: true });
  }

  /** The album's next (1) or previous (-1) entry. */
  page(dir: 1 | -1): void {
    if (this.game) this.commit(T.turnPage(this.game, dir), { urgent: true });
  }

  /** Play again: the same room and players, back in the lobby with the settings now chosen. */
  override rematch(): void {
    const g = this.game;
    if (!g) return;
    this.art = {};
    this.seq.clear();
    void this.saveArt();
    this.commit(
      {
        ...newGame(newPid(), g.code, store.loadSettings()),
        at: g.at + 1,
        players: active(g).map((p) => ({ ...p, score: 0 })),
        kicked: g.kicked,
        left: g.left,
      },
      { urgent: true },
    );
  }

  override close(): void {
    this.artGen++;
    this.openArtToken++;
    this.openingArt = false;
    this.agreed = '';
    this.asked = '';
    this.art = {};
    this.seq.clear();
    this.unsaved = false;
    super.close();
    void store.clearArt();
  }
}

export const host = new Session();
