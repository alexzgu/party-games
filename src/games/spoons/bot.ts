import type { Brain } from '../../lib/room/bots';
import { autoPick } from './logic';
import type { Move } from './protocol';
import type { PlayerView } from './view';

export const spoonsBrain = (): Brain<PlayerView> => ({
  decide({ view: v, rand }) {
    if (v.paused || !v.you) return null;
    const { hand, canOpen, picked, grabbed } = v.you;
    let move: Move;
    let wait: number;
    let job: string;
    if (v.phase === 'passing' && canOpen) {
      move = { t: 'grab', deal: v.deal, open: true };
      wait = 350 + Math.round(rand() * 450);
      job = 'open';
    } else if (v.phase === 'passing' && picked === null && hand.length) {
      move = { t: 'pass', deal: v.deal, beat: v.beat, card: String(autoPick(hand)) };
      wait = 600 + Math.round(rand() * 800);
      job = 'pass';
    } else if (v.phase === 'grab' && !grabbed) {
      move = { t: 'grab', deal: v.deal, open: false };
      wait = 450 + Math.round(rand() * 1050);
      job = 'grab';
    } else return null;
    return { key: `${v.id}:${v.round}:${v.deal}:${v.beat}:${job}`, wait, act: () => [move] };
  },
});
