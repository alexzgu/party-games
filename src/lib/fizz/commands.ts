// What Fizzwick understands without any AI: one plain request in, one thing to do out. Nothing
// here acts; FizzPanel.svelte does, after asking where leaving a page could end something.
import { GAMES, type GameId, type PackGameId } from '../../app.config';
import type { Settings } from '../settings.svelte';
import { fold } from '../gamePicker';

type Keys = 'theme' | 'sound' | 'haptics' | 'textSize' | 'spacing' | 'festive' | 'packView' | 'fizzwick' | 'provider';
export type Change = { [K in Keys]: { key: K; value: Settings[K] } }[Keys];
export type Act =
  | { do: 'go'; path: string }
  | { do: 'set'; change: Change; say: string }
  | { do: 'make'; game: PackGameId | null; about: string; count: number | null }
  | { do: 'rules'; game: GameId | null }
  | { do: 'random' } | { do: 'back' } | { do: 'point' } | { do: 'lost' };

/** Other things people call a game. */
const ALSO: Partial<Record<GameId, string[]>> = {
  forehead: ['headsdown', 'heads up', 'headsup', 'forehead'], dial: ['wavelength', 'dial'], gibberish: ['gibberish', 'incoherent'],
  quiz: ['quiz board', 'jeopardy'], taboo: ['taboo', 'dont say'], quick: ['brainfreeze', '5 second'], snark: ['snarktank', 'quiplash'],
  salad: ['wordsalad'], brawl: ['brawl'], sketch: ['sketch', 'pictionary', 'telephone'], hand: ['cards against'], odd: ['odd one', 'imposter', 'impostor'],
  rather: ['would you', 'wyr'], fish: ['gofish'], trivia: ['trivia', 'smartypants'], big2: ['big two', 'big2'], likely: ['most likely', 'likely to'],
  holdem: ['holdem', 'hold em', 'poker'], reveal: ['picture game'], cross: ['frogger', 'crossy', 'jaywalker'], copycat: ['simon'],
  sweet: ['candy crush', 'match three'], pong: ['pong', 'paddle'],
  who: ['guess who', 'whos that', 'who is that', 'face off', 'faces'],
  raid: ['boss fight', 'boss rush', 'co-op boss', 'party raid', 'boss'],
  eights: ['crazy eights', 'crazy 8s', 'uno', 'last card'],
};
const NO_PACKS: readonly GameId[] = ['salad', 'odd', 'fish', 'big2', 'holdem', 'spoons', 'eights', 'reveal', 'who', 'raid', 'snake', 'cross', 'copycat', 'sweet', 'pong', 'solitaire'];
const PACK_ALIAS: Partial<Record<GameId, PackGameId>> = { odd: 'forehead' };
export const PACK_GAMES = GAMES.filter((g) => !NO_PACKS.includes(g.id)) as (typeof GAMES[number] & { id: PackGameId })[];
export const takesPacks = (id: GameId | null): id is PackGameId => PACK_GAMES.some((g) => g.id === id);
export const packGameFor = (id: GameId | null): PackGameId | null => {
  if (!id) return null;
  const mapped = PACK_ALIAS[id] ?? id;
  return takesPacks(mapped) ? mapped : null;
};

/** Lowercase words without accents or punctuation; "Don't" reads "dont". */
const plain = (s: string): string => fold(s).replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Every name of every game, longest first, so "Big Board" is never found inside something shorter. */
const NAMES = GAMES.flatMap((g) => [plain(g.name), ...(ALSO[g.id] ?? [])].map((name) => ({ id: g.id, name })))
  .sort((a, b) => b.name.length - a.name.length);
const named = (q: string) => NAMES.find((n) => ` ${q} `.includes(` ${n.name} `)) ?? null;

/** Finds a name in what the player typed, whatever its punctuation ("Heads Down." for "heads down"). */
const spelled = (name: string) => new RegExp(`\\b${name.split('').map((c) => (c === ' ' ? "[\\s'’.\\-]+" : c)).join("['’.]?")}(?![\\p{L}\\p{N}])\\.?`, 'iu');

const COUNT = /(?:,?\s*\b(?:with|of|up to)\s+)?,?\s*\b(\d{1,3})\s+(?:words?|cards?|prompts?|questions?|scales?|phrases?|titles?|items?)\b/i;

