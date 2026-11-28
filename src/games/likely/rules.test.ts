import { describe, expect, it } from 'vitest';
import { checked } from '../../lib/listSpec';
import { parseLists } from '../../lib/listPack';
import { readLine } from '../../lib/listWizard';
import { WIZARD } from './generate';
import { LIKELY_LISTS, likelyKey, likelyProblem } from './rules';

const [spec] = LIKELY_LISTS;

describe('Most Likely To prompts', () => {
  it('tidies a pasted prompt to what a pack stores', () => {
    expect(checked(spec, "Who's most likely to: Forget their own birthday?")).toBe('forget their own birthday');
    expect(checked(spec, 'who is most likely to text the wrong person!!')).toBe('text the wrong person');
    expect(checked(spec, 'Most likely to adopt a third cat.')).toBe('adopt a third cat');
    expect(checked(spec, 'Don’t reply for a week')).toBe('don’t reply for a week');
    expect(checked(spec, 'DJ their own funeral')).toBeNull(); // not one capital then lowercase: left alone, so it starts oddly
  });

  it('says why a prompt cannot be used', () => {
    expect(likelyProblem('quote Shrek at a wedding')).toBe('');
    expect(likelyProblem('sleep')).toBe('too short');
    expect(likelyProblem(`go ${'very '.repeat(11)}far`)).toBe('too long');
    expect(likelyProblem(`win ${'x'.repeat(80)}`)).toBe('too long');
    expect(likelyProblem('Forget their birthday')).toBe('starts oddly');
    expect(likelyProblem('who would win a staring contest')).toBe('starts oddly');
    expect(likelyProblem('most likely to win the lottery')).toBe('starts oddly');
    expect(likelyProblem('forget their birthday?')).toBe('ends in punctuation');
  });

  it('counts the same words ignoring case, spacing and punctuation as one prompt', () => {
    expect(likelyKey('Text  the wrong person!')).toBe(likelyKey('text the wrong person'));
    expect(likelyKey('text the wrong person')).not.toBe(likelyKey('call the wrong person'));
  });

  it('keeps only usable prompts from a pasted list or the wizard', () => {
    expect(parseLists('1. Who’s most likely to cry at a commercial?\n- sleep\n- cry at a commercial', LIKELY_LISTS, () => 'prompts')).toEqual({
      items: [{ field: 'prompts', text: 'cry at a commercial' }], skipped: ['too short', 'repeated'],
    });
    expect(readLine(WIZARD, 'Prompt: Who’s most likely to become a cult leader by accident?')).toEqual({ field: 'prompts', text: 'become a cult leader by accident' });
    expect(readLine(WIZARD, 'Prompt: sleep')).toBeNull();
  });
});
