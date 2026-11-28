// Pack text placed in a prompt (Remake's source block, the cards a fix rewrites): packs come from
// anyone (the Community library), so nothing in them may pass for an instruction or end a block.

/**
 * A line taken from a pack, as the source block carries it: no angle brackets (so no tag, and no
 * way to close the block early), no line breaks or control characters, spacing collapsed; ordinary
 * punctuation stays. Packs come from anyone (the Community library), so this holds for every line.
 */
export const packText = (s: string): string =>
  s.replace(/[<>\uFF1C\uFF1E\u2039\u203A\u2329\u232A\u3008\u3009\u27E8\u27E9]/g, ' ').replace(/[\s\p{Cc}]+/gu, ' ').trim();
