import { StartGate } from '../../lib/room/startGate.svelte';
import { record } from '../../lib/history';
import { albums } from '../../lib/pictures/albums.svelte';
import { BUILTIN_DECKS, BUILTIN_PICTURES, builtinItems } from '../../lib/pictures/builtin';
import type { PictureItem } from '../../lib/pictures/types';
import { Bots, isBot } from '../../lib/room/bots';
import { newCode, newPid } from '../../lib/room/code';
import { HostLink } from '../../lib/room/host-link.svelte';
import { isSpectatorJoin } from '../../lib/room/roles';
import { seatIn } from '../../lib/room/seats';
import { joinName } from '../../lib/username';
import { brain } from './bot';
import * as L from './logic';
import { readToHost } from './protocol';
import * as store from './store';
import { phoneLeader, phoneView, type PhoneView } from './view';

const ALL_DECK_IDS = BUILTIN_DECKS.map((d) => d.id);
const MAX_SPECTATORS = 16;

/** Clean secret drawing prompts combining built-in scene names + drawable nouns. */
function drawPromptItems(): PictureItem[] {
  const words = [...new Set([...L.DRAW_PROMPTS, ...BUILTIN_PICTURES.map((p) => p.answer)])];
  return words.map((answer, i) => ({
    id: `draw-prompt-${i + 1}`,
    answer,
    ref: { kind: 'builtin' as const, id: '' },
  }));
}

/** Picture items resolved from the host's current settings (never borrows from unselected decks). */
export function itemsFor(settings: L.Settings): PictureItem[] {
  if (settings.source === 'builtin') {
    const decks = settings.decks.length ? settings.decks : ALL_DECK_IDS;
    return builtinItems(decks);
  }
  if (settings.source === 'photos') {
    return settings.albumId ? albums.toItems(settings.albumId) : [];
  }
  return drawPromptItems();
}

function sourceLabel(s: L.Settings): string {
  if (s.source === 'draw') return 'Draw & Reveal';
  if (s.source === 'photos') return 'My Photos';
  const decks = s.decks.length ? s.decks : ALL_DECK_IDS;
  return BUILTIN_DECKS.filter((d) => decks.includes(d.id)).map((d) => d.name).join(', ');
}

class Session {
  game = $state.raw<L.Game | null>(null);
  localPid = $state<string | null>(null);
  localView = $state.raw<PhoneView | null>(null);
  now = $state(Date.now());
  spectators = $state.raw<ReadonlySet<string>>(new Set());
  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  private sentOnline?: ReadonlySet<string>;
  private openGen = 0;
  private opening = false;

  readonly link = new HostLink('reveal', {
    hello: (pid, name, online) => {
      const g = this.game;
      if (!g) return { error: 'This room is closed.' };
      if (isSpectatorJoin(name)) {
        if (g.players.some((p) => p.pid === pid) || g.kicked.includes(pid) || g.left.includes(pid)) {
          return { error: 'That seat already belongs to a player.' };
        }
        if (!this.spectators.has(pid) && this.spectators.size >= MAX_SPECTATORS) {
          return { error: 'Too many spectators.' };
        }
        return {
          pid,
          name: 'Spectator',
          fresh: !this.spectators.has(pid),
          then: () => {
            if (!this.spectators.has(pid)) {
              const next = new Set(this.spectators);
              next.add(pid);
              this.spectators = next;
              this.broadcast();
            } else {
              this.send(pid);
            }
          },
        };
      }
      const joined = L.join(g, pid, name, online);
      if (joined.error !== undefined) return { error: joined.error };
      return {
        ...seatIn(g.players, joined),
        then: () => {
          if (this.spectators.has(joined.pid) || this.spectators.has(pid)) {
            const next = new Set(this.spectators);
            next.delete(joined.pid);
            next.delete(pid);
            this.spectators = next;
          }
          if (joined.game === this.game) this.broadcast();
          else this.commit(joined.game);
        },
      };
    },
    message: (pid, raw) => this.receive(pid, raw),
    known: (pid) =>
      this.spectators.has(pid) ||
      (!!this.game && (
        this.game.players.some((p) => p.pid === pid) ||
        this.game.kicked.includes(pid) ||
        this.game.left.includes(pid)
      )),
    left: (pid) => {
      if (this.spectators.has(pid)) {
        const next = new Set(this.spectators);
        next.delete(pid);
        this.spectators = next;
        this.broadcast();
        return;
      }
      if (!this.game) return;
      this.clearLocal(pid);
      this.commit(L.leave(this.game, pid, Date.now(), this.online));
      this.tick();
    },
    vacant: () => this.game?.phase === 'lobby' && L.active(this.game).every((p) => isBot(p.pid) || p.pid === this.localPid),
    move: (code) => this.commit({ ...this.game!, code }),
  });

