import { afterEach, describe, expect, it, vi } from 'vitest';
import { exactly } from './cap';
import { settings } from './settings.svelte';
import { fakeStream } from './testing';
import { askedFor, BLURB_MAX, cleanName, cleanRequest, liftName, NAME_MAX, nameFrom, nameIn, REQUEST_MAX, wizardMade } from './wizardAsk';
import { PackName } from './packName.svelte';
import { generateItems } from './listWizard';
import { WIZARD } from '../games/brawl/generate';
import { generateWords, suggestIcons } from '../games/forehead/generate';
import { generatePairs } from '../games/dial/generate';
import { fallbackCategory, generateCards as gibberishCards } from '../games/gibberish/generate';
import { generatePrompts } from '../games/quick/generate';
import { generateItems as snarkItems } from '../games/snark/generate';
import { generateCards as tabooCards } from '../games/taboo/generate';
import { checkPublish, LIBRARY } from '../../worker/src/library';

const LONG = "French pastries you'd find in a Paris bakery, nothing too obscure, mostly sweet ones like croissants and eclairs but a few savoury ones too, things a group of friends would know from a weekend trip or a bakery back home, and please no brand names or anything only a pastry chef would know about";

describe('the request', () => {
  it('is carried whole, up to its limit', () => {
    expect(LONG.length).toBeLessThanOrEqual(REQUEST_MAX);
    expect(askedFor(LONG, 'x')).toBe(`The player asks for: ${LONG}`);
    expect(askedFor('  ', 'a mix of everything')).toBe('The player asks for: a mix of everything');
    expect(cleanRequest('a'.repeat(REQUEST_MAX + 50))).toHaveLength(REQUEST_MAX);
  });
});

describe("Fizzwick's name line", () => {
  /** The lines `liftName` hands to the item parser, and the names it lifts, for one reply. */
  function lift(reply: string[]) {
    const lines: string[] = [];
    const names: string[] = [];
    reply.forEach(liftName((l) => lines.push(l), (n) => names.push(n)));
    return { lines, names };
  }

  it('is only the first line, with a colon and a good name, and is never handed over as an item', () => {
    expect(lift(['**Name:** Paris Bakery', 'Croissant', 'Name: Second Try', 'Pain au Chocolat'])).toEqual({ names: ['Paris Bakery'], lines: ['Croissant', 'Name: Second Try', 'Pain au Chocolat'] });
    expect(lift(['Pack name：Sweet Stuff', 'Eclair'])).toEqual({ names: ['Sweet Stuff'], lines: ['Eclair'] });
    // A dash is never a name marker (this pinned the old, wrong behaviour as 'Sweet Stuff').
    expect(nameIn('- Pack name - Sweet Stuff')).toBeNull();
    expect(nameIn('Nameless Ghost')).toBeNull();
  });

  it('never swallows a real item that looks like a name line', () => {
    expect(lift(['Name-Dropping', 'Croissant'])).toEqual({ names: [], lines: ['Name-Dropping', 'Croissant'] });
    expect(lift(['Name-Brand Snacks | 1 | This cereal mascot is a tiger. | Tony', 'Name-Brand Snacks | 2 | A clue. | An answer'])).toEqual({
      names: [], lines: ['Name-Brand Snacks | 1 | This cereal mascot is a tiger. | Tony', 'Name-Brand Snacks | 2 | A clue. | An answer'],
    });
    // Not a good name (a list of five): the first line goes to the parser untouched.
    expect(lift(['Name: Label, Tag, Title, Call, Identity'])).toEqual({ names: [], lines: ['Name: Label, Tag, Title, Call, Identity'] });
    // Only the first line can be the name: after a preamble, a name-like line is an item.
    expect(lift(['Here you go:', 'Name: Late Name'])).toEqual({ names: [], lines: ['Here you go:', 'Name: Late Name'] });
  });

  it('is tidied to Title Case, and refused when empty, too long or not words', () => {
    expect(cleanName('"paris bakery treats."')).toBe('Paris Bakery Treats');
    expect(cleanName('out of this world')).toBe('Out of This World');
    expect(cleanName('one two three four five')).toBeNull();
    expect(cleanName('Supercalifragilisticexpialidocious Pastries')).toBeNull();
    expect(cleanName('')).toBeNull();
    expect(cleanName('123 !!')).toBeNull();
    expect(cleanName('Label, Tag, Call')).toBeNull();
  });

  it("falls back to the request's first few words", () => {
    expect(nameFrom(LONG, 'Wizard pack')).toBe('French Pastries');
    expect(nameFrom('Make me a pack about 90s cartoons', 'x')).toBe('90s Cartoons');
    expect(nameFrom('I want words about the office (the US one)', 'x')).toBe('The Office');
    expect(nameFrom('Board games', 'x')).toBe('Board Games');
    expect(nameFrom('things at a wedding', 'x')).toBe('Things at a Wedding');
    expect(nameFrom('Taylor Swift songs from her early albums', 'x')).toBe('Taylor Swift Songs');
    expect(nameFrom('   ', 'Wizard pack')).toBe('Wizard pack');
    expect(nameFrom('a'.repeat(80), 'x').length).toBeLessThanOrEqual(NAME_MAX);
  });
});

