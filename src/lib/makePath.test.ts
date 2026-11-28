import { describe, expect, it } from 'vitest';
import { makePath } from './makePath';

describe('makePath', () => {
  it('is /<game>/make, except Don’t Say It, which opens a new pack in its editor', () => {
    expect(makePath('forehead')).toBe('/forehead/make');
    expect(makePath('quiz')).toBe('/quiz/make');
    expect(makePath('taboo')).toBe('/taboo/new');
  });
});
