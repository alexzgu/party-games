// The newest update, for the main menu's "New" strip. Kept apart from the list itself (news.ts),
// which loads with the What's new page, so the app starts without it.
import { gameName } from '../app.config';
import { load, save } from './storage';

export const NEWS = {
  /** The id of the first entry in news.ts; news.test.ts keeps the two the same. */
  id: '2026-12-25',
  /** What the strip says after "New:", a few words. */
  teaser: `${gameName('cross')} + 2-player ${gameName('snake')}`,
};

const KEY = 'news:seen';

export const markNewsSeen = (): void => save(KEY, NEWS.id);

/**
 * Whether the main menu points at the newest update: only for someone who has played here before.
 * On a first visit everything is new, so today's update counts as seen.
 */
export function newsWaiting(playedBefore: boolean): boolean {
  if (load<string>(KEY, '') === NEWS.id) return false;
  if (!playedBefore) markNewsSeen();
  return playedBefore;
}
