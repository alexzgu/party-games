import { record } from '../../lib/history';
import { ask, consent, count, lenders, pickedOr, stillAsked } from '../../lib/lend';
import { allSaladPacks } from '../../lib/packs/salad';
import type { SaladPack } from '../../lib/packTypes';
import type { HostSeat } from '../../lib/room/hostSeat.svelte';
import { leaderPid } from '../../lib/room/roles';
import { RoomSession } from '../../lib/room/room-session.svelte';
import { saladBrain } from './bot';
import * as L from './logic';
import { normalise } from './match';
import { phone } from './player.svelte';
import { NAME_MAX, readToHost, type ToHost } from './protocol';
import { DEFAULT_PACKS, loadRoom, loadSettings, saveGame, saveSettings, type Settings } from './store';
import { playerView, spectatorView, type PhoneView } from './view';
import type { Secret } from './words';

const MAX_SPECTATORS = 16;

type HostedGame = L.Game & { packLabels?: string[] };
type SessionGame = HostedGame & { settings: Settings };

export const packNames = (ids: string[]) =>
  pickedOr(allSaladPacks(), ids, DEFAULT_PACKS).map((p) => p.name);

function uniqueSecrets(packs: readonly SaladPack[]): Secret[] {
  const seen = new Set<string>();
  return packs.flatMap((pack) => pack.secrets.filter((secret) => {
    const names = [secret.answer, ...secret.also].map(normalise);
    if (names.some((name) => seen.has(name))) return false;
    names.forEach((name) => seen.add(name));
    return true;
  }));
}

export function saladContent(ids: string[], players: number) {
  const all = allSaladPacks();
  const packs = pickedOr(all, ids, DEFAULT_PACKS);
  const pool = uniqueSecrets(packs);
  // Three offers and one used secret per player in round two.
  const need = 4 * players;
  const sizeWith = (lent: readonly SaladPack[]) => uniqueSecrets([...packs, ...lent]).length;
  const lent = lenders(all.filter((pack) => !packs.includes(pack)),
    (lent) => sizeWith(lent) < need,
    (pack, lent) => sizeWith([...lent, pack]) > sizeWith(lent));
  const short = `Your packs have ${count(pool.length, 'secret', 'secrets')}. ${players} players need ${need}.`;
  return { packs, pool, lent, need, ask: ask(packs, lent, short, 'secrets') };
}

function recordGame(g: HostedGame, finished: boolean) {
  if (!finished && !g.total) return;
  const scores = L.present(g).sort((a, b) => b.score - a.score).map(({ name, score }) => ({ name, score }));
  record({
    game: 'salad', title: `The room solved ${g.solved} of ${g.total} secrets`, scores,
    packs: g.packLabels ?? packNames(g.packIds), details: g.log, finished,
  });
}

class HostSession extends RoomSession<SessionGame, Settings, PhoneView, ToHost> {
  /** Whoever opened the room plays on this device too (`Host & play`), or watches (`Watch only`). */
  declare readonly seat: HostSeat;
  asked = $state('');
  agreed = $state('');

