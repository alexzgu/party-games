// The host screen's room: one PeerJS peer under the room's id, a link to each phone, the game
// state, and the clock that moves the game on. It lives at module level, so the host can open
// settings or a pack and come back without dropping anyone; only "Close" ends it. Every
// change is saved, so a reload reopens the same room and phones reconnect by themselves.
import type { HostSeat } from '../../lib/room/hostSeat.svelte';
import { RoomSession, type LeaderCommand } from '../../lib/room/room-session.svelte';
import { record } from '../../lib/history';
import { consent, stillAsked } from '../../lib/lend';
import { customSnark, snarkPacks } from '../../lib/packs/snark';
import { snarkBrain } from './bot';
import { drawFinals, drawPrompts } from './deal';
import * as L from './logic';
import { phone } from './player.svelte';
import { readToHost, type Command, type ToHost } from './protocol';
import { gameRecord } from './record';
import { lending, packsWithDeck, pools, poolNames, roomPrompts, snapshotDeck, type RoomPrompts } from './room';
import { loadRoom, loadSettings, saveGame, saveSettings } from './store';
import { controls, playerView, spectatorView, type PlayerView } from './view';

/** The room's prompts and finals for `players` players: the picks', and the packs that would lend when they are too few (room.ts). */
export const content = (s: L.Settings, players: number, deck?: readonly L.DeckPack[]): RoomPrompts => {
  const room = roomPrompts(packsWithDeck(snarkPacks(), deck ?? host.game?.deck), s, players);
  if (room.ask) room.ask.key = JSON.stringify([room.ask.key, players]);
  return room;
};

/** The packs a game dealt from, for History: the picks', then the lenders'. */
const names = (g: L.Game) => poolNames(packsWithDeck(snarkPacks(), g.deck), g.settings.packIds, g.lent);

class HostSession extends RoomSession<L.Game, L.Settings, PlayerView, ToHost> {
  /** Whoever opened the room plays on this device too (`Host & play`), or watches (`Watch only`). */
  declare readonly seat: HostSeat;
  /** The question about lending packs the host said yes to in this room (its key), or ''. */
  agreed = $state('');
  /** The question about lending packs put to the host after Start (its key) while it still stands, or ''. */
  asked = $state('');
  private entered = 0;

  constructor() {
    super({
      gameId: 'snark',
      nameMax: L.NAME_MAX,
      seat: phone,
      bots: {
        brain: () => snarkBrain(),
        roster: (g) => g.players.map((p) => ({ pid: p.pid, name: p.name, out: p.kicked })),
      },
      store: {
        loadRoom,
        saveGame: (g, room) => saveGame(g, room),
        loadSettings,
        saveSettings,
      },
      newGame: (_id, code, settings) => L.newGame(code, settings),
      afterReload: L.afterReload,
      isActive: (g, pid) => L.present(g).some((p) => p.pid === pid),
      activePlayers: L.present,
      knownPlayer: (g, pid) => pid === L.HOUSE || Boolean(L.player(g, pid)),
      join: L.join,
      leave: (g, pid) => L.leave(g, pid),
      kick: (g, pid) => L.kick(g, pid),
      canStart: L.canStart,
      start: (g, now) => L.startRound(g, this.draw(g), now),
      pause: L.pause,
      resume: L.resume,
      tick: (g, now, online) => L.tick(g, now, online, this.draw(g)),
      rematch: (g) => L.rematch(g),
      leaderFence: (g) => ({
        id: String(L.matchOf(g)),
        phase: g.phase,
        round: g.round,
        at: g.at,
      }),
      fencedCommands: ['start', 'next', 'skip', 'pause', 'resume', 'rematch'],
      readToHost,
      readLeaderCommand: (m) =>
        m.t === 'host'
          ? { cmd: m.cmd, id: String(m.match), round: m.round, phase: m.phase, at: m.at }
          : null,
      onLeaderCommand: (cmd) => {
        const g = this.game;
        if (!g || !controls(g, true, !!this.asked)[cmd.cmd as Command]) return;
        switch (cmd.cmd) {
          case 'start': this.start(); break;
          case 'next':
          case 'skip': this.skip(); break;
          case 'pause': if (g.paused === null) this.commit(L.pause(g, Date.now()), { urgent: true }); break;
          case 'resume': this.resume(); break;
          case 'rematch': this.rematch(); break;
        }
      },
      applyMessage: (g, pid, msg, now) => {
        const after = L.fromPhone(g, pid, msg);
        if (after === g) return { game: g, resync: true };
        return { game: L.tick(after, now, this.online, this.draw(after)), urgent: true };
      },
      view: (g, now, pid, opts) =>
        opts.spectator
          ? spectatorView(g, now, opts.hostPid, opts.spectators, !!this.asked)
          : playerView(g, pid!, now, opts.hostPid, opts.spectators, !!this.asked),
      history: (g, finished) => {
        const entry = gameRecord(finished ? g : L.endEarly(g), names(g));
        if (entry) record(entry);
      },
      markRecorded: (g) => ({ ...g, recorded: true }),
      beforeOpen: () => {
        this.entered = Date.now();
        this.agreed = '';
        this.asked = '';
      },
    });
  }

