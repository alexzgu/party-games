import { describe, expect, it } from 'vitest';
import { arrowsFirst } from './arrowPads.svelte';

describe('the arrow buttons before anyone has chosen', () => {
  it('stay away at a keyboard only', () => {
    expect(arrowsFirst('computer', false)).toBe(false);
    expect(arrowsFirst('computer', true)).toBe(true);
    for (const kind of ['phone', 'tablet', 'tv'] as const) expect(arrowsFirst(kind, false)).toBe(true);
  });
});
