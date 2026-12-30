import { describe, expect, it } from 'vitest';
import { GAMES } from '../app.config';
import { homeGroups } from './homeGroups';

describe('homeGroups', () => {
  it('places Heads Down., Spectrum, and Inn Co Hear Ant up front', () => {
    const groups = homeGroups(GAMES);
    expect(groups[0].id).toBe('featured');
    expect(groups[0].games.map((g) => g.id)).toEqual(['forehead', 'dial', 'gibberish']);
  });

  it('includes every game in GAMES exactly once across the sections', () => {
    const groups = homeGroups(GAMES);
    const ids = groups.flatMap((sec) => sec.games.map((g) => g.id));
    expect(ids.length).toBe(GAMES.length);
    expect(new Set(ids).size).toBe(GAMES.length);
  });

  it('puts own-device party games in Group Games and card games in Card Games with notes', () => {
    const groups = homeGroups(GAMES);
    const group = groups.find((s) => s.id === 'group');
    const cards = groups.find((s) => s.id === 'cards');
    expect(group?.note).toContain('own device');
    expect(group?.games.map((g) => g.id)).toContain('snark');
    expect(group?.games.map((g) => g.id)).toContain('trivia');
    expect(cards?.games.map((g) => g.id)).toEqual(['fish', 'big2', 'holdem', 'spoons', 'eights']);
  });

  it('keeps the arcade games out of the ones passed around the room', () => {
    const groups = homeGroups(GAMES);
    expect(groups.find((s) => s.id === 'one-phone')?.games.map((g) => g.id)).not.toContain('snake');
    expect(groups.find((s) => s.id === 'arcade')?.games.map((g) => g.id)).toEqual(['snake', 'cross', 'sweet', 'pong', 'solitaire']);
  });

  it('gives every game a player count short enough for the corner sticker', () => {
    for (const g of GAMES) expect(g.players, g.name).toMatch(/^\d+(–\d+|\+)?$/);
  });
});
