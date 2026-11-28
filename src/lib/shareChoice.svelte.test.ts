// What a save shares to Community: the description on screen and Private, through every route
// that publishes. A fake fetch, a fake pass and a fake key only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from './settings.svelte';
import { viaPass } from './claude';
import { afterRun, publishPack, shareByHand, shareStatusNow, shareWizardPack } from './library';
import { ShareChoice } from './shareChoice.svelte';
import { customDecks, customQuiz, type QuizBoard, type WordDeck } from './content';
import { setPackPrivate } from './packfile';
import { setUsername } from './username';
import { tidyBoard } from '../games/quiz/board';

const PASS = 'fake.pass';
const KEY = 'sk-ant-test-not-a-real-key-000000';

function server() {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ id: 'AAAAAAAAAAAA', created: true }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
const sent = (fetch: ReturnType<typeof server>, n = 0) => JSON.parse(String(fetch.mock.calls[n][1]?.body));
const saved = (id: string) => customDecks.all().find((d) => d.id === id)!;

beforeEach(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
  settings.wizardPass = PASS;
  setUsername('Sneaky Otter');
});
afterEach(() => {
  vi.unstubAllGlobals();
  settings.apiKey = '';
  settings.wizardPass = '';
});

/** A review of a new Heads Down. pack whose run went through the pass, as a make page holds it. */
function review(): ShareChoice {
  const c = new ShareChoice('forehead');
  c.runStarts(0);
  return c;
}
/** The pack the request "words for Casey's surprise party" made, before the review stamps it. */
const made = (): WordDeck => ({ id: 'my-casey', name: 'Surprise Party', emoji: '✨', blurb: "Conjured by Fizzwick: words for Casey's surprise party", words: ['Cake', 'Balloons'] });

/** Saves `pack` as stamped by `c` and shares it, as every make page and Add more does. */
async function saveAndShare(c: ShareChoice, pack: WordDeck, isNew = true): Promise<WordDeck> {
  customDecks.put(c.stamp(pack, isNew));
  await shareWizardPack('forehead', saved(pack.id), c.value);
  return saved(pack.id);
}

describe('the description a pack is shared with', () => {
  it('is the neutral one for a field left as it was, never the request', async () => {
    const fetch = server();
    const c = review();
    expect([c.shows, c.text]).toEqual([true, 'A Heads Down. pack']);
    const after = await saveAndShare(c, made());
    expect(sent(fetch).blurb).toBe('A Heads Down. pack');
    expect(JSON.stringify(sent(fetch))).not.toContain('Casey');
    expect(after).toMatchObject({ blurb: 'A Heads Down. pack', shared: true });
  });

  it('is the neutral one for an emptied field', async () => {
    const fetch = server();
    const c = review();
    c.text = '   ';
    await saveAndShare(c, made());
    expect(sent(fetch).blurb).toBe('A Heads Down. pack');
  });

  it('is exactly what the field says, spaces squeezed, under the username shown', async () => {
    const fetch = server();
    const c = review();
    c.text = '  Party  words for the group ';
    await saveAndShare(c, made());
    expect(sent(fetch)).toMatchObject({ blurb: 'Party words for the group', username: 'Sneaky Otter' });
    expect(saved('my-casey').blurb).toBe('Party words for the group');
  });

  it("starts from an already shared pack's own description when adding to it", async () => {
    const fetch = server();
    customDecks.put({ ...made(), blurb: 'Words for the group', shared: true });
    const c = new ShareChoice('forehead', { target: () => saved('my-casey') });
    c.runStarts(0);
    expect([c.shows, c.text]).toEqual([true, 'Words for the group']);
    await saveAndShare(c, { ...saved('my-casey'), words: ['Confetti', 'Cake', 'Balloons'] }, false);
    expect(sent(fetch)).toMatchObject({ blurb: 'Words for the group', items: ['Confetti', 'Cake', 'Balloons'] });
  });

  it('goes by hand only as the field says', async () => {
    const fetch = server();
    customDecks.put(made());
    expect((await shareByHand('forehead', 'my-casey', { description: 'A party pack', private: false })).ok).toBe(true);
    expect(sent(fetch).blurb).toBe('A party pack');
    expect(saved('my-casey')).toMatchObject({ blurb: 'A party pack', shared: true });
    expect(shareStatusNow('forehead', 'my-casey')).toBe('current');
  });
});