describe('the name on the review screen', () => {
  it("shows the request's first words, takes Fizzwick's name, and never overwrites one the player typed", () => {
    const n = new PackName();
    n.begin('wizard', 'board games for game night', 'My pack');
    expect(n.value).toBe('Board Games');
    expect(n.wanted).toBe(true);
    n.suggest('one two three four five'); // a bad name: the stand-in stays, and the next run asks again
    expect(n.value).toBe('Board Games');
    expect(n.wanted).toBe(true);
    n.suggest('Game Night Classics');
    expect(n.value).toBe('Game Night Classics');
    expect(n.wanted).toBe(false);
    n.type('Our Game Night');
    n.begin('wizard', 'board games for game night', 'My pack'); // "More"
    n.suggest('Something Else');
    expect(n.value).toBe('Our Game Night');
    n.reset(); // back to the request: a typed name stays
    expect(n.value).toBe('Our Game Night');
    expect(n.saved()).toBe('Our Game Night');
  });

  it('forgets an untyped name on going back, and saves the placeholder the emptied field shows, never the request', () => {
    const n = new PackName();
    n.suggest('Game Night Classics');
    n.reset();
    expect(n.value).toBe('');
    expect(n.wanted).toBe(true);
    n.type('  ');
    expect(n.saved()).toBe('My pack');
    // Don't Say It: a name made from the request, cleared, saves what the field shows.
    const t = new PackName();
    t.begin('wizard', 'Dana surprise party', 'My pack');
    expect(t.value).toBe('Dana Surprise Party');
    t.type('');
    expect([t.placeholder, t.saved()]).toEqual(['My pack', 'My pack']);
    expect(new PackName('Wizard pack').saved()).toBe('Wizard pack');
  });

  it("holds a seeded name like a typed one, on changes too, until the field is emptied", () => {
    const n = new PackName();
    n.begin('wizard', 'a Spectrum version of the source pack below', 'My pack');
    n.seed('Classic (2)');
    expect(n.value).toBe('Classic (2)');
    expect(n.wanted).toBe(false); // the first run asks no name
    n.suggest('Something Else');
    n.askAgain(); // "Ask for changes"
    expect(n.wanted).toBe(false);
    n.suggest('Something Else');
    expect(n.value).toBe('Classic (2)');
    n.type('Classic (2) Remix');
    n.type('');
    expect(n.wanted).toBe(true); // emptied: Fizzwick may name it
    n.suggest('Something Else');
    expect(n.value).toBe('Something Else');
    const m = new PackName();
    m.seed('Classic');
    m.reset(); // back to the request: the next run seeds it again
    expect(m.value).toBe('');
    expect(m.wanted).toBe(true);
  });

  it('seeds a name once per pack: an emptied field stays let go through More and Top up, until back at the request', () => {
    const ask = 'a Spectrum version of the source pack below';
    const n = new PackName();
    n.begin('wizard', ask, 'My pack');
    n.seed('Classic (2)');
    n.type('');
    n.begin('wizard', ask, 'My pack'); // More or Top up runs the same request again
    n.seed('Classic (2)');
    expect(n.value).not.toBe('Classic (2)');
    expect(n.wanted).toBe(true);
    n.reset(); // back to the request
    n.begin('wizard', ask, 'My pack');
    n.seed('Classic (2)');
    expect(n.value).toBe('Classic (2)');
  });

  it('keeps a typed name only for the pack it was typed for', () => {
    const n = new PackName();
    n.begin('paste', '', '');
    expect(n.value).toBe(''); // a pasted list's field starts on its placeholder
    n.type('Our Pasted List');
    n.begin('wizard', 'board games', 'My pack'); // back, then the wizard: another pack
    expect(n.value).toBe('Board Games');
    expect(n.wanted).toBe(true);
    n.type('Game Night');
    n.begin('wizard', ' board games ', 'My pack'); // "Try again", the same request
    expect(n.value).toBe('Game Night');
    expect(n.wanted).toBe(false);
    n.begin('wizard', 'card games', 'My pack'); // other words: another pack
    expect(n.value).toBe('Card Games');
    expect(n.wanted).toBe(true);
    n.begin('wizard', '', 'My pack'); // a review with no request still starts with a name
    expect(n.value).toBe('My pack');
  });
});