  get running(): boolean {
    return this.game !== null;
  }

  /** Deals for `g` from its picks and the packs lent to it (each kind on its own), read when a round starts. */
  private draw = (g: L.Game): L.Draw => (n, kind) => {
    const from = pools(packsWithDeck(snarkPacks(), g.deck), g.settings.packIds, g.lent);
    return kind === 'lines' ? drawFinals(from, n, g.dealt ?? []) : drawPrompts(from, n, g.dealt ?? []);
  };

  protected override handleLeaderCommand(pid: string, cmd: LeaderCommand): void {
    this.tick();
    super.handleLeaderCommand(pid, cmd);
  }

  protected override commit(next: L.Game, opts?: { urgent?: boolean }): void {
    const prev = this.game;
    if (next === prev) return;
    if (
      !prev ||
      L.matchOf(prev) !== L.matchOf(next) ||
      prev.round !== next.round ||
      prev.phase !== next.phase ||
      prev.at !== next.at
    ) {
      this.entered = Date.now();
    }
    this.asked = stillAsked(
      this.asked,
      next.phase === 'lobby' ? content(next.settings, L.present(next).length).ask : null,
    );
    super.commit(next, opts);
  }

  /**
   * Starts the game, unless other packs would lend and the host has not said yes to that question
   * (`yes` is its key, from the popup): then nothing starts and the question is put to the host.
   */
  override start(yes = ''): void {
    const g = this.game;
    const c = g && content(g.settings, L.present(g).length);
    if (!g || !c || !L.canStart(g) || c.problem) return;
    if (yes && (yes !== this.asked || yes !== c.ask?.key)) return;
    const agreed = consent(c.ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = c.ask!.key;
      this.broadcastNow();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(L.present(g), this.online)) {
      if (this.asked) this.dismiss();
      return;
    }
    const lent = lending(c, !!c.ask);
    const all = packsWithDeck(snarkPacks(), g.deck);
    const deck = snapshotDeck(all, g.settings.packIds, lent, (p) => !customSnark.isBuiltin(p.id) || customSnark.isEdited(p.id));
    const { deck: _prevDeck, ...base } = g;
    const next: L.Game = { ...base, lent, ...(deck ? { deck } : {}) };
    this.commit(L.startRound(next, this.draw(next), Date.now()), { urgent: true });
  }

  /** The host closed the question without an answer. */
  dismiss(): void {
    this.asked = '';
    this.broadcastNow();
  }

  override skip(): void {
    this.tick();
    const g = this.game;
    if (!g || g.paused !== null || Date.now() - this.entered < 800) return;
    this.commit(L.step(g, Date.now(), this.draw(g)), { urgent: true });
  }

  override pause(): void {
    const g = this.game;
    if (!g || (g.deadline === null && g.paused === null)) return;
    super.pause();
  }

  resume(): void {
    const g = this.game;
    if (g && g.paused !== null) this.commit(L.resume(g, Date.now()), { urgent: true });
  }

  override rematch(): void {
    const g = this.game;
    if (g?.phase !== 'over') return;
    const localIds = new Set(snarkPacks().map((p) => p.id));
    const carried = g.deck?.filter((d) => !localIds.has(d.id));
    const next = L.rematch(g);
    this.commit(carried?.length ? { ...next, deck: carried } : next, { urgent: true });
  }

  override close(): void {
    this.agreed = '';
    this.asked = '';
    super.close();
  }

  /** Alias for `close()`, kept for existing callers and tests. */
  end(): void {
    this.close();
  }
}

// One per page. In development the instance is kept on window, so a hot module reload (another
// file changing) reuses the live session instead of starting a second one beside it; the
// headless tests read it there too.
const devWindow = (import.meta.env.DEV && typeof window !== 'undefined' ? window : null) as unknown as { snarkHost?: HostSession } | null;
export const host: HostSession = devWindow ? (devWindow.snarkHost ??= new HostSession()) : new HostSession();
