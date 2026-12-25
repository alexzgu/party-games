import { record } from '../../lib/history';
import { TableSession } from '../../lib/room/table-session.svelte';
import { holdemBrain } from './bot';
import * as L from './logic';
import { readToHost, type BetMsg } from './protocol';
import { view, type View } from './view';
import * as store from './store';

function recordHistory(g: L.Game, finished: boolean) {
  if (!g.roster.length) return;
  const scores = L.standings(g).map((p) => ({ name: p.name, score: L.stack(g, p.pid) }));
  const top = scores.filter((s) => s.score === scores[0]?.score).map((s) => s.name);
  const details = [`${g.handNum} ${g.handNum === 1 ? 'hand' : 'hands'} played; blinds ended at ${L.blindAt(g.settings, g.handNum)}/${L.blindAt(g.settings, g.handNum) * 2}.`];
  record({ game: 'holdem', title: top.join(' & ') + (finished ? ' won' : ' led'), finished, scores, packs: [], details });
}

export class HostSession extends TableSession<L.Game, L.Settings, View, BetMsg> {
  constructor() {
    super({
      gameId: 'holdem',
      brain: holdemBrain,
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
        const move: L.Move = m.t === 'raise' ? { t: 'raise', to: m.to } : { t: m.t };
        return L.act(g, pid, m.at, move, now);
      },
      history: recordHistory,
    });
  }

  actLocal(msg: BetMsg): void {
    this.sendLocal(msg);
  }
}

export const host = new HostSession();
