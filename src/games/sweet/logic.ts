// Sweet Tooth's rules. Pure: a swap returns every step the board goes through, and the screen
// plays them one by one. Randomness comes from `rand`, so a seeded one replays the same game.
export const COLS = 7;
export const ROWS = 8;
export const KINDS = 6;
export const TILE_POINTS = 10;

/** row/col: clears its line · burst: clears the 3×3 round it · rainbow: swapped with a sweet, clears that kind. */
export type Special = 'row' | 'col' | 'burst' | 'rainbow';
export interface Tile { id: number; kind: number; special: Special | null }
/** Row by row from the top left; every cell full between moves. */
export type Board = Tile[];
export interface Step {
  /** Ids that go. */
  gone: number[];
  /** Specials that went off, by id and cell, for the screen's flashes. */
  fired: { at: number; special: Special }[];
  points: number;
  /** The sweets that stay and any special just made, where they are before falling. */
  left: (Tile | null)[];
  /** The board after falling and filling up. */
  board: Board;
}
export type Rand = () => number;

export const rowOf = (i: number) => Math.floor(i / COLS);
export const colOf = (i: number) => i % COLS;
export const near = (a: number, b: number): boolean => Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b)) === 1;

let lastId = 0;
const fresh = (rand: Rand): Tile => ({ id: ++lastId, kind: Math.min(KINDS - 1, Math.floor(rand() * KINDS)), special: null });

interface Run { cells: number[]; across: boolean; kind: number }

/** Every line of three or more alike. Rainbows match nothing. */
function runs(b: readonly (Tile | null)[]): Run[] {
  const out: Run[] = [];
  const scan = (count: number, length: number, at: (line: number, k: number) => number, across: boolean) => {
    for (let line = 0; line < count; line++) {
      let cells: number[] = [];
      let kind = -1;
      const close = () => { if (cells.length >= 3) out.push({ cells, across, kind }); cells = []; };
      for (let k = 0; k < length; k++) {
        const i = at(line, k), t = b[i];
        const here = t && t.special !== 'rainbow' ? t.kind : -1;
        if (here !== kind || here < 0) { close(); kind = here; }
        if (here >= 0) cells.push(i);
      }
      close();
    }
  };
  scan(ROWS, COLS, (r, c) => r * COLS + c, true);
  scan(COLS, ROWS, (c, r) => r * COLS + c, false);
  return out;
}

/** What a group of lines leaves behind and where: five in a row a rainbow, a crossing a burst, four a line. */
function prize(group: Run[], swapped: readonly number[]): { at: number; special: Special } | null {
  const cells = group.flatMap((r) => r.cells);
  const long = group.reduce((a, r) => (r.cells.length > a.cells.length ? r : a));
  const spot = (from: number[]) => from.find((i) => swapped.includes(i)) ?? from[Math.floor(from.length / 2)];
  if (long.cells.length >= 5) return { at: spot(long.cells), special: 'rainbow' };
  if (group.length > 1) return { at: cells.find((i, k) => cells.indexOf(i) !== k) ?? spot(cells), special: 'burst' };
  if (long.cells.length === 4) return { at: spot(long.cells), special: long.across ? 'row' : 'col' };
  return null;
}

/** Lines sharing a cell, together. */
function groups(list: Run[]): Run[][] {
  const out: Run[][] = [];
  for (const run of list) {
    const touching = out.filter((g) => g.some((r) => r.cells.some((i) => run.cells.includes(i))));
    const joined = [...touching.flat(), run];
    for (const g of touching) out.splice(out.indexOf(g), 1);
    out.push(joined);
  }
  return out;
}

function reach(i: number, special: Special): number[] {
  const r = rowOf(i), c = colOf(i);
  const all = Array.from({ length: COLS * ROWS }, (_, k) => k);
  if (special === 'row') return all.filter((k) => rowOf(k) === r);
  if (special === 'col') return all.filter((k) => colOf(k) === c);
  return all.filter((k) => Math.abs(rowOf(k) - r) <= 1 && Math.abs(colOf(k) - c) <= 1);
}

/** Clears `cells` and whatever their specials set off, puts `made` down, then lets everything fall. */
function clear(b: Board, cells: Iterable<number>, made: { at: number; special: Special }[], chain: number, rand: Rand, spent: readonly number[] = []): Step {
  const gone = new Set(cells);
  const fired: Step['fired'] = [];
  const todo = [...gone];
  for (let n = 0; n < todo.length; n++) {
    const t = b[todo[n]];
    if (!t.special || spent.includes(todo[n])) continue;
    fired.push({ at: todo[n], special: t.special });
    // A rainbow set off by a neighbour takes the commonest sweet with it.
    const hit = t.special === 'rainbow' ? ofKind(b, commonest(b)) : reach(todo[n], t.special);
    for (const i of hit) if (!gone.has(i)) { gone.add(i); todo.push(i); }
  }
  const left: (Tile | null)[] = b.map((t, i) => (gone.has(i) ? null : t));
  for (const { at, special } of made) left[at] = { id: ++lastId, kind: b[at].kind, special };
  const board = new Array<Tile>(COLS * ROWS);
  for (let c = 0; c < COLS; c++) {
    let r = ROWS - 1;
    for (let from = ROWS - 1; from >= 0; from--) { const t = left[from * COLS + c]; if (t) board[r-- * COLS + c] = t; }
    for (; r >= 0; r--) board[r * COLS + c] = fresh(rand);
  }
  return { gone: [...gone].map((i) => b[i].id), fired, points: gone.size * TILE_POINTS * chain, left, board };
}

