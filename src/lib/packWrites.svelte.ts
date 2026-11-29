// How many pack writes this tab has made: content.ts counts each, so whatever compares the pack
// on screen with the one saved (shareWait.ts) reads storage again after every save.
let writes = $state(0);

/** The count, read reactively. */
export const packWrites = (): number => writes;

/** A pack store wrote to storage. */
export function packWrote(): void {
  writes++;
}
