// Bad Hand's bot brain (simple, *house*): plays random cards (two, in order, on a two-blank
// prompt; a short typed line on a blank card); as judge shows each answer large for about 3 s,
// then picks one at random; votes at random, never for its own answer. It sees only its own
// phone's view.
import { pickOne, quick, type Brain } from '../../lib/room/bots';
import { shuffle } from '../../lib/random';
import type { View } from './view';

const BLANK_LINES = ['A surprise tax audit', 'My emotional support goose', 'Whatever is in the fridge', 'Free wifi', 'A very long voicemail'];
/** How long the judge shows each answer large (*house*). */
const SPOT_MS = 3000;

export const handBrain = (): Brain<View> => ({
  decide({ view: v, me, left, rand, mem }) {
    if (v.phase === 'answer' && v.more && v.hand && v.picks) {
      const n = v.picks, nth = v.played?.length ?? 0;
      if (v.hand.length < n) return null;
      // Another answer or not: decided once per round and answer.
      const enough = `enough:${v.at}:${nth}`;
      if (nth && (mem[enough] ??= rand() < 0.4)) return { key: `done:${v.at}`, wait: quick(rand, left), act: () => [{ t: 'done', at: v.at }] };
      const act = () => {
        const cards = shuffle(v.hand!, rand).slice(0, n);
        return [{ t: 'play', at: v.at, n: nth, cards: cards.map((c) => c.id), texts: cards.map((c) => c.text || pickOne(BLANK_LINES, rand)) }];
      };
      return { key: `play:${v.at}:${nth}`, wait: quick(rand, left), act };
    }
    if (v.phase === 'judge' && v.judges?.includes(me) && !v.progress?.includes(me) && v.answers?.length) {
      // Each answer large in turn, then the pick.
      // With other judges about, the screen is not this one's alone: it just picks.
      const next = v.spotlight === null || v.spotlight === undefined ? 0 : v.spotlight + 1;
      if (v.judges.length === 1 && next < v.answers.length) {
        return { key: `spot:${v.at}:${next}`, wait: next === 0 ? quick(rand, left) : SPOT_MS, act: () => [{ t: 'spot', at: v.at, i: next }] };
      }
      const i = Math.floor(rand() * v.answers.length);
      return { key: `pick:${v.at}`, wait: SPOT_MS, act: () => [{ t: 'pick', at: v.at, i }] };
    }
    if (v.phase === 'vote' && v.canVote && !v.hasVoted && v.answers) {
      const others = v.answers.map((_, i) => i).filter((i) => !v.mine?.includes(i));
      if (!others.length) return null;
      return { key: `vote:${v.at}`, wait: quick(rand, left), act: () => [{ t: 'vote', at: v.at, i: pickOne(others, rand) }] };
    }
    return null;
  },
});
