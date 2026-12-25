// Picture links for many Heads Down. words at once (BulkLinkSheet): a pasted column of links spread
// down the boxes, and the links loaded a few at a time.

/** How many pictures load at the same time. */
export const AT_ONCE = 4;

/** Text on several lines, one entry a line, blank lines inside kept so a spreadsheet's column stays in step; null for one line. */
export function pastedLines(text: string): string[] | null {
  const lines = text.replace(/\s+$/, '').split(/\r\n?|\n/).map((l) => l.trim());
  return lines.length > 1 ? lines : null;
}

/** `links` with `lines` put in the boxes of `order` from `start` down; a blank line leaves its box, lines past the end are dropped. */
export function spread(links: Readonly<Record<string, string>>, order: readonly string[], start: string, lines: readonly string[]): Record<string, string> {
  const next = { ...links };
  const at = order.indexOf(start);
  if (at < 0) return next;
  lines.forEach((line, i) => { if (line && at + i < order.length) next[order[at + i]] = line; });
  return next;
}

/** Runs `job` for each item, `AT_ONCE` at a time, starting no more once `stop` says so. */
export async function inTurns<T>(items: readonly T[], job: (item: T) => Promise<void>, stop: () => boolean = () => false): Promise<void> {
  let next = 0;
  const worker = async () => { while (next < items.length && !stop()) await job(items[next++]); };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
}
