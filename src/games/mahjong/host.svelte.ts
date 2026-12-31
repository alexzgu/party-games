// Host session for Hong Kong Mahjong built on shared RoomSession.
import { record } from '../../lib/history';
import { RoomSession } from '../../lib/room/room-session.svelte';
import { mahjongBrain } from './bot';
import * as L from './logic';
import { readToHost, type HostCmd, type ToHost } from './protocol';
import * as store from './store';
import { WIND_NAMES, type TileId, type TileKind } from './tiles';
import { view, type View } from './view';

function handLine(h: L.HandOutcome, names: Map<string, string>): string {
  const wind = WIND_NAMES[h.roundWind] ?? 'East';
  const label = `Hand ${h.handIndex + 1} (${wind})`;
  if (h.kind === 'draw') return `${label}: Exhaustive draw`;
  const who = (h.winnerPid && names.get(h.winnerPid)) || 'Winner';
  const how = h.selfDraw ? 'self-draw' : h.robKong ? 'robbed kong' : 'discard';
  const fan = h.score ? `${h.score.fan} Fan${h.score.limit ? ' Limit' : ''}` : '';
  return `${label}: ${who} won (${fan}, ${how})`;
}

function recordHistory(g: L.Game, finished: boolean): void {
  if (!g.history.length) return;
  const list = L.standings(g);
  const scores = list.map(({ name, score }) => ({ name, score }));
  const topScore = scores[0]?.score ?? 0;
  const top = scores.filter((s) => s.score === topScore).map((s) => s.name);
  const names = new Map(g.players.map((p) => [p.pid, p.name]));
  record({
    game: 'mahjong',
    title: top.join(' & ') + (finished ? ' won' : ' led'),
    finished,
    scores,
    packs: [`${g.settings.hands} ${g.settings.hands === 1 ? 'hand' : 'hands'}`, `${g.settings.minFan}+ Fan`],
    details: g.history.map((h) => handLine(h, names)),
  });
}

class HostSession extends RoomSession<L.Game, L.Settings, View, ToHost> {
  constructor() {
    super({
      gameId: 'mahjong',
      nameMax: L.NAME_MAX,
      maxSpectators: L.MAX_SPECTATORS,
      bots: {
        brain: () => mahjongBrain(),
      },
      store: {
        loadRoom: store.loadRoom,
        saveGame: (g, room, localPid) => store.saveGame(g, room, localPid ?? null),
        loadSettings: store.loadSettings,
        saveSettings: store.saveSettings,
      },
      newGame: L.newGame,
      afterReload: L.afterReload,
      isActive: L.isActive,
      activePlayers: L.activePlayers,
      join: L.join,
      leave: L.leave,
      kick: L.kick,
      canStart: L.canStart,
      start: L.start,
      pause: L.pause,
      resume: L.resume,
      step: L.step,
      tick: (g, now, online) => L.tick(g, now, online),
      rematch: L.rematch,
      quiet: L.quiet,
      leaderFence: (g) => ({
        id: g.id,
        phase: g.phase,
        round: g.handIndex,
        turn: g.turn,
        at: g.at,
      }),
      readToHost,
      readLeaderCommand: (m) => (m.t === 'host' ? { cmd: m.cmd, at: m.at } : null),
      applyMessage: (g, pid, m, now) => {
        if (m.t === 'discard') {
          const { game, refused } = L.discard(g, pid, m.at, m.tile, now);
          return { game, refused, resync: game === g, urgent: true };
        }
        if (m.t === 'claim') {
          const { game, refused } = L.claim(g, pid, m.at, m.choice, now);
          return { game, refused, resync: game === g, urgent: true };
        }
        if (m.t === 'selfWin') {
          const { game, refused } = L.selfWin(g, pid, m.at, now);
          return { game, refused, resync: game === g, urgent: true };
        }
        if (m.t === 'selfKong') {
          const { game, refused } = L.selfKong(g, pid, m.at, m.kind, now);
          return { game, refused, resync: game === g, urgent: true };
        }
      },
      view: (g, now, pid, opts) =>
        view(g, now, opts.spectator ? undefined : pid, {
          spectator: opts.spectator,
          spectators: opts.spectators,
          online: opts.online,
          hostPid: opts.hostPid,
        }),
      history: recordHistory,
      markRecorded: (g) => ({ ...g, recorded: true }),
    });
  }

  /**
   * Starts the match, auto-filling remaining seats up to 4 with live bots seated on the link
   * after StartGate confirms the human lobby roster.
   */
  override start(): void {
    const g = this.game;
    if (!g || !L.canStart(g)) return;
    if (!this.startGate.allow(L.activePlayers(g), this.online)) return;
    while (this.game && L.activePlayers(this.game).length < L.SEAT_COUNT) {
      if (this.addBot() !== null) break;
    }
    const ready = this.game;
    if (!ready || !L.canStart(ready)) return;
    this.commit(L.start(ready, Date.now()), { urgent: true });
  }

  /** Gameplay controls invoked on the host screen (no-op while a remote phone leads). */
  controlHere(cmd: HostCmd): void {
    const g = this.game;
    if (cmd === 'start' && this.startGate.confirming) return this.start();
    if (!g || !this.canControlHere) return;
    if (this.localPid) this.link.act(this.localPid, { t: 'host', cmd, at: g.at });
    else if (cmd === 'start') this.start();
    else if (cmd === 'pause') this.pause();
    else if (cmd === 'resume') {
      if (g.paused !== null) this.pause();
    } else if (cmd === 'skip') this.skip();
    else if (cmd === 'rematch' && g.phase === 'over') this.rematch();
  }

  /** Local host player discards a tile through the normal HostLink path. */
  localDiscard(tile: TileId): void {
    const g = this.game;
    if (!this.localPid || !g || g.phase !== 'discard' || g.paused !== null) return;
    this.sendLocal({ t: 'discard', at: g.at, tile });
  }

  /** Local host player submits a claim choice through the normal HostLink path. */
  localClaim(choice: L.ClaimChoice): void {
    const g = this.game;
    if (!this.localPid || !g || g.phase !== 'claim' || g.paused !== null) return;
    this.sendLocal({ t: 'claim', at: g.at, choice });
  }

  /** Local host player calls Mahjong on self-draw (Tsumo). */
  localSelfWin(): void {
    const g = this.game;
    if (!this.localPid || !g || g.phase !== 'discard' || g.paused !== null) return;
    this.sendLocal({ t: 'selfWin', at: g.at });
  }

  /** Local host player declares a Concealed or Added Kong. */
  localSelfKong(kind: TileKind): void {
    const g = this.game;
    if (!this.localPid || !g || g.phase !== 'discard' || g.paused !== null) return;
    this.sendLocal({ t: 'selfKong', at: g.at, kind });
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

const devWindow = (import.meta.env.DEV && typeof window !== 'undefined' ? window : null) as unknown as {
  mahjongHost?: HostSession;
} | null;
export const host: HostSession = devWindow ? (devWindow.mahjongHost ??= new HostSession()) : new HostSession();
