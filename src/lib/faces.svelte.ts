// The emoji players picked. This phone's own is saved here and goes to a room with its hello; the
// host screen tells every phone in the room who picked what (host-link). In a one-phone game a
// picked emoji is remembered by the player's name, for the next time that name plays.
import { autoFace, isFace } from './faces';
import { nameKey } from './room/names';
import { load, save } from './storage';
import { getUsername } from './username';

const OWN = 'face';
const NAMED = 'faces';
/** Names remembered on one phone, the oldest forgotten first. */
export const NAMED_MAX = 80;
/** Players in a room whose emoji a phone reads, at most. */
const ROOM_MAX = 64;

export type RoomFaces = [name: string, face: string][];

const readNamed = (): RoomFaces => {
  const x = load<unknown>(NAMED, []);
  return Array.isArray(x) ? x.filter((e): e is [string, string] => Array.isArray(e) && typeof e[0] === 'string' && isFace(e[1])).slice(-NAMED_MAX) : [];
};
const readOwn = (): string => { const x = load<unknown>(OWN, ''); return isFace(x) ? x : ''; };

let own = $state(readOwn());
let named = $state.raw<ReadonlyMap<string, string>>(new Map(readNamed()));
/** What the room this page is in says; null outside a room. */
let room = $state.raw<ReadonlyMap<string, string> | null>(null);

/** The emoji picked for this phone's player, '' while it follows the name. */
export const ownFace = (): string => own;
export function setOwnFace(face: string): void {
  own = isFace(face) ? face : '';
  save(OWN, own);
}
/** The emoji this phone's player has under `name`. */
export const myFace = (name: string): string => own || autoFace(name);

/** Remembers the emoji picked for a name in a one-phone game ('': back to the automatic one). */
export function setFace(name: string, face: string): void {
  const next = new Map(named);
  next.delete(nameKey(name));
  if (isFace(face)) next.set(nameKey(name), face);
  named = new Map([...next].slice(-NAMED_MAX));
  save(NAMED, [...named]);
}
/** The emoji picked for a name on this phone, if any. */
export const pickedFace = (name: string): string =>
  named.get(nameKey(name)) ?? (own && nameKey(getUsername()) === nameKey(name) ? own : '');

/** What the host screen says players picked, or null when the page is in no room. Read as anyone's words: only names with a real emoji count. */
export function showRoomFaces(list: unknown): void {
  if (list === null) { room = null; return; }
  const ok = Array.isArray(list) ? list.slice(0, ROOM_MAX) : [];
  room = new Map(ok.flatMap((e): RoomFaces => (Array.isArray(e) && typeof e[0] === 'string' && e[0].length <= 200 && isFace(e[1]) ? [[nameKey(e[0]), e[1]]] : [])));
}

/** The emoji to show beside a player's name. */
export const faceOf = (name: string): string => (room ? room.get(nameKey(name)) : pickedFace(name)) || autoFace(name);