  constructor() {
    super({
      gameId: 'salad',
      nameMax: NAME_MAX,
      maxSpectators: MAX_SPECTATORS,
      seat: phone,
      bots: {
        brain: () => saladBrain(() => this.game?.pool ?? []),
        roster: (g) => g.players.map((p) => ({ pid: p.pid, name: p.name, out: p.kicked })),
      },
      store: {
        loadRoom: () => loadRoom() as { game: SessionGame | null; room: string },
        saveGame: (g, room) => saveGame(g, room),
        loadSettings,
        saveSettings,
      },
      newGame: (_id, code, { packIds, awayMs }) => {
        const content = saladContent(packIds, 0);
        return L.newGame(
          code,
          content.packs.map((p) => p.id),
          content.pool,
          Math.floor(Math.random() * 4294967296),
          awayMs,
        ) as SessionGame;
      },
      afterReload: (g, now) => L.afterReload(g, now) as SessionGame,
      isActive: (g, pid) => L.present(g).some((p) => p.pid === pid),
      activePlayers: L.present,
      join: (g, pid, name, online) => {
        const res = L.join(g, pid, name, online);
        return res.error !== undefined ? { error: res.error } : { pid: res.pid, game: res.game as SessionGame };
      },
      leave: (g, pid) => L.leave(g, pid) as SessionGame,
      kick: (g, pid) => L.kick(g, pid) as SessionGame,
      canStart: L.canStart,
      start: (g, now) => L.startRound(g, now) as SessionGame,
      pause: (g, now) => L.pause(g, now) as SessionGame,
      resume: (g, now) => L.tick(L.resume(g, now), now, this.online) as SessionGame,
      step: (g, now) => L.step(g, now, this.online) as SessionGame,
      tick: (g, now, online) => L.tick(g, now, online) as SessionGame,
      rematch: (g) => L.rematch(g) as SessionGame,
      leader: (g, online) => leaderPid(L.present(g), [], undefined, online),
      leaderFence: (g) => ({ step: g.serial }),
      fencedCommands: ['start', 'next', 'pause', 'resume', 'rematch'],
      skipDebounceMs: 0,
      readToHost,
      readLeaderCommand: (m) => (m.t === 'host' ? { cmd: m.cmd, step: m.serial } : null),
      onLeaderCommand: (cmd) => {
        const g = this.game;
        if (!g) return;
        switch (cmd.cmd) {
          case 'start': this.start(); break;
          case 'next': if (g.paused === null && g.phase !== 'over' && g.phase !== 'lobby') this.skip(); break;
          case 'pause': if (g.paused === null) this.commit(L.pause(g, Date.now()) as SessionGame, { urgent: true }); break;
          case 'resume': this.resume(); break;
          case 'rematch': this.rematch(); break;
        }
      },
      applyMessage: (g, pid, msg, now) => {
        if (msg.t === 'host') return;
        const next = L.fromPhone(g, pid, msg, now);
        if (next === g) return { game: g, resync: true };
        return { game: L.tick(next, now, this.online) as SessionGame, urgent: true };
      },
      view: (g, now, pid, opts) => {
        const project = opts.spectator ? spectatorView : playerView;
        const v = project(g, pid ?? '', now, opts.hostPid, opts.spectators);
        if (v.canStart) v.canStart = this.enoughConnected(g) && !this.asked;
        return v;
      },
      history: recordGame,
      markRecorded: (g) => ({ ...g, recorded: true }),
      beforeOpen: () => {
        this.agreed = '';
        this.asked = '';
      },
    });
  }

  override get game(): SessionGame | null {
    return super.game;
  }

  override set game(next: HostedGame | null) {
    super.game = next as SessionGame | null;
  }

  get running(): boolean {
    return this.game !== null;
  }

  private enoughConnected(g: L.Game): boolean {
    return L.present(g).filter((p) => this.online.has(p.pid)).length >= L.MIN_PLAYERS;
  }

  protected override receive(pid: string, raw: unknown): void {
    if (this.spectators.has(pid) || !this.online.has(pid)) return;
    this.tick();
    super.receive(pid, raw);
  }

  protected override commit(next: SessionGame, opts?: { urgent?: boolean }): void {
    if (next === this.game) return;
    if (next.phase === 'lobby' && (this.agreed || this.asked)) {
      const { ask } = saladContent(next.packIds, L.present(next).length);
      this.asked = stillAsked(this.asked, ask);
      this.agreed = stillAsked(this.agreed, ask);
    }
    super.commit(next, opts);
  }

  override start(yes = ''): void {
    const g = this.game;
    if (!g || g.phase !== 'lobby' || !this.enoughConnected(g)) return;
    const { packs, pool, lent, ask } = saladContent(g.packIds, L.present(g).length);
    if (!L.canStart({ ...g, pool }) || (yes && (yes !== this.asked || yes !== ask?.key))) return;
    const agreed = consent(ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = ask!.key;
      this.broadcastNow();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(L.present(g), this.online)) {
      if (this.asked) this.dismissLending();
      return;
    }
    const playing = [...packs, ...lent];
    const next = {
      ...g,
      packIds: packs.map((p) => p.id),
      packLabels: playing.map((p) => p.name),
      pool: lent.length ? uniqueSecrets(playing) : pool,
    } as SessionGame;
    this.asked = '';
    this.commit(L.startRound(next, Date.now()) as SessionGame, { urgent: true });
  }

  dismissLending(): void {
    this.asked = '';
    this.broadcastNow();
  }

  resume(): void {
    const g = this.game;
    if (!g || g.paused === null) return;
    const now = Date.now();
    this.commit(L.tick(L.resume(g, now), now, this.online) as SessionGame, { urgent: true });
  }

  override rematch(): void {
    if (this.game?.phase === 'over') this.commit(L.rematch(this.game) as SessionGame, { urgent: true });
  }

  override kick(pid: string): void {
    if (!this.game) return;
    super.kick(pid);
    this.tick();
  }

  /** Packs change only in the lobby; the presenter wait applies at once. */
  override settings(s: Settings): void {
    saveSettings(s);
    const g = this.game;
    if (!g) return;
    const packs = g.phase === 'lobby' ? { packIds: s.packIds, pool: saladContent(s.packIds, 0).pool } : {};
    this.commit({ ...g, ...packs, awayMs: s.awayMs } as SessionGame, { urgent: true });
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

export const host = new HostSession();
