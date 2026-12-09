import { describe, expect, it, vi } from 'vitest';
import { normalise } from '../../games/sketch/match';
import { BUILTIN_DECKS, BUILTIN_PICTURES, builtinById, builtinDeck, builtinItems, drawBuiltin } from './builtin';
import { PICTURE_HEIGHT, PICTURE_WIDTH } from './types';

describe('built-in artwork', () => {
  it('contains the 24 requested scenes in three disjoint decks', () => {
    expect(BUILTIN_DECKS.map((d) => d.id)).toEqual(['landmarks', 'objects', 'nature']);
    expect(BUILTIN_DECKS.map((d) => builtinDeck(d.id).map((p) => p.answer))).toEqual([
      ['Eiffel Tower', 'Lighthouse', 'Pyramid', 'Castle', 'Windmill', 'Ferris Wheel', 'Volcano', 'Igloo'],
      ['Rocket', 'Sailboat', 'Guitar', 'Hot Air Balloon', 'Submarine', 'Umbrella', 'Crown', 'Telescope'],
      ['Cactus', 'Snowman', 'Rainbow', 'Campfire', 'Sunflower', 'Penguin', 'Crescent Moon', 'Palm Island'],
    ]);
    expect(BUILTIN_PICTURES).toHaveLength(24);
    expect(new Set(BUILTIN_PICTURES.map((p) => p.id)).size).toBe(24);
    expect(builtinDeck('unknown')).toEqual([]);
    expect(builtinById('constructor')).toBeUndefined();
    expect(builtinItems(['objects'])).toHaveLength(8);
    expect(builtinItems(['nature'])[0].ref).toEqual({ kind: 'builtin', id: 'cactus' });
    expect([PICTURE_WIDTH, PICTURE_HEIGHT]).toEqual([512, 384]);
  });

  it.each(BUILTIN_PICTURES)('draws $answer with only vector operations', (p) => {
    const keys = [p.answer, ...p.also].map(normalise);
    expect(p.also.length).toBeGreaterThan(0);
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    expect(p.hint.trim()).not.toBe('');
    expect(builtinById(p.id)).toBe(p);
    const ctx = {
      save: vi.fn(), restore: vi.fn(), scale: vi.fn(), createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
      stroke: vi.fn(), fill: vi.fn(), arc: vi.fn(), ellipse: vi.fn(),
    };
    const canvas = ctx as unknown as CanvasRenderingContext2D;
    expect(drawBuiltin(p.id, canvas, 512, 384)).toBe(true);
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 512, 384);
    expect(ctx.stroke.mock.calls.length + ctx.fill.mock.calls.length).toBeGreaterThan(5);
    expect(ctx.restore).toHaveBeenCalledOnce();
    expect(drawBuiltin('unknown', canvas, 512, 384)).toBe(false);
  });
});
