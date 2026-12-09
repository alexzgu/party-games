// Shared room role helpers: oldest active human player is the host (automatic succession when
// they leave), and spectators (0 or more) watch the table view without taking a player seat.
import { isBot } from './bots';

/** Sentinel name sent by a spectator joining via PhoneLink; never shown as a player name. */
export const SPECTATOR_JOIN_NAME = '👀';

/** True when a join hello is requesting a read-only spectator slot instead of a player seat. */
export const isSpectatorJoin = (name: string): boolean => name.trim() === SPECTATOR_JOIN_NAME;

/** Oldest eligible online human, falling back to the oldest eligible human if nobody is online. */
export function leaderPid(
  players: readonly { pid: string }[],
  kicked: readonly string[],
  botCheck: (pid: string) => boolean = isBot,
  online?: ReadonlySet<string>,
): string | null {
  let fallback: string | null = null;
  for (const { pid } of players) {
    if (kicked.includes(pid) || botCheck(pid)) continue;
    if (!online || online.has(pid)) return pid;
    fallback ??= pid;
  }
  return fallback;
}
