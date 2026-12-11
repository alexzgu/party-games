const listeners = new Set<(note: string) => void>();

/** Calls `fn` with each note about sharing to show (`libraryNote`); returns the way to stop. */
export function onLibraryNote(fn: (note: string) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Shows a small note about sharing on whatever page the player is (ShareNote.svelte): a failed share, a save that sent nothing, a shared pack's additions waiting for Share changes, where a split put the rest. */
export function libraryNote(note: string): void {
  for (const fn of listeners) fn(note);
}
