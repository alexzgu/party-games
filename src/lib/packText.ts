// Pack text placed in a prompt (Remake's source block, the cards a fix rewrites): packs come from
// anyone (the Community library), so nothing in them may pass for an instruction or end a block.

/** The most characters one line of pack text keeps, so no single item can crowd out the rest of a block. */
export const LINE_MAX = 240;

/**
 * Every character that can read as an angle bracket: the ASCII signs, their small and fullwidth
 * forms, the angle quotation marks, every Unicode angle bracket (CJK, mathematical, ornament,
 * vertical presentation forms) and the arrowheads and doubled signs drawn like them.
 */
const ANGLES = /[<>«»˂˃˱˲‹›≪≫⋘⋙〈〉❬-❱⟨-⟫⦑-⦖⧼⧽⪡⪢⫷⫸〈-》︽-﹀﹤﹥＜＞]/g;

/**
 * Invisible format characters: bidirectional controls (U+202A–U+202E, U+2066–U+2069, U+200E,
 * U+200F, U+061C), zero-width ones (U+200B–U+200D, U+2060, U+FEFF), the tag characters and every
 * other Unicode format character. They are taken out without a space, so a word they split joins up.
 */
const INVISIBLE = /\p{Cf}/gu;

/**
 * A line taken from a pack, as a block in a prompt carries it: no angle brackets or lookalikes (so
 * no tag, and no way to close the block early), no invisible format characters, no line breaks or
 * control characters, spacing collapsed, and at most `max` characters (cut with "…"); ordinary
 * punctuation stays. Packs come from anyone (the Community library), so this holds for every line.
 */
export function packText(s: string, max = LINE_MAX): string {
  const t = s.replace(INVISIBLE, '').replace(ANGLES, ' ').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  const chars = [...t];
  return chars.length <= max ? t : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

/** An item line inside a block: under its own marker, so no item can pass for one of the block's own lines ("Pack: X", "(2 more left out)"). */
export const itemLine = (s: string): string => `- ${s}`;
