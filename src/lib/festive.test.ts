import { describe, expect, it } from 'vitest';
import { seasonOf } from './festive';

describe('the festive season', () => {
  it('is Christmas through December 26, New Year through January 2, else nothing', () => {
    const on = (y: number, m: number, d: number) => seasonOf(new Date(y, m - 1, d, 23, 59));
    expect([on(2026, 11, 30), on(2026, 12, 1), on(2026, 12, 26)]).toEqual([null, 'christmas', 'christmas']);
    expect([on(2026, 12, 27), on(2026, 12, 31), on(2027, 1, 2), on(2027, 1, 3)]).toEqual(['newyear', 'newyear', 'newyear', null]);
  });
});
