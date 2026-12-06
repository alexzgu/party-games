import { describe, expect, it } from 'vitest';
import { canFallBack, EFFORTS, modelFor } from './wizard';

describe('wizard effort & server-side fallback', () => {
  it('offers Fast vs. Thorough (model-only) and migrates legacy Haiku to Fast', () => {
    expect(EFFORTS).toHaveLength(2);
    expect(modelFor('claude-haiku-5-5')).toBe('claude-sonnet-5-5');
    expect(canFallBack('claude-haiku-5-5')).toBe(false);
    expect(canFallBack('claude-sonnet-5-5')).toBe(true);
    expect(canFallBack('claude-opus-5-5')).toBe(true);
    expect(canFallBack('claude-unknown')).toBe(false);
  });
});
