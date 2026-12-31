// Names shown to players live here only, so renaming is a one-line change.
export const APP = {
  name: 'Party Box',
  shortName: 'Party Box',
} as const;

export type GameId = 'forehead' | 'dial' | 'gibberish' | 'quiz' | 'taboo' | 'quick' | 'snark' | 'salad' | 'brawl' | 'sketch' | 'hand' | 'odd' | 'rather' | 'fish' | 'trivia' | 'big2' | 'likely' | 'holdem' | 'spoons' | 'reveal' | 'who' | 'raid' | 'eights' | 'snake' | 'cross' | 'copycat' | 'sweet' | 'pong' | 'solitaire' | 'mahjong';

/** Games whose packs players can make, import and export on a phone (Odd One Out plays Heads Down.'s; Go Fish, Big 2, Texas Hold'em, Spoons, Last Card, Picture Reveal, Who's That?, Raid Night, Mahjong, Snake, Jaywalkers, Copycat, Sweet Tooth, Paddle Battle and Solitaire need none). */
export type PackGameId = Exclude<GameId, 'salad' | 'odd' | 'fish' | 'big2' | 'holdem' | 'spoons' | 'eights' | 'reveal' | 'who' | 'raid' | 'snake' | 'cross' | 'copycat' | 'sweet' | 'pong' | 'solitaire' | 'mahjong'>;

/** The default categories on the Games page, in the order their chips show. */
export const GAME_TAGS = ['One phone', 'Own phones', 'Teams', 'Words', 'Drawing', 'Trivia', 'Cards', 'Funny', 'Solo'] as const;
export type GameTag = (typeof GAME_TAGS)[number];

export interface GameInfo {
  id: GameId;
  name: string;
  /** How many can play, as the card's corner sticker shows it: "3–8", "2+" or "1". */
  players: string;
  /** One line on what you do, at the top of the game's first screen. */
  description: string;
  /** The default categories it is in. */
  tags: GameTag[];
  /** CSS colour token name for the game's accent, see tokens.css */
  accent: string;
  emoji: string;
}

