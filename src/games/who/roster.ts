// Built-in roster of 24 visually distinct characters and 20 yes/no deduction questions
// for "Who's That?" (pure data & predicates, zero DOM).

export type SkinTone = 1 | 2 | 3 | 4 | 5 | 6;
export type HairColor = 'black' | 'brown' | 'blonde' | 'red' | 'silver' | 'bald';
export type HairStyle = 'short' | 'long' | 'curly' | 'bun' | 'bald';
export type HatType = 'none' | 'beanie' | 'cap' | 'beret';
export type FacialHair = 'none' | 'beard' | 'mustache';
export type ShirtColor = 'red' | 'blue' | 'green' | 'gold' | 'purple';
export type SmileType = 'grin' | 'smirk' | 'open';

export interface Character {
  readonly id: string;
  readonly name: string;
  readonly skin: SkinTone;
  readonly hairColor: HairColor;
  readonly hairStyle: HairStyle;
  readonly glasses: boolean;
  readonly hat: HatType;
  readonly facialHair: FacialHair;
  readonly earrings: boolean;
  readonly freckles: boolean;
  readonly shirt: ShirtColor;
  readonly smile: SmileType;
}

export type QuestionGroup = 'accessories' | 'hair' | 'face' | 'shirt';

export interface Question {
  readonly id: string;
  readonly group: QuestionGroup;
  readonly label: string;
  readonly matches: (c: Character) => boolean;
}

export const QUESTION_GROUPS: readonly { id: QuestionGroup; label: string }[] = [
  { id: 'accessories', label: 'Accessories' },
  { id: 'hair', label: 'Hair' },
  { id: 'face', label: 'Face' },
  { id: 'shirt', label: 'Shirt' },
];

/** 24 original characters with balanced, unmistakable visual traits and unique question signatures. */
export const ROSTER: readonly Character[] = [
  { id: 'maya', name: 'Maya', skin: 3, hairColor: 'black', hairStyle: 'long', glasses: true, hat: 'none', facialHair: 'none', earrings: true, freckles: false, shirt: 'red', smile: 'open' },
  { id: 'leo', name: 'Leo', skin: 2, hairColor: 'brown', hairStyle: 'short', glasses: false, hat: 'cap', facialHair: 'beard', earrings: false, freckles: false, shirt: 'blue', smile: 'grin' },
  { id: 'nora', name: 'Nora', skin: 1, hairColor: 'red', hairStyle: 'curly', glasses: true, hat: 'none', facialHair: 'none', earrings: true, freckles: true, shirt: 'green', smile: 'open' },
  { id: 'omar', name: 'Omar', skin: 4, hairColor: 'black', hairStyle: 'short', glasses: true, hat: 'beanie', facialHair: 'beard', earrings: false, freckles: false, shirt: 'gold', smile: 'smirk' },
  { id: 'ruby', name: 'Ruby', skin: 2, hairColor: 'red', hairStyle: 'long', glasses: false, hat: 'beret', facialHair: 'none', earrings: true, freckles: true, shirt: 'purple', smile: 'grin' },
  { id: 'eli', name: 'Eli', skin: 1, hairColor: 'blonde', hairStyle: 'curly', glasses: false, hat: 'none', facialHair: 'mustache', earrings: false, freckles: true, shirt: 'red', smile: 'open' },
  { id: 'zoe', name: 'Zoe', skin: 5, hairColor: 'black', hairStyle: 'bun', glasses: true, hat: 'none', facialHair: 'none', earrings: true, freckles: false, shirt: 'blue', smile: 'smirk' },
  { id: 'sam', name: 'Sam', skin: 3, hairColor: 'red', hairStyle: 'curly', glasses: false, hat: 'beanie', facialHair: 'none', earrings: false, freckles: true, shirt: 'green', smile: 'grin' },
  { id: 'iris', name: 'Iris', skin: 2, hairColor: 'silver', hairStyle: 'long', glasses: true, hat: 'beret', facialHair: 'none', earrings: true, freckles: false, shirt: 'gold', smile: 'grin' },
  { id: 'toby', name: 'Toby', skin: 1, hairColor: 'blonde', hairStyle: 'short', glasses: true, hat: 'cap', facialHair: 'none', earrings: false, freckles: true, shirt: 'purple', smile: 'open' },
  { id: 'cleo', name: 'Cleo', skin: 6, hairColor: 'black', hairStyle: 'curly', glasses: false, hat: 'none', facialHair: 'none', earrings: true, freckles: false, shirt: 'gold', smile: 'open' },
  { id: 'hugo', name: 'Hugo', skin: 4, hairColor: 'bald', hairStyle: 'bald', glasses: true, hat: 'none', facialHair: 'beard', earrings: false, freckles: false, shirt: 'red', smile: 'smirk' },
  { id: 'mina', name: 'Mina', skin: 3, hairColor: 'black', hairStyle: 'long', glasses: false, hat: 'beret', facialHair: 'none', earrings: true, freckles: false, shirt: 'green', smile: 'grin' },
  { id: 'finn', name: 'Finn', skin: 1, hairColor: 'red', hairStyle: 'short', glasses: false, hat: 'none', facialHair: 'mustache', earrings: false, freckles: true, shirt: 'blue', smile: 'smirk' },
  { id: 'aria', name: 'Aria', skin: 5, hairColor: 'brown', hairStyle: 'bun', glasses: false, hat: 'none', facialHair: 'none', earrings: true, freckles: false, shirt: 'red', smile: 'open' },
  { id: 'jude', name: 'Jude', skin: 2, hairColor: 'brown', hairStyle: 'short', glasses: true, hat: 'none', facialHair: 'beard', earrings: false, freckles: false, shirt: 'purple', smile: 'grin' },
  { id: 'rosa', name: 'Rosa', skin: 4, hairColor: 'black', hairStyle: 'curly', glasses: false, hat: 'cap', facialHair: 'none', earrings: true, freckles: true, shirt: 'gold', smile: 'open' },
  { id: 'theo', name: 'Theo', skin: 3, hairColor: 'silver', hairStyle: 'short', glasses: false, hat: 'beanie', facialHair: 'mustache', earrings: false, freckles: false, shirt: 'blue', smile: 'smirk' },
  { id: 'gwen', name: 'Gwen', skin: 1, hairColor: 'blonde', hairStyle: 'long', glasses: true, hat: 'none', facialHair: 'none', earrings: false, freckles: true, shirt: 'green', smile: 'grin' },
  { id: 'max', name: 'Max', skin: 6, hairColor: 'bald', hairStyle: 'bald', glasses: false, hat: 'none', facialHair: 'beard', earrings: false, freckles: false, shirt: 'blue', smile: 'open' },
  { id: 'nadia', name: 'Nadia', skin: 4, hairColor: 'brown', hairStyle: 'long', glasses: false, hat: 'none', facialHair: 'none', earrings: false, freckles: false, shirt: 'purple', smile: 'smirk' },
  { id: 'owen', name: 'Owen', skin: 2, hairColor: 'blonde', hairStyle: 'curly', glasses: false, hat: 'none', facialHair: 'none', earrings: false, freckles: false, shirt: 'red', smile: 'grin' },
  { id: 'tara', name: 'Tara', skin: 5, hairColor: 'silver', hairStyle: 'bun', glasses: false, hat: 'none', facialHair: 'none', earrings: false, freckles: false, shirt: 'green', smile: 'smirk' },
  { id: 'ezra', name: 'Ezra', skin: 6, hairColor: 'bald', hairStyle: 'bald', glasses: false, hat: 'none', facialHair: 'none', earrings: false, freckles: false, shirt: 'gold', smile: 'grin' },
];

