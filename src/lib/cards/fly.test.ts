import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comeFrom, forget, note, spot, way } from './fly';

type Box = { left: number; top: number; width: number; height: number };
const thing = (box: Box) => {
  const animate = vi.fn();
  return { box, animate, style: {} as { animation?: string }, querySelector: () => null, getBoundingClientRect() { return this.box; } };
};
const el = (x: ReturnType<typeof thing>) => x as unknown as HTMLElement;
const start = (x: ReturnType<typeof thing>) => x.animate.mock.calls[0]?.[0][0].transform;

describe('cards moving across the table', () => {
  let less = false;
  beforeEach(() => { less = false; vi.stubGlobal('matchMedia', () => ({ matches: less })); });
  afterEach(() => { forget(); vi.unstubAllGlobals(); });

  it('measures the way between middles, and the size', () => {
    expect(way({ left: 0, top: 0, width: 20, height: 28 }, { left: 100, top: 200, width: 40, height: 56 })).toEqual({ x: -110, y: -214, scale: 0.5 });
  });

  it('starts a played card where it was in the hand, though it has left it since; else at the seat', () => {
    const hand = thing({ left: 10, top: 500, width: 50, height: 70 }), seat = thing({ left: 100, top: 0, width: 50, height: 70 });
    const inHand = spot(el(hand), 'card:7');
    spot(el(seat), 'seat:b');
    note();
    inHand.destroy();
    const mine = thing({ left: 110, top: 300, width: 50, height: 70 }), theirs = thing({ left: 110, top: 300, width: 50, height: 70 });
    comeFrom(el(mine), { from: ['card:7', 'seat:b'] });
    comeFrom(el(theirs), { from: ['card:9', 'seat:b'] });
    expect([start(mine), start(theirs)]).toEqual(['translate(-100px, 200px) scale(1)', 'translate(-10px, -300px) scale(1)']);
    expect(mine.style.animation).toBe('none');
  });

  it('moves nothing on a screen just opened, or with reduced motion', () => {
    spot(el(thing({ left: 0, top: 0, width: 50, height: 70 })), 'seat:c');
    const card = thing({ left: 110, top: 300, width: 50, height: 70 });
    comeFrom(el(card), { from: ['seat:c'] });
    note();
    less = true;
    comeFrom(el(card), { from: ['seat:c'] });
    expect(card.animate).not.toHaveBeenCalled();
  });
});
