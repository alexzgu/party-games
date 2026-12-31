// Home screen game grouping: puts the main one-phone favorites up front, followed by
// More One-Phone Games, Group Games (own devices, including dual-mode group hits),
// Card Games (own devices) and Solo & 2-Player games.
import type { GameId, GameInfo } from '../app.config';
import { GAME_META } from './registry';

export interface HomeGroup {
  id: 'featured' | 'one-phone' | 'group' | 'cards' | 'solo';
  /** Heading shown above the group; empty for the featured games right at the top. */
  title: string;
  /** Short helper note under the heading (e.g. own-device note for Group/Card games). */
  note?: string;
  games: GameInfo[];
}

const FEATURED_IDS: readonly GameId[] = ['forehead', 'dial', 'gibberish'];

/** Splits `games` into the Home screen sections, preserving their order within each section. */
export function homeGroups(games: readonly GameInfo[]): HomeGroup[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  const featured = FEATURED_IDS.map((id) => byId.get(id)).filter((g): g is GameInfo => !!g);
  const featuredSet = new Set(featured.map((g) => g.id));

  const onePhone: GameInfo[] = [];
  const group: GameInfo[] = [];
  const cards: GameInfo[] = [];
  const solo: GameInfo[] = [];

  for (const g of games) {
    if (featuredSet.has(g.id)) continue;
    const { topology } = GAME_META[g.id];
    if (topology === 'duet' || topology === 'arcade') solo.push(g);
    else if (topology === 'card-room') cards.push(g);
    else if (topology === 'room') group.push(g);
    else onePhone.push(g);
  }

  const groups: HomeGroup[] = [
    { id: 'featured', title: '', games: featured },
    { id: 'one-phone', title: 'More One-Phone Games', note: 'Pass one phone around the room', games: onePhone },
    { id: 'group', title: 'Group Games', note: 'Everyone plays on their own device (a few work on one phone too)', games: group },
    { id: 'cards', title: 'Card Games', note: 'Everyone plays on their own device', games: cards },
    { id: 'solo', title: 'Solo & 2-Player', note: 'Alone, or two of you', games: solo },
  ];
  return groups.filter((sec) => sec.games.length > 0);
}
