import { record } from '../../lib/history';
import { albums } from '../../lib/pictures/albums.svelte';
import { BUILTIN_DECKS, BUILTIN_PICTURES, builtinItems } from '../../lib/pictures/builtin';
import type { PictureItem } from '../../lib/pictures/types';
import { isBot } from '../../lib/room/bots';
import { settled } from '../../lib/room/handover';
import type { HostSeat } from '../../lib/room/hostSeat.svelte';
import { RoomSession, type RoomOpenOpts } from '../../lib/room/room-session.svelte';
import { brain } from './bot';
import * as L from './logic';
import { Painter, onlyHere, stageNow, type Shown } from './picture';
import { phone } from './player.svelte';
import { readToHost, type ToHost } from './protocol';
import * as store from './store';
import { phoneLeader, phoneView, type PhoneView } from './view';

const ALL_DECK_IDS = BUILTIN_DECKS.map((d) => d.id);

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

function recordHistory(g: L.Game, finished: boolean): void {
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

class Session extends RoomSession<L.Game, L.Settings, PhoneView, ToHost> {
  /** Whoever opened the room plays on this device too (`Host & play`), or watches (`Watch only`). */
  declare readonly seat: HostSeat;

  private painter = new Painter();
  /** What the room sees of the picture now, and which one that is or is about to be. */
  private shown: Shown | null = null;
  private showing = '';
  private sentPic = new Map<string, string>();
  private photoGen = 0;

  constructor() {
    let self: Session;
    super({
      gameId: 'reveal',
      nameMax: L.NAME_MAX,
      seat: phone,
      allowSelfKick: true,
      fencedCommands: [],
      bots: {
        brain: () => brain,
      },
      store: {
        loadRoom: () => store.loadRoom(),
        saveGame: (g, room) => store.saveGame(g, room),
        loadSettings: () => store.loadSettings(),
        saveSettings: (s) => store.saveSettings(s),
      },
      newGame: L.newGame,
      afterReload: L.afterReload,
      isActive: L.isActive,
      activePlayers: L.active,
      join: L.join,
      leave: (g, pid, now) => L.leave(g, pid, now, self.online),
      kick: (g, pid, now) => L.kick(g, pid, now, self.online),
      canStart: (g) => g.phase === 'lobby',
      start: (g) => g,
      pause: L.pause,
      resume: L.resume,
      step: L.step,
      tick: L.tick,
      rematch: L.rematch,
      quiet: L.quiet,
      leader: phoneLeader,
      readToHost,
      readLeaderCommand: (m) => (m.t === 'host' ? { cmd: m.cmd } : null),
      onLeaderCommand: (cmd) => {
        if (cmd.cmd === 'start') void self.start();
        else if (cmd.cmd === 'pause') self.pause();
        else if (cmd.cmd === 'skip') self.skip();
        else if (cmd.cmd === 'rematch' && self.game?.phase === 'over') self.rematch();
      },
      applyMessage: (g, pid, m, now) => {
        if (m.t === 'host') return;
        if (m.t === 'draw') {
          const next = L.submitDraw(g, pid, m.drawing, now);
          return { game: next, refused: next === g, resync: next === g, urgent: true };
        }
        const res = L.guess(g, pid, m.text, now, self.online, m.round);
        return { game: res.game, refused: res.refused, resync: res.refused && res.game === g, urgent: true };
      },
      // STRICT PRIVACY GUARANTEE: a view is ONLY phoneView(...): NEVER hostView, NEVER PictureRef.
      // The picture goes on its own (`sendPicture`), as much of it as the room may see.
      view: (g, now, pid, opts) =>
        phoneView(g, now, opts.spectator ? undefined : pid, {
          spectator: opts.spectator,
          spectators: opts.spectators,
          online: opts.online,
          here: pid === self.seat.pid,
        }),
      history: recordHistory,
    });
    self = this;
  }

  override async open(opts?: RoomOpenOpts): Promise<void> {
    if (this.game || this.isOpening) return;
    const gen = ++this.photoGen;
    await super.open(opts);
    if (!this.game || gen !== this.photoGen) return;
    const room = this.link.room;
    void albums.load().then(() => {
      if (gen === this.photoGen && settled.room === room) this.missingPhotos();
    });
    this.show();
  }

  /** A room taken over from another device: that host's own photos stayed there. */
  private missingPhotos(): void {
    const g = this.game;
    if (!g) return;
    const here = (item: PictureItem) =>
      item.ref.kind !== 'photo' || albums.toItems(item.ref.albumId).some((x) => x.id === item.id);
    if (!g.items.slice(g.round - 1).every(here)) this.commit(L.cutShort(g, Date.now()), { urgent: true });
  }

  /** Paints the picture whenever the room should see another one, and sends it round. */
  private show(): void {
    const g = this.game;
    const stage = g && stageNow(g);
    const key = g && stage !== null ? `${g.id}:${g.round}:${stage}` : '';
    if (key === this.showing) return;
    this.showing = key;
    if (!g || !key) {
      this.shown = null;
      this.sentPic.clear();
      return;
    }
    void this.painter.paint(g).then((shown) => {
      if (this.showing !== key) return;
      this.shown = shown;
      for (const pid of this.link.pids()) this.sendPicture(pid);
    });
  }

  /** The host's own photos go to this device's player alone, unless the host shares them. */
  private sendPicture(pid: string): void {
    const g = this.game;
    if (!g || !this.shown || isBot(pid) || stageNow(g) === null) return;
    if (this.shown.round !== g.round || (onlyHere(g) && pid !== this.seat.pid)) return;
    const key = `${g.id}:${this.shown.round}:${this.shown.stage}`;
    if (this.sentPic.get(pid) === key) return;
    this.sentPic.set(pid, key);
    this.link.send(pid, { t: 'pic', ...this.shown });
  }

  protected override send(pid: string, now?: number): void {
    super.send(pid, now);
    this.sendPicture(pid);
  }

  override broadcastNow(): void {
    for (const pid of this.sentPic.keys()) {
      if (!this.online.has(pid)) this.sentPic.delete(pid);
    }
    super.broadcastNow();
  }

  protected override commit(next: L.Game, opts?: { urgent?: boolean }): void {
    super.commit(next, opts);
    this.show();
  }

  protected override receive(pid: string, raw: unknown): void {
    const before = this.game;
    super.receive(pid, raw);
    if (this.game && this.game !== before) this.tick();
  }

  override async start(): Promise<void> {
    let g = this.game;
    if (!g || g.phase !== 'lobby') return;
    if (g.settings.source === 'photos' && !albums.loaded) {
      const gen = this.photoGen;
      await albums.load();
      g = this.game;
      if (gen !== this.photoGen || !g || g.phase !== 'lobby' || g.settings.source !== 'photos') return;
    }
    if (!this.startGate.allow(L.scoredPlayers(g), this.online)) return;
    const items = itemsFor(g.settings);
    const next = L.prepareStart(g, items);
    const started = L.start(next, items, Date.now());
    if (started !== next) this.commit(started, { urgent: true });
  }

  sharpen(): void {
    const g = this.game;
    if (!g) return;
    this.commit(L.sharpen(g, Date.now()), { urgent: true });
  }

  revealAnswer(): void {
    const g = this.game;
    if (!g) return;
    this.commit(L.revealAnswer(g, Date.now()), { urgent: true });
  }

  override kick(pid: string): void {
    super.kick(pid);
    this.tick();
  }

  override rematch(): void {
    if (this.game?.phase === 'over') super.rematch();
  }

  override close(): void {
    this.photoGen++;
    super.close();
    this.sentPic.clear();
    this.show();
  }
}

export const host = new Session();
