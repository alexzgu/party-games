// Human-readable descriptions for cards, suits, events and prompts in Last Card.
import { cardName, rankOf, SYMBOLS, type Card, type Suit } from '../../lib/cards/deck';
import { fault } from './moves';
import type { Event } from './state';
import type { View } from './view';

export const SUIT_NAMES: Record<Suit, string> = {
  spades: 'Spades',
  hearts: 'Hearts',
  diamonds: 'Diamonds',
  clubs: 'Clubs',
};

export const suitLabel = (suit: Suit): string => `${SYMBOLS[suit]} ${SUIT_NAMES[suit]}`;
export const isRedSuit = (suit: Suit): boolean => suit === 'hearts' || suit === 'diamonds';

/** A player's name in a view. */
export const nameIn = (v: View) => (pid: string) => v.players.find((p) => p.pid === pid)?.name ?? 'A player who left';

/** Short summary of target score setting. */
export const targetLabel = (target: number): string => (target === 0 ? 'Single hand' : `First to ${target} pts`);

/** Prompt line above the hand describing the current selection or turn state. */
export function selectionLine(
  card: Card | null,
  suit: Suit | undefined,
  v: View,
  myTurn: boolean,
  sent: boolean,
): string {
  if (sent) return 'Sent…';
  if (!myTurn) return card !== null ? `Ready: ${cardName(card)}` : 'Tap a card to get ready';
  if (v.top === undefined || !v.suit) return '';

  const why = fault(card, suit, v.top, v.suit, v.pendingDraw, v.specials, v.hand?.length === 1);
  if (why === 'empty') {
    if (v.pendingDraw > 0) return `Play a 2 to stack +${v.pendingDraw + 2}, or draw ${v.pendingDraw}`;
    if (v.drew && v.drawnCard !== undefined) return `Drew ${cardName(v.drawnCard)} — play it or pass`;
    return `Match ${suitLabel(v.suit)} or rank, play an 8, or draw`;
  }
  if (why === 'stack2') return `Only a 2 can stack onto +${v.pendingDraw}`;
  if (why === 'no match') return `Must match ${suitLabel(v.suit)}, the top rank, or an 8`;
  if (why === 'pick suit') return 'Pick the next suit below';
  if (card !== null && rankOf(card) === 8 && suit) return `Wild 8 → ${suitLabel(suit)}`;
  return card !== null ? `Play ${cardName(card)}` : '';
}

/** Event text for the table log. */
export function said(e: Event, name: (pid: string) => string): string {
  switch (e.k) {
    case 'deal':
      return `Deal ${e.deal} · opened with ${cardName(e.top)}.`;
    case 'play': {
      const extras: string[] = [];
      if (e.suit) extras.push(`called ${suitLabel(e.suit)}`);
      if (e.stack) extras.push(`+${e.stack}!`);
      if (e.reversed && e.skipped) extras.push(`reversed & skipped ${name(e.skipped)}`);
      else if (e.reversed) extras.push('reversed direction');
      else if (e.skipped) extras.push(`skipped ${name(e.skipped)}`);
      const suffix = extras.length ? ` (${extras.join(', ')})` : '';
      return `${name(e.by)} played ${cardName(e.card)}${suffix}.`;
    }
    case 'draw':
      return e.penalty
        ? `${name(e.by)} took +${e.count} ${e.count === 1 ? 'card' : 'cards'}.`
        : `${name(e.by)} drew ${e.count === 1 ? 'a card' : `${e.count} cards`}.`;
    case 'pass':
      return `${name(e.by)} passed.`;
    case 'reshuffle':
      return 'Discard pile reshuffled into stock.';
    case 'last':
      return `${name(e.by)} is down to their last card!`;
    case 'done':
      return `${name(e.by)} emptied their hand!`;
    case 'gone':
      return `${name(e.by)} left the table.`;
  }
}

/** Seat status text for HostStage chips. */
export function seatStatus(v: View, pid: string, online?: ReadonlySet<string>): string {
  const s = v.players.find((p) => p.pid === pid);
  if (s?.out) return 'Out';
  if (s?.watching) return s.watching === 'deal' ? 'Next deal' : 'Next game';
  if (online && !online.has(pid)) return 'Away';
  if (v.phase === 'turn' && v.turn === pid) return v.pendingDraw > 0 ? `Facing +${v.pendingDraw}` : 'Playing';
  return '';
}
