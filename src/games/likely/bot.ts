// Most Likely To's bot brain (simple, *house*): taps a player in the game at random (itself
// included) after a short random delay, once a prompt. It sees only its own phone's view.
import { quick, type Brain } from '../../lib/room/bots';
import type { View } from './view';

export const likelyBrain = (): Brain<View> => ({
  decide({ view: v, me, left, rand }) {
    if (v.phase !== 'vote' || !v.prompt || v.mine !== undefined || !v.players.some((p) => p.pid === me)) return null;
    const to = v.players[Math.floor(rand() * v.players.length)].pid;
    return { key: `vote:${v.at}`, wait: quick(rand, left), act: () => [{ t: 'vote', at: v.at, n: v.n, to }] };
  },
});
