import type { PhoneView } from './view';

export function phaseLabel(v: PhoneView): string {
  if (v.phase === 'draw' && !v.drawPrompt) return 'Waiting for drawings';
  if (v.phase === 'reveal' && v.you.isAuthor) return 'Your drawing is up';
  if (v.phase === 'reveal' && v.you.solved) return 'You got it!';
  return {
    lobby: 'Lobby', draw: 'Draw your secret word', reveal: 'Guess the picture',
    roundEnd: 'The answer was', over: 'Final standings',
  }[v.phase];
}

export const progress = (v: PhoneView): string => v.round ? `Round ${v.round} of ${v.rounds}` : '';
