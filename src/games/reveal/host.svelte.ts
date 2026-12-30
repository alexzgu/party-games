import { StartGate } from '../../lib/room/startGate.svelte';
import { record } from '../../lib/history';
import { albums } from '../../lib/pictures/albums.svelte';
import { BUILTIN_DECKS, BUILTIN_PICTURES, builtinItems } from '../../lib/pictures/builtin';
import type { PictureItem } from '../../lib/pictures/types';
import { Bots, isBot } from '../../lib/room/bots';
import { newCode, newPid } from '../../lib/room/code';
import { settled } from '../../lib/room/handover';
import { HostLink } from '../../lib/room/host-link.svelte';
import { HostSeat } from '../../lib/room/hostSeat.svelte';
import { isSpectatorJoin } from '../../lib/room/roles';
import { seatIn } from '../../lib/room/seats';
import { brain } from './bot';
import * as L from './logic';
import { Painter, onlyHere, stageNow, type Shown } from './picture';
import { phone } from './player.svelte';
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
  now = $state(Date.now());
  spectators = $state.raw<ReadonlySet<string>>(new Set());
  private timer?: ReturnType<typeof setInterval>;
  private lastSkip = -Infinity;
  private sentOnline?: ReadonlySet<string>;
  private openGen = 0;
  private opening = false;

  private painter = new Painter();
  /** What the room sees of the picture now, and which one that is or is about to be. */
  private shown: Shown | null = null;
  private showing = '';

  readonly link: HostLink = new HostLink('reveal', {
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
            this.sendPicture(pid);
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
          this.sendPicture(joined.pid);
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
      this.commit(L.leave(this.game, pid, Date.now(), this.online));
      this.tick();
    },
    vacant: () => this.game?.phase === 'lobby' && L.active(this.game).every((p) => isBot(p.pid) || p.pid === this.seat.pid),
    move: (code) => { this.seat.recode(code); this.commit({ ...this.game!, code }); },
  });

  /** Whoever opened the room plays on this device too, or watches. */
  readonly seat = new HostSeat('reveal', this.link, phone, L.NAME_MAX, () => this.game);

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
    const { game: old, room } = store.loadRoom();
    void albums.load().then(() => { if (gen === this.openGen && settled.room === room) this.missingPhotos(); });
    this.now = Date.now();
    this.game = old ? L.afterReload(old, this.now) : L.newGame(newPid(), newCode(), store.loadSettings());
    this.link.open(this.game.code, room);
    store.saveGame(this.game, this.link.room);
    this.seat.open(!old);
    this.bots.open();
    this.timer = setInterval(() => this.tick(), 250);
    this.show();
  }

  /** A room taken over from another device: that host's own photos stayed there. */
  private missingPhotos(): void {
    const g = this.game;
    if (!g) return;
    const here = (item: PictureItem) => item.ref.kind !== 'photo' || albums.toItems(item.ref.albumId).some((x) => x.id === item.id);
    if (!g.items.slice(g.round - 1).every(here)) this.commit(L.cutShort(g, Date.now()));
  }

  /**
   * STRICT PRIVACY GUARANTEE: a view is ONLY phoneView(...): NEVER hostView, NEVER PictureRef.
   * The picture goes on its own (`sendPicture`), as much of it as the room may see.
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
        here: pid === this.seat.pid,
      }),
    });
  }

  /** Paints the picture whenever the room should see another one, and sends it round. */
  private show(): void {
    const g = this.game;
    const stage = g && stageNow(g);
    const key = g && stage !== null ? `${g.id}:${g.round}:${stage}` : '';
    if (key === this.showing) return;
    this.showing = key;
    if (!g || !key) { this.shown = null; return; }
    void this.painter.paint(g).then((shown) => {
      if (this.showing !== key) return;
      this.shown = shown;
      for (const pid of this.link.pids()) this.sendPicture(pid);
    });
  }

  /** The host's own photos go to this device's player alone, unless the host shares them. */
  private sendPicture(pid: string): void {
    if (!this.game || !this.shown || isBot(pid) || stageNow(this.game) === null) return;
    if (this.shown.round !== this.game.round || (onlyHere(this.game) && pid !== this.seat.pid)) return;
    this.link.send(pid, { t: 'pic', ...this.shown });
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
      if (phoneLeader(g, this.online) !== pid) return;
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
    const res = L.guess(g, pid, m.text, now, this.online, m.round);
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
    store.saveGame(next, this.link.room);
    if (finished) this.history(next, true);
    this.broadcast();
    this.show();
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
    const started = L.start(next, items, Date.now());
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
    if (!this.link.passed && this.game && this.game.phase !== 'over' && this.game.phase !== 'lobby') {
      this.history(this.game, false);
    }
    this.seat.forget();
    this.link.close();
    this.bots.close();
    clearInterval(this.timer);
    this.timer = undefined;
    this.game = null;
    this.spectators = new Set();
    this.sentOnline = undefined;
    this.lastSkip = -Infinity;
    this.show();
    if (owned) store.saveGame(null, '');
  }
}

export const host = new Session();
