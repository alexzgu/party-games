// Why a pack editor's Share waits: the editor holds something not in storage. Share sends the
// pack as saved, so it waits while an edit or add form holds anything (closed by saving it or
// discarding it) and while the pack on screen (its name field and all) differs from the one
// saved. A save that found no room leaves its change on screen or in its form, so Share waits
// until a save stores that change or the player discards it or the pack is shown as saved again;
// a later save of something else (a rename) stores only that, and Share still waits. Derived from
// what is on screen and in storage, never from a flag a save sets and another clears.
import type { PackGameId } from '../app.config';
import { madeFromRequest, neutralDescription } from './packTypes';
import { NO_ROOM, ownPack, packParts, type AnyPack } from './packfile';
import { packWrites } from './packWrites.svelte';

/** Nothing to wait for; an edit is open or the screen differs from storage; the same after a save found no room. */
export type ShareWait = '' | 'editing' | 'noRoom';

/** What a disabled Share says in its tip while an edit is open. */
export const FINISH_EDITING = 'Finish editing first.';

/** What the line under a waiting Share says once the player asked to share during an edit. */
export const FINISH_THEN_SHARE = 'Finish editing first, then tap Share.';

/** What of a pack the editor shows and storage keeps (a description made from the request is stored as the neutral one). */
const print = (game: PackGameId, p: AnyPack): string =>
  JSON.stringify([p.name, madeFromRequest(p.blurb) ? neutralDescription(game) : p.blurb, packParts(game, p)]);

/**
 * Why Share waits, from `shown` (the pack as the editor shows it), `stored` (as saved; none: Share
 * is off for it anyway), `editing` (an edit or add form holds something) and `failed` (the last
 * save found no room: only which words it says).
 */
export function shareWait(game: PackGameId, o: { editing: boolean; shown: AnyPack | null | undefined; stored: AnyPack | undefined; failed: boolean }): ShareWait {
  if (!o.shown || !o.stored) return '';
  if (!o.editing && print(game, o.shown) === print(game, o.stored)) return '';
  return o.failed ? 'noRoom' : 'editing';
}

/**
 * What the one line under a waiting Share says: a save that found no room, always; an open edit,
 * only once the player asked to share (`asked`: tapped the waiting button, or said the magic words
 * during the edit), so nothing appears while they type. Nothing is ever sent by itself once the
 * wait ends: the player taps Share again, with the line in view.
 */
export function waitNote(waiting: ShareWait, asked: boolean): string {
  if (waiting === 'noRoom') return NO_ROOM;
  return waiting === 'editing' && asked ? FINISH_THEN_SHARE : '';
}

/** `shareWait` against the pack as saved now, read again after every pack write. */
export function shareWaitNow(game: PackGameId, o: { editing: boolean; shown: AnyPack | null | undefined; failed: boolean }): ShareWait {
  void packWrites();
  return shareWait(game, { ...o, stored: o.shown?.id ? ownPack(game, o.shown.id) : undefined });
}