/** "make a Heads Down. pack about 90s cartoons, 60 words", taken apart. */
function makes(text: string, here: GameId | null): Act {
  const n = COUNT.exec(text);
  let rest = n ? text.replace(COUNT, ' ') : text;
  const about = /\b(?:about|themed?(?: around)?)\b[\s:]*(.+)$/i;
  // The game may be named before or after the theme; a theme can hold a game's name ("about snakes and spoons").
  const lead = rest.replace(about, ' '), tail = about.exec(rest)?.[1] ?? '';
  const leadGame = named(plain(lead));
  let end: { game: (typeof NAMES)[number]; index: number } | null = null;
  if (!leadGame && tail) {
    for (const m of [...tail.matchAll(/\s*,?\s*\b(?:for|in|on)\s+/gi)].reverse()) {
      const p = plain(tail.slice(m.index + m[0].length));
      const g = named(p);
      if (!g) continue;
      const extra = ` ${p} `.replace(` ${g.name} `, ' ').replace(/\b(?:the|a|my|our|game|pack|packs|deck|board|please)\b/g, ' ').trim();
      if (!extra) { end = { game: g, index: m.index }; break; }
    }
  }
  const game = leadGame ?? end?.game ?? null;
  if (tail) rest = end ? tail.slice(0, end.index) : tail;
  else {
    if (game) rest = rest.replace(spelled(game.name), ' ');
    rest = rest
      .replace(/^.*?\b(?:make|create|write|build|generate|give|want|need)\b(?:\s+(?:me|us))?/i, ' ')
      .replace(/\b(?:a|an|the|some|new|please|pack|packs|deck|board|quiz)\b/gi, ' ')
      .replace(/^[\s,:-]*(?:for|in|on|of|with|from)\b/i, ' ').replace(/\b(?:for|in|on|of|with|from)[\s,.!]*$/i, ' ');
  }
  const id = game?.id ?? here;
  return { do: 'make', game: packGameFor(id), about: rest.replace(/\s+/g, ' ').replace(/^[\s,.:!?-]+|[\s,.:!?-]+$/g, ''), count: n ? Number(n[1]) : null };
}

const TEXT = ['small', 'normal', 'large'] as const;
/** On or off, as said; null when neither. */
const way = (q: string): boolean | null => (/\b(off|no|stop|mute|disable|without|hide|remove|kill|silent|quiet)\b/.test(q) ? false : /\b(on|unmute|enable|with|show|start|back|want)\b/.test(q) ? true : null);

function changes(q: string, now: Pick<Settings, 'textSize'>): Act | null {
  const set = (change: Change, say: string): Act => ({ do: 'set', change, say });
  if (/\b(you|yourself|fizzwick|wizard|fizz)\b/.test(q) && !/\b(pack|magic|setting|settings)\b/.test(q)) {
    if (/\b(go away|hide|leave|vanish|off|disappear|begone|get lost)\b/.test(q)) return set({ key: 'fizzwick', value: 'off' }, 'Poof! Settings, Wizard brings me back.');
    if (/\b(header|top|corner|bar)\b/.test(q)) return set({ key: 'fizzwick', value: 'header' }, 'I’m up in the top bar now.');
    if (/\b(bubble|float|floating)\b/.test(q)) return set({ key: 'fizzwick', value: 'bubble' }, 'Floating again. Drag me anywhere.');
  }
  if (/^go away$|^leave me alone$/.test(q)) return set({ key: 'fizzwick', value: 'off' }, 'Poof! Settings, Wizard brings me back.');
  const color = /\b(dark|light) (?:mode|theme|colou?rs?)\b/.exec(q) ?? /\b(?:make|turn|go|switch|set)\b.*\b(dark|light)$/.exec(q);
  if (color) return set({ key: 'theme', value: color[1] as 'dark' | 'light' }, color[1] === 'dark' ? 'Lights out.' : 'Let there be light.');
  if (/\bmatch (?:my |the )?(?:phone|device|system)\b/.test(q)) return set({ key: 'theme', value: 'system' }, 'Colors follow your device now.');
  const on = way(q);
  if (/^(?:please )?(?:mute|be quiet|shush|silence)\b/.test(q)) return set({ key: 'sound', value: false }, 'Shh. Sound is off.');
  if (/^unmute\b/.test(q)) return set({ key: 'sound', value: true }, 'Sound is on.');
  if (/\b(sounds?|noises?|volume)\b/.test(q) && on !== null) return set({ key: 'sound', value: on }, on ? 'Sound is on.' : 'Shh. Sound is off.');
  if (/\b(vibrat\w*|buzz\w*|haptics?)\b/.test(q) && on !== null) return set({ key: 'haptics', value: on }, on ? 'Bzz. Vibration is on.' : 'Vibration is off.');
  if (/\b(snow|festive|christmas|holiday|lights)\b/.test(q) && on !== null) return set({ key: 'festive', value: on }, on ? 'Holiday lights and snow, when it’s the season.' : 'No more snow.');
  if (/\b(text|font|letters|writing|words)\b/.test(q)) {
    const at = TEXT.indexOf(now.textSize);
    const to = /\b(bigger|larger|increase)\b/.test(q) ? TEXT[Math.min(2, at + 1)] : /\b(smaller|decrease|tinier)\b/.test(q) ? TEXT[Math.max(0, at - 1)]
      : /\b(big|large|huge)\b/.test(q) ? 'large' : /\b(small|tiny)\b/.test(q) ? 'small' : /\b(normal|medium|regular)\b/.test(q) ? 'normal' : null;
    if (to) return set({ key: 'textSize', value: to }, to === now.textSize ? `Text is already ${to}. That’s as far as it goes.` : `Text is ${to} now.`);
  }
  if (/\bspac(?:e|es|ing)\b/.test(q)) {
    const v = /\b(more|normal|roomy|bigger|wide)\b/.test(q) ? 'normal' : /\b(less|compact|tight|smaller)\b/.test(q) ? 'compact' : null;
    if (v) return set({ key: 'spacing', value: v }, v === 'normal' ? 'More room to breathe.' : 'Everything is snug now.');
  }
  if (/\bpacks?\b/.test(q) && /\b(tiles|list|rows)\b/.test(q) && /\b(show|as|view|in)\b/.test(q)) {
    const v = /\btiles\b/.test(q) ? 'tiles' : 'rows';
    return set({ key: 'packView', value: v }, v === 'tiles' ? 'Packs show as tiles.' : 'Packs show as a list.');
  }
  const ai = /\b(?:use|switch|change|set|pick|choose|try|prefer|ai|wizard|provider|model)\b.*\b(gemini|claude|anthropic|chatgpt|chat gpt|openai|gpt|auto|automatic)\b/.exec(q)
    ?? /\b(gemini|claude|anthropic|chatgpt|chat gpt|openai|gpt|auto|automatic)\s+(?:ai|provider|model)\b/.exec(q)
    ?? /^(gemini|claude|anthropic|chatgpt|chat gpt|openai)$/.exec(q);
  if (ai && !/\b(theme|colou?r|mode|dark|light|text|font|sound|about)\b/.test(q)) {
    const raw = ai[1];
    const value: Settings['provider'] = raw === 'gemini' ? 'gemini' : raw === 'claude' || raw === 'anthropic' ? 'anthropic' : raw === 'auto' || raw === 'automatic' ? 'auto' : 'openai';
    const say = value === 'auto' ? 'I’ll pick whichever AI key you have.' : value === 'anthropic' ? 'Using Claude now.' : value === 'openai' ? 'Using ChatGPT now.' : 'Using Gemini now.';
    return set({ key: 'provider', value }, say);
  }
  return null;
}

