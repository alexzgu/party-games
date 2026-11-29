// What a save shares to Community: the description on screen and Private, through every route
// that publishes. A fake fetch, a fake pass and a fake key only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from './settings.svelte';
import { viaPass } from './claude';
import { afterRun, cleanDescription, failureWords, packPrint, publishPack, shareByHand, shareStatusNow, shareWizardPack } from './library';
import { ShareChoice } from './shareChoice.svelte';
import { customDecks, customQuiz, type QuizBoard, type WordDeck } from './content';
import { markPackShared, setPackPrivate } from './packfile';
import { setUsername } from './username';
import { tidyBoard } from '../games/quiz/board';
import { morePrompt } from './addMore';

const PASS = 'fake.pass';
const KEY = 'sk-ant-test-not-a-real-key-000000';

function server() {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ id: 'AAAAAAAAAAAA', created: true }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
const sent = (fetch: ReturnType<typeof server>, n = 0) => JSON.parse(String(fetch.mock.calls[n][1]?.body));
const saved = (id: string) => customDecks.all().find((d) => d.id === id)!;
/** The content an editor's line is shown for: the pack as saved now (SharePack's `print`). */
const printOf = (id: string) => packPrint('forehead', saved(id));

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

/** The line on screen as a review renders it: only while saving would publish (`shows`). */
function shown(c: ShareChoice): ShareChoice {
  if (c.shows) c.onScreen();
  return c;
}
/** A review of a new Heads Down. pack whose run went through the pass, as a make page holds it. */
function review(): ShareChoice {
  const c = new ShareChoice('forehead');
  c.runStarts(0);
  return shown(c);
}
/** The pack the request "words for Casey's surprise party" made, before the review stamps it (wizardAsk.ts `wizardMade`). */
const made = (): WordDeck => ({ id: 'my-casey', name: 'Surprise Party', emoji: '✨', blurb: 'A Heads Down. pack', about: "words for Casey's surprise party", words: ['Cake', 'Balloons'] });

