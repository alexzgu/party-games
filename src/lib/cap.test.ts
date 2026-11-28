import { describe, expect, it } from 'vitest';
import { aboutFor, amountLine, CAP_MAX, capDown, capLabel, capTyped, capUp, changeFloor, mostFor, type CapRange } from './cap';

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
  it('a soft ceiling of about 1.5 × the cap, up to the next 10, never past what a reply carries', () => {
    expect(aboutFor(60, 400)).toBe(90);
    expect(aboutFor(151, 400)).toBe(230);
    expect(aboutFor(20, 400)).toBe(30);
    expect(aboutFor(5, 400)).toBe(10);
    expect(aboutFor(400, 130)).toBe(130);
    expect(aboutFor(null, 130)).toBe(130);
  });

  it('the most a reply carries: three quarters of the tokens, in tens, at most the library limit', () => {
    expect(mostFor(8000, 45)).toBe(130);
    expect(mostFor(8000, 20)).toBe(300);
    expect(mostFor(8000, 8)).toBe(CAP_MAX);
  });

  it('as many good ones as fit, best first, under a ceiling that is not a target', () => {
    const line = amountLine('cards', '90 cards');
    expect(line).toBe('Write as many good cards as the request supports, and only good ones: stop when the quality would drop rather than padding the list. Put your best first. Write no more than about 90 cards.');
    expect(line).not.toMatch(/Write \d/);
  });

  it('a change writes back as many as were on screen, up to the cap, and never shrinks a list kept past it', () => {
    expect(changeFloor(60, 84)).toBe(60);
    expect(changeFloor(60, 40)).toBe(40);
    expect(changeFloor(null, 84)).toBe(84);
  });
});
