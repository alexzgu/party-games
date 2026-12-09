import type { Card } from '../../lib/cards/deck';
import { record } from '../../lib/history';
import { TableSession } from '../../lib/room/table-session.svelte';
import { spoonsBrain } from './bot';
import { compareStandings, standings } from './labels';
import * as L from './logic';
import { readToHost, type Move } from './protocol';
import { view, type PlayerView } from './view';
import * as store from './store';

function recordHistory(g: L.Game, finished: boolean) {
  if (!g.roster.length) return;
  const ranked = standings(g);
  const scores = ranked.map((p) => ({ name: p.name, score: g.score[p.pid] ?? 0 }));
  const best = ranked[0] ? { score: g.score[ranked[0].pid] ?? 0, misses: g.misses[ranked[0].pid] ?? 0 } : null;
  const top = best
    ? ranked.filter((p) => compareStandings({ score: g.score[p.pid] ?? 0, misses: g.misses[p.pid] ?? 0 }, best) === 0).map((p) => p.name)
    : [];
  const details = [`${g.round} ${g.round === 1 ? 'round' : 'rounds'} · ${g.settings.speed === 'chill' ? 'Chill' : 'Normal'} pace.`];
  record({ game: 'spoons', title: top.join(' & ') + (finished ? ' won' : ' led'), finished, scores, packs: [], details });
}

export class HostSession extends TableSession<L.Game, L.Settings, PlayerView, Move> {
  constructor() {
    let self: HostSession | undefined;
    super({
      gameId: 'spoons',
      brain: spoonsBrain,
      store,
      get coalesce() {
        const phase = self?.game?.phase;
        return phase === 'passing' || phase === 'grab';
      },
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
      applyMove: (g, pid, m, now) => L.act(g, pid, m, now),
      history: recordHistory,
    });
    self = this;
  }

  passLocal(card: Card | string, deal?: number, beat?: number): void {
    const g = this.game;
    if (!g || g.phase !== 'passing') return;
    this.sendLocal({ t: 'pass', deal: deal ?? g.deal, beat: beat ?? g.beat, card: String(card) });
  }

  grabLocal(open?: boolean, dt?: number, deal?: number): void {
    const g = this.game;
    if (!g || (g.phase !== 'passing' && g.phase !== 'grab')) return;
    const isOpen = open ?? g.phase === 'passing';
    const d = deal ?? g.deal;
    this.sendLocal(dt === undefined ? { t: 'grab', deal: d, open: isOpen } : { t: 'grab', deal: d, open: isOpen, dt });
  }
}

export const host = new HostSession();
