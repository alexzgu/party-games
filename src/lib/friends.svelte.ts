// The one player list of the pass-the-phone games (friends.ts holds the rules), saved on every change.
import { follow, missing, OLD_LISTS, readFriends, type Friends } from './friends';
import { load, save } from './storage';

const KEY = 'friends';
const read = (): Friends => readFriends(load<unknown>(KEY, null), OLD_LISTS.map((k) => load<unknown>(k, null)));

let friends = $state.raw<Friends>(read());

function keep(next: Friends): void {
  friends = next;
  save(KEY, next);
}

/** Who is playing, for a new game's list. Read afresh: another tab may have changed it. */
export function friendsNow(): string[] {
  friends = read();
  return [...friends.now];
}

/** Who can join `names` with a tap. */
export const friendsMissing = (names: readonly string[]): string[] => missing(friends, names);

/** Forgets everyone not on the list. */
export const forgetAway = (): void => keep({ ...friends, away: [] });

/** For a setup page that opened with `start`: hand it the list whenever it changes, and the friends follow. */
export function friendsFollow(start: readonly string[]): (names: readonly string[]) => void {
  let last = [...start];
  return (names) => {
    if (names.length === last.length && names.every((n, i) => n === last[i])) return;
    keep(follow(friends, last, names));
    last = [...names];
  };
}
