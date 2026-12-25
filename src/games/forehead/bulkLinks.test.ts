import { describe, expect, it } from 'vitest';
import { AT_ONCE, inTurns, pastedLines, spread } from './bulkLinks';

describe('pasted links', () => {
  it('spreads several lines down the boxes, a blank line keeping its box as it is', () => {
    const lines = pastedLines('https://a/1.jpg\r\n\r\n https://a/3.jpg \n')!;
    expect(lines).toEqual(['https://a/1.jpg', '', 'https://a/3.jpg']);
    expect(spread({ Jaws: 'old', Up: 'kept' }, ['Elf', 'Jaws', 'Up', 'Cars'], 'Jaws', lines)).toEqual({ Jaws: 'https://a/1.jpg', Up: 'kept', Cars: 'https://a/3.jpg' });
  });
  it('drops lines past the last box', () => {
    expect(spread({}, ['Elf', 'Jaws'], 'Jaws', ['1', '2', '3'])).toEqual({ Jaws: '1' });
  });
  it('leaves a single link to the box itself', () => {
    expect(pastedLines('https://a/1.jpg\n')).toBeNull();
  });
});

describe('inTurns', () => {
  it('runs every job, never more than a few at once', async () => {
    let now = 0;
    let most = 0;
    const done: number[] = [];
    await inTurns([...Array(11).keys()], async (i) => {
      most = Math.max(most, ++now);
      await Promise.resolve();
      now--;
      done.push(i);
    });
    expect(done.sort((a, b) => a - b)).toEqual([...Array(11).keys()]);
    expect(most).toBe(AT_ONCE);
  });
  it('starts no more once told to stop', async () => {
    const done: number[] = [];
    await inTurns([...Array(20).keys()], async (i) => { await Promise.resolve(); done.push(i); }, () => done.length > 0);
    expect(done.length).toBeLessThanOrEqual(AT_ONCE);
  });
});
