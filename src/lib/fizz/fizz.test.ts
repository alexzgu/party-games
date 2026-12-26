import { describe, expect, it } from 'vitest';
import { GAMES } from '../../app.config';
import { understand, type Act } from './commands';
import { aboutPage, explain } from './explain';
import { asksToLeave, awayFrom, fizz, takeWish } from './fizz.svelte';

const on = (text: string, here: Parameters<typeof understand>[1] = null): Act => understand(text, here, { textSize: 'normal' });

describe('a request in plain words', () => {
  it('opens every game by its name', () => {
    for (const g of GAMES) expect(on(`start ${g.name}`), g.name).toEqual({ do: 'go', path: `/${g.id}` });
  });
  it('knows other names, and joins a room', () => {
    expect(on('lets play heads up!')).toEqual({ do: 'go', path: '/forehead' });
    expect(on('join big 2')).toEqual({ do: 'go', path: '/big2/join' });
  });
  it.each([
    ['make a Heads Down. pack about 90s cartoons, 60 words', { game: 'forehead', about: '90s cartoons', count: 60 }],
    ['create a new heads down pack with 60 words about snakes and spoons', { game: 'forehead', about: 'snakes and spoons', count: 60 }],
    ["make me a pack about our road trip for Don't Say It", { game: 'taboo', about: 'our road trip', count: null }],
    ['make a big board about Marvel', { game: 'quiz', about: 'Marvel', count: null }],
    ['make a pack about dogs', { game: null, about: 'dogs', count: null }],
    ['I want a 90s movies pack for Spectrum', { game: 'dial', about: '90s movies', count: null }],
    ['make a pack about life in New York', { game: null, about: 'life in New York', count: null }],
  ])('%s', (text, made) => expect(on(text)).toEqual({ do: 'make', ...made }));
  it('makes a pack for the game on screen', () => {
    expect(on('make a pack about dogs', 'trivia')).toMatchObject({ game: 'trivia', about: 'dogs' });
    expect(on('make a pack about dogs', 'snake')).toMatchObject({ game: null });
  });
  it.each([
    ['dark mode', 'theme', 'dark'], ['make it light', 'theme', 'light'], ['turn the sound off', 'sound', false], ['unmute', 'sound', true],
    ['stop the buzzing', 'haptics', false], ['bigger text', 'textSize', 'large'], ['make the text smaller', 'textSize', 'small'],
    ['no snow please', 'festive', false], ['go away', 'fizzwick', 'off'], ['fizzwick, go to the top bar', 'fizzwick', 'header'],
  ])('%s', (text, key, value) => expect(on(text)).toMatchObject({ do: 'set', change: { key, value } }));
  it('finds pages, rules and the rest', () => {
    expect(on('how do i play snake')).toEqual({ do: 'rules', game: 'snake' });
    expect(on('How do I play?', 'pong')).toEqual({ do: 'rules', game: 'pong' });
    expect(on('open settings')).toEqual({ do: 'go', path: '/settings' });
    expect(on('Main menu', 'snake')).toEqual({ do: 'go', path: '/' });
    expect(on('Pick a game for me')).toEqual({ do: 'random' });
    expect(on("what's this")).toEqual({ do: 'point' });
    expect(on('order a pizza')).toEqual({ do: 'lost' });
  });
});

describe('what’s this', () => {
  it('uses a button’s own hint, and says when it is asleep', () => {
    expect(explain({ kind: 'button', name: 'Go', tip: 'Opens a random game', off: true })).toMatch(/^Opens a random game\. It’s asleep/);
    expect(explain({ kind: 'button', name: '✕ Close' })).toBe('Closes this.');
    expect(explain({ kind: 'choice', name: 'Dark', group: 'Colors', on: true })).toContain('choices for colors');
  });
  it('knows every game’s page', () => { for (const g of GAMES) expect(aboutPage(`/${g.id}`)).toContain(g.name); });
});

it('hands a wish to its own game’s form, once', () => {
  fizz.wish = { game: 'quiz', about: 'Marvel', count: null };
  expect(takeWish('dial')).toBeNull();
  expect(takeWish('quiz')?.about).toBe('Marvel');
  expect(takeWish('quiz')).toBeNull();
});
it('asks before leaving a page inside a game, and stays off the forehead', () => {
  expect([asksToLeave('/'), asksToLeave('/snake'), asksToLeave('/big2/host')]).toEqual([false, false, true]);
  expect([awayFrom('/forehead/play'), awayFrom('/forehead')]).toEqual([true, false]);
});
