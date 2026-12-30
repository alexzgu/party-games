// Joining, rejoining, leaving and removal (lib/room/seating.ts).
import * as S from '../../lib/room/seating';
import { out } from './round';
import { MAX_PLAYERS, NAME_MAX, type Game } from './state';

export const join = (g: Game, pid: string, name: string, online: ReadonlySet<string>): S.Joined<Game> =>
  S.join(g, pid, name, online, MAX_PLAYERS, NAME_MAX);

export const kick = (g: Game, pid: string, now: number): Game => S.kick(g, pid, (x) => out(x, pid, now));

export const leave = (g: Game, pid: string, now: number): Game => S.leave(g, pid, (x) => out(x, pid, now));
