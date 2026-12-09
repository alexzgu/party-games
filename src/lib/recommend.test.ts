import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from './history';
import type { PackEntry } from './packList';
import { buildRecommendPrompt, localRecommendations, parseRecommendLine, playsFor, recentPackCounts } from './recommend';

const DAY = 86_400_000;
const now = Date.now();
const pack = (id: string, name: string, blurb = '', items: PackEntry['items'] = []): PackEntry =>
  ({ id, name, blurb, size: 10, sizeLabel: '10 words', items });
const played = (fields: Partial<HistoryEntry> & { packIds?: string[] }) => ({
  id: 'round', game: 'forehead' as const, at: now, title: 'Private player recap', scores: [{ name: 'Private player', score: 77 }],
  packs: [], ...fields,
});
const games = [pack('league', 'League of Legends'), pack('retro', 'Retro Gaming'), pack('animals', 'Animals')];

describe('local pack history', () => {
  it('uses exact IDs when present, counts a pack once per round, and keeps the latest timestamp', () => {
    const counts = recentPackCounts('forehead', [
      played({ packIds: ['league', 'league'], packs: ['Animals'] }),
      played({ packIds: ['league'], at: now - DAY }),
      played({ game: 'dial', packIds: ['league'] }),
      played({ packIds: [], packs: ['Animals'] }),
    ]);
    expect([...counts.byId]).toEqual([['league', { count: 2, lastPlayed: now }]]);
    expect(counts.byName.size).toBe(0);
  });

  it('normalizes legacy names and combines them with ID history without mistaking a label for an ID', () => {
    const renamed = pack('pokemon', 'Pokémon Party');
    const namesake = pack('pokemon party', 'Something Else');
    const history = [
      played({ packs: [' POKEMON  PARTY!', 'Pokémon Party'], at: now - DAY }),
      played({ game: 'odd', packIds: ['pokemon'], packs: ['Old Name'] }),
    ];
    const counts = recentPackCounts('forehead', history);
    expect(counts.byName.get('pokemon party')).toEqual({ count: 1, lastPlayed: now - DAY });
    expect(playsFor(renamed, counts)).toEqual({ count: 2, lastPlayed: now });
    expect(playsFor(namesake, counts)).toBeUndefined();
    expect(localRecommendations('forehead', [renamed, namesake], history)[0].id).toBe(namesake.id);
  });
});

describe('offline picks', () => {
  it('prefers never played, then older plays, and penalizes frequent play at the same age', () => {
    const frequent = pack('frequent', 'Frequently Played');
    const old = now - 35 * DAY;
    const picks = localRecommendations('forehead', [...games, frequent], [
      played({ packIds: ['league'] }),
      played({ packIds: ['retro', 'frequent'], at: old }),
      played({ packIds: ['frequent'], at: old }),
    ], '', 4);
    expect(picks.map((p) => p.id)).toEqual(['animals', 'retro', 'frequent', 'league']);
    expect(picks.slice(0, 2).map((p) => p.reason)).toEqual(["Haven't played yet", 'Not played in a while']);
  });

  it.each(['too much League', 'not League', 'besides League', 'not League of Legends'])('respects “%s”', (prompt) => {
    expect(localRecommendations('forehead', games, [], prompt).map((p) => p.id)).toEqual(['retro', 'animals']);
  });

  it('matches positive words across names, blurbs and item labels or searchable text', () => {
    const packs = [
      ...games, pack('dress', 'Costume Party', 'Cosplay night'),
      pack('movies', 'Animated Films', '', [{ label: 'Anime', text: 'Spirited Away' }]),
    ];
    const best = (vibe: string) => localRecommendations('forehead', packs, [], vibe, 1)[0];
    expect(best('besides League, similar vibe to retro')).toEqual({ id: 'retro', reason: 'Matches “retro”' });
    expect(best('cosplay').id).toBe('dress');
    expect(best('anime')).toEqual({ id: 'movies', reason: 'Matches “anime”' });
    expect(best('spirited').id).toBe('movies');
  });

  it('balances similar pack names and omits empty packs', () => {
    const packs = [pack('sports', 'Sports'), pack('sports-2', 'Sports Again'), pack('art', 'Art'), { ...pack('empty', 'Empty'), size: 0 }];
    expect(localRecommendations('forehead', packs, [], '', 2).map((p) => p.id)).toEqual(['sports', 'art']);
    expect(localRecommendations('forehead', packs, [], '', 0)).toEqual([]);
  });
});

describe('Fizzwick protocol', () => {
  const locals = new Set(['movies', 'a-b']);
  const community = new Set(['Ab_123']);

  it('accepts only exact IDs in their own namespaces, plus a short conjure topic', () => {
    expect(parseRecommendLine('LOCAL:movies | Familiar and easy to clue.', locals, community))
      .toEqual({ kind: 'local', id: 'movies', reason: 'Familiar and easy to clue.' });
    expect(parseRecommendLine('COMMUNITY:Ab_123 | A change of pace.', locals, community))
      .toEqual({ kind: 'community', id: 'Ab_123', reason: 'A change of pace.' });
    expect(parseRecommendLine('CONJURE:Road trip snacks | Everyone can weigh in.', locals, community))
      .toEqual({ kind: 'conjure', topic: 'Road trip snacks', reason: 'Everyone can weigh in.' });
  });

  it.each([
    'LOCAL:made-up | Sounds good.', 'COMMUNITY:made-up | Sounds good.', 'LOCAL:Ab_123 | Wrong list.',
    'COMMUNITY:movies | Wrong list.', 'COMMUNITY:ab_123 | Wrong case.', 'LOCAL: movies | Space.',
    '- LOCAL:movies | Bullet.', 'LOCAL:movies| No separator space.', 'LOCAL:movies | ',
    'LOCAL:movies | Multiple | pipes.', 'LOCAL:movies | Two\nlines.', 'CONJURE: | No topic.',
  ])('rejects %s', (line) => {
    expect(parseRecommendLine(line, locals, community)).toBeNull();
  });

  it('bounds catalog rows and vibe and only serializes pack metadata and aggregated stats', () => {
    const local = Array.from({ length: 81 }, (_, i) => pack(`local-${i}!`, 'A pack', 'b'.repeat(100), [{ label: 'PRIVATE CARD' }]));
    const publicPacks = Array.from({ length: 41 }, (_, i) => pack(`public-${i}!`, 'Shared pack'));
    const playedPack = { ...played({}), id: local[0].id, count: 2, lastPlayed: now };
    const prompt = buildRecommendPrompt('Heads Down.', local, publicPacks, [
      playedPack, { ...playedPack, id: 'unknown' },
    ], 'v'.repeat(300));
    expect(prompt).toContain('["local-79!"');
    expect(prompt).toContain('["public-39!"');
    expect(prompt).toContain('["local-0!",2,0]');
    for (const privateOrOverflow of ['local-80!', 'public-40!', 'unknown', 'PRIVATE CARD', 'Private player', '77]', 'b'.repeat(81), 'v'.repeat(241)]) {
      expect(prompt).not.toContain(privateOrOverflow);
    }
  });
});
