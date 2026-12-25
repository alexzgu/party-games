import { pickOne, type Brain } from '../../lib/room/bots';
import { autoPick } from './logic';
import type { Move } from './protocol';
import type { PlayerView } from './view';

/** An easy bot is slower to open and to grab by this much, and one pass in four is any old card. */
const SLOW = 2.2, CARELESS = 0.25;

export const spoonsBrain = (): Brain<PlayerView> => ({
  decide({ view: v, rand, level }) {
    if (v.paused || !v.you) return null;
    const easy = level === 'easy';
    const { hand, canOpen, picked, grabbed } = v.you;
    let move: Move;
    let wait: number;
    let job: string;
    if (v.phase === 'passing' && canOpen) {
      move = { t: 'grab', deal: v.deal, open: true };
      wait = Math.round((350 + Math.round(rand() * 450)) * (easy ? SLOW : 1));
      job = 'open';
    } else if (v.phase === 'passing' && picked === null && hand.length) {
      move = { t: 'pass', deal: v.deal, beat: v.beat, card: String(easy && rand() < CARELESS ? pickOne(hand, rand) : autoPick(hand)) };
      wait = 600 + Math.round(rand() * 800);
      job = 'pass';
    } else if (v.phase === 'grab' && !grabbed) {
      move = { t: 'grab', deal: v.deal, open: false };
      wait = Math.round((450 + Math.round(rand() * 1050)) * (easy ? SLOW : 1));
      job = 'grab';
    } else return null;
    return { key: `${v.id}:${v.round}:${v.deal}:${v.beat}:${job}`, wait, act: () => [move] };
  },
});
