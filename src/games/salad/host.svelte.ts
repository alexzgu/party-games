import { StartGate } from '../../lib/room/startGate.svelte';
import { allSaladPacks } from '../../lib/packs/salad';
import { ask, consent, count, lenders, pickedOr, stillAsked } from '../../lib/lend';
import type { SaladPack } from '../../lib/packTypes';
import { record } from '../../lib/history';
import { HostLink } from '../../lib/room/host-link.svelte';
import { HostSeat } from '../../lib/room/hostSeat.svelte';
import { phone } from './player.svelte';
import { newCode } from '../../lib/room/code';
import { leaderPid, isSpectatorJoin } from '../../lib/room/roles';
import { seatIn } from '../../lib/room/seats';
import { Bots, isBot } from '../../lib/room/bots';
import { saladBrain } from './bot';
import * as L from './logic';
import { normalise } from './match';
import { NAME_MAX, readToHost } from './protocol';
import { DEFAULT_PACKS, loadRoom, loadSettings, saveGame, saveSettings, type Settings } from './store';
import { playerView, spectatorView } from './view';
import type { Secret } from './words';

const MAX_SPECTATORS = 16;

type HostedGame = L.Game & { packLabels?: string[] };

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
  const scores = L.present(g).sort((a, b) => b.score - a.score).map(({ name, score }) => ({ name, score }));
  record({
    game: 'salad', title: `The room solved ${g.solved} of ${g.total} secrets`, scores,
    packs: g.packLabels ?? packNames(g.packIds), details: g.log, finished,
  });
}