  private bots = new Bots<PhoneView>(
    this.link,
    () => brain,
    () => this.game?.players.map((p) => ({ pid: p.pid, name: p.name, out: this.game!.kicked.includes(p.pid) })) ?? [],
    (pid) => this.kick(pid),
  );

  readonly startGate = new StartGate();
  get online() { return this.link.online; }
  get status() { return this.link.status; }
  get trouble() { return this.link.trouble; }
  get spectatorCount(): number {
    return [...this.spectators].filter((pid) => this.online.has(pid)).length;
  }

  /** Only in the tab that owns the game's saved room (owner.ts); another tab opens nothing. */
  async open(): Promise<void> {
    if (this.game || this.opening) return;
    const gen = ++this.openGen;
    this.opening = true;
    let owned = false;
    try {
      owned = await this.link.own();
    } finally {
      if (gen === this.openGen) this.opening = false;
    }
    if (!owned) return;
    if (gen !== this.openGen || this.game) {
      if (!this.opening && !this.game) this.link.close();
      return;
    }
    void albums.load();
    const { game: old, room, localPid: savedLocalPid } = store.loadRoom();
    this.now = Date.now();
    this.game = old ? L.afterReload(old, this.now) : L.newGame(newPid(), newCode(), store.loadSettings());
    this.link.open(this.game.code, room);
    const local = this.game.players.find((p) => p.pid === savedLocalPid && L.isActive(this.game!, p.pid));
    if (local && !isBot(local.pid)) this.seatLocal(local.pid, local.name);
    store.saveGame(this.game, this.link.room, this.localPid);
    this.bots.open();
    this.timer = setInterval(() => this.tick(), 250);
  }

  joinLocal(name = joinName(L.NAME_MAX)): string | null {
    if (this.game?.phase !== 'lobby') return 'Join from the lobby before the game starts.';
    if (this.localPid) return null;
    if (isSpectatorJoin(name)) return 'Choose a player name to join.';
    return this.seatLocal(newPid(), name);
  }

  private seatLocal(pid: string, name: string): string | null {
    const result = this.link.seat(pid, name, {
      deliver: (m) => {
        if (this.localPid === pid && m.t === 'view') this.localView = m.v as PhoneView;
      },
    });
    if ('error' in result) return result.error;
    this.localPid = result.pid;
    store.saveGame(this.game, this.link.room, this.localPid);
    this.broadcast();
    return null;
  }

  private clearLocal(pid: string | null): void {
    if (this.localPid !== pid) return;
    this.localPid = null;
    this.localView = null;
  }

  leaveLocal(): void {
    if (this.localPid) this.link.act(this.localPid, { t: 'leave' });
  }

  guessLocal(text: string, round: number): void {
    if (this.localPid) this.link.act(this.localPid, { t: 'guess', text, round });
  }

  /**
   * STRICT PRIVACY GUARANTEE: sends ONLY phoneView(...) over HostLink —
   * NEVER hostView, NEVER PictureRef, NEVER photo data URLs.
   */
  private send(pid: string): void {
    if (!this.game) return;
    const isSpec = this.spectators.has(pid);
    this.link.send(pid, {
      t: 'view',
      v: phoneView(this.game, Date.now(), isSpec ? undefined : pid, {
        spectator: isSpec,
        spectators: this.spectatorCount,
        online: this.online,
        localPid: this.localPid,
      }),
    });
  }

  private broadcast(): void {
    this.sentOnline = this.online;
    const connected = [...this.spectators].filter((pid) => this.online.has(pid));
    if (connected.length !== this.spectators.size) this.spectators = new Set(connected);
    for (const pid of this.link.pids()) this.send(pid);
  }