/** Saves `pack` as stamped by `c`, then writes its marks and shares it, as every make page and Add more does. */
async function saveAndShare(c: ShareChoice, pack: WordDeck, isNew = true): Promise<WordDeck> {
  customDecks.put(c.stamp(pack, isNew));
  await c.saved(pack.id, isNew);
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
    customDecks.put({ ...made(), blurb: 'Words for the group' }, () => ({ shared: true }));
    const c = new ShareChoice('forehead', { target: () => saved('my-casey') });
    c.runStarts(0);
    shown(c);
    expect([c.shows, c.text]).toEqual([true, 'Words for the group']);
    await saveAndShare(c, { ...saved('my-casey'), words: ['Confetti', 'Cake', 'Balloons'] }, false);
    expect(sent(fetch)).toMatchObject({ blurb: 'Words for the group', items: ['Confetti', 'Cake', 'Balloons'] });
  });

  it('goes by hand only as the field says', async () => {
    const fetch = server();
    customDecks.put(made());
    expect((await shareByHand('forehead', 'my-casey', { description: 'A party pack', private: false, shown: true, print: printOf('my-casey') })).ok).toBe(true);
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
    const asShown = { description: 'Anything', private: false, shown: true, print: printOf('my-casey') };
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
    customDecks.put(made(), () => ({ shared: true }));
    expect(await publishPack('forehead', saved('my-casey'), { description: 'x', private: true, shown: true, print: printOf('my-casey') })).toEqual({ ok: false, reason: 'private' });
    expect(await shareWizardPack('forehead', saved('my-casey'), { description: 'x', private: true, byPass: true, shown: true })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('clears the shared mark of a pack made private, keeps it unmarked when a share lands later, and says it was shared', async () => {
    let answer = () => {};
    const fetch = vi.fn(() => new Promise<Response>((done) => { answer = () => done(Response.json({ id: 'AAAAAAAAAAAA' })); }));
    vi.stubGlobal('fetch', fetch);
    customDecks.put(made(), () => ({ shared: true }));
    const going = shareByHand('forehead', 'my-casey', { description: 'Party', private: false, shown: true, print: printOf('my-casey') });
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
    const c = shown(new ShareChoice('quiz', { passed: () => draft.shared === true }));
    const out = c.stamp({ ...tidyBoard(draft), id: 'my-space' }, true);
    customQuiz.put(out);
    await c.saved(out.id, true);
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

  it('drafted through a pass and saved once the pass was forgotten is neither sent nor marked shared', async () => {
    const fetch = server();
    const board: QuizBoard = { id: '', name: 'Space', blurb: 'A Big Board pack', categories: [{ name: 'Planets', clues: [{ clue: 'The red one.', answer: 'Mars' }] }] };
    const draft = afterRun(board, viaPass(), true);
    settings.wizardPass = ''; // forgotten before the board is saved: no line by Save
    const c = shown(new ShareChoice('quiz', { passed: () => draft.shared === true }));
    expect(c.shows).toBe(false);
    const out = c.stamp({ ...tidyBoard(draft), id: 'my-space' }, true);
    customQuiz.put(out);
    expect(await c.saved(out.id, true)).toEqual([false]);
    expect(customQuiz.all()[0].shared).toBeUndefined();
    expect(shareStatusNow('quiz', 'my-space')).toBe('new');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('what a line showed', () => {
  const editorLine = () => new ShareChoice('forehead', { target: () => saved('my-casey'), print: () => printOf('my-casey') });

  it('is exactly what a share sends: a pack changed in another tab since is refused before anything is sent', async () => {
    const fetch = server();
    customDecks.put({ ...made(), blurb: 'Our words' });
    const a = editorLine();
    a.onScreen();
    a.seen(a.text, a.print); // tab A's line renders, then "Share it" waits
    customDecks.put({ ...saved('my-casey'), blurb: 'Edited in B', words: ['Confetti', 'Cake', 'Balloons'] }); // tab B
    expect(a.value.description).toBe('Our words'); // what A's line showed, never read again
    expect(await shareByHand('forehead', 'my-casey', a.value)).toEqual({ ok: false, reason: 'changed' });
    expect(failureWords('changed', 'share')).toBe('This pack changed somewhere else. Look again, then share.');
    expect(fetch).not.toHaveBeenCalled();
    // Reloaded, the line renders for the pack as it is now, and that is what goes.
    a.seen(a.text, a.print);
    expect((await shareByHand('forehead', 'my-casey', a.value)).ok).toBe(true);
    expect(sent(fetch)).toMatchObject({ blurb: 'Edited in B', items: ['Confetti', 'Cake', 'Balloons'] });
  });

  it("binds a review's save to the content that review saved", async () => {
    const fetch = server();
    const c = review();
    customDecks.put(c.stamp(made(), true));
    const ours = saved('my-casey');
    customDecks.put({ ...ours, words: ['Not from this review'] }); // written over before the share went
    expect(await shareWizardPack('forehead', ours, c.value, true)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(saved('my-casey').shared).toBeUndefined();
  });
});

describe('a choice belongs to one review of one pack', () => {
  it('starts afresh with a new run or review, and never follows the player to another pack', () => {
    customDecks.put({ ...made(), id: 'my-old', blurb: 'Our own words' }, () => ({ shared: true }));
    let dest: string | null = null;
    const c = new ShareChoice('forehead', { target: () => (dest ? saved(dest) : null) });
    c.runStarts(0);
    c.text = 'For Dana only';
    c.isPrivate = true;
    c.runStarts(5); // "More" on the same review keeps them
    expect([c.text, c.isPrivate]).toEqual(['For Dana only', true]);
    c.runStarts(0); // the review was thrown away and a new run starts
    expect([c.text, c.isPrivate]).toEqual(['A Heads Down. pack', false]);
    c.text = 'Typed again';
    c.isPrivate = true;
    c.reset(); // a new review opens (Triage.svelte)
    expect([c.text, c.isPrivate]).toEqual(['A Heads Down. pack', false]);
    c.text = 'For the new pack';
    c.isPrivate = true;
    dest = 'my-old'; // "Save to" picks another pack
    expect([c.text, c.isPrivate, c.value.private]).toEqual(['Our own words', false, false]);
  });
});

describe('the marks a save cannot change', () => {
  /** A pack made through the pass and shared, as a make page saves it. */
  async function sharedPack(fetch: ReturnType<typeof server>): Promise<WordDeck> {
    await saveAndShare(review(), made());
    fetch.mockClear();
    return saved('my-casey');
  }

  it('keeps a pack private when a stale copy is saved after it was made private, and sends nothing', async () => {
    const fetch = server();
    const stale = await sharedPack(fetch);
    // Tab A opens Add more on the shared pack: its line shows.
    const a = new ShareChoice('forehead', { target: () => stale });
    a.runStarts(0);
    shown(a);
    // Tab B makes it private; then A saves its new words, and a stale Fix save lands too.
    expect(setPackPrivate('forehead', 'my-casey', true)).toBe(true);
    customDecks.put(a.stamp({ ...stale, words: ['Confetti', ...stale.words] }, false));
    await a.saved('my-casey', false);
    customDecks.put({ ...stale, words: ['Fixed', 'Balloons'] });
    expect([saved('my-casey').private, saved('my-casey').shared]).toEqual([true, undefined]);
    expect(saved('my-casey').words).toEqual(['Fixed', 'Balloons']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never publishes on a save whose line was not on screen, though the pack was shared meanwhile', async () => {
    const fetch = server();
    customDecks.put(made());
    const a = new ShareChoice('forehead', { target: () => saved('my-casey') });
    a.runStarts(0);
    shown(a);
    expect(a.shows).toBe(false); // not shared: no line on A's review
    expect((await shareByHand('forehead', 'my-casey', { description: 'Party', private: false, shown: true, print: printOf('my-casey') })).ok).toBe(true); // tab B
    fetch.mockClear();
    customDecks.put(a.stamp({ ...saved('my-casey'), words: ['Confetti', 'Cake', 'Balloons'] }, false));
    await a.saved('my-casey', false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await publishPack('forehead', saved('my-casey'), { description: 'Party', private: false, shown: false, print: printOf('my-casey') })).toEqual({ ok: false, reason: 'unseen' });
    expect(await shareWizardPack('forehead', saved('my-casey'), { description: 'Party', private: false, shown: false, byPass: true })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stamps Private chosen on screen even when the pass went before Save', async () => {
    const fetch = server();
    const c = review();
    c.isPrivate = true;
    settings.wizardPass = ''; // a refused pass is forgotten while the review is open
    const after = await saveAndShare(c, made());
    expect([after.private, after.shared]).toEqual([true, undefined]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never publishes a pack whose save on this phone failed', async () => {
    const fetch = server();
    const c = review();
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(customDecks.put(c.stamp(made(), true))).toBe(false);
    full.mockRestore();
    expect(await c.saved('my-casey', true)).toEqual([false]);
    expect(await publishPack('forehead', made(), c.value)).toEqual({ ok: false, reason: 'missing' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps what the pack was about once sharing renamed its description', async () => {
    const fetch = server();
    const p = await sharedPack(fetch);
    expect([p.blurb, p.about]).toEqual(['A Heads Down. pack', made().about]);
    // Add more reads it; an update to the library never carries it.
    expect(morePrompt({ name: p.name, blurb: p.blurb, about: p.about, have: [] }, { count: 5, steer: '' }, 'words')).toContain("About: words for Casey's surprise party");
    expect((await shareByHand('forehead', p.id, { description: p.blurb, private: false, shown: true, print: printOf(p.id) })).ok).toBe(true);
    expect(JSON.stringify(sent(fetch))).not.toContain('Casey');
  });
});

describe('a line beside a choice of packs', () => {
  it("never puts a new pack's line on a pack it does not describe", async () => {
    const fetch = server();
    customDecks.put({ ...made(), id: 'my-old', blurb: 'Our own words' }, () => ({ shared: true }));
    const c = review(); // the save step's line, for a new pack
    c.text = 'Typed for the new pack';
    c.isPrivate = true;
    customDecks.put(c.stamp({ ...saved('my-old'), words: ['Confetti', 'Cake'] }, false)); // "+ my-old" instead
    await c.saved('my-old', false);
    expect(saved('my-old')).toMatchObject({ blurb: 'Our own words', shared: true, words: ['Confetti', 'Cake'] });
    expect(saved('my-old').private).toBeUndefined();
    c.isPrivate = false;
    customDecks.put(c.stamp({ ...saved('my-old'), words: ['Hats'] }, false));
    await c.saved('my-old', false);
    expect(saved('my-old').blurb).toBe('Our own words');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('sharing by hand', () => {
  it("starts from the description the player wrote, never one made from the request", () => {
    customDecks.put({ ...made(), blurb: '90s trivia night' });
    const own = new ShareChoice('forehead', { target: () => saved('my-casey') });
    expect(own.text).toBe('90s trivia night');
    customDecks.put(made()); // neutral, the request kept as `about`
    expect(own.text).toBe('A Heads Down. pack');
    customDecks.put({ ...made(), blurb: "Conjured by Fizzwick: words for Casey's surprise party" }); // an older version's
    expect(own.text).toBe('A Heads Down. pack');
    customDecks.put({ ...made(), blurb: '' });
    expect(own.text).toBe('A Heads Down. pack');
  });

  it("keeps what the pack was about when an editor's copy without it is saved after a share", async () => {
    customDecks.put({ ...made(), blurb: '90s trivia night', about: undefined });
    const editor = saved('my-casey'); // open in an editor
    expect(markPackShared('forehead', 'my-casey', 'Shared words')).toBe(true); // a share by hand landed
    expect([saved('my-casey').blurb, saved('my-casey').about]).toEqual(['Shared words', '90s trivia night']);
    customDecks.put({ ...editor, blurb: 'Shared words', words: ['Hats', ...editor.words] }); // the editor's next save
    expect(saved('my-casey').about).toBe('90s trivia night');
    customDecks.put({ ...editor, about: 'Something else' }); // nor changed by a stale copy's
    expect(saved('my-casey').about).toBe('90s trivia night');
  });

  it("keeps the player's description through a share, and through Private on then off", async () => {
    const fetch = server();
    customDecks.put({ ...made(), blurb: '90s trivia night' });
    const own = new ShareChoice('forehead', { target: () => saved('my-casey'), print: () => printOf('my-casey') });
    own.onScreen(); // the editor's line, with its Share button
    expect((await shareByHand('forehead', 'my-casey', own.value)).ok).toBe(true);
    expect(sent(fetch).blurb).toBe('90s trivia night');
    setPackPrivate('forehead', 'my-casey', true);
    setPackPrivate('forehead', 'my-casey', false);
    expect([saved('my-casey').blurb, own.text]).toEqual(['90s trivia night', '90s trivia night']);
  });
});

describe('a description', () => {
  it('is cut by whole characters, never inside an emoji', () => {
    const d = cleanDescription('forehead', `${'a'.repeat(78)}👍🏽 more`);
    expect(d).toBe('a'.repeat(78));
    expect(cleanDescription('forehead', `${'a'.repeat(76)}👍🏽`)).toBe(`${'a'.repeat(76)}👍🏽`);
  });
});
