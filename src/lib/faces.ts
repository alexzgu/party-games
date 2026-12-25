// The emoji beside a player's name. Every name has one without anybody choosing: an emoji already in
// the name, else the animal the name mentions ("Sneaky Otter" is 🦦), else one worked out from its
// letters, so every screen shows the same without being told. Chosen ones: faces.svelte.ts.
import { isIcon } from './icon';
import { nameKey } from './room/names';
import type { ANIMALS } from './username';

/** The emoji of each animal in the random usernames, or its nearest relative where there is none. */
export const ANIMAL_FACE: Record<(typeof ANIMALS)[number], string> = {
  Otter: '🦦', Panda: '🐼', Llama: '🦙', Badger: '🦡', Falcon: '🦅', Walrus: '🦭', Penguin: '🐧', Gecko: '🦎', Koala: '🐨', Moose: '🦌',
  Bison: '🦬', Lemur: '🐒', Ferret: '🦫', Toucan: '🦜', Narwhal: '🐳', Raccoon: '🦝', Puffin: '🐦', Yak: '🐂', Owl: '🦉', Fox: '🦊',
  Heron: '🦩', Squid: '🦑', Newt: '🦎', Wombat: '🐻', Alpaca: '🦙', Lobster: '🦞', Pelican: '🦢', Marmot: '🐿️', Turtle: '🐢', Dolphin: '🐬',
  Beetle: '🐞', Sloth: '🦥', Hamster: '🐹', Kiwi: '🥝', Quokka: '🦘', Ocelot: '🐆', Jaguar: '🐆', Goose: '🦆', Parrot: '🦜', Rabbit: '🐰',
  Pigeon: '🕊️', Gopher: '🐿️', Iguana: '🦎', Lynx: '🐱', Tapir: '🐗', Zebra: '🦓', Giraffe: '🦒', Octopus: '🐙',
};

/** What a name with no emoji and no animal gets one of: all easy to tell apart when small. */
export const AUTO_FACES = [
  '🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐧', '🐯', '🦉', '🐢', '🐝', '🐳', '🦋', '🐨', '🦖', '🐷', '🦩', '🐮',
  '🐰', '🦥', '🐬', '🐔', '🦔', '🦓', '🐻', '🦀', '🐲', '🐵', '🦜',
] as const;

/** The picker's choices: the automatic ones, then more creatures, people, food and things. */
export const FACE_CHOICES = [
  ...AUTO_FACES,
  '🐶', '🐱', '🦝', '🦦', '🦞', '🐌',
  '😎', '🤠', '🤓', '😈', '👻', '👽', '🤡', '🧙', '🧛', '🥷', '👑', '💀',
  '🍕', '🌮', '🍩', '🥑', '🌶️', '🍉', '🍄', '🌵', '🌻', '🔥', '⭐', '⚡', '🌈', '🚀', '🎸', '🎯', '💎', '🪩',
] as const;

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|\u20E3/u;
/** 🤖 marks bots and 👀 is for spectators (room/roles.ts). */
const TAKEN = ['🤖', '👀'];
/** The longest real emoji sequences are about 15. */
const FACE_MAX = 20;

/** Whether `x` is one emoji a player may have, as picked here or read off the room's link. */
export const isFace = (x: unknown): x is string =>
  isIcon(x) && x.length <= FACE_MAX && EMOJI.test(x) && !/[\p{L}\s©®™]/u.test(x) && !TAKEN.some((t) => x.startsWith(t));

/** The emoji in a name itself, if any (a bot's 🤖 too: it is that seat's face). */
function inName(name: string): string {
  if (!EMOJI.test(name) || typeof Intl.Segmenter !== 'function') return '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name)) {
    if (segment.startsWith('🤖') || segment.startsWith('👀') || isFace(segment)) return segment;
  }
  return '';
}

/** The emoji a name has until someone picks another: always the same for the same name. */
export function autoFace(name: string): string {
  const own = inName(name);
  if (own) return own;
  const words = nameKey(name).split(/[^\p{L}\p{N}]+/u);
  for (const [animal, face] of Object.entries(ANIMAL_FACE)) if (words.includes(animal.toLowerCase())) return face;
  // Names one apart ("Player 1", "Player 2") get neighbours in the list, never the same one.
  let n = 0;
  for (const ch of nameKey(name)) n = (n * 31 + ch.codePointAt(0)!) % 1_000_003;
  return AUTO_FACES[n % AUTO_FACES.length];
}
