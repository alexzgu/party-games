import { record } from '../../lib/history';
import type { Drawing } from '../../lib/ink';
import { consent, stillAsked } from '../../lib/lend';
import { brawlPacks } from '../../lib/packs/brawl';
import { newPid } from '../../lib/room/code';
import type { HostSeat } from '../../lib/room/hostSeat.svelte';
import { leaderHere } from '../../lib/room/roles';
import { RoomSession } from '../../lib/room/room-session.svelte';
import { brawlBrain } from './bot';
import * as L from './logic';
import { dealTitles, roomTitles, type RoomTitles } from './pack';
import { phone } from './player.svelte';
import { readToHost, type ToHost } from './protocol';
import * as store from './store';
import { artIds, hostControls, phoneView, type View } from './view';

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** The room's titles for `players` players: the picks', and the packs that would lend when they are too few (pack.ts). */
export function content(ids: string[], players: number): RoomTitles {
  const c = roomTitles(brawlPacks(), ids, players);
  // Host consent covers the player count shown in its question.
  return c.ask ? { ...c, ask: { ...c.ask, key: JSON.stringify([c.ask.key, players]) } } : c;
}

const MAX_SPECTATORS = 16;

function recordHistory(g: L.Game, finished: boolean): void {
  if (!finished && !g.results.length) return;
  const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
  const leaders = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  record({
    game: 'brawl',
    title: leaders.join(' & ') + (finished ? ' won' : ' led'),
    finished,
    scores,
    packs: [...content(g.settings.packs, 0).packs.map((p) => p.name), ...(g.lent ?? [])],
  });
}

class Session extends RoomSession<L.Game, L.Settings, View, ToHost> {
  /** Whoever opened the room plays on this device too (`Host & play`), or watches (`Watch only`). */
  declare readonly seat: HostSeat;
  art = $state.raw<Record<string, Drawing>>({});
  /** The question about lending packs the host said yes to in this room (its key), or ''. */
  agreed = $state('');
  /** The question about lending packs put to the host after Start (its key) while it still stands, or ''. */
  asked = $state('');
  private artGen = 0;

  constructor() {
    super({
      gameId: 'brawl',
      nameMax: L.NAME_MAX,
      maxSpectators: MAX_SPECTATORS,
      seat: phone,
      bots: {
        brain: () => brawlBrain(),
        roster: (g) => g.players.map((p) => ({ pid: p.pid, name: p.name, out: g.kicked.includes(p.pid) })),
      },
      store: {
        loadRoom: store.loadRoom,
        saveGame: (g, room) => store.saveGame(g, room),
        loadSettings: store.loadSettings,
        saveSettings: store.saveSettings,
      },
      newGame: L.newGame,
      afterReload: L.afterReload,
      isActive: (g, pid) => L.active(g).some((p) => p.pid === pid),
      activePlayers: L.active,
      join: L.join,
      leave: (g, pid) => L.leave(g, pid),
      kick: (g, pid) => L.kick(g, pid),
      canStart: L.canStart,
      start: (g, now) => L.startRound(g, this.ring(), now),
      pause: L.pause,
      resume: L.resume,
      step: (g, now) => L.step(g, now, this.ring),
      tick: (g, now, online) => L.tick(g, now, online, this.ring),
      rematch: (g, id) => L.rematch(g, id),
      leader: (g, online) => leaderHere(L.active(g).filter(({ pid }) => !g.left?.includes(pid)), online),
      leaderFence: (g) => ({ id: g.id, phase: g.phase, at: g.at }),
      fencedCommands: ['start', 'next', 'skip', 'pause', 'resume', 'rematch'],
      readToHost,
      readLeaderCommand: (m) =>
        m.t === 'host' ? { cmd: m.cmd, id: m.id, phase: m.phase, at: m.at } : null,
      onLeaderCommand: (cmd) => {
        const g = this.game;
        if (!g) return;
        const controls = hostControls(g, true, !!this.asked);
        switch (cmd.cmd) {
          case 'start': if (controls.canStart) this.start(); break;
          case 'next':
          case 'skip': if (controls.canNext) this.skip(); break;
          case 'pause': if (controls.canPause) this.commit(L.pause(g, this.now), { urgent: true }); break;
          case 'resume': if (controls.canResume) this.commit(L.resume(g, this.now), { urgent: true }); break;
          case 'rematch': if (controls.canRematch) this.rematch(); break;
        }
      },
      applyMessage: (g, pid, m, now) => {
        if (m.t === 'art?' || m.t === 'host') return;
        let next = g;
        if (m.t === 'draw') {
          const t = L.task(g, pid);
          next = L.submit(g, pid, m.at, m.name);
          if (t && next !== g) {
            this.art = { ...this.art, [t.id]: m.d };
            void store.saveArt(this.art);
          }
        } else if (m.t === 'vote') {
          next = L.vote(g, pid, m.at, m.side);
        } else {
          next = L.tag(g, pid, m.at, m.id);
        }
        if (next === g) return { game: g, resync: true };
        return { game: L.tick(next, now, this.online, this.ring), urgent: true };
      },
      view: (g, now, pid, opts) =>
        phoneView(g, now, pid ?? '', opts.spectator, opts.spectators, opts.hostPid, !!this.asked),
      history: recordHistory,
      isUrgentTransition: (prev, next) => prev.frozen !== next.frozen,
      beforeOpen: async (old) => {
        const gen = ++this.artGen;
        const loaded = old ? await store.loadArt() : {};
        if (gen !== this.artGen) return;
        this.art = loaded;
        this.agreed = '';
        this.asked = '';
      },
      art: () => this.art,
    });
  }

