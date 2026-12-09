// What a save shares to Community: the description on screen and Private, through every route
// that publishes. A fake fetch, a fake pass and a fake key only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from './settings.svelte';
import { viaPass } from './claude';
import { afterRun, cleanDescription, failureWords, onLibraryNote, packPrint, publishPack, shareByHand, shareStatusNow, shareWizardPack } from './library';
import { editorChoice, SHARE_CHANGES_NOTE, ShareChoice } from './shareChoice.svelte';
import { customBrawl, customDecks, customQuiz, type BrawlPack, type HandPack, type QuizBoard, type SketchPack, type SnarkPack, type WordDeck } from './content';
import { lastShared } from './shareLog.svelte';
import { listedPack, markPackShared, packPayload, partsOf, putSplit, setPackPrivate, splitNote } from './packfile';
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

/** A server that answers nothing until the request is aborted. */
function hanging() {
  const fetch = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_done, fail) => {
    init?.signal?.addEventListener('abort', () => fail(new DOMException('Aborted', 'AbortError')));
  }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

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

/**
 * Saves `pack` as every make page and Add more does: a new one stamped by `c`, then marked and
 * shared (`saved`); one added to, as it is, then marked only (`added`, which never sends).
 */
async function saveAndShare(c: ShareChoice, pack: WordDeck, isNew = true): Promise<WordDeck> {
  if (isNew) {
    customDecks.put(c.stamp(pack));
    await c.saved(pack.id);
  } else {
    customDecks.put(pack);
    c.added(pack.id);
  }
  return saved(pack.id);
}
/** A pack editor's line, rendered for the pack as saved now (SharePack). */
function editorLine(id: string): ShareChoice {
  const c = new ShareChoice('forehead', { target: () => saved(id), print: () => printOf(id) });
  c.onScreen();
  c.seen(c.text, c.print);
  return c;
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

  it("starts from an already shared pack's own description, on its editor's line once Add more saved to it", async () => {
    const fetch = server();
    customDecks.put({ ...made(), blurb: 'Words for the group' }, () => ({ shared: true }));
    const c = new ShareChoice('forehead', { target: () => saved('my-casey') });
    c.runStarts(0);
    shown(c);
    expect([c.shows, c.text]).toEqual([false, 'Words for the group']); // no line on Add more: it publishes nothing
    await saveAndShare(c, { ...saved('my-casey'), words: ['Confetti', 'Cake', 'Balloons'] }, false);
    expect(fetch).not.toHaveBeenCalled();
    expect((await shareByHand('forehead', 'my-casey', editorLine('my-casey').value)).ok).toBe(true); // "Share changes"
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

  it('clears the shared mark of a pack made private, aborts a share still on its way, and says it may be in Community', async () => {
    const fetch = hanging();
    customDecks.put(made(), () => ({ shared: true }));
    const going = shareByHand('forehead', 'my-casey', { description: 'Party', private: false, shown: true, print: printOf('my-casey') });
    expect(shareStatusNow('forehead', 'my-casey')).toBe('sending');
    expect(setPackPrivate('forehead', 'my-casey', true)).toBe(true); // switched while the share was on its way
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true); // the request already sent is stopped
    expect(await going).toEqual({ ok: false, reason: 'stopped' });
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

describe('a share on its way', () => {
  it('that the server took before Private was switched on is noted, never marked shared, and the line says so', async () => {
    let answer = () => {};
    const fetch = vi.fn(() => new Promise<Response>((done) => { answer = () => done(Response.json({ id: 'AAAAAAAAAAAA' })); }));
    vi.stubGlobal('fetch', fetch);
    customDecks.put(made(), () => ({ shared: true }));
    const going = shareByHand('forehead', 'my-casey', { description: 'Party', private: false, shown: true, print: printOf('my-casey') });
    answer(); // the server answers first
    expect(setPackPrivate('forehead', 'my-casey', true)).toBe(true);
    expect(await going).toEqual({ ok: false, reason: 'madePrivate' }); // read from storage again before marking
    expect(failureWords('madePrivate', 'share')).toBe('Already shared: this stops updates.');
    expect([saved('my-casey').private, saved('my-casey').shared]).toEqual([true, undefined]);
    expect(new ShareChoice('forehead', { target: () => saved('my-casey') }).wasShared).toBe(true); // "Already shared: this stops updates"
  });

  it('stops when the screen that started it goes: never marked shared, and the pack never reads as shared as it is', async () => {
    const fetch = hanging();
    customDecks.put(made());
    const left = new AbortController();
    const going = shareByHand('forehead', 'my-casey', { description: 'Party', private: false, shown: true, print: printOf('my-casey') }, left.signal);
    left.abort();
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(await going).toEqual({ ok: false, reason: 'stopped' });
    expect(saved('my-casey').shared).toBeUndefined();
    expect(shareStatusNow('forehead', 'my-casey')).toBe('new');
    expect(lastShared('forehead', 'my-casey')?.print).toBe(''); // the library may have it: a later share updates the same entry
    expect(failureWords('stopped', 'share')).toBe('Sharing stopped. It may already be in Community.');
  });

  it("of Fizzwick's that the server took as another tab made the pack private says the copy in Community stays", async () => {
    let answer = () => {};
    const fetch = vi.fn(() => new Promise<Response>((done) => { answer = () => done(Response.json({ id: 'AAAAAAAAAAAA' })); }));
    vi.stubGlobal('fetch', fetch);
    const notes: string[] = [];
    const stop = onLibraryNote((n) => notes.push(n));
    const c = review();
    customDecks.put(c.stamp(made()));
    const going = c.saved('my-casey');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    answer();
    setPackPrivate('forehead', 'my-casey', true);
    expect(await going).toEqual([false]);
    expect([saved('my-casey').private, saved('my-casey').shared]).toEqual([true, undefined]);
    expect(notes).toEqual(['“Surprise Party” is private now. Already shared: this stops updates.']);
    stop();
  });

  it("of Fizzwick's is stopped by Private too, with no failure note", async () => {
    const fetch = hanging();
    const notes: string[] = [];
    const stop = onLibraryNote((n) => notes.push(n));
    const c = review();
    customDecks.put(c.stamp(made()));
    const going = c.saved('my-casey');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    setPackPrivate('forehead', 'my-casey', true);
    expect(await going).toEqual([false]);
    expect(notes).toEqual([]);
    stop();
  });
});

describe('a save that splits a new pack too long for one', () => {
  const titles = (n: number, what = 'Fighter') => Array.from({ length: n }, (_, i) => `${what} number ${i}`);
  it('publishes none of it and marks no part shared: both are on this phone, to share by hand', async () => {
    const fetch = server();
    const c = new ShareChoice('brawl');
    c.runStarts(0);
    shown(c);
    const pack: BrawlPack = { id: 'my-brawl', name: 'Brawl', blurb: 'A Doodle Brawl pack', titles: titles(450) };
    expect(partsOf('brawl', pack)).toBe(2); // what the review says ("saved as 2 packs"), by the split's own rule
    const parts = putSplit('brawl', c.stamp(pack));
    expect(parts).toHaveLength(2);
    expect(await c.saved(parts.map((p) => p.id))).toEqual([false, false]);
    expect(fetch).not.toHaveBeenCalled();
    expect(parts.map((p) => p.titles.length)).toEqual([225, 225]);
    const [mine, rest] = customBrawl.all().filter((p) => p.custom);
    expect([mine.shared, rest.shared]).toEqual([undefined, undefined]);
    expect([shareStatusNow('brawl', mine.id), shareStatusNow('brawl', rest.id)]).toEqual(['new', 'new']); // ordinary packs: each editor offers Share
    expect(splitNote(parts.map((p) => p.name), true)).toBe('Too many for one pack: “Brawl” and “Brawl (2)” are on this phone, not shared. Share each from its editor.');
    expect(splitNote(parts.map((p) => p.name), false)).toBe('Too many for one pack: the rest are in “Brawl (2)”.');
  });

  it('marks neither shared when the upload fails, and keeps both private when Private was on', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const c = new ShareChoice('brawl');
    c.runStarts(0);
    shown(c);
    const parts = putSplit('brawl', c.stamp({ id: 'my-brawl', name: 'Brawl', blurb: '', titles: titles(450) } as BrawlPack));
    expect(await c.saved(parts.map((p) => p.id))).toEqual([false, false]);
    expect(customBrawl.all().filter((p) => p.custom).map((p) => p.shared)).toEqual([undefined, undefined]);
    const d = new ShareChoice('brawl');
    d.runStarts(0);
    shown(d);
    d.isPrivate = true;
    const more = putSplit('brawl', d.stamp({ id: 'my-other', name: 'Other', blurb: '', titles: titles(450, 'Boxer') } as BrawlPack));
    await d.saved(more.map((p) => p.id));
    expect(more.map((p) => customBrawl.all().find((x) => x.id === p.id)?.private)).toEqual([true, true]);
  });
});

describe('a save that adds to a saved pack (Add more, "Save to", stock answers)', () => {
  it("sends nothing, though the pack is shared, and says to share the changes from its editor", async () => {
    const fetch = server();
    await saveAndShare(review(), made()); // shared, with a record of what the library took
    fetch.mockClear();
    const notes: string[] = [];
    const stop = onLibraryNote((n) => notes.push(n));
    const c = new ShareChoice('forehead', { target: () => saved('my-casey') });
    c.runStarts(0); // the review opens on the pack as stored now
    shown(c);
    expect(c.shows).toBe(false); // no line: nothing on this review is published
    customDecks.put({ ...saved('my-casey'), words: ['Edited in B', 'Cake', 'Balloons'] }); // tab B
    const after = await saveAndShare(c, { ...saved('my-casey'), words: ['Confetti', ...saved('my-casey').words] }, false);
    expect(after.words).toEqual(['Confetti', 'Edited in B', 'Cake', 'Balloons']); // the additions are saved
    expect(fetch).not.toHaveBeenCalled();
    expect(notes).toEqual([SHARE_CHANGES_NOTE]);
    expect(SHARE_CHANGES_NOTE).toBe('Saved. Share changes to update Community.');
    expect([after.shared, shareStatusNow('forehead', 'my-casey')]).toEqual([true, 'changed']); // the editor offers "Share changes"
    stop();
  });

  it('never sends, even when nothing else changed the pack: "Share changes" sends it whole, as its editor shows it', async () => {
    const fetch = server();
    await saveAndShare(review(), made());
    fetch.mockClear();
    const c = new ShareChoice('forehead', { target: () => saved('my-casey') });
    c.runStarts(0);
    shown(c);
    await saveAndShare(c, { ...saved('my-casey'), words: ['Confetti', ...saved('my-casey').words] }, false);
    expect(fetch).not.toHaveBeenCalled();
    expect((await shareByHand('forehead', 'my-casey', editorLine('my-casey').value)).ok).toBe(true);
    expect(sent(fetch).items).toEqual(['Confetti', 'Cake', 'Balloons']);
  });

  it('never sends through the review of a pack already saved, by any call', async () => {
    const fetch = server();
    await saveAndShare(review(), made());
    fetch.mockClear();
    const c = new ShareChoice('forehead', { target: () => saved('my-casey') });
    c.runStarts(0);
    shown(c);
    c.onScreen(); // even with a line counted as on screen
    c.text = 'Typed here';
    customDecks.put(c.stamp({ ...saved('my-casey'), words: ['Confetti', 'Cake', 'Balloons'] }));
    expect(saved('my-casey').blurb).toBe('A Heads Down. pack'); // nothing stamped on it
    expect(await c.saved('my-casey')).toEqual([false]);
    c.added('my-casey');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('takes the shared mark off after a run not through the pass, with no note', async () => {
    server();
    await saveAndShare(review(), made());
    const notes: string[] = [];
    const stop = onLibraryNote((n) => notes.push(n));
    settings.apiKey = KEY; // this run is the host's key
    const c = new ShareChoice('forehead', { target: () => saved('my-casey') });
    c.runStarts(0);
    const after = await saveAndShare(c, { ...saved('my-casey'), words: ['Confetti', ...saved('my-casey').words] }, false);
    expect([after.shared, notes]).toEqual([undefined, []]);
    stop();
  });
});

describe('what a line says goes', () => {
  it('names everything a pack carries, the same way in every game', () => {
    expect(packPayload('forehead', listedPack('forehead', ['Cake', 'Hats', 'Balloons']))).toBe('3 words');
    expect(packPayload('forehead', listedPack('forehead', ['Cake']))).toBe('1 word');
    expect(packPayload('dial', listedPack('dial', [{ left: 'Cold', right: 'Hot' }, { left: 'Bad', right: 'Good' }]))).toBe('2 cards');
    const snark: SnarkPack = { id: '', name: '', blurb: '', prompts: ['A bad boat name', 'A bad pet'], safety: { 'A bad boat name': 'Floaty', 'A bad pet': 'A rock' }, finals: [{ prompt: 'Three things to never say on a boat', house: ['Iceberg', 'Oops', 'Swim?'] }] };
    expect(packPayload('snark', snark)).toBe('2 prompts, 2 stock answers, 1 final');
    expect(packPayload('snark', snark, true)).toBe('2 prompts, 2 answers, 1 final'); // a phone's width
    expect(packPayload('snark', { ...snark, safety: undefined, finals: undefined })).toBe('2 prompts');
    expect(packPayload('hand', { id: '', name: '', blurb: '', prompts: ['My RA wrote me up for ___'], answers: ['A rice cooker', 'Crying'] } as HandPack)).toBe('1 prompt, 2 answers');
    expect(packPayload('sketch', { id: '', name: '', blurb: '', words: ['Bunk bed', 'Ramen'], ideas: ['A cat filing its taxes'] } as SketchPack)).toBe('2 words, 1 idea');
    const board: QuizBoard = { id: '', name: 'Space', blurb: '', categories: [{ name: 'Planets', clues: [{ clue: 'The red one.', answer: 'Mars' }, { clue: ' ', answer: '' }] }] };
    expect([packPayload('quiz', board), packPayload('quiz', board, true)]).toEqual(['1 category, 1 clue', '1 clue']); // written clues only
  });
});

describe('a Big Board', () => {
  /** A board Fizzwick wrote, kept as MakeBoard keeps its draft, then saved as BoardEditor saves it. */
  async function drafted(): Promise<{ c: ShareChoice; fetch: ReturnType<typeof server> }> {
    const fetch = server();
    const board: QuizBoard = { id: '', name: 'Space', blurb: 'Conjured by Fizzwick: space for Casey', categories: [{ name: 'Planets', clues: [{ clue: 'The red one.', answer: 'Mars' }] }] };
    const draft = afterRun(board, viaPass(), true); // MakeBoard: through a pass only when the wizard ran on one
    const c = shown(new ShareChoice('quiz', { passed: () => draft.shared === true }));
    const out = c.stamp({ ...tidyBoard(draft), id: 'my-space' });
    customQuiz.put(out);
    await c.saved(out.id);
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
    const out = c.stamp({ ...tidyBoard(draft), id: 'my-space' });
    customQuiz.put(out);
    expect(await c.saved(out.id)).toEqual([false]);
    expect(customQuiz.all()[0].shared).toBeUndefined();
    expect(shareStatusNow('quiz', 'my-space')).toBe('new');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('what a line showed', () => {
  it('is exactly what a share sends: a pack changed in another tab since is refused before anything is sent', async () => {
    const fetch = server();
    customDecks.put({ ...made(), blurb: 'Our words' });
    const a = new ShareChoice('forehead', { target: () => saved('my-casey'), print: () => printOf('my-casey') });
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

  it('in a pack editor is the pack that editor shows: a change whose save failed, or a stale copy, sends nothing', async () => {
    const fetch = server();
    customDecks.put({ ...made(), blurb: 'Our words' });
    // The phone is full: the player replaces a word, the save fails, and the editor shows the replacement.
    let onScreen: WordDeck = { ...saved('my-casey'), words: ['Replaced', 'Balloons'] };
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(customDecks.put(onScreen)).toBe(false);
    full.mockRestore();
    const c = editorChoice('forehead', () => saved('my-casey'), () => onScreen);
    c.onScreen();
    c.seen(c.text, c.print); // the editor's line renders
    expect(await shareByHand('forehead', 'my-casey', c.value)).toEqual({ ok: false, reason: 'changed' });
    expect(fetch).not.toHaveBeenCalled();
    // An editor left open over an older copy (back from Add more after an edit in another tab): its line, new, is for that copy.
    const old = saved('my-casey');
    customDecks.put({ ...old, words: ['From tab B', 'Cake'] });
    onScreen = old;
    const d = editorChoice('forehead', () => saved('my-casey'), () => onScreen);
    d.onScreen();
    d.seen(d.text, d.print);
    expect(await shareByHand('forehead', 'my-casey', d.value)).toEqual({ ok: false, reason: 'changed' });
    expect(fetch).not.toHaveBeenCalled();
    // Reloaded, the editor shows the pack as saved, and that is what goes.
    onScreen = saved('my-casey');
    d.seen(d.text, d.print);
    expect((await shareByHand('forehead', 'my-casey', d.value)).ok).toBe(true);
    expect(sent(fetch)).toMatchObject({ items: ['From tab B', 'Cake'] });
  });

  it("binds a review's save to the content that review saved", async () => {
    const fetch = server();
    const c = review();
    customDecks.put(c.stamp(made()));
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
    customDecks.put({ ...stale, words: ['Confetti', ...stale.words] });
    a.added('my-casey');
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
    customDecks.put({ ...saved('my-casey'), words: ['Confetti', 'Cake', 'Balloons'] });
    a.added('my-casey');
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
    expect(customDecks.put(c.stamp(made()))).toBe(false);
    full.mockRestore();
    expect(await c.saved('my-casey')).toEqual([false]);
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
    customDecks.put({ ...saved('my-old'), words: ['Confetti', 'Cake'] }); // "+ my-old" instead
    c.added('my-old');
    expect(saved('my-old')).toMatchObject({ blurb: 'Our own words', shared: true, words: ['Confetti', 'Cake'] });
    expect(saved('my-old').private).toBeUndefined();
    c.isPrivate = false;
    customDecks.put({ ...saved('my-old'), words: ['Hats'] });
    c.added('my-old');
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

  it('never leaks a legacy "Conjured by Fizzwick" blurb even when already marked shared in localStorage', async () => {
    const fetch = server();
    const legacy: WordDeck = {
      id: 'my-legacy', name: 'Legacy Party', emoji: '✨',
      blurb: "Conjured by Fizzwick: Casey's secret party",
      words: ['Cake', 'Balloons'], custom: true, shared: true,
    };
    localStorage.setItem('hr:custom:decks', JSON.stringify([legacy]));
    const own = new ShareChoice('forehead', { target: () => saved('my-legacy'), print: () => printOf('my-legacy') });
    expect(own.text).toBe('A Heads Down. pack');
    own.onScreen();
    own.seen(own.text, own.print);
    expect((await shareByHand('forehead', 'my-legacy', own.value)).ok).toBe(true);
    expect(sent(fetch).blurb).toBe('A Heads Down. pack');
    expect(JSON.stringify(sent(fetch))).not.toContain('Conjured by Fizzwick');
    expect(JSON.stringify(sent(fetch))).not.toContain('Casey');
    expect(saved('my-legacy')).toMatchObject({ blurb: 'A Heads Down. pack', about: "Casey's secret party", shared: true });
  });
});

describe('a description', () => {
  it('is cut by whole characters, never inside an emoji', () => {
    const d = cleanDescription('forehead', `${'a'.repeat(78)}👍🏽 more`);
    expect(d).toBe('a'.repeat(78));
    expect(cleanDescription('forehead', `${'a'.repeat(76)}👍🏽`)).toBe(`${'a'.repeat(76)}👍🏽`);
  });
});
