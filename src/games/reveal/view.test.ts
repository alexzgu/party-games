import { expect, it } from 'vitest';
import { ink, photo, photos, room } from './fixtures.test-helper';
import * as L from './logic';
import { hostView, phoneView } from './view';

const assertNoFields = (wire: string) => {
  for (const field of ['answer', 'also', 'ref', 'picture', 'drawing', 'albumId', 'itemId', 'roundSeed']) {
    expect(wire).not.toContain(`"${field}":`);
  }
};

it('never exposes photo keys, builtin ids, answers, aliases, or guess spoilers to any phone', () => {
  const items = [
    photo(0), photo(1), photo(2, { ref: { kind: 'builtin', id: 'QzBuiltinRefToken' } }), photo(3),
  ];
  let g = L.start(room(), items, 0);
  const canaries = ['QzBuiltinRefToken', ...items.flatMap((p) => [p.id, p.answer, ...p.also!,
    ...(p.ref.kind === 'photo' ? [p.ref.albumId, p.ref.itemId] : [])])];
  for (let round = 1; round <= 4; round++) {
    const item = L.pictureAt(g)!;
    expect(hostView(g, round).picture).toEqual(item);
    g = L.guess(g, 'a', item.also![0], round).game;
    g = L.guess(g, 'b', item.answer.slice(1), round).game;
    for (const secret of canaries) g = L.guess(g, 'c', `maybe ${secret} today`, round).game;
    for (let stage = 0; stage <= 4; stage++) {
      for (const pid of [...g.roster, undefined, 'spectator-42']) {
        const v = phoneView(g, round, pid);
        if (v.phase !== 'reveal') throw new Error('Expected reveal');
        const wire = JSON.stringify(v);
        assertNoFields(wire);
        for (const secret of canaries) expect(wire.toLowerCase()).not.toContain(secret.toLowerCase());
        expect(wire).not.toContain(item.answer.slice(1));
        expect(v.you.lastNote).toBe(pid === 'a' ? 'solved' : pid === 'b' ? 'close' : pid === 'c' ? 'miss' : null);
        expect(v.hint).toBe(stage >= 1 ? item.hint : undefined);
        expect(v.wordShape.replace(/[^a-z0-9]/gi, '')).toHaveLength(Math.min(2, Math.max(0, stage - 1)));
      }
      g = L.sharpen(g, round);
    }
    const recap = phoneView(g, round);
    expect(recap).toMatchObject({ phase: 'roundEnd', answer: item.answer, solved: { a: { points: 550 } } });
    expect(JSON.stringify(recap)).not.toContain('"ref":');
    g = L.step(g, round);
  }
  expect(phoneView(g, 10)).toMatchObject({ phase: 'over', answer: L.pictureAt(g)?.answer, standings: expect.any(Array) });
});

it('gives each drawer just their prompt, then publishes no prompt, author drawing or ref', () => {
  const selected = photos.map((p, i) => ({ ...p, answer: `QzDrawPrompt${i}Sentinel` }));
  let g = L.start(room('draw'), selected, 0);
  const prompts = { ...g.drawPrompts };
  for (const pid of [...g.roster, undefined, 'audience']) {
    const wire = JSON.stringify(phoneView(g, 0, pid));
    assertNoFields(wire);
    for (const [owner, prompt] of Object.entries(prompts)) {
      if (pid === owner) expect(wire).toContain(prompt);
      else expect(wire).not.toContain(prompt);
    }
  }
  expect(JSON.stringify(phoneView(g, 0, 'a', { spectator: true }))).not.toContain(prompts.a);
  for (const pid of g.roster) g = L.submitDraw(g, pid, ink, 1);
  expect(hostView(g, 1).picture?.ref).toEqual({ kind: 'ink', drawing: ink });
  for (const pid of [...g.roster, undefined]) {
    const wire = JSON.stringify(phoneView(g, 1, pid));
    assertNoFields(wire);
    for (const prompt of Object.values(prompts)) expect(wire).not.toContain(prompt);
  }
});