  private receive(pid: string, raw: unknown): void {
    if (this.spectators.has(pid)) return;
    const m = readToHost(raw);
    const g = this.game;
    if (!m || !g) return;
    if (m.t === 'host') {
      if (phoneLeader(g, this.online, this.localPid) !== pid) return;
      if (m.cmd === 'start') void this.start();
      else if (m.cmd === 'pause') this.pause();
      else if (m.cmd === 'skip') this.skip();
      else if (m.cmd === 'rematch' && g.phase === 'over') this.rematch();
      return;
    }
    const now = Date.now();
    if (m.t === 'draw') {
      const next = L.submitDraw(g, pid, m.drawing, now);
      if (next !== g) this.commit(next);
      else {
        this.send(pid);
        this.link.send(pid, { t: 'refused', m: m.t });
      }
      this.tick();
      return;
    }
    const res = L.guess(g, pid, m.text, now, this.online, m.round, pid === this.localPid);
    if (res.game !== g) this.commit(res.game);
    if (res.refused) {
      if (res.game === g) this.send(pid);
      this.link.send(pid, { t: 'refused', m: m.t });
    }
    this.tick();
  }

  private history(g: L.Game, finished: boolean): void {
    if (!g.items.length || (!finished && !g.players.some((p) => p.score > 0))) return;
    const scores = L.standings(g).map(({ name, score }) => ({ name, score }));
    const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
    const label = sourceLabel(g.settings);
    record({
      game: 'reveal',
      title: top.length ? `${top.join(' & ')}${finished ? ' won' : ' led'}` : 'Picture Reveal',
      finished,
      scores,
      packs: label ? [label] : [],
      ...(g.settings.source === 'photos' ? {} : { details: g.items.slice(0, g.round).map((item) => item.answer) }),
    });
  }

  private commit(next: L.Game): void {
    if (next === this.game) return;
    const finished = next.phase === 'over' && this.game?.phase !== 'over';
    this.game = next;
    store.saveGame(next, this.link.room, this.localPid);
    if (finished) this.history(next, true);
    this.broadcast();
  }

  private tick(): void {
    this.now = Date.now();
    if (this.game) this.commit(L.tick(this.game, this.now, this.online));
    if (this.sentOnline !== this.online) this.broadcast();
  }

  async start(): Promise<void> {
    let g = this.game;
    if (!g || g.phase !== 'lobby') return;
    if (g.settings.source === 'photos' && !albums.loaded) {
      const gen = this.openGen;
      await albums.load();
      g = this.game;
      if (gen !== this.openGen || !g || g.phase !== 'lobby' || g.settings.source !== 'photos') return;
    }
    if (!this.startGate.allow(L.scoredPlayers(g), this.online)) return;
    const items = itemsFor(g.settings);
    const next = L.prepareStart(g, items);
    const started = L.start(next, items, Date.now(), this.localPid);
    if (started !== next) this.commit(started);
  }

  settings(settings: L.Settings): void {
    store.saveSettings(settings);
    if (this.game?.phase === 'lobby') this.commit({ ...this.game, settings });
  }

  pause(): void {
    const g = this.game;
    if (!g) return;
    this.commit(g.paused === null ? L.pause(g, Date.now()) : L.resume(g, Date.now()));
  }

  sharpen(): void {
    const g = this.game;
    if (!g) return;
    this.commit(L.sharpen(g, Date.now()));
  }

  revealAnswer(): void {
    const g = this.game;
    if (!g) return;
    this.commit(L.revealAnswer(g, Date.now()));
  }

  skip(): void {
    const now = Date.now();
    if (!this.game || now - this.lastSkip < 800) return;
    this.lastSkip = now;
    this.commit(L.step(this.game, now));
  }

  kick(pid: string): void {
    if (!this.game) return;
    this.clearLocal(pid);
    this.link.remove(pid, 'The host removed you from this room.');
    this.commit(L.kick(this.game, pid, Date.now(), this.online));
    this.tick();
  }

  addBot(): string | null {
    return this.game ? this.bots.add() : null;
  }

  rematch(): void {
    if (this.game?.phase === 'over') this.commit(L.rematch(this.game, newPid(), store.loadSettings()));
  }

  rebroker(): void {
    this.link.rebroker();
    if (this.game) this.commit(L.quiet(this.game, Date.now()));
  }

  close(): void {
    this.startGate.pending = '';
    this.openGen++;
    this.opening = false;
    const owned = this.game !== null;
    if (this.game && this.game.phase !== 'over' && this.game.phase !== 'lobby') {
      this.history(this.game, false);
    }
    this.clearLocal(this.localPid);
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.timer = undefined;
    this.game = null;
    this.spectators = new Set();
    this.sentOnline = undefined;
    this.lastSkip = -Infinity;
    if (owned) store.saveGame(null, '', null);
  }
}

export const host = new Session();
