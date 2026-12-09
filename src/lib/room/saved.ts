// A host screen's saved game, with its room's id written into the same record: the seats' keys
// (seats.ts) are trusted only when their own record names that room, so a game saved late by a
// forgotten tab never meets another room's keys. The games themselves never see the id.
import { load, remove, trySave } from '../storage';

/** `room`: the id of the room the game was saved in; empty without one, or without a game. */
export interface Saved<G> { game: G | null; room: string }

/** Saved game plus the host device's local seat pid, when the host is also playing. */
export interface SavedWithLocal<G> extends Saved<G> { localPid: string | null }

/** Read in one go, so the id is always this game's; `valid`: the game, or null for an older shape. */
export function loadSaved<G>(key: string, valid: (x: unknown) => G | null): Saved<G> {
  const s = load<unknown>(key, null);
  if (!s || typeof s !== 'object') return { game: null, room: '' };
  const { room, ...rest } = s as { room?: unknown };
  const game = valid(rest);
  return { game, room: game && typeof room === 'string' ? room : '' };
}

/** Read a saved game with its room id and optional local seat pid (stripped before validation). */
export function loadSavedLocal<G>(key: string, valid: (x: unknown) => G | null): SavedWithLocal<G> {
  let localPid: string | null = null;
  const saved = loadSaved(key, (raw) => {
    const { localPid: pid, ...game } = raw as { localPid?: unknown };
    localPid = typeof pid === 'string' ? pid : null;
    return valid(game);
  });
  return { ...saved, localPid: saved.game ? localPid : null };
}

/** Whether it was stored (or, without a game, removed). */
export const keepGame = (key: string, g: object | null, room: string): boolean => (g ? trySave(key, { ...g, room }) : (remove(key), true));

/** Save (or remove) a game along with its room id and optional local seat pid. */
export const keepGameLocal = (key: string, g: object | null, room: string, localPid: string | null): boolean =>
  keepGame(key, g && { ...g, localPid }, room);
