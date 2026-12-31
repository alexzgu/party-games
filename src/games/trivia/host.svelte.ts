import { record } from '../../lib/history';
import { triviaPacks } from '../../lib/packs/trivia';
import { RoomSession } from '../../lib/room/room-session.svelte';
import { triviaBrain } from './bot';
import * as L from './logic';
import { pickedPacks, roomQuestions } from './pack';
import { readToHost, type HostCmd, type ToHost } from './protocol';
import * as store from './store';
import { view, type View } from './view';

/** The packs a room with these picks asks from (pack.ts: Classic when none of them exists). */
export const chosenPacks = (ids: string[]) => pickedPacks(triviaPacks(), ids);

/** One History line: "Science: What gas do plants take in from the air? Carbon dioxide (3 of 5 right)". */
const line = (p: L.Past): string => `${p.category}: ${p.question} ${p.right} (${p.correct} of ${p.of} right)`;

function recordHistory(g: L.Game, finished: boolean): void {
  if (!g.results.length) return;
  const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
  const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  record({
    game: 'trivia',
    title: top.join(' & ') + (finished ? ' won' : ' led'),
    finished,
    scores,
    packs: chosenPacks(g.settings.packs).map((p) => p.name),
    details: g.results.map(line),
  });
}

const hasQuestions = (g: L.Game): boolean =>
  g.settings.packs.length > 0 && chosenPacks(g.settings.packs).some((p) => p.questions.length > 0);

type SessionGame = Omit<L.Game, 'round'> & { round?: number };
const toRoom = (g: L.Game): SessionGame => g as unknown as SessionGame;
const fromRoom = (g: SessionGame): L.Game => g as unknown as L.Game;

class Session extends RoomSession<SessionGame, L.Settings, View, ToHost> {
  constructor() {
    let self: Session;
    super({
      gameId: 'trivia',
      nameMax: L.NAME_MAX,
      allowSelfKick: true,
      bots: {
        brain: () => triviaBrain((n) => (self.cur?.round?.n === n ? self.cur.round.q.right : null)),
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
        return L.canStart(game) && hasQuestions(game);
      },
      start: (g, now) => toRoom(L.start(fromRoom(g), roomQuestions(triviaPacks(), g.settings.packs), now)),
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
      readLeaderCommand: (m) => (m.t === 'host' ? { cmd: m.cmd, at: m.at } : null),
      applyMessage: (g, pid, m, now) => {
        if (m.t !== 'answer') return;
        const cur = fromRoom(g);
        const { game, refused } = L.tap(cur, pid, m.at, m.n, m.choice, now);
        return { game: toRoom(game), refused, resync: game === cur, urgent: true };
      },
      view: (g, now, pid, opts) => {
        const game = fromRoom(g);
        const canStart = pid === opts.hostPid && L.canStart(game) && hasQuestions(game);
        return view(game, now, opts.spectator ? undefined : pid, {
          spectator: opts.spectator,
          hostPid: opts.hostPid,
          canStart,
        });
      },
      history: (g, finished) => recordHistory(fromRoom(g), finished),
    });
    self = this;
  }

  private get cur(): L.Game | null {
    return this.game ? fromRoom(this.game) : null;
  }

  /** Submits an answer from the host device's local seat through the normal host link path. */
  answerLocal(choice: L.Choice): void {
    const g = this.cur;
    if (!this.localPid || !g || g.phase !== 'answer' || !g.round || g.paused !== null) return;
    this.sendLocal({ t: 'answer', at: g.at, n: g.round.n, choice });
  }

  /** Gameplay controls on the room-running device, or no-op while a phone leads. */
  controlHere(cmd: HostCmd): void {
    const g = this.cur;
    // A leading phone can request a start. This device can only confirm
    // that request for the same roster, without taking leadership.
    if (cmd === 'start' && this.startGate.confirming) return this.start();
    if (!g || !this.canControlHere) return;
    if (this.localPid) this.link.act(this.localPid, { t: 'host', cmd, at: g.at });
    else if (cmd === 'start') this.start();
    else if (cmd === 'pause') this.pause();
    else if (cmd === 'skip') this.skip();
    else if (cmd === 'rematch' && g.phase === 'over') this.rematch();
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

type TriviaHost = Omit<Session, 'game'> & { game: L.Game | null };
export const host: TriviaHost = new Session() as unknown as TriviaHost;
