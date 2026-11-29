import { describe, expect, it } from 'vitest';
import { amountFor, amountLine, CAP_MAX, makeLabel, capDown, capLabel, capTyped, capUp, changeFloor, exactly, mostFor, upToFor, usualFor, type CapRange } from './cap';

const R: CapRange = { start: 40, min: 20, max: 80, step: 10, most: 400 };

describe('the cap control', () => {
  it('steps by 10 from any number, never below the least', () => {
    expect(capDown(151, R)).toBe(141);
    expect(capDown(25, R)).toBe(20);
    expect(capDown(20, R)).toBe(20);
    expect(capUp(41, R)).toBe(51);
    expect(capUp(75, R)).toBe(80);
  });

  it('+ at or past the top of the steps is no cap, and − from no cap comes back to it', () => {
    expect(capUp(80, R)).toBeNull();
    expect(capUp(151, R)).toBeNull();
    expect(capUp(null, R)).toBeNull();
    expect(capDown(null, R)).toBe(80);
  });

  it('takes any typed whole number from the least to the most, else keeps the last value', () => {
    expect(capTyped('151', 40, R)).toBe(151);
    expect(capTyped(' 20 ', 40, R)).toBe(20);
    expect(capTyped(String(CAP_MAX), 40, R)).toBe(CAP_MAX);
    for (const bad of ['', '  ', '19', String(CAP_MAX + 1), '12.5', '-30', 'abc', '1e2']) expect(capTyped(bad, 40, R)).toBe(40);
    expect(capTyped('', null, R)).toBeNull();
  });

  it('says it is a maximum', () => {
    expect(capLabel(60, 'words')).toBe('Up to 60 words');
    expect(capLabel(null, 'words')).toBe('Up to: any words');
  });
});

describe('what Fizzwick is told', () => {
  it('with a cap, up to the cap and a spare of 15%, at most 8 more, never past what a reply carries', () => {
    expect(upToFor(20, 400)).toBe(23);
    expect(upToFor(60, 400)).toBe(68);
    expect(upToFor(40, 400)).toBe(46);
    expect(upToFor(5, 400)).toBe(6);
    expect(upToFor(100, 400)).toBe(108);
    expect(upToFor(60, 65)).toBe(65);
    expect(amountFor(20, R)).toEqual({ cap: 20, upTo: 23, limit: 23 });
  });

  it('with no cap, the usual range of one batch: about half to one and a half times the default, under what a reply carries', () => {
    expect(usualFor(40, 400)).toEqual({ low: 20, high: 60 });
    expect(usualFor(30, 400)).toEqual({ low: 15, high: 45 });
    expect(usualFor(45, 400)).toEqual({ low: 25, high: 70 });
    expect(usualFor(10, 400)).toEqual({ low: 5, high: 15 });
    expect(usualFor(40, 50)).toEqual({ low: 20, high: 50 });
    expect(amountFor(null, R)).toEqual({ cap: null, low: 20, high: 60, limit: 400 });
  });

  it('with no cap, a screen may give its own usual range, still under what a reply carries', () => {
    expect(amountFor(null, { ...R, usual: { low: 15, high: 30 } })).toEqual({ cap: null, low: 15, high: 30, limit: 400 });
    expect(amountFor(null, { ...R, most: 20, usual: { low: 15, high: 30 } })).toEqual({ cap: null, low: 15, high: 20, limit: 20 });
  });

  it('the most a reply carries: three quarters of the tokens, in tens, at most the library limit', () => {
    expect(mostFor(8000, 45)).toBe(130);
    expect(mostFor(8000, 20)).toBe(300);
    expect(mostFor(8000, 8)).toBe(CAP_MAX);
  });

  it('with a cap: up to the cap and its spare, strongest first, stopping early rather than padding', () => {
    expect(amountLine(amountFor(20, R), 'words')).toBe('Write up to 23 words. Put the strongest first. Stop early rather than pad: fewer good ones beat a full list.');
    expect(amountLine(exactly(6), 'prompts', (n) => `${n} prompts and ${n * 4} answers`)).toBe('Write up to 6 prompts and 24 answers. Put the strongest first. Stop early rather than pad: fewer good ones beat a full list.');
  });

  it('with no cap: as many strong ones as fit, the usual range, strongest first, and no number to hit', () => {
    const line = amountLine(amountFor(null, R), 'words');
    expect(line).toBe('Write as many strong words as genuinely fit the request: usually between 20 and 60. Put the strongest first, and stop before the quality drops.');
    expect(line).not.toMatch(/Write \d/);
    expect(amountLine(amountFor(null, R), 'prompts and answers', (n) => `${n} prompts and ${n * 4} answers`)).toContain('usually from 20 prompts and 80 answers to 60 prompts and 240 answers.');
  });

  it('a change writes back as many as were on screen, up to the cap, and never shrinks a list kept past it', () => {
    expect(changeFloor(60, 84)).toBe(60);
    expect(changeFloor(60, 40)).toBe(40);
    expect(changeFloor(null, 84)).toBe(84);
  });
});

describe('the make button', () => {
  it('reads the same in every game: up to the cap, or the noun with no cap', () => {
    expect(makeLabel(60, 'words')).toBe('✨ Make up to 60');
    expect(makeLabel(null, 'prompts')).toBe('✨ Make prompts');
  });
});