export const ROSTER_BY_ID: ReadonlyMap<string, Character> = new Map(ROSTER.map((c) => [c.id, c]));

export const QUESTIONS: readonly Question[] = [
  // Accessories
  { id: 'glasses', group: 'accessories', label: 'Wearing glasses?', matches: (c) => c.glasses },
  { id: 'hat', group: 'accessories', label: 'Wearing a hat?', matches: (c) => c.hat !== 'none' },
  { id: 'beanie', group: 'accessories', label: 'Wearing a beanie?', matches: (c) => c.hat === 'beanie' },
  { id: 'cap', group: 'accessories', label: 'Wearing a cap?', matches: (c) => c.hat === 'cap' },
  { id: 'earrings', group: 'accessories', label: 'Wearing earrings?', matches: (c) => c.earrings },
  // Hair
  { id: 'dark-hair', group: 'hair', label: 'Black or brown hair?', matches: (c) => c.hairColor === 'black' || c.hairColor === 'brown' },
  { id: 'light-hair', group: 'hair', label: 'Blonde or silver hair?', matches: (c) => c.hairColor === 'blonde' || c.hairColor === 'silver' },
  { id: 'red-hair', group: 'hair', label: 'Red hair?', matches: (c) => c.hairColor === 'red' },
  { id: 'bald', group: 'hair', label: 'Bald?', matches: (c) => c.hairStyle === 'bald' },
  { id: 'long-hair', group: 'hair', label: 'Long hair?', matches: (c) => c.hairStyle === 'long' },
  { id: 'curly-hair', group: 'hair', label: 'Curly hair?', matches: (c) => c.hairStyle === 'curly' },
  // Face
  { id: 'facial-hair', group: 'face', label: 'Has facial hair?', matches: (c) => c.facialHair !== 'none' },
  { id: 'beard', group: 'face', label: 'Has a beard?', matches: (c) => c.facialHair === 'beard' },
  { id: 'freckles', group: 'face', label: 'Has freckles?', matches: (c) => c.freckles },
  { id: 'open-smile', group: 'face', label: 'Big open smile?', matches: (c) => c.smile === 'open' },
  // Shirt
  { id: 'red-shirt', group: 'shirt', label: 'Wearing a red shirt?', matches: (c) => c.shirt === 'red' },
  { id: 'blue-shirt', group: 'shirt', label: 'Wearing a blue shirt?', matches: (c) => c.shirt === 'blue' },
  { id: 'green-shirt', group: 'shirt', label: 'Wearing a green shirt?', matches: (c) => c.shirt === 'green' },
  { id: 'gold-shirt', group: 'shirt', label: 'Wearing a gold shirt?', matches: (c) => c.shirt === 'gold' },
  { id: 'purple-shirt', group: 'shirt', label: 'Wearing a purple shirt?', matches: (c) => c.shirt === 'purple' },
];

export const QUESTION_BY_ID: ReadonlyMap<string, Question> = new Map(QUESTIONS.map((q) => [q.id, q]));

/** Compact signature string of a character across all askable questions (for uniqueness checks). */
export function traitSignature(c: Character): string {
  return QUESTIONS.map((q) => (q.matches(c) ? '1' : '0')).join('');
}
