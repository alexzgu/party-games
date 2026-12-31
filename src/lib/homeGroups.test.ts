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

  it('puts own-device and dual-mode party games in Group Games and card games in Card Games with notes', () => {
    const groups = homeGroups(GAMES);
    const group = groups.find((s) => s.id === 'group');
    const cards = groups.find((s) => s.id === 'cards');
    expect(group?.note).toContain('own device');
    expect(group?.games.map((g) => g.id)).toEqual(
      expect.arrayContaining(['snark', 'trivia', 'rather', 'likely', 'reveal', 'raid']),
    );
    expect(cards?.games.map((g) => g.id)).toEqual(['fish', 'big2', 'holdem', 'spoons', 'eights']);
  });

  it('groups solo and 2-player games (including Who’s That?) into Solo & 2-Player at the bottom', () => {
    const groups = homeGroups(GAMES);
    const onePhoneIds = groups.find((s) => s.id === 'one-phone')?.games.map((g) => g.id) ?? [];
    expect(onePhoneIds).not.toContain('who');
    expect(onePhoneIds).not.toContain('snake');
    const solo = groups.at(-1);
    expect(solo?.id).toBe('solo');
    expect(solo?.title).toBe('Solo & 2-Player');
    expect(solo?.games.map((g) => g.id)).toEqual(['who', 'snake', 'cross', 'sweet', 'pong', 'solitaire']);
  });

  it('gives every game a player count short enough for the corner sticker', () => {
    for (const g of GAMES) expect(g.players, g.name).toMatch(/^\d+(–\d+|\+)?$/);
  });
});
