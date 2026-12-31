import { record } from '../../lib/history';
import { ratherPacks } from '../../lib/packs/rather';
import { RoomSession } from '../../lib/room/room-session.svelte';
import { ratherBrain } from './bot';
import * as L from './logic';
import { pickedPacks, roomQuestions } from './pack';
import { readToHost, type ToHost } from './protocol';
import { sides } from './rules';
import * as store from './store';
import { view, type View } from './view';

/** The packs a room with these picks asks from (pack.ts: Classic when none of them exists). */
export const chosenPacks = (ids: string[]) => pickedPacks(ratherPacks(), ids);

/** One History line: "be able to fly (3) or be invisible (2)". */
function line(p: L.Past): string {
  const [a, b] = sides(p.prompt);
  return `${a} (${p.counts[0]}) or ${b} (${p.counts[1]})`;
}

function recordHistory(g: L.Game, finished: boolean): void {
  if (!g.results.length) return;
  const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
  const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  record({
    game: 'rather',
    title: top.join(' & ') + (finished ? ' won' : ' led'),
    finished,
    scores,
    packs: chosenPacks(g.settings.packs).map((p) => p.name),
    details: g.results.map(line),
  });
}

const hasPrompts = (g: L.Game): boolean =>
  g.settings.packs.length > 0 && chosenPacks(g.settings.packs).some((p) => p.prompts.length > 0);

type SessionGame = Omit<L.Game, 'round'> & { round?: number };
const toRoom = (g: L.Game): SessionGame => g as unknown as SessionGame;
const fromRoom = (g: SessionGame): L.Game => g as unknown as L.Game;

class Session extends RoomSession<SessionGame, L.Settings, View, ToHost> {
  constructor() {
    let self: Session;
    super({
      gameId: 'rather',
      nameMax: L.NAME_MAX,
      allowSelfKick: true,
      fencedCommands: [],
      bots: {
        brain: ratherBrain,
      },
      store: {
        loadRoom: () => {
          const r = store.loadRoom();
          return { ...r, game: r.game ? toRoom(r.game) : null };
        },
        saveGame: (g, room, localPid) => store.saveGame(g ? fromRoom(g) : null, room, localPid ?? null),
        loadSettings: () => store.loadSettings(),
        saveSettings: (s) => store.saveSettings(s),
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
      canStart: (g) => {
        const game = fromRoom(g);
        return L.canStart(game) && hasPrompts(game);
      },
      start: (g, now) => toRoom(L.start(fromRoom(g), roomQuestions(ratherPacks(), g.settings.packs), now)),
      pause: (g, now) => toRoom(L.pause(fromRoom(g), now)),
      resume: (g, now) => toRoom(L.resume(fromRoom(g), now)),
      step: (g, now) => toRoom(L.step(fromRoom(g), now)),
      tick: (g, now, online) => toRoom(L.tick(fromRoom(g), now, online)),
      rematch: (g, id, s) => toRoom(L.rematch(fromRoom(g), id, s)),
      quiet: (g, now) => toRoom(L.quiet(fromRoom(g), now)),
      leaderFence: (g) => {
        const game = fromRoom(g);
        return { id: game.id, phase: game.phase, round: game.round?.n, at: game.at };
      },
      readToHost,
      readLeaderCommand: (m) => (m.t === 'host' ? { cmd: m.cmd } : null),
      onLeaderCommand: (cmd) => {
        const g = self.cur;
        if (!g) return;
        if (cmd.cmd === 'start') self.start();
        else if (cmd.cmd === 'rematch' && g.phase === 'over') self.rematch();
        else if (g.phase === 'vote' || g.phase === 'reveal') {
          if (cmd.cmd === 'pause') self.pause();
          if (cmd.cmd === 'skip') self.skip();
        }
      },
      applyMessage: (g, pid, m) => {
        const cur = fromRoom(g);
        if (m.t !== 'vote' || !L.isActive(cur, pid)) return;
        const { game, refused } = L.tap(cur, pid, m.at, m.n, m.side);
        return { game: toRoom(game), refused, resync: game === cur, urgent: true };
      },
      view: (g, now, pid, opts) => {
        const game = fromRoom(g);
        const canStart = pid === opts.hostPid && L.canStart(game) && hasPrompts(game);
        return {
          ...view(game, now, opts.spectator ? undefined : pid),
          spectator: opts.spectator,
          hostPid: opts.hostPid,
          canStart,
        };
      },
      history: (g, finished) => recordHistory(fromRoom(g), finished),
    });
    self = this;
  }

  private get cur(): L.Game | null {
    return this.game ? fromRoom(this.game) : null;
  }

  /** Sends a vote from this device's local player seat, if seated and voting. */
  voteLocal(side: L.Side): void {
    const g = this.cur;
    if (!this.localPid || !g || g.paused !== null || g.phase !== 'vote' || !g.round) return;
    this.sendLocal({ t: 'vote', at: g.at, n: g.round.n, side });
  }

  protected override receive(pid: string, raw: unknown): void {
    const before = this.game;
    super.receive(pid, raw);
    if (this.game && this.game !== before) this.tick();
  }

  override kick(pid: string): void {
    super.kick(pid);
    this.tick();
  }
}

type RatherHost = Omit<Session, 'game'> & { game: L.Game | null };
export const host: RatherHost = new Session() as unknown as RatherHost;
