// A room outlives the device that runs it. While a room is open its host keeps the next two players
// in line (the oldest here, never a bot or a watcher) stocked with a spare of the room: the saved
// game, its seats' keys and its drawings. When the host's device goes quiet, or passes the room on,
// the first of them opens the same room from that spare, under the same code; everyone's phone
// finds it there by itself. The old host, back later, finds the room taken and joins as a player.
import { bigStore } from '../bigStore';
import { load, remove, save, trySave } from '../storage';
import { isBot } from './bots';
import { isCode, newPid } from './code';
import { adoptRoomToken, isRoomToken } from './directory';

type Dict = Record<string, unknown>;
export interface Spare { rank: number; game: Dict; seats: Dict; art: Dict; token?: string }
export interface Me { pid: string; name: string }

/**
 * How long a room is gone before the first in line takes it over, and how much longer the second waits
 * (ms). Gone: the online service says nobody runs it. A room that only does not answer gets longer: it
 * may be this phone's own line that is down.
 */
export const QUIET_MS = 15_000;
export const SILENT_MS = 40_000;
export const NEXT_MS = 30_000;
/** Fallback timeout (ms) for voluntary host handover when the successor never sends `{ t: 'took' }`. */
export const PASS_TIMEOUT_MS = 3_000;
const IN_LINE = 2;

const isDict = (x: unknown): x is Dict => typeof x === 'object' && x !== null && !Array.isArray(x);
const rows = (game: Dict): Me[] => (Array.isArray(game.players) ? game.players.filter((p): p is Me => isDict(p) && typeof p.pid === 'string' && typeof p.name === 'string') : []);

/** Who gets the room if this device goes, first first. */
export const inLine = (game: Dict, here: (pid: string) => boolean): string[] =>
  rows(game).map((p) => p.pid).filter((pid) => !isBot(pid) && here(pid)).slice(0, IN_LINE);

/** The room as this device has it saved now, or null without one. */
export function savedRoom(game: string): Pick<Spare, 'game' | 'seats'> | null {
  const g = load<unknown>(`${game}:host`, null), seats = load<unknown>(`${game}:seats`, null);
  return isDict(g) && isDict(seats) && typeof g.room === 'string' && g.room === seats.room ? { game: g, seats } : null;
}

/** A spare off the link, or null for anything else. */
export function readSpare(m: Dict): Omit<Spare, 'art'> | null {
  if (!(isDict(m.game) && isDict(m.seats) && typeof m.game.code === 'string' && isCode(m.game.code) && typeof m.game.room === 'string' && m.game.room === m.seats.room
    && Number.isInteger(m.rank))) return null;
  const token = isRoomToken(m.token) ? m.token : undefined;
  return { rank: m.rank as number, game: m.game, seats: m.seats, ...(token ? { token } : {}) };
}

/** The room last settled in here, and the mark its phones are welcomed with, so they know its host is another one now. */
export const settled = { room: '', by: '' };

/** Whether this device is itself in the middle of another room of this game, which a hand-over would write over. */
export function busy(game: string, room: unknown): boolean {
  const own = load<unknown>(`${game}:host`, null);
  return isDict(own) && own.room !== room && own.phase !== 'lobby' && own.phase !== 'over';
}

/** Where a drawing game keeps its drawings (its store.ts), in its own shape. */
const ART: Record<string, { key: string; as: (art: Dict, room: string) => unknown }> = {
  brawl: { key: 'brawl:art', as: (art) => art },
  sketch: { key: 'sketch:drawings', as: (art, room) => ({ room, art }) },
};

/** Saves the spare as this device's own room, with `pid` playing on it: opening the host's page then goes on from there. */
export async function settleIn(game: string, pid: string, spare: Spare): Promise<boolean> {
  const name = rows(spare.game).find((p) => p.pid === pid)?.name;
  if (name === undefined || busy(game, spare.game.room)) return false;
  // The card tables and vote games keep the host's own seat in the game's record, the others beside it (hostSeat.svelte.ts).
  const own = 'localPid' in spare.game;
  if (!trySave(`${game}:seats`, spare.seats) || !trySave(`${game}:host`, { ...spare.game, ...(own ? { localPid: pid } : {}) })) {
    remove(`${game}:host`);
    remove(`${game}:seats`);
    return false;
  }
  if (!own) save(`${game}:here`, { pid, name, on: true });
  if (spare.token && typeof spare.game.code === 'string') adoptRoomToken(spare.game.code, spare.token);
  const art = ART[game];
  if (art) await bigStore.set(art.key, art.as(spare.art, spare.game.room as string));
  settled.room = spare.game.room as string;
  settled.by = newPid();
  return true;
}
