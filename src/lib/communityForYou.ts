// Loads a game's "For you" list: the whole catalog, ranked against this phone's packs and skips
// (communityRank.ts). Ranked once, when it loads: an import or a skip marks its row and never moves
// the others, and Back or a reload finds the same order (communityCache.ts keeps it).
import type { PackGameId } from '../app.config';
import { listingKey, type Listing } from './communityCache';
import { isSkipped } from './communityMarks.svelte';
import { rankForYou } from './communityRank';
import { getCatalog, knownItems, ownedIds, type Got } from './library';

/** Where the list is kept; a search looks through this one list, so it is the same for every search. */
export const forYouKey = (game: PackGameId): string => listingKey(game, '', 'foryou');

export async function loadForYou(game: PackGameId, signal?: AbortSignal): Promise<Got<{ listing: Listing }>> {
  const [r, known] = await Promise.all([getCatalog(game, signal), knownItems(game)]);
  if (!r.ok) return r;
  const ranked = rankForYou({ packs: r.packs, owned: ownedIds(game), skipped: (id) => isSkipped(game, id), known });
  return { ok: true, listing: { ...ranked, more: r.more, page: 1 } };
}