export const GAMES: GameInfo[] = [
  { id: 'forehead', description: 'Guess the word on your forehead', name: 'Heads Down.', players: '2+', tags: ['One phone', 'Words'], accent: 'var(--c-forehead)', emoji: '🤯' },
  { id: 'dial', description: 'Give clues to a spot on a scale', name: 'Spectrum', players: '4+', tags: ['One phone', 'Teams'], accent: 'var(--c-dial)', emoji: '📡' },
  { id: 'gibberish', description: 'Say it aloud to find the phrase', name: 'Inn Co Hear Ant', players: '3+', tags: ['One phone', 'Words'], accent: 'var(--c-gibberish)', emoji: '🗣️' },
  { id: 'quiz', description: 'Pick a clue and quiz your team', name: 'Big Board', players: '1+', tags: ['One phone', 'Teams', 'Trivia', 'Solo'], accent: 'var(--c-quiz)', emoji: '🧠' },
  { id: 'taboo', description: 'Give clues without banned words', name: "Don't Say It", players: '4+', tags: ['One phone', 'Teams', 'Words'], accent: 'var(--c-taboo)', emoji: '🤐' },
  { id: 'quick', description: 'Name three before time runs out', name: 'Brain Freeze', players: '2+', tags: ['One phone', 'Words'], accent: 'var(--c-quick)', emoji: '🥶' },
  { id: 'snark', description: 'Write jokes and vote for the best', name: 'Snark Tank', players: '3–8', tags: ['Own phones', 'Funny'], accent: 'var(--c-snark)', emoji: '🦈' },
  { id: 'salad', description: 'Build clues from a list of words', name: 'Word Salad', players: '2–8', tags: ['Own phones', 'Words'], accent: 'var(--c-salad)', emoji: '🥗' },
  { id: 'brawl', description: 'Draw fighters and vote for a winner', name: 'Doodle Brawl', players: '3–8', tags: ['Own phones', 'Drawing', 'Funny'], accent: 'var(--c-brawl)', emoji: '🥊' },
  { id: 'sketch', description: 'Draw and guess, or pass it on', name: 'Sketchy', players: '3–10', tags: ['Own phones', 'Drawing'], accent: 'var(--c-sketch)', emoji: '✏️' },
  { id: 'hand', description: 'Play the funniest answer card', name: 'Bad Hand', players: '3–10', tags: ['Own phones', 'Funny'], accent: 'var(--c-hand)', emoji: '🃏' },
  { id: 'odd', description: 'Find who’s bluffing about the word', name: 'Odd One Out', players: '3–12', tags: ['One phone', 'Words'], accent: 'var(--c-odd)', emoji: '🕵️' },
  { id: 'copycat', description: 'Repeat the pattern, then add to it', name: 'Copycat', players: '1–12', tags: ['One phone', 'Solo'], accent: 'var(--c-copycat)', emoji: '🐱' },
  { id: 'rather', description: 'Pick a side and see who agrees', name: 'Would You Rather', players: '3–12', tags: ['One phone', 'Own phones', 'Funny'], accent: 'var(--c-rather)', emoji: '🤔' },
  { id: 'fish', description: 'Ask for cards to collect sets', name: 'Go Fish', players: '2–6', tags: ['Own phones', 'Cards'], accent: 'var(--c-fish)', emoji: '🎣' },
  { id: 'trivia', description: 'Race to answer trivia questions', name: 'Smarty Pants', players: '1–12', tags: ['Own phones', 'Trivia', 'Solo'], accent: 'var(--c-trivia)', emoji: '🤓' },
  { id: 'big2', description: 'Beat the last play to shed cards', name: 'Big 2', players: '2–4', tags: ['Own phones', 'Cards'], accent: 'var(--c-big2)', emoji: '♠️' },
  { id: 'holdem', description: 'Bet and bluff your way to the pot', name: "Texas Hold'em", players: '2–8', tags: ['Own phones', 'Cards'], accent: 'var(--c-holdem)', emoji: '♦️' },
  { id: 'spoons', description: 'Match four, then grab a spoon', name: 'Spoons', players: '3–8', tags: ['Own phones', 'Cards'], accent: 'var(--c-spoons)', emoji: '🥄' },
  { id: 'eights', description: 'Match suit or rank and empty your hand first', name: 'Last Card', players: '2–8', tags: ['Own phones', 'Cards'], accent: 'var(--c-eights)', emoji: '🎱' },
  { id: 'likely', description: 'Vote for the friend who fits', name: 'Most Likely To', players: '3–12', tags: ['One phone', 'Own phones', 'Funny'], accent: 'var(--c-likely)', emoji: '👉' },
  { id: 'reveal', description: 'Guess the picture as it appears', name: 'Picture Reveal', players: '2–10', tags: ['One phone', 'Own phones', 'Drawing'], accent: 'var(--c-reveal)', emoji: '🖼️' },
  { id: 'who', description: 'Ask yes-or-no questions to narrow down the face', name: "Who's That?", players: '1–2', tags: ['One phone', 'Own phones', 'Solo'], accent: 'var(--c-who)', emoji: '🥸' },
  { id: 'raid', description: 'Team up on your phones to take down the boss', name: 'Raid Night', players: '1–10', tags: ['Own phones', 'Teams', 'Solo'], accent: 'var(--c-raid)', emoji: '🐉' },
  { id: 'mahjong', description: 'Draw, meld, and call Mahjong first', name: 'Mahjong', players: '1–4', tags: ['Own phones', 'Cards', 'Solo'], accent: 'var(--c-mahjong)', emoji: '🀄' },
  { id: 'snake', description: 'Eat, grow and dodge your tail', name: 'Snake', players: '1–2', tags: ['One phone', 'Own phones', 'Solo'], accent: 'var(--c-snake)', emoji: '🐍' },
  { id: 'cross', description: 'Hop as high as you can', name: 'Jaywalkers', players: '1–2', tags: ['One phone', 'Own phones', 'Solo'], accent: 'var(--c-cross)', emoji: '🦆' },
  { id: 'sweet', description: 'Swap sweets to line up three', name: 'Sweet Tooth', players: '1–2', tags: ['One phone', 'Solo'], accent: 'var(--c-sweet)', emoji: '🍬' },
  { id: 'pong', description: 'Bat the ball past the other side', name: 'Paddle Battle', players: '1–2', tags: ['One phone', 'Solo'], accent: 'var(--c-pong)', emoji: '🏓' },
  { id: 'solitaire', description: 'Sort the deck, ace to king', name: 'Solitaire', players: '1', tags: ['One phone', 'Cards', 'Solo'], accent: 'var(--c-solitaire)', emoji: '♣️' },
];

/** Games taken out of the app, by id: an old pack file of one is turned away by name. */
export const RETIRED_GAMES: Readonly<Record<string, string>> = { song: 'Earworm' };

/** The name players see for a game; screens read it from here, never hard-code it. */
export const gameName = (id: GameId): string => GAMES.find((g) => g.id === id)!.name;

/** What a game is, in one line; its first screen shows it under the title. */
export const gameAbout = (id: GameId): string => GAMES.find((g) => g.id === id)!.description;
