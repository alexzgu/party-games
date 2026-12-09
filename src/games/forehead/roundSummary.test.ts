import { expect, it } from 'vitest';
import { roundSummary } from './roundSummary';

it('says the round length and the controls', () => {
  expect(roundSummary(60, 'tilt')).toBe('60 s rounds · tilt only');
  expect(roundSummary(120, 'both')).toBe('2 min rounds · tilt or tap');
});

it('describes custom and unlimited rounds', () => {
  expect(roundSummary(5, 'tap')).toBe('5 s rounds · tap only');
  expect(roundSummary(150, 'both')).toBe('2:30 rounds · tilt or tap');
  expect(roundSummary(3665, 'tilt')).toBe('1:01:05 rounds · tilt only');
  expect(roundSummary(0, 'tap')).toBe('No limit · tap only');
});
