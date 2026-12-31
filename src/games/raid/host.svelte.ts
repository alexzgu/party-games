import { record } from '../../lib/history';
import type { HostSeat } from '../../lib/room/hostSeat.svelte';
import { RoomSession } from '../../lib/room/room-session.svelte';
import { bossById } from './bosses';
import { raidBrain } from './bot';
import * as L from './logic';
import { phone } from './player.svelte';
import { readToHost, type ToHost } from './protocol';
import { MAX_SPECTATORS, NAME_MAX, type Game, type Role, type Settings } from './state';
import * as store from './store';
import { phoneLeader, phoneView, type PhoneView } from './view';

export const TICK_MS = 200;
export const HEARTBEAT_MS = 500;
export const SAVE_THROTTLE_MS = 1000;

function recordHistory(g: Game, finished: boolean): void {
  if (!g.boss) return;
  const list = L.standings(g);
  if (!list.length) return;
  if (!finished && g.boss.hp === g.boss.maxHp && list.every((p) => p.score === 0)) return;
  const def = bossById(g.boss.id);
  const diff = g.settings.difficulty === 'heroic' ? 'Heroic' : 'Normal';
  const title = !finished
    ? `Ended vs ${def.name}`
    : g.outcome === 'victory'
      ? `Beat ${def.name}!`
      : `Fell to ${def.name}`;
  const awards = L.mvpAwards(g).map((a) => `${a.emoji} ${a.title}: ${a.name} (${a.detail})`);
  const dur = L.battleDurationSecs(g, Date.now());
  const hpPct = Math.ceil((g.boss.hp / Math.max(1, g.boss.maxHp)) * 100);
  const details = [
    `${def.emoji} ${def.name} (${diff}) · ${dur}s${g.outcome === 'victory' ? '' : ` · ${hpPct}% HP left`}`,
    ...awards,
  ];
  record({
    game: 'raid',
    title,
    finished,
    scores: list.map(({ name, score }) => ({ name, score })),
    packs: [def.name, diff],
    details,
  });
}

class HostSession extends RoomSession<Game, Settings, PhoneView, ToHost> {
  /** Whoever opened the room plays on this device too (`Host & play`), or watches (`Watch only`). */
  declare readonly seat: HostSeat;

  constructor() {
    super({
      gameId: 'raid',
      nameMax: NAME_MAX,
      maxSpectators: MAX_SPECTATORS,
      seat: phone,
      bots: {
        brain: () => raidBrain(),
      },
      store: {
        loadRoom: store.loadRoom,
        saveGame: (g, room) => store.saveGame(g, room),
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
      tick: (g, now) => L.tick(g, now),
      rematch: L.rematch,
      quiet: L.quiet,
      leader: phoneLeader,
      leaderFence: (g) => ({
        id: g.id,
        phase: g.phase,
        at: g.at,
        step: g.callout?.id,
      }),
      strictLeaderAt: false,
      fencedCommands: ['skip'],
      readToHost,
      readLeaderCommand: (m) =>
        m.t === 'host'
          ? {
              cmd: m.cmd,
              ...(m.id !== undefined ? { id: m.id } : {}),
              ...(m.phase !== undefined ? { phase: m.phase } : {}),
              ...(m.at !== undefined ? { at: m.at } : {}),
              ...(m.calloutId !== undefined ? { step: m.calloutId } : {}),
            }
          : null,
      applyMessage: (g, pid, m, now) => {
        if (m.t === 'role') {
          return { game: L.setRole(g, pid, m.role), urgent: true };
        }
        if (m.t === 'act') {
          const res = L.applyAction(g, pid, m.act, now, m.count ?? 1);
          return {
            game: res.game,
            urgent: false,
            resync: res.refused,
          };
        }
      },
      view: (g, now, pid, opts) =>
        phoneView(g, now, pid, {
          spectator: opts.spectator,
          spectators: opts.spectators,
          online: opts.online,
        }),
      history: recordHistory,
      markRecorded: (g) => ({ ...g, recorded: true }),
      tickMs: TICK_MS,
      heartbeatMs: HEARTBEAT_MS,
      saveThrottleMs: SAVE_THROTTLE_MS,
      broadcastMode: 'tick',
      shouldHeartbeat: (g) => g.phase === 'battle' && g.paused === null,
      isUrgentTransition: (prev, next) =>
        prev.callout?.id !== next.callout?.id || prev.boss?.phase !== next.boss?.phase,
    });
  }

  setMyRole(role: Role): void {
    const g = this.game;
    const pid = this.localPid;
    if (!g || !pid || g.phase !== 'lobby') return;
    const next = L.setRole(g, pid, role);
    if (next !== g) this.commit(next, { urgent: true });
  }

  override pause(): void {
    if (this.game?.phase !== 'battle') return;
    super.pause();
  }

  override skip(): void {
    if (this.game?.phase !== 'battle') return;
    super.skip();
  }

  override rematch(): void {
    if (this.game?.phase !== 'over') return;
    super.rematch();
  }
}

const devWindow = (import.meta.env.DEV && typeof window !== 'undefined' ? window : null) as unknown as {
  raidHost?: HostSession;
} | null;
export const host: HostSession = devWindow ? (devWindow.raidHost ??= new HostSession()) : new HostSession();
