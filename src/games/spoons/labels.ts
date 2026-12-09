import type { Game, Player } from './state';
import { active } from './state';
import type { PlayerView, View } from './view';

export const SPOONS_LETTERS = 'SPOON';
export const lettersFor = (misses: number): string => SPOONS_LETTERS.slice(0, Math.max(0, misses));

type Standing = { score: number; misses: number };
export const compareStandings = (a: Standing, b: Standing): number => b.score - a.score || a.misses - b.misses;

export const standings = (g: Game): Player[] => active(g).filter((p) => g.roster.includes(p.pid)).sort((a, b) =>
  compareStandings({ score: g.score[a.pid] ?? 0, misses: g.misses[a.pid] ?? 0 },
    { score: g.score[b.pid] ?? 0, misses: g.misses[b.pid] ?? 0 }));

export function roundStatus(v: View | PlayerView): string {
  if (v.paused) return 'Paused';
  switch (v.phase) {
    case 'lobby': return 'Waiting for players';
    case 'passing': {
      const you = 'you' in v ? v.you : undefined;
      return you?.canOpen ? 'Four of a kind! Grab a spoon' :
        you?.picked != null ? 'Card locked' : 'Pick a card to pass';
    }
    case 'grab': return 'Grab a spoon!';
    case 'result': return `Round ${v.round} complete`;
    case 'over': return 'Game over';
  }
}
