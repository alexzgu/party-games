import { record } from '../../lib/history';
import type { Card, Suit } from '../../lib/cards/deck';
import { TableSession } from '../../lib/room/table-session.svelte';
import { eightsBrain } from './bot';
import * as L from './logic';
import { readToHost, type ToHost } from './protocol';
import { view, type View } from './view';
import * as store from './store';

type MoveMsg = Exclude<ToHost, { t: 'host' }>;

/** Records a History entry: each player's points, highest first. */
function recordHistory(g: L.Game, finished: boolean) {
  if (!g.roster.length) return;
  const scores = L.standings(g).map((p) => ({ name: p.name, score: L.total(g, p.pid) }));
  const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  const mode = g.settings.target === 0 ? 'Single hand' : `First to ${g.settings.target} pts`;
  const details = [
    `${g.scored} ${g.scored === 1 ? 'deal' : 'deals'} played · ${mode}${g.settings.specials ? ' · Action cards on' : ''}.`,
  ];
  record({
    game: 'eights',
    title: top.join(' & ') + (finished ? ' won' : ' led'),
    finished,
    scores,
    packs: [],
    details,
  });
}

export class HostSession extends TableSession<L.Game, L.Settings, View, MoveMsg> {
  constructor() {
    super({
      gameId: 'eights',
      brain: eightsBrain,
      store,
      logic: {
        nameMax: L.NAME_MAX,
        newGame: L.newGame,
        afterReload: L.afterReload,
        isActive: L.isActive,
        join: L.join,
        leave: L.leave,
        kick: L.kick,
        canStart: L.canStart,
        start: L.start,
        pause: L.pause,
        resume: L.resume,
        step: L.step,
        tick: L.tick,
        rematch: L.rematch,
        quiet: L.quiet,
      },
      view,
      readToHost,
      applyMove: (g, pid, m, now) => {
        if (m.t === 'play') return L.play(g, pid, m.at, m.card, m.suit, now);
        if (m.t === 'draw') return L.draw(g, pid, m.at, now);
        return L.pass(g, pid, m.at, now);
      },
      history: recordHistory,
    });
  }

  playLocal(at: number, card: Card, suit?: Suit): void {
    this.sendLocal(suit !== undefined ? { t: 'play', at, card, suit } : { t: 'play', at, card });
  }

  drawLocal(at: number): void {
    this.sendLocal({ t: 'draw', at });
  }

  passLocal(at: number): void {
    this.sendLocal({ t: 'pass', at });
  }
}

export const host = new HostSession();
