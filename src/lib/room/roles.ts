// Shared room role helpers: oldest active human player is the host (automatic succession when
// they leave), and spectators (0 or more) watch the table view without taking a player seat.
import { isBot } from './bots';

/** Sentinel name sent by a spectator joining via PhoneLink; never shown as a player name. */
export const SPECTATOR_JOIN_NAME = '👀';

/** True when a join hello is requesting a read-only spectator slot instead of a player seat. */
export const isSpectatorJoin = (name: string): boolean => name.trim() === SPECTATOR_JOIN_NAME;

/**
 * The current host's player id: the oldest (first-joined) active human player still in the room,
 * or null when no active human players remain. When the current host leaves or is removed, this
 * automatically advances to the oldest remaining player.
 */
export function leaderPid(
  players: readonly { pid: string }[],
  kicked: readonly string[],
  botCheck: (pid: string) => boolean = isBot,
): string | null {
  for (const p of players) {
    if (!kicked.includes(p.pid) && !botCheck(p.pid)) return p.pid;
  }
  return null;
}
