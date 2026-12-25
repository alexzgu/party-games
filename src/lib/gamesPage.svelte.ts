// The Games page's choices on this phone, as Svelte state, saved on every change (gamesView.ts
// holds the rules).
import type { GameId } from '../app.config';
import { markOpened, readState, type GamesState } from './gamesView';
import { load, save } from './storage';

const KEY = 'games:view';

export const gamesPage = $state<GamesState>(readState(load<unknown>(KEY, null)));

/**
 * The opening times the Recent order goes by on screen: taken when the page is opened from the
 * main menu (and when the app starts), so a game just opened never moves the list under the tap,
 * and Back from it finds the list as it was left.
 */
let shownOpened = $state.snapshot(gamesPage.opened);
export const openedForOrder = (): GamesState['opened'] => shownOpened;
/** The Games page opened anew: Recent takes in the games opened since. */
export function freshOrder(): void {
  shownOpened = $state.snapshot(gamesPage.opened);
}

/** Replaces the choices with `next` and keeps them. */
export function setGamesPage(next: GamesState): void {
  Object.assign(gamesPage, next);
  save(KEY, $state.snapshot(gamesPage));
}

/** The categories picked on the main menu: until the app closes, and apart from the Games page's own picks. */
export const homePicks = $state<{ ids: string[] }>({ ids: [] });

/** How many are playing (0: not said), on the main menu and the Games page alike: until the app closes, since the next night is another crowd. */
export const crowd = $state<{ n: number }>({ n: 0 });

/** A game opening counts for Recent the next time the list is opened. */
export const noteOpened = (id: GameId): void => setGamesPage(markOpened($state.snapshot(gamesPage), id, Date.now()));
