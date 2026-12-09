import { record } from '../../lib/history';
import type { Card } from '../../lib/cards/deck';
import { TableSession } from '../../lib/room/table-session.svelte';
import { big2Brain } from './bot';
import * as L from './logic';
import { readToHost, type ToHost } from './protocol';
import { view, type View } from './view';
import * as store from './store';

type MoveMsg = Exclude<ToHost, { t: 'host' }>;

/** One History entry: each player's penalty points, fewest first. */
function recordHistory(g: L.Game, finished: boolean) {
  if (!g.roster.length) return;
  const scores = L.standings(g).map((p) => ({ name: p.name, score: L.total(g, p.pid) }));
  const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  const details = [`${g.scored} of ${g.settings.deals} ${g.settings.deals === 1 ? 'deal' : 'deals'} played; fewest points wins.`];
  record({ game: 'big2', title: top.join(' & ') + (finished ? ' won' : ' led'), finished, scores, packs: [], details });
}

export class HostSession extends TableSession<L.Game, L.Settings, View, MoveMsg> {
  constructor() {
    super({
      gameId: 'big2',
      brain: big2Brain,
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
      applyMove: (g, pid, m, now) => (m.t === 'play' ? L.play(g, pid, m.at, m.cards, now) : L.pass(g, pid, m.at, now)),
      history: recordHistory,
    });
  }

  playLocal(at: number, cards: readonly Card[]): void {
    this.sendLocal({ t: 'play', at, cards: [...cards] });
  }

  passLocal(at: number): void {
    this.sendLocal({ t: 'pass', at });
  }
}

export const host = new HostSession();
