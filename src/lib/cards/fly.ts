// Cards, chips and spoons moving from where they really were to where they now are. Every place on
// the table something can come from or go to is marked with `spot`; just before a view changes the
// screen, `keepPlaces` (places.svelte.ts) notes where they all are, and what then appears travels
// from there. Nothing moves with reduced motion, or on a screen that has only just opened.

type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
const marked = new Map<string, Set<HTMLElement>>();
let before = new Map<string, Rect>();

const find = (key: string): Rect | null => {
  const seen = [...(marked.get(key) ?? [])].map((n) => n.getBoundingClientRect()).filter((r) => r.width || r.height);
  // A seat's card backs rather than the whole seat.
  return seen.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null;
};

/** Action: this is where `key` is, "card:12" (a card in the hand), "seat:<pid>", "pool", "pot"... */
export function spot(node: HTMLElement, key: string | undefined) {
  let at = '';
  const set = (k = '') => {
    marked.get(at)?.delete(node);
    if (at && !marked.get(at)?.size) marked.delete(at);
    at = k;
    if (at) marked.set(at, (marked.get(at) ?? new Set()).add(node));
  };
  set(key);
  return { update: set, destroy: () => set() };
}

/** Notes where everything is, as the screen stands. */
export function note(): void {
  before = new Map([...marked.keys()].flatMap((k) => { const r = find(k); return r ? [[k, r] as const] : []; }));
}
export const forget = (): void => { before = new Map(); };

const still = () => typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How to stand at `from` while being at `to`: the way between their middles, and the size. */
export const way = (from: Rect, to: Rect) => ({
  x: from.left + from.width / 2 - (to.left + to.width / 2),
  y: from.top + from.height / 2 - (to.top + to.height / 2),
  scale: to.width ? Math.min(1.6, Math.max(0.2, from.width / to.width)) : 1,
});

const MS = 520;

/**
 * Action: something that just appeared comes from the first of these places that was there a moment
 * ago. `i`: its turn among those moving together. From a seat a card comes face down and turns over
 * on the way, when it holds a `.turner` with both sides.
 */
export function comeFrom(node: HTMLElement, { from, i = 0 }: { from: readonly string[]; i?: number }) {
  const key = from.find((k) => before.has(k));
  if (!key || still()) return;
  const start = before.get(key)!;
  const { x, y, scale } = way(start, node.getBoundingClientRect());
  // In place of an entrance of its own.
  node.style.animation = 'none';
  const opts = { duration: MS, delay: i * 55, fill: 'backwards' as const, easing: 'cubic-bezier(0.3, 0.75, 0.25, 1)' };
  const lean = x > 0 ? 10 : -10;
  node.animate([
    { transform: `translate(${x}px, ${y}px) scale(${scale})` },
    { transform: `translate(${x * 0.35}px, ${y * 0.35 - 14}px) scale(${(scale + 1.16) / 2}) rotate(${lean}deg)`, offset: 0.55 },
    { transform: 'none' },
  ], opts);
  if (!key.startsWith('card:')) node.querySelector('.turner')?.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.25 }, { transform: 'none' }], opts);
}

/** Action: something that passes between two places and is gone (components/cards/Flight.svelte). */
export function pass(node: HTMLElement, { from, to, i = 0 }: { from: string; to: string; i?: number }) {
  const a = before.get(from) ?? (before.size ? find(from) : null), b = find(to);
  if (!a || !b || still()) return;
  const here = node.getBoundingClientRect();
  const p = way(a, here), q = way(b, here);
  node.animate([
    { transform: `translate(${p.x}px, ${p.y}px) scale(0.8) rotate(-14deg)`, opacity: 0 },
    { opacity: 1, offset: 0.12 },
    { transform: `translate(${(p.x + q.x) / 2}px, ${(p.y + q.y) / 2 - 18}px) scale(1.15) rotate(6deg)`, offset: 0.5 },
    { opacity: 1, offset: 0.85 },
    { transform: `translate(${q.x}px, ${q.y}px) scale(0.7) rotate(14deg)`, opacity: 0 },
  ], { duration: 680, delay: i * 70, easing: 'cubic-bezier(0.4, 0.1, 0.3, 1)' });
}

/** Transition: the cards swept off the table when a trick ends. */
export const swept = (_: Element) => ({
  duration: still() ? 0 : 300,
  css: (t: number, u: number) => `opacity: ${t}; transform: translate(${u * 90}px, ${u * -36}px) rotate(${u * 16}deg) scale(${1 - u * 0.25});`,
});
