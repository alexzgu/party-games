import { record } from '../../lib/history';
import { rankPlural, type Rank } from '../../lib/cards/deck';
import { TableSession } from '../../lib/room/table-session.svelte';
import { fishBrain } from './bot';
import * as L from './logic';
import { readToHost, type ToHost } from './protocol';
import { view, type View } from './view';
import * as store from './store';

type MoveMsg = Exclude<ToHost, { t: 'host' }>;

/** One History entry: the books each player laid down. */
function recordHistory(g: L.Game, finished: boolean) {
  if (!g.seats.length) return;
  const books = (pid: string) => g.books[pid] ?? [];
  const scores = L.standings(g).map((p) => ({ name: p.name, score: books(p.pid).length }));
  const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  const details = g.seats.map((pid) => {
    const name = g.players.find((p) => p.pid === pid)?.name ?? '';
    const laid = books(pid);
    return `${name}: ${laid.length ? laid.map(rankPlural).join(', ') : 'no books'}`;
  });
  record({ game: 'fish', title: top.join(' & ') + (finished ? ' won' : ' led'), finished, scores, packs: [], details });
}

export class HostSession extends TableSession<L.Game, L.Settings, View, MoveMsg> {
  constructor() {
    super({
      gameId: 'fish',
      brain: fishBrain,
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
      applyMove: (g, pid, m, now) => L.ask(g, pid, m.at, m.to, m.rank, now),
      history: recordHistory,
    });
  }

  askLocal(at: number, to: string, rank: Rank): void {
    this.sendLocal({ t: 'ask', at, to, rank });
  }
}

export const host = new HostSession();
