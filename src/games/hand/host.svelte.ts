import { record } from '../../lib/history';
import { consent, stillAsked } from '../../lib/lend';
import { handPacks } from '../../lib/packs/hand';
import { isBot } from '../../lib/room/bots';
import type { HostSeat } from '../../lib/room/hostSeat.svelte';
import { leaderPid } from '../../lib/room/roles';
import { RoomSession } from '../../lib/room/room-session.svelte';
import { handBrain } from './bot';
import { filled } from './cards';
import * as L from './logic';
import { deal, roomCards, type RoomCards } from './pack';
import { phone } from './player.svelte';
import { readToHost, type ToHost } from './protocol';
import * as store from './store';
import { spectatorView, view, type View } from './view';

/** The room's cards for `players` players: the picks', and the packs that would lend when they would stall (pack.ts). */
export const content = (ids: string[], players: number, hand?: number): RoomCards => roomCards(handPacks(), ids, players, hand);

function recordHistory(g: L.Game, finished: boolean): void {
  if (!g.results.length) return;
  const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
  const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  const title = g.house >= g.settings.target ? 'The house won: everyone lost' : top.join(' & ') + (finished ? ' won' : ' led');
  const name = (pid: string) => (pid === L.HOUSE ? 'The house' : g.players.find((p) => p.pid === pid)?.name ?? 'Player');
  record({
    game: 'hand',
    title,
    finished,
    scores,
    packs: [...content(g.settings.packs, 0).packs.map((p) => p.name), ...(g.lent ?? [])],
    details: g.results.map((w) => `${name(w.by)}: ${filled(w.prompt, w.texts)}`),
  });
}

type SessionGame = Omit<L.Game, 'round'> & { round?: number };
const toRoom = (g: L.Game): SessionGame => g as unknown as SessionGame;
const fromRoom = (g: SessionGame): L.Game => g as unknown as L.Game;

class Session extends RoomSession<SessionGame, L.Settings, View, ToHost> {
  /** Whoever opened the room plays on this device too (`Host & play`), or watches (`Watch only`). */
  declare readonly seat: HostSeat;

  /** The question about lending packs the host said yes to in this room (its key), or ''. */
  agreed = $state('');
  /** The question about lending packs put to the host after Start (its key) while it still stands, or ''. */
  asked = $state('');