  private ring = () => (this.game ? shuffle(L.active(this.game).map((p) => p.pid)) : []);

  private project(g: L.Game, pid: string): View {
    return phoneView(g, Date.now(), pid, this.spectators.has(pid), this.spectatorCount, this.hostPid, !!this.asked);
  }

  protected override receive(pid: string, raw: unknown): void {
    const g = this.game;
    const m = readToHost(raw);
    if (!m || !g || !this.online.has(pid)) return;
    if (m.t === 'art?') {
      const d = this.art[m.id];
      if (d && artIds(this.project(g, pid)).includes(m.id)) this.link.send(pid, { t: 'art', id: m.id, d });
      return;
    }
    if (this.spectators.has(pid)) return;
    this.tick();
    if (m.t !== 'host' && this.game !== g) {
      this.send(pid);
      return;
    }
    super.receive(pid, raw);
  }

  protected override commit(next: L.Game, opts?: { urgent?: boolean }): void {
    if (next === this.game) return;
    this.asked = stillAsked(
      this.asked,
      next.phase === 'lobby' ? content(next.settings.packs, L.active(next).length).ask : null,
    );
    super.commit(next, opts);
  }

  /**
   * Starts the game, unless other packs would lend and the host has not said yes to that question
   * (`yes` is its key, from the popup): then nothing starts and the question is put to the host.
   */
  override start(yes = ''): void {
    const g = this.game;
    const c = g && content(g.settings.packs, L.active(g).length);
    if (!g || !c || !L.canStart(g) || c.problem) return;
    if (yes && (yes !== this.asked || yes !== c.ask?.key)) return;
    const agreed = consent(c.ask, this.agreed, yes);
    if (agreed === null) {
      if (this.asked !== c.ask!.key) {
        this.asked = c.ask!.key;
        this.broadcastNow();
      }
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(L.active(g), this.online)) {
      if (this.asked) this.dismiss();
      return;
    }
    this.commit(
      L.startRound({ ...g, titles: dealTitles(c, !!c.ask, shuffle), lent: c.ask?.lenders }, this.ring(), Date.now()),
      { urgent: true },
    );
  }

  /** The host closed the question without an answer. */
  dismiss(): void {
    if (!this.asked) return;
    this.asked = '';
    this.broadcastNow();
  }

  override pause(): void {
    const g = this.game;
    if (!g || g.deadline === null) return;
    this.commit(g.frozen === null ? L.pause(g, Date.now()) : L.resume(g, Date.now()), { urgent: true });
  }

  override rematch(): void {
    if (this.game?.phase === 'over') this.commit(L.rematch(this.game, newPid()), { urgent: true });
  }

  override close(): void {
    this.artGen++;
    this.agreed = '';
    this.asked = '';
    this.art = {};
    super.close();
    void store.clearArt();
  }
}

export const host = new Session();