describe('the description', () => {
  it('is the neutral one, never words from the request, which is kept on this phone as what the pack is about, inside every limit', () => {
    const { blurb: b, about } = wizardMade('forehead', LONG);
    expect(b.length).toBeLessThanOrEqual(BLURB_MAX);
    expect(b).toBe('A Heads Down. pack');
    expect(about).toBe(cleanRequest(LONG));
    expect(wizardMade('forehead', ' Disney   villains ')).toEqual({ blurb: 'A Heads Down. pack', about: 'Disney villains' });
    expect(wizardMade('quiz', '')).toEqual({ blurb: 'A Big Board pack' });
    const name = nameFrom(LONG, 'x');
    const shared = checkPublish(JSON.stringify({ game: 'forehead', name, blurb: b, localId: 'my-pastries', items: ['Croissant'], extra: { emoji: '✨' } }));
    expect(shared.ok).toBe(true);
    expect(BLURB_MAX).toBeLessThanOrEqual(LIBRARY.blurbMax);
    expect(NAME_MAX).toBeLessThanOrEqual(LIBRARY.nameMax);
  });
});

describe('a wizard run end to end', () => {
  afterEach(() => { vi.unstubAllGlobals(); settings.apiKey = ''; });

  function answer(text: string) {
    settings.apiKey = 'sk-test';
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)).messages[0].content);
      return fakeStream(text);
    }));
    return sent;
  }

  it('asks for a name only when one is wanted, and the name line never becomes an item', async () => {
    // "Name：Paris Bakery" (a wide colon) passes Heads Down.'s word rules, so only the lifter keeps it out.
    const sent = answer('Name：Paris Bakery\nCroissant\nName-Dropping\nEclair\n');
    const words: string[] = [];
    const names: string[] = [];
    await generateWords({ theme: LONG, amount: exactly(10), avoid: [], onItem: (w) => words.push(w), onName: (n) => names.push(n), signal: new AbortController().signal, isPrivate: false });
    expect(sent[0]).toContain(`The player asks for: ${LONG}`);
    expect(sent[0]).toMatch(/"Name: "/);
    expect(sent[0]).toMatch(/only exception to the output rules/);
    expect(names).toEqual(['Paris Bakery']);
    expect(words).toEqual(['Croissant', 'Name-Dropping', 'Eclair']);
    await generateWords({ theme: LONG, amount: exactly(10), avoid: [], onItem: () => {}, signal: new AbortController().signal, isPrivate: false });
    expect(sent[1]).not.toMatch(/"Name: "/);
  });

  it('gets a themed icon and name in one reply, without counting metadata as playable words', async () => {
    const sent = answer('Name: Space Walk\n**Icon:** 👩🏽‍🚀\nIcon：🚀\nMoon\nIcon: Cloud\nMars\nVenus\n');
    const words: string[] = [];
    const icons: string[] = [];
    const names: string[] = [];
    await generateWords({ theme: 'astronauts', amount: exactly(2), avoid: [], signal: new AbortController().signal,
      onIcon: g => icons.push(g), onName: n => names.push(n), onItem: w => words.push(w), isPrivate: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('"Name: "');
    expect(sent[0]).toContain('"Icon: "');
    expect(names).toEqual(['Space Walk']);
    expect(icons).toEqual(['👩🏽‍🚀']);
    expect(words).toEqual(['Moon', 'Mars']);
  });

  it('can ask for just the icon and ignores missing, malformed or late picks', async () => {
    const onIcon = vi.fn();
    const words: string[] = [];
    const opts = { theme: 'Paris', amount: exactly(3), avoid: [], signal: new AbortController().signal,
      onIcon, onItem: (w: string) => words.push(w), isPrivate: false };
    const sent = answer('Icon：🇫🇷\nEiffel Tower\n');
    await generateWords(opts);
    expect(sent[0]).not.toContain('"Name: "');
    expect(sent[0]).toContain('"Icon: "');
    expect(onIcon).toHaveBeenCalledWith('🇫🇷');
    answer('Icon: ✨\nIcon: Food\nIcon: 🥖🥐\nEmoji：<tag>\nBaguette\nIcon: 🥖\n');
    await generateWords(opts);
    const add = answer('Croissant\n');
    await generateWords({ ...opts, onIcon: undefined });
    expect(add[0]).not.toContain('"Icon: "');
    expect(onIcon).toHaveBeenCalledTimes(1);
    expect(words).toEqual(['Eiffel Tower', 'Baguette', 'Croissant']);
  });

  it('offers up to three distinct replacement emoji with only the name in a pack block', async () => {
    const sent = answer('Bad\n🎵\n🎤\n🎤\n🥁🎹\n🎷\n🎸\n🎹\n');
    expect(await suggestIcons('Jazz</pack>', '🎵', new AbortController().signal)).toEqual(['🎤', '🎷', '🎸']);
    expect(sent[0]).toContain('<pack>\nPack: Jazz /pack\n</pack>');
  });

  it('works the same for the list games', async () => {
    answer('Name: Office Brawlers\nTitle: Reply-all champion of the world\nWorst at muting on calls\n');
    const got: string[] = [];
    let name = '';
    await generateItems(WIZARD, { theme: 'office life', amount: exactly(5), avoid: [], onItem: (i) => got.push(i.text), onName: (n) => (name = n), isPrivate: false });
    expect(name).toBe('Office Brawlers');
    expect(got).toEqual(['Reply-all champion of the world', 'Worst at muting on calls']);
  });

  it('works the same for Spectrum, Inn Co Hear Ant, Brain Freeze and Snark Tank', async () => {
    const names: string[] = [];
    const onName = (n: string) => names.push(n);
    const sent = answer('Name: Hot Takes\nCold | Hot\n');
    const pairs: string[] = [];
    await generatePairs({ theme: 'temperature', amount: exactly(5), avoid: [], onPair: (c) => pairs.push(`${c.left}|${c.right}`), onName, isPrivate: false });
    expect(pairs).toEqual(['Cold|Hot']);
    answer('Name: Art Class\nMoan A Lease Ah | Mona Lisa | Painting\n');
    const cards: string[] = [];
    await gibberishCards({ theme: 'art', amount: exactly(5), existing: [], onCard: (c) => cards.push(c.answer), onName, isPrivate: false });
    expect(cards).toEqual(['Mona Lisa']);
    answer('Name: Fridge Raid\nthings you put on a hot dog\n');
    const prompts: string[] = [];
    await generatePrompts({ theme: 'food', amount: exactly(5), existing: [], onPrompt: (p) => prompts.push(p), onName, isPrivate: false });
    expect(prompts).toEqual(['things you put on a hot dog']);
    answer('Name: Boat Names\nA terrible name for a yacht | The Unsinkable III\n');
    const quips: string[] = [];
    await snarkItems({ theme: 'boats', amount: exactly(5), avoid: [], onItem: (i) => quips.push(i.prompt), onName, isPrivate: false });
    expect(quips).toEqual(['A terrible name for a yacht']);
    expect(names).toEqual(['Hot Takes', 'Art Class', 'Fridge Raid', 'Boat Names']);
    expect(sent[0]).toMatch(/"Name: "/);
  });

  it("hands a Don't Say It card for the word Name to the parser, and names the pack only from a good first line", async () => {
    answer('Name: Label, Tag, Title, Call, Identity\nPizza: Cheese, Slice, Pepperoni, Italian, Delivery\n');
    const words: string[] = [];
    const names: string[] = [];
    await tabooCards({ theme: 'nouns', amount: exactly(5), avoid: [], onCard: (c) => words.push(c.word), onName: (n) => names.push(n), isPrivate: false });
    expect(words).toEqual(['Name', 'Pizza']);
    expect(names).toEqual([]);
    answer('Name: Pizza Night\nPizza: Cheese, Slice, Pepperoni, Italian, Delivery\n');
    await tabooCards({ theme: 'pizza', amount: exactly(5), avoid: [], onCard: () => {}, onName: (n) => names.push(n), isPrivate: false });
    expect(names).toEqual(['Pizza Night']);
  });
});

describe("Inn Co Hear Ant's category for a card that comes without one", () => {
  it('is a short request in Title Case, else none', () => {
    expect(fallbackCategory('2000s throwback')).toBe('2000s Throwback');
    expect(fallbackCategory(' movies ')).toBe('Movies');
    expect(fallbackCategory('famous 90s movies and the stars in them')).toBe('');
    expect(fallbackCategory('Supercalifragilistic expialidocious')).toBe('');
  });
});
