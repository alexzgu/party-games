import type { Drawing } from '../../lib/ink';
import type { PictureItem } from '../../lib/pictures/types';
import * as L from './logic';

export const ink: Drawing = [{ c: 0, w: 5, p: [20, 20, 50, 40] }];
export const seats = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
export const photo = (n: number, extra?: Partial<PictureItem>): PictureItem => ({
  id: `private-card-${n}`, answer: `Qzanswer${n}token`, also: [`Qzalias${n}token`], hint: 'From a holiday',
  ref: { kind: 'photo', albumId: `Qzalbum${n}token`, itemId: `Qzitem${n}token` }, ...extra,
});
export const photos = Array.from({ length: 4 }, (_, n) => photo(n));
export function room(source: L.Settings['source'] = 'photos', count = 3, id = 'test-room') {
  let g = L.newGame(id, 'TEST', { ...L.defaultSettings(source), rounds: 4 });
  for (const pid of seats.slice(0, count)) {
    const joined = L.join(g, pid, `Player ${pid.toUpperCase()}`);
    if (!('game' in joined)) throw new Error(joined.error);
    g = joined.game;
  }
  return g;
}