describe('a private pack', () => {
  it('is never handed to the upload, by any route', async () => {
    const fetch = server();
    const c = review();
    c.isPrivate = true;
    const after = await saveAndShare(c, made());
    expect(after.private).toBe(true);
    expect(after.shared).toBeUndefined();
    expect(after.blurb).toBe(made().blurb); // kept on this phone as it was
    // Sharing by hand, a later Add more, a retry with the pack as given: all refused before any call.
    const asShown = { description: 'Anything', private: false };
    expect(await shareByHand('forehead', 'my-casey', asShown)).toEqual({ ok: false, reason: 'private' });
    expect(await publishPack('forehead', after, asShown)).toEqual({ ok: false, reason: 'private' });
    expect(await publishPack('forehead', { ...after, private: undefined }, asShown)).toEqual({ ok: false, reason: 'private' }); // the saved one is private
    expect(await shareWizardPack('forehead', { ...after, shared: true }, { ...asShown, byPass: true })).toBe(false);
    const more = new ShareChoice('forehead', { target: () => saved('my-casey') });
    more.runStarts(0);
    expect(more.shows).toBe(false);
    const added = await saveAndShare(more, { ...saved('my-casey'), words: ['Confetti', ...after.words] }, false);
    expect([added.private, added.shared]).toEqual([true, undefined]);
    expect(shareStatusNow('forehead', 'my-casey')).toBe('off');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses a share set to private, whatever the pack says', async () => {
    const fetch = server();
    customDecks.put({ ...made(), shared: true });
    expect(await publishPack('forehead', saved('my-casey'), { description: 'x', private: true })).toEqual({ ok: false, reason: 'private' });
    expect(await shareWizardPack('forehead', saved('my-casey'), { description: 'x', private: true, byPass: true })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('clears the shared mark of a pack made private, keeps it unmarked when a share lands later, and says it was shared', async () => {
    let answer = () => {};
    const fetch = vi.fn(() => new Promise<Response>((done) => { answer = () => done(Response.json({ id: 'AAAAAAAAAAAA' })); }));
    vi.stubGlobal('fetch', fetch);
    customDecks.put({ ...made(), shared: true });
    const going = shareByHand('forehead', 'my-casey', { description: 'Party', private: false });
    expect(setPackPrivate('forehead', 'my-casey', true)).toBe(true); // switched while the share was on its way
    answer();
    await going;
    expect([saved('my-casey').private, saved('my-casey').shared]).toEqual([true, undefined]);
    const line = new ShareChoice('forehead', { target: () => saved('my-casey') });
    expect(line.wasShared).toBe(true); // the line says the copy in Community stays
    // Saving with both marks keeps only Private.
    customDecks.put({ ...saved('my-casey'), shared: true });
    expect(saved('my-casey').shared).toBeUndefined();
    // Off again: an ordinary pack of the player's own, never shared until they share it.
    setPackPrivate('forehead', 'my-casey', false);
    expect([saved('my-casey').private, shareStatusNow('forehead', 'my-casey')]).toEqual([undefined, 'new']);
  });
});

describe('a Big Board', () => {
  /** A board Fizzwick wrote, kept as MakeBoard keeps its draft, then saved as BoardEditor saves it. */
  async function drafted(): Promise<{ c: ShareChoice; fetch: ReturnType<typeof server> }> {
    const fetch = server();
    const board: QuizBoard = { id: '', name: 'Space', blurb: 'Conjured by Fizzwick: space for Casey', categories: [{ name: 'Planets', clues: [{ clue: 'The red one.', answer: 'Mars' }] }] };
    const draft = afterRun(board, viaPass(), true); // MakeBoard: through a pass only when the wizard ran on one
    const c = new ShareChoice('quiz', { passed: () => draft.shared === true });
    const out = c.stamp({ ...tidyBoard(draft), id: 'my-space' }, true);
    customQuiz.put(out);
    await shareWizardPack('quiz', out, c.value);
    return { c, fetch };
  }

  it("made with the player's own key beside an old pass is never published", async () => {
    settings.apiKey = KEY;
    const { c, fetch } = await drafted();
    expect(c.shows).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(customQuiz.all()[0].shared).toBeUndefined();
  });

  it('made through the pass is published with the description on screen', async () => {
    const { c, fetch } = await drafted();
    expect(c.shows).toBe(true);
    expect(sent(fetch).blurb).toBe('A Big Board pack');
  });
});