it('withholds a hint containing secret text and hides notes from spectators sharing a pid', () => {
  const items = photos.map((p) => ({ ...p, hint: `It's ${p.answer}!` }));
  let g = L.sharpen(L.start(room(), items, 0), 1);
  g = L.guess(g, 'a', L.pictureAt(g)!.answer, 2).game;
  expect(phoneView(g, 2, 'a', { spectator: true })).toMatchObject({ you: { lastNote: null, solved: false } });
  expect(JSON.stringify(phoneView(g, 2))).not.toContain('"hint":');
});

it('does not echo a private draw prompt even when that drawing never entered the deck', () => {
  const prompts = ['SecretGlacierCanary', 'HiddenBanjoCanary', 'PrivateButterflyCanary', 'UnseenTeapotCanary'];
  let g = L.start(room('draw'), photos.map((p, i) => ({ ...p, answer: prompts[i] })), 0);
  const unused = g.drawPrompts.b;
  g = L.submitDraw(g, 'a', ink, 1);
  g = L.tick(g, L.DRAW_MS);
  g = L.guess(g, 'b', unused, L.DRAW_MS + 1).game;
  expect(g.guesses).toEqual([]);
  expect(JSON.stringify(phoneView(g, L.DRAW_MS + 1, 'c'))).not.toContain(unused);
});

it('masks future-round answers in player names during roundEnd and unmasks only when over', () => {
  let g = L.start(room(), photos, 0);
  const futureAnswer = g.items[1].answer;
  // Rename player 'a' to include round 2's secret answer and give them the lead.
  g = { ...g, players: g.players.map((p) => (p.pid === 'a' ? { ...p, name: futureAnswer, score: 900 } : p)) };
  g = L.revealAnswer(g, 10);
  expect(g.phase).toBe('roundEnd');
  const recap = phoneView(g, 10, 'b');
  if (recap.phase !== 'roundEnd') throw new Error('Expected roundEnd');
  expect(recap.players.find((p) => p.pid === 'a')?.name).toBe('Player');
  expect(recap.leader?.name).toBe('Player');
  expect(recap.standings[0].name).toBe('Player');
  expect(JSON.stringify(recap)).not.toContain(futureAnswer);

  // Advance to over: all rounds are done so player names are unmasked.
  let t = 11;
  while (g.phase !== 'over') g = L.step(g, t++);
  const finalView = phoneView(g, t, 'b');
  if (finalView.phase !== 'over') throw new Error('Expected over');
  expect(finalView.players.find((p) => p.pid === 'a')?.name).toBe(futureAnswer);
  expect(finalView.standings[0].name).toBe(futureAnswer);
});

it('keeps TV drawing progress host-only and masked guesses out of all feeds', () => {
  let g = L.start(room('draw', 4), photos, 0, 'a');
  g = L.submitDraw(g, 'b', ink, 1);
  g = L.leave(g, 'c', 2);
  expect(hostView(g, 2)).toMatchObject({ drawerPids: ['b', 'd'], drawnPids: ['b'] });
  const online = new Set(['a', 'b', 'd']);
  for (const [pid, spectator] of [['a', false], ['b', false], ['d', false], ['d', true]] as const) {
    const wire = JSON.stringify(phoneView(g, 2, pid, { spectator, online, localPid: 'a' }));
    assertNoFields(wire);
    expect(wire).not.toMatch(/"(drawerPids|drawnPids)":/);
    for (const [owner, prompt] of Object.entries(g.drawPrompts)) {
      expect(wire.includes(prompt)).toBe(!spectator && pid === 'd' && owner === 'd');
    }
  }
  g = L.submitDraw(g, 'd', ink, 3);
  g = L.guess(g, 'a', 'MaskedInputCanary', 4, online, 1, true).game;
  expect(phoneView(g, 4, 'a', { online, localPid: 'a' })).toMatchObject({
    phase: 'reveal', hostPid: 'b', you: { lastNote: 'miss' }, feed: [],
  });
  for (const [pid, spectator] of [['a', false], ['d', false], ['d', true]] as const) {
    const wire = JSON.stringify(phoneView(g, 4, pid, { spectator }));
    assertNoFields(wire);
    expect(wire).not.toContain('MaskedInputCanary');
    for (const item of g.items) expect(wire).not.toContain(item.answer);
  }
});
