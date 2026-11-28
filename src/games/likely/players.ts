// Joining, rejoining, leaving and removal (lib/room/seating.ts), as Would You Rather's. A player
// who drops keeps their seat and score; one who leaves or is removed is out: their vote stops
// counting, and so do the votes for them (count.ts reads only players still in the game). One who
// left may come back with their score. Late joiners are seated at once and may vote, and be voted
// for, on the prompt in play.
import * as S from '../../lib/room/seating';
import { MAX_PLAYERS, NAME_MAX, type Game } from './state';

export const join = (g: Game, pid: string, name: string, online: ReadonlySet<string>): S.Joined<Game> =>
  S.join(g, pid, name, online, MAX_PLAYERS, NAME_MAX);

export const kick = (g: Game, pid: string): Game => S.kick(g, pid, (x) => x);

/** "Leave room": gone from the lobby; mid-game out like a removed player, but free to come back with their score. */
export const leave = (g: Game, pid: string): Game => S.leave(g, pid, (x) => x);
