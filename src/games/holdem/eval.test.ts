import { describe, expect, it } from 'vitest';
import { cardOf } from '../../lib/cards/deck';
import { evaluate5, evaluateBest } from './eval';

describe('Holdem hand evaluator', () => {
  it('ranks all 9 poker categories in strict ascending order', () => {
    const highCard = evaluate5([cardOf(1, 'spades'), cardOf(13, 'hearts'), cardOf(9, 'diamonds'), cardOf(6, 'clubs'), cardOf(2, 'spades')]);
    const pair = evaluate5([cardOf(10, 'spades'), cardOf(10, 'hearts'), cardOf(13, 'diamonds'), cardOf(5, 'clubs'), cardOf(2, 'spades')]);
    const twoPair = evaluate5([cardOf(12, 'spades'), cardOf(12, 'hearts'), cardOf(4, 'diamonds'), cardOf(4, 'clubs'), cardOf(1, 'spades')]);
    const trips = evaluate5([cardOf(7, 'spades'), cardOf(7, 'hearts'), cardOf(7, 'diamonds'), cardOf(13, 'clubs'), cardOf(2, 'spades')]);
    const wheel = evaluate5([cardOf(1, 'spades'), cardOf(2, 'hearts'), cardOf(3, 'diamonds'), cardOf(4, 'clubs'), cardOf(5, 'spades')]);
    const straight = evaluate5([cardOf(6, 'spades'), cardOf(7, 'hearts'), cardOf(8, 'diamonds'), cardOf(9, 'clubs'), cardOf(10, 'spades')]);
    const flush = evaluate5([cardOf(2, 'hearts'), cardOf(5, 'hearts'), cardOf(8, 'hearts'), cardOf(11, 'hearts'), cardOf(13, 'hearts')]);
    const fullHouse = evaluate5([cardOf(13, 'spades'), cardOf(13, 'hearts'), cardOf(13, 'diamonds'), cardOf(7, 'clubs'), cardOf(7, 'spades')]);
    const quads = evaluate5([cardOf(9, 'spades'), cardOf(9, 'hearts'), cardOf(9, 'diamonds'), cardOf(9, 'clubs'), cardOf(1, 'spades')]);
    const straightFlush = evaluate5([cardOf(5, 'clubs'), cardOf(6, 'clubs'), cardOf(7, 'clubs'), cardOf(8, 'clubs'), cardOf(9, 'clubs')]);
    const royal = evaluate5([cardOf(10, 'spades'), cardOf(11, 'spades'), cardOf(12, 'spades'), cardOf(13, 'spades'), cardOf(1, 'spades')]);

    const ordered = [highCard, pair, twoPair, trips, wheel, straight, flush, fullHouse, quads, straightFlush, royal];
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i].score).toBeGreaterThan(ordered[i - 1].score);
    }
    expect(royal.label).toBe('Royal Flush');
    expect(wheel.label).toBe('Straight, 5-high');
    expect(fullHouse.label).toBe('Full House, Kings over 7s');
  });

  it('picks the best 5 cards out of 7', () => {
    const seven = [
      cardOf(1, 'hearts'), cardOf(13, 'hearts'), // hole
      cardOf(12, 'hearts'), cardOf(11, 'hearts'), cardOf(10, 'hearts'), cardOf(2, 'clubs'), cardOf(2, 'diamonds'),
    ];
    const best = evaluateBest(seven);
    expect(best.category).toBe(8);
    expect(best.label).toBe('Royal Flush');
  });

  it('gives equal score for exact split-pot ties regardless of suits', () => {
    const a = evaluate5([cardOf(1, 'spades'), cardOf(1, 'hearts'), cardOf(13, 'clubs'), cardOf(9, 'diamonds'), cardOf(4, 'spades')]);
    const b = evaluate5([cardOf(1, 'diamonds'), cardOf(1, 'clubs'), cardOf(13, 'spades'), cardOf(9, 'hearts'), cardOf(4, 'clubs')]);
    expect(a.score).toBe(b.score);
  });
});