/** What the player asked for. `here`: the game on screen, for "make a pack" and "how do I play". */
export function understand(text: string, here: GameId | null, now: Pick<Settings, 'textSize'>): Act {
  const q = plain(text);
  if (!q) return { do: 'lost' };
  if (/\bwhats? (?:is |does |do )?(?:this|that|these)\b|\bpoint at\b|\bexplain (?:this|something|a button)\b/.test(q)) return { do: 'point' };
  const wants = /\b(make|create|write|build|generate|need|want|give)\b/.test(q);
  if (wants && /\b(pack|packs|deck|board)\b/.test(q) && !/\b(tiles|rows)\b/.test(q) || /\b(?:pack|deck) about\b/.test(q)) return makes(text, here);
  const change = changes(q, now);
  if (change) return change;
  const game = named(q);
  if (/\b(rules|how to play|how do (?:i|we|you) play|how does .* work)\b/.test(q)) return { do: 'rules', game: game?.id ?? here };
  if (wants && /\babout\b/.test(q)) return makes(text, here);
  if (/\bjoin\b/.test(q) && game && GAMES.some((g) => g.id === game.id && g.tags.includes('Own phones'))) return { do: 'go', path: `/${game.id}/join` };
  if (game) return { do: 'go', path: `/${game.id}` };
  if (/\b(random|surprise|bored|anything|any game|pick (?:a|one|something|for))\b/.test(q)) return { do: 'random' };
  if (/\b(home|main menu)\b/.test(q)) return { do: 'go', path: '/' };
  if (/^(?:go )?back$/.test(q)) return { do: 'back' };
  if (/\b(whats new|updates?|news|changed)\b/.test(q)) return { do: 'go', path: '/new' };
  if (/\b(history|past games|old games|scores|who won)\b/.test(q)) return { do: 'go', path: '/history' };
  if (/\bcommunity\b|\bfriends packs\b/.test(q)) return { do: 'go', path: '/community' };
  if (/\bmagic words\b|\bwizard\b/.test(q)) return { do: 'go', path: '/settings?tab=wizard' };
  if (/\bsettings?\b|\boptions\b/.test(q)) return { do: 'go', path: '/settings' };
  if (/\b(all games|games|play something)\b/.test(q)) return { do: 'go', path: '/games' };
  return { do: 'lost' };
}
