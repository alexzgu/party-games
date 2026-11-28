// Where a game's "Make a pack" screen is: the address Add pack -> New opens. Don't Say It makes a
// new pack in its pack editor; every other game has `/<game>/make`.
import type { PackGameId } from '../app.config';

const MAKER: Partial<Record<PackGameId, string>> = { taboo: '/taboo/new' };

/** The address of `game`'s "Make a pack" screen. */
export const makePath = (game: PackGameId): string => MAKER[game] ?? `/${game}/make`;