  constructor() {
    let self: Session;
    super({
      gameId: 'hand',
      nameMax: L.NAME_MAX,
      seat: phone,
      knownPlayer: (_g, pid) => pid === L.HOUSE || pid in Object.prototype,
      bots: {
        brain: handBrain,
      },
      store: {
        loadRoom: () => {
          const r = store.loadRoom();
          return { ...r, game: r.game ? toRoom(r.game) : null };
        },
        saveGame: (g, room) => store.saveGame(g ? fromRoom(g) : null, room),
        loadSettings: () => store.loadSettings(),
        saveSettings: (s) => store.saveSettings(s),
      },
      beforeOpen: () => {
        self.agreed = '';
        self.asked = '';
      },
      newGame: (id, code, s) => toRoom(L.newGame(id, code, s)),
      afterReload: (g, now) => toRoom(L.afterReload(fromRoom(g), now)),
      isActive: (g, pid) => L.isActive(fromRoom(g), pid),
      activePlayers: (g) => L.active(fromRoom(g)),
      join: (g, pid, name, online) => {
        const res = L.join(fromRoom(g), pid, name, online);
        return res.error !== undefined ? res : { ...res, game: toRoom(res.game) };
      },
      leave: (g, pid) => toRoom(L.leave(fromRoom(g), pid)),
      kick: (g, pid) => toRoom(L.kick(fromRoom(g), pid)),
      canStart: (g) => L.canStart(fromRoom(g)),
      start: (g) => g,
      pause: (g, now) => toRoom(L.pause(fromRoom(g), now)),
      resume: (g, now) => toRoom(L.resume(fromRoom(g), now)),
      step: (g, now) => toRoom(L.step(fromRoom(g), now, self.online)),
      tick: (g, now, online) => toRoom(L.tick(fromRoom(g), now, online)),
      rematch: (g, id, settings) => {
        const cur = fromRoom(g);
        return toRoom({
          ...L.newGame(id, cur.code, settings),
          at: cur.at + 1,
          players: L.active(cur).map((p) => ({ ...p, score: 0 })),
          kicked: cur.kicked.filter((x) => !cur.left.includes(x)),
        });
      },
      quiet: (g, now) => toRoom(L.quiet(fromRoom(g), now)),
      leader: (g, online) => {
        const cur = fromRoom(g);
        return leaderPid(cur.players, [...cur.kicked, ...cur.left], (pid) => pid === L.HOUSE || isBot(pid), online);
      },
      leaderFence: (g) => {
        const cur = fromRoom(g);
        return { id: cur.id, phase: cur.phase, round: cur.round?.n, at: cur.at };
      },
      readToHost,
      readLeaderCommand: (m) => (m.t === 'host' ? { cmd: m.cmd, at: m.at } : null),
      onLeaderCommand: (cmd) => {
        const g = self.cur;
        if (!g) return;
        if (g.phase === 'lobby' && cmd.cmd === 'start') self.start();
        else if (g.phase === 'over' && cmd.cmd === 'rematch') self.rematch();
        else if (g.phase !== 'lobby' && g.phase !== 'over') {
          if (cmd.cmd === 'next' && g.paused === null) self.skip();
          if (cmd.cmd === 'pause') self.commit(toRoom(L.pause(g, Date.now())), { urgent: true });
          if (cmd.cmd === 'resume') self.commit(toRoom(L.resume(g, Date.now())), { urgent: true });
        }
      },
      applyMessage: (g, pid, m) => {
        const cur = fromRoom(g);
        if (m.t === 'host' || !L.isActive(cur, pid)) return;
        const next = self.apply(cur, pid, m);
        return {
          game: toRoom(next),
          refused: next === cur && m.t !== 'spot',
          resync: next === cur,
          urgent: true,
        };
      },
      view: (g, now, pid, opts) => {
        const cur = fromRoom(g);
        const v = opts.spectator ? spectatorView(cur, now) : view(cur, now, pid);
        return {
          ...v,
          spectator: opts.spectator,
          spectators: opts.spectators,
          hostPid: opts.hostPid,
          confirmPacks: pid === opts.hostPid && !!self.asked,
        };
      },
      history: (g, finished) => recordHistory(fromRoom(g), finished),
    });
    self = this;
  }

  private get cur(): L.Game | null {
    return this.game ? fromRoom(this.game) : null;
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

  protected override commit(next: SessionGame, opts?: { urgent?: boolean }): void {
    const prev = this.cur;
    const game = fromRoom(next);
    if (game === prev) return;
    if (game.players !== prev?.players || game.settings !== prev?.settings) this.asked = '';
    this.asked = stillAsked(
      this.asked,
      game.phase === 'lobby' ? content(game.settings.packs, L.active(game).length, game.settings.hand).ask : null,
    );
    super.commit(next, opts);
  }

  protected override receive(pid: string, raw: unknown): void {
    const before = this.game;
    super.receive(pid, raw);
    if (this.game && this.game !== before) this.tick();
  }

  /**
   * Starts the game, unless other packs would lend and the host has not said yes to that question
   * (`yes` is its key, from the popup): then nothing starts and the question is put to the host.
   */
  override start(yes = ''): void {
    const g = this.cur;
    const c = g && content(g.settings.packs, L.active(g).length, g.settings.hand);
    if (!g || !c || !L.canStart(g) || c.problem) return;
    if (yes && yes !== this.asked) return;
    const agreed = consent(c.ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = c.ask!.key;
      this.broadcastNow();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(L.active(g), this.online)) {
      if (this.asked) this.dismiss();
      return;
    }
    this.commit(toRoom({ ...L.start(g, deal(c, !!c.ask), Date.now()), lent: c.ask?.lenders }), { urgent: true });
  }

  /** The host closed the question without an answer. */
  dismiss(): void {
    this.asked = '';
    this.broadcastNow();
  }

  override kick(pid: string): void {
    super.kick(pid);
    this.tick();
  }

  override close(): void {
    this.agreed = '';
    this.asked = '';
    super.close();
  }
}

type HandHost = Omit<Session, 'game'> & { game: L.Game | null; tick(): void };
export const host: HandHost = new Session() as unknown as HandHost;
