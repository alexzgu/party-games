// Home screen game grouping: puts the main one-phone favorites up front, followed by
// More One-Phone Games, Group Games (own devices), Card Games (own devices) and the arcade games.
import type { GameId, GameInfo } from '../app.config';

export interface HomeGroup {
  id: 'featured' | 'one-phone' | 'group' | 'cards' | 'arcade';
  /** Heading shown above the group; empty for the featured games right at the top. */
  title: string;
  /** Short helper note under the heading (e.g. own-device note for Group/Card games). */
  note?: string;
  games: GameInfo[];
}

const FEATURED_IDS: readonly GameId[] = ['forehead', 'dial', 'gibberish'];
const ARCADE_IDS: readonly GameId[] = ['snake', 'cross', 'sweet', 'pong', 'solitaire'];

/** Splits `games` into the Home screen sections, preserving their order within each section. */
export function homeGroups(games: readonly GameInfo[]): HomeGroup[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  const featured = FEATURED_IDS.map((id) => byId.get(id)).filter((g): g is GameInfo => !!g);
  const featuredSet = new Set(featured.map((g) => g.id));

  const onePhone: GameInfo[] = [];
  const group: GameInfo[] = [];
  const cards: GameInfo[] = [];
  const arcade: GameInfo[] = [];

  for (const g of games) {
    if (featuredSet.has(g.id)) continue;
    if (ARCADE_IDS.includes(g.id)) arcade.push(g);
    else if (g.tags.includes('Cards')) cards.push(g);
    else if (g.tags.includes('Own phones') && !g.tags.includes('One phone')) group.push(g);
    else onePhone.push(g);
  }

  const groups: HomeGroup[] = [
    { id: 'featured', title: '', games: featured },
    { id: 'one-phone', title: 'More One-Phone Games', note: 'Pass one phone around the room', games: onePhone },
    { id: 'group', title: 'Group Games', note: 'Everyone plays on their own device', games: group },
    { id: 'cards', title: 'Card Games', note: 'Everyone plays on their own device', games: cards },
    { id: 'arcade', title: 'Arcade Games', note: 'Alone, or two of you', games: arcade },
  ];
  return groups.filter((sec) => sec.games.length > 0);
}
