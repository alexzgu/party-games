// Legal plays and validation for Last Card (Crazy Eights).
import { rankOf, suitOf, type Card, type Suit } from '../../lib/cards/deck';
import { isSuit } from './state';

/** True when a card is a Wild 8. */
export const isWild = (c: Card): boolean => rankOf(c) === 8;

/**
 * Whether `card` can legally be played onto `topCard` with `activeSuit` and `pendingDraw`.
 * Under an active +2 penalty (`pendingDraw > 0`), only a 2 can be stacked.
 * Otherwise, any 8 (Wild), or any card matching `activeSuit` or `topCard`'s rank, is legal.
 */
export function canPlayCard(
  card: Card,
  topCard: Card,
  activeSuit: Suit,
  pendingDraw: number,
  specials: boolean,
): boolean {
  if (pendingDraw > 0 && specials) return rankOf(card) === 2;
  if (rankOf(card) === 8) return true;
  return suitOf(card) === activeSuit || rankOf(card) === rankOf(topCard);
}

/** Every card in `cards` that is currently legal to play. */
export function legalPlays(
  cards: readonly Card[],
  topCard: Card,
  activeSuit: Suit,
  pendingDraw: number,
  specials: boolean,
): Card[] {
  return cards.filter((c) => canPlayCard(c, topCard, activeSuit, pendingDraw, specials));
}

export type Fault = 'empty' | 'stack2' | 'no match' | 'pick suit' | null;

/** Why playing `card` (with optional chosen `suit` for an 8) is not legal, or null if legal. */
export function fault(
  card: Card | null,
  suit: Suit | undefined,
  topCard: Card,
  activeSuit: Suit,
  pendingDraw: number,
  specials: boolean,
  lastCard = false,
): Fault {
  if (card === null) return 'empty';
  if (!canPlayCard(card, topCard, activeSuit, pendingDraw, specials)) {
    return pendingDraw > 0 && specials ? 'stack2' : 'no match';
  }
  if (rankOf(card) === 8 && !lastCard && !isSuit(suit)) return 'pick suit';
  return null;
}