class HostSession {
  game = $state.raw<HostedGame | null>(null);
  asked = $state('');
  agreed = $state('');
  now = $state(Date.now());
  private spectators = new Set<string>();
  private sentOnline?: ReadonlySet<string>;
  private ticker: ReturnType<typeof setInterval> | null = null;
  readonly link: HostLink = new HostLink('salad', {
    hello: (pid, name, online) => {
      if (!this.game) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
        if (this.game.players.some((p) => p.pid === pid)) return { error: 'That seat belongs to a player.' };
        if (!this.spectators.has(pid) && this.spectators.size >= MAX_SPECTATORS) return { error: 'Too many spectators.' };
        return { pid, name: 'Spectator', fresh: !this.spectators.has(pid), then: () => {
          this.spectators.add(pid);
          this.broadcast();
        } };
      }
      const result = L.join(this.game, pid, name, online);
      if (result.error !== undefined) return { error: result.error };
      return { ...seatIn(this.game.players, result), then: () => {
        this.spectators.delete(pid);
        this.spectators.delete(result.pid);
        if (result.game === this.game) this.broadcast();
        else this.commit(result.game);
      } };
    },
    message: (pid, raw) => this.receive(pid, raw),
    known: (pid) => this.spectators.has(pid) || !!this.game?.players.some((p) => p.pid === pid),
    left: (pid) => {
      if (this.spectators.delete(pid)) { this.broadcast(); return; }
      if (!this.game) return;
      this.commit(L.leave(this.game, pid));
      this.tick();
    },
    vacant: () => this.game?.phase === 'lobby' && L.present(this.game).every((p) => isBot(p.pid) || p.pid === this.seat.pid),
    move: (code) => { this.seat.recode(code); this.commit({ ...this.game!, code }); },
  });

  /** Whoever opened the room plays on this device too, or watches. */
  readonly seat = new HostSeat('salad', this.link, phone, NAME_MAX, () => this.game);

  /** Bots among the game's players; one that cannot be seated again leaves the game. */
  private bots = new Bots(this.link, () => saladBrain(() => this.game?.pool ?? []), () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: p.kicked })) ?? [],
    (pid) => this.kick(pid));

  get running() { return this.game !== null; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }
  readonly startGate = new StartGate();
  get online() { return this.link.online; }

  /** Only in the tab that owns the game's saved room (owner.ts); another tab opens nothing. */
  async open(): Promise<void> {
    if (this.game || !(await this.link.own()) || this.game) return;
    const { game: saved, room } = loadRoom();
    const { packIds, awayMs } = loadSettings();
    const content = saladContent(packIds, 0);
    const g = saved ? L.afterReload(saved, Date.now())
      : L.newGame(newCode(), content.packs.map((p) => p.id), content.pool, Math.floor(Math.random() * 4294967296), awayMs);
    this.link.open(g.code, room);
    this.commit(g);
    this.seat.open(!saved);
    this.bots.open();
    this.ticker = setInterval(() => this.tick(), 250);
  }

  private enoughConnected(g: L.Game): boolean {
    return L.present(g).filter(p => this.online.has(p.pid)).length >= L.MIN_PLAYERS;
  }

  private sendView(pid: string): void {
    if (!this.game) return;
    const project = this.spectators.has(pid) ? spectatorView : playerView;
    const v = project(this.game, pid, Date.now(), this.leader, this.spectators.size);
    if (v.canStart) v.canStart = this.enoughConnected(this.game) && !this.asked;
    this.link.send(pid, { t: 'view', v });
  }

  private get leader() {
    return this.game && leaderPid(L.present(this.game), [], undefined, this.online);
  }

  private broadcast(): void {
    this.sentOnline = this.online;
    for (const pid of this.spectators) if (!this.online.has(pid)) this.spectators.delete(pid);
    for (const pid of this.link.pids()) this.sendView(pid);
  }

  private commit(next: HostedGame): void {
    if (next === this.game) return;
    if (next.phase === 'over' && !next.recorded) {
      recordGame(next, true);
      next = { ...next, recorded: true };
    }
    if (next.phase === 'lobby' && (this.agreed || this.asked)) {
      const { ask } = saladContent(next.packIds, L.present(next).length);
      this.asked = stillAsked(this.asked, ask);
      this.agreed = stillAsked(this.agreed, ask);
    }
    this.game = next;
    saveGame(next, this.link.room);
    this.broadcast();
  }

  private tick(): void {
    this.now = Date.now();
    if (this.game) this.commit(L.tick(this.game, this.now, this.online));
    if (this.sentOnline !== this.online) this.broadcast();
  }

  private receive(pid: string, raw: unknown): void {
    const msg = readToHost(raw);
    if (!this.game || !msg) return;
    this.tick();
    if (!this.online.has(pid) || this.spectators.has(pid)) return;
    if (msg.t === 'host') {
      const g = this.game;
      if (pid !== this.leader || msg.serial !== g.serial) return;
      switch (msg.cmd) {
        case 'start': this.start(); break;
        case 'next': if (g.paused === null && g.phase !== 'over' && g.phase !== 'lobby') this.skip(); break;
        case 'pause': this.pause(); break;
        case 'resume': this.resume(); break;
        case 'rematch': this.rematch(); break;
      }
      return;
    }
    const next = L.fromPhone(this.game, pid, msg, Date.now());
    if (next === this.game) this.sendView(pid);
    else this.commit(next);
    this.tick();
  }

  start(yes = ''): void {
    const g = this.game;
    if (!g || g.phase !== 'lobby' || !this.enoughConnected(g)) return;
    const { packs, pool, lent, ask } = saladContent(g.packIds, L.present(g).length);
    if (!L.canStart({ ...g, pool }) || (yes && (yes !== this.asked || yes !== ask?.key))) return;
    const agreed = consent(ask, this.agreed, yes);
    if (agreed === null) {
      this.asked = ask!.key;
      this.broadcast();
      return;
    }
    this.agreed = agreed;
    if (!this.startGate.allow(L.present(g), this.online)) {
      if (this.asked) this.dismissLending();
      return;
    }
    const playing = [...packs, ...lent];
    const next: HostedGame = {
      ...g, packIds: packs.map((p) => p.id), packLabels: playing.map((p) => p.name),
      pool: lent.length ? uniqueSecrets(playing) : pool,
    };
    this.asked = '';
    this.commit(L.startRound(next, Date.now()));
  }

  dismissLending(): void { this.asked = ''; this.broadcast(); }
  skip(): void { if (this.game) this.commit(L.step(this.game, Date.now(), this.online)); }
  pause(): void { if (this.game) this.commit(L.pause(this.game, Date.now())); }
  resume(): void {
    if (!this.game || this.game.paused === null) return;
    const now = Date.now();
    this.commit(L.tick(L.resume(this.game, now), now, this.online));
  }
  /** Seats a bot (a pretend phone this screen plays); why not, when the room refuses it. */
  addBot(): string | null { return this.game ? this.bots.add() : null; }

  rematch(): void { if (this.game?.phase === 'over') this.commit(L.rematch(this.game)); }
  rebroker(): void { if (this.game) this.link.rebroker(); }

  kick(pid: string): void {
    if (!this.game) return;
    this.commit(L.kick(this.game, pid));
    this.link.remove(pid, 'The host removed you from this game.');
    this.tick();
  }

  /** Packs change only in the lobby; the presenter wait applies at once. */
  settings(s: Settings): void {
    saveSettings(s);
    if (!this.game) return;
    const packs = this.game.phase === 'lobby' ? { packIds: s.packIds, pool: saladContent(s.packIds, 0).pool } : {};
    this.commit({ ...this.game, ...packs, awayMs: s.awayMs });
  }

  end(): void {
    this.startGate.pending = '';
    if (!this.link.passed && this.game && !this.game.recorded && this.game.total) recordGame(this.game, false);
    this.seat.forget();
    this.link.close();
    this.bots.close();
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.spectators.clear();
    this.sentOnline = undefined;
    this.game = null;
    this.agreed = this.asked = '';
    saveGame(null, '');
  }
}

export const host = new HostSession();