const ofKind = (b: Board, kind: number): number[] => b.flatMap((t, i) => (t.kind === kind && t.special !== 'rainbow' ? [i] : []));
function commonest(b: Board): number {
  const counts = Array.from({ length: KINDS }, (_, k) => ofKind(b, k).length);
  return counts.indexOf(Math.max(...counts));
}

/** Clears lines until none are left; each fall after the first is worth more. */
function settle(b: Board, swapped: readonly number[], chain: number, rand: Rand): Step[] {
  const steps: Step[] = [];
  let board = b;
  for (let near = swapped; ; near = []) {
    const found = runs(board);
    if (!found.length) return steps;
    const made = groups(found).map((g) => prize(g, near)).filter((p) => p !== null);
    const step = clear(board, found.flatMap((r) => r.cells), made, chain + steps.length, rand);
    steps.push(step);
    board = step.board;
  }
}

const swapped = (b: Board, a: number, c: number): Board => b.map((t, i) => (i === a ? b[c] : i === c ? b[a] : t));

/** What swapping two neighbours does: no steps when nothing lines up, and the sweets go back. */
export function swap(b: Board, from: number, to: number, rand: Rand = Math.random): Step[] {
  if (!near(from, to)) return [];
  const next = swapped(b, from, to);
  const x = next[from], y = next[to];
  let first: Step | null = null;
  if (x.special === 'rainbow' || y.special === 'rainbow') {
    const both = x.special === 'rainbow' && y.special === 'rainbow';
    const kind = x.special === 'rainbow' ? y.kind : x.kind;
    const spent = [from, to].filter((i) => next[i].special === 'rainbow');
    first = clear(next, both ? next.keys() : [...spent, ...ofKind(next, kind)], [], 1, rand, spent);
    first.fired.push(...spent.map((at) => ({ at, special: 'rainbow' as const })));
  } else if (x.special && y.special) first = clear(next, [from, to], [], 1, rand);
  return first ? [first, ...settle(first.board, [], 2, rand)] : settle(next, [to, from], 1, rand);
}

/** Whether a swap does anything, without playing it. */
function works(b: Board, a: number, c: number): boolean {
  const x = b[a], y = b[c];
  if (x.special === 'rainbow' || y.special === 'rainbow' || (x.special && y.special)) return true;
  return x.kind !== y.kind && runs(swapped(b, a, c)).length > 0;
}

/** A swap that does something, or null when the board is stuck. */
export function hint(b: Board): [number, number] | null {
  for (let i = 0; i < b.length; i++) {
    if (colOf(i) < COLS - 1 && works(b, i, i + 1)) return [i, i + 1];
    if (rowOf(i) < ROWS - 1 && works(b, i, i + COLS)) return [i, i + COLS];
  }
  return null;
}

/** A board with nothing lined up and at least one move. */
export function newBoard(rand: Rand = Math.random): Board {
  for (;;) {
    const b: Board = [];
    for (let i = 0; i < COLS * ROWS; i++) {
      let t = fresh(rand);
      while ((colOf(i) > 1 && b[i - 1].kind === t.kind && b[i - 2].kind === t.kind) || (rowOf(i) > 1 && b[i - COLS].kind === t.kind && b[i - 2 * COLS].kind === t.kind)) {
        t = { ...t, kind: (t.kind + 1) % KINDS };
      }
      b.push(t);
    }
    if (hint(b)) return b;
  }
}

/** A saved board, if it really is one, with new ids so none clash with sweets still to come. */
export function restored(x: unknown): Board | null {
  if (!Array.isArray(x) || x.length !== COLS * ROWS) return null;
  const ok = (x as (Tile | null)[]).every((t) => t && Number.isInteger(t.kind) && t.kind >= 0 && t.kind < KINDS && (t.special === null || ['row', 'col', 'burst', 'rainbow'].includes(t.special)));
  return ok && !runs(x).length ? (x as Board).map((t) => ({ id: ++lastId, kind: t.kind, special: t.special })) : null;
}

/** The same sweets in new places, with nothing lined up and a move to make; a new board if that will not come. */
export function reshuffle(b: Board, rand: Rand = Math.random): Board {
  for (let n = 0; n < 200; n++) {
    const next = [...b];
    for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; }
    if (!runs(next).length && hint(next)) return next;
  }
  return newBoard(rand);
}
