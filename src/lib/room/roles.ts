// Shared room role helpers: the host is the player on the device that runs the room, or, when that
// one only watches, the oldest active human player; and spectators (0 or more) watch the table view without taking a player seat.
import { isBot } from './bots';

/** Sentinel name sent by a spectator joining via PhoneLink; never shown as a player name. */
export const SPECTATOR_JOIN_NAME = '👀';

/** True when a join hello is requesting a read-only spectator slot instead of a player seat. */
export const isSpectatorJoin = (name: string): boolean => name.trim() === SPECTATOR_JOIN_NAME;

/** Players on this very device in a room it runs (host-link.svelte.ts); ids are never shared between rooms. */
export const running = new Set<string>();

/** The player on the device that runs the room, else the oldest eligible online human, falling back to the oldest eligible human if nobody is online. */
export function leaderPid(
  players: readonly { pid: string }[],
  kicked: readonly string[],
  botCheck: (pid: string) => boolean = isBot,
  online?: ReadonlySet<string>,
): string | null {
  const own = players.find(({ pid }) => running.has(pid) && !kicked.includes(pid) && !botCheck(pid));
  if (own) return own.pid;
  let fallback: string | null = null;
  for (const { pid } of players) {
    if (kicked.includes(pid) || botCheck(pid)) continue;
    if (!online || online.has(pid)) return pid;
    fallback ??= pid;
  }
  return fallback;
}

/** The same, but nobody when no human is here. */
export function leaderHere(players: readonly { pid: string }[], online: ReadonlySet<string>): string | null {
  const pid = leaderPid(players, [], undefined, online);
  return pid && online.has(pid) ? pid : null;
}
