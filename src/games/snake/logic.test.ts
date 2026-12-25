import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyCells, newGame, nextRand, pause, resume, start, stepMs, swipeDir, tick, turn } from './logic';
import { drawBoard, FALLBACK_COLORS, snakePath } from './render';
import {
  BONUS_TICKS,
  COLS,
  DIRS,
  MAX_QUEUE,
  OPPOSITE,
  ROWS,
  bestKey,
  type Dir,
  type Game,
  type Point,
  type Settings,
} from './state';
import { loadBest, loadBests, loadSettings, recordBest, saveSettings } from './store';

const WALLS: Settings = { speed: 'classic', wrap: false };
const WRAP: Settings = { speed: 'classic', wrap: true };
const P = (x: number, y: number): Point => ({ x, y });

/** A playing game with the given pieces in place (food parked out of the way by default). */
function make(over: Partial<Game> = {}, settings: Settings = WALLS): Game {
  return { ...start(newGame(settings, 1)), food: P(0, ROWS - 1), bonus: null, ...over };
}

const key = (p: Point) => `${p.x},${p.y}`;

/** Throws (cheaply, so the simulations stay fast) when `cond` is false. */
function ok(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`invariant: ${msg}`);
}

function checkInvariants(g: Game): void {
  const cells = g.snake.map(key);
  const body = new Set(cells);
  ok(body.size === cells.length, `duplicate body cells in ${cells.join(' ')}`);
  for (const p of g.snake) ok(p.x >= 0 && p.x < COLS && p.y >= 0 && p.y < ROWS && Number.isInteger(p.x) && Number.isInteger(p.y), `out of bounds ${key(p)}`);
  for (let i = 1; i < g.snake.length; i++) {
    const dx = Math.abs(g.snake[i - 1].x - g.snake[i].x);
    const dy = Math.abs(g.snake[i - 1].y - g.snake[i].y);
    const near = ((dx === 1 || dx === COLS - 1) && dy === 0) || ((dy === 1 || dy === ROWS - 1) && dx === 0);
    ok(near, `segments ${i - 1} and ${i} are not neighbours`);
  }
  if (g.food) ok(!body.has(key(g.food)), `food on the body at ${key(g.food)}`);
  if (g.bonus) {
    ok(!body.has(key(g.bonus.at)), `bonus on the body at ${key(g.bonus.at)}`);
    ok(!g.food || key(g.bonus.at) !== key(g.food), 'bonus on the food');
    ok(g.bonus.left > 0 && g.bonus.left <= BONUS_TICKS, `bonus.left ${g.bonus.left}`);
  }
  if (!g.food && !g.won) ok(g.snake.length + (g.bonus ? 1 : 0) === COLS * ROWS, 'food missing with free cells left');
  ok(g.queue.length <= MAX_QUEUE, 'queue too long');
}

describe('newGame', () => {
  it('starts ready with a centred three-long snake heading right and food on a free cell', () => {
    const g = newGame(WALLS, 42);
    expect(g.phase).toBe('ready');
    expect(g.dir).toBe('right');
    expect(g.snake).toEqual([P(8, 8), P(7, 8), P(6, 8)]);
    expect(g).toMatchObject({ score: 0, eaten: 0, ticks: 0, won: false, bonus: null, queue: [] });
    checkInvariants(g);
  });

  it('is reproducible from its seed', () => {
    expect(newGame(WALLS, 7)).toEqual(newGame(WALLS, 7));
    const foods = new Set(Array.from({ length: 30 }, (_, s) => key(newGame(WALLS, s).food!)));
    expect(foods.size).toBeGreaterThan(5);
  });

  it('copies the settings rather than sharing them', () => {
    const s = { ...WRAP };
    const g = newGame(s, 1);
    s.wrap = false;
    expect(g.settings.wrap).toBe(true);
  });
});

describe('nextRand', () => {
  it('gives the same sequence from the same seed, in [0, 1)', () => {
    let a = 123;
    let b = 123;
    for (let i = 0; i < 1000; i++) {
      const ra = nextRand(a);
      const rb = nextRand(b);
      expect(ra).toEqual(rb);
      expect(ra.value).toBeGreaterThanOrEqual(0);
      expect(ra.value).toBeLessThan(1);
      a = ra.seed;
      b = rb.seed;
    }
  });
});

describe('phases', () => {
  it('starts, pauses and resumes only from the right phase', () => {
    const g = newGame(WALLS, 1);
    expect(pause(g)).toBe(g);
    expect(tick(g)).toBe(g);
    const p = start(g);
    expect(p.phase).toBe('playing');
    const q = pause(p);
    expect(q.phase).toBe('paused');
    expect(tick(q)).toBe(q);
    expect(turn(q, 'up')).toBe(q);
    expect(resume(q).phase).toBe('playing');
    expect(start(p)).toBe(p);
  });

  it('starts from ready on a non-reverse press, never on a reverse one', () => {
    const g = newGame(WALLS, 1);
    expect(turn(g, 'left')).toBe(g);
    expect(turn(g, 'up')).toMatchObject({ phase: 'playing', queue: ['up'] });
    expect(turn(g, 'right')).toMatchObject({ phase: 'playing', queue: [] });
  });

  it('ignores input once the game is over', () => {
    const g = make({ phase: 'over' });
    expect(turn(g, 'up')).toBe(g);
    expect(tick(g)).toBe(g);
  });
});

describe('turn queue', () => {
  it('rejects an instant 180° reverse and a repeat of the current direction', () => {
    const g = make();
    expect(turn(g, 'left').queue).toEqual([]);
    expect(turn(g, 'right').queue).toEqual([]);
  });

  it('checks each turn against the last queued one', () => {
    const g = turn(make(), 'up');
    expect(turn(g, 'down').queue).toEqual(['up']);
    expect(turn(g, 'up').queue).toEqual(['up']);
    // left is the reverse of the current right, but after up it is a fair turn.
    expect(turn(g, 'left').queue).toEqual(['up', 'left']);
  });

  it('caps the queue at two', () => {
    const g = turn(turn(turn(make(), 'up'), 'left'), 'down');
    expect(g.queue).toEqual(['up', 'left']);
  });

  it('runs a quick up→left while going right over two ticks without self-collision', () => {
    let g = make();
    const head = g.snake[0];
    g = turn(turn(g, 'up'), 'left');
    g = tick(g);
    expect(g.phase).toBe('playing');
    expect(g.dir).toBe('up');
    expect(g.snake[0]).toEqual(P(head.x, head.y - 1));
    expect(g.queue).toEqual(['left']);
    g = tick(g);
    expect(g.phase).toBe('playing');
    expect(g.dir).toBe('left');
    expect(g.snake[0]).toEqual(P(head.x - 1, head.y - 1));
    expect(g.queue).toEqual([]);
    checkInvariants(g);
  });

  it('runs right→down→left as a U-turn', () => {
    let g = turn(turn(make(), 'down'), 'left');
    const head = g.snake[0];
    g = tick(tick(g));
    expect(g.snake[0]).toEqual(P(head.x - 1, head.y + 1));
    expect(g.phase).toBe('playing');
  });

  it('does not mutate the game it is given', () => {
    const g = make();
    const before = structuredClone(g);
    tick(turn(g, 'up'));
    expect(g).toEqual(before);
  });
});

describe('tail tip', () => {
  // A square loop: the head at (1,0), having come up from (1,1); turning left lands on the tail.
  const loop = (over: Partial<Game> = {}) =>
    make({ snake: [P(1, 0), P(1, 1), P(0, 1), P(0, 0)], dir: 'up', food: P(10, 10), ...over });

  it('lets the head take the cell the tail is leaving', () => {
    const g = tick(turn(loop(), 'left'));
    expect(g.phase).toBe('playing');
    expect(g.snake).toEqual([P(0, 0), P(1, 0), P(1, 1), P(0, 1)]);
    checkInvariants(g);
  });

  it('keeps going round the loop', () => {
    let g = tick(turn(loop(), 'left'));
    g = tick(turn(g, 'down'));
    g = tick(turn(g, 'right'));
    g = tick(turn(g, 'up'));
    expect(g.phase).toBe('playing');
    expect(g.snake[0]).toEqual(P(1, 0));
  });

  it('is a crash when the snake grows on that tick (the tail stays put)', () => {
    const g = tick(turn(loop({ food: P(0, 0) }), 'left'));
    expect(g.phase).toBe('over');
    expect(g.won).toBe(false);
  });

  it('crashes into any other body segment', () => {
    // Head at (2,1) going left into (1,1), the middle of the body.
    const g = tick(
      make({ snake: [P(2, 1), P(2, 0), P(1, 0), P(1, 1), P(1, 2), P(1, 3)], dir: 'down', queue: ['left'] }),
    );
    expect(g.phase).toBe('over');
    expect(g.snake[0]).toEqual(P(2, 1));
  });
});

describe('edges', () => {
  const at = (head: Point, dir: Dir, settings: Settings) => {
    const back = OPPOSITE[dir];
    const d = { up: P(0, -1), down: P(0, 1), left: P(-1, 0), right: P(1, 0) }[back];
    const snake = [head, P(head.x + d.x, head.y + d.y), P(head.x + 2 * d.x, head.y + 2 * d.y)];
    return make({ snake, dir, food: P(7, 7) }, settings);
  };

  it('ends the game on a wall with walls on, leaving the snake in place', () => {
    for (const [head, dir] of [[P(15, 8), 'right'], [P(0, 8), 'left'], [P(8, 0), 'up'], [P(8, 15), 'down']] as const) {
      const g = at(head, dir, WALLS);
      const out = tick(g);
      expect(out.phase, dir).toBe('over');
      expect(out.snake).toEqual(g.snake);
      expect(out.ticks).toBe(g.ticks + 1);
    }
  });

  it('wraps to the opposite edge with wrap on', () => {
    const cases = [
      [P(15, 8), 'right', P(0, 8)],
      [P(0, 8), 'left', P(15, 8)],
      [P(8, 0), 'up', P(8, 15)],
      [P(8, 15), 'down', P(8, 0)],
    ] as const;
    for (const [head, dir, to] of cases) {
      const out = tick(at(head, dir, WRAP));
      expect(out.phase, dir).toBe('playing');
      expect(out.snake[0]).toEqual(to);
      checkInvariants(out);
    }
  });

  it('crashes into its own body across a wrap', () => {
    const g = make({ snake: [P(15, 5), P(14, 5), P(14, 6), P(15, 6), P(0, 6), P(0, 5), P(0, 4)], dir: 'right' }, WRAP);
    expect(tick(g).phase).toBe('over');
  });
});

describe('food', () => {
  it('grows the snake, scores and places new food off the body', () => {
    for (let seed = 0; seed < 50; seed++) {
      const g = { ...start(newGame(WALLS, seed)), food: P(9, 8) };
      const out = tick(g);
      expect(out.snake).toHaveLength(4);
      expect(out.snake[0]).toEqual(P(9, 8));
      expect(out.snake[3]).toEqual(P(6, 8));
      expect(out).toMatchObject({ score: 1, eaten: 1, phase: 'playing', bonus: null });
      expect(out.food).not.toBeNull();
      checkInvariants(out);
    }
  });

  it('keeps its length and score when not eating', () => {
    const out = tick(make({ food: P(0, 0) }));
    expect(out.snake).toHaveLength(3);
    expect(out.score).toBe(0);
    expect(out.food).toEqual(P(0, 0));
  });

  it('puts new food on the only free cell', () => {
    // Fill every cell but (0,0) and the food cell in front of the head.
    const path = serpentine();
    // The snake covers path[1..253] (head at path[253]), food is next at path[254] and a golden
    // apple sits on the last cell, so the only free cell after eating is path[0] = (0,0).
    const snake = path.slice(1, 254).reverse();
    const g = make({ snake, dir: dirBetween(path[253], path[254]), food: path[254], bonus: { at: path[255], left: 5 } });
    const out = tick(g);
    expect(out.phase).toBe('playing');
    expect(out.food).toEqual(P(0, 0));
    checkInvariants(out);
  });

  it('speeds up gently with each apple down to a floor', () => {
    const g = make();
    expect(stepMs({ ...g, settings: { speed: 'chill', wrap: false } })).toBe(165);
    expect(stepMs(g)).toBe(120);
    expect(stepMs({ ...g, settings: { speed: 'turbo', wrap: false } })).toBe(85);
    expect(stepMs({ ...g, eaten: 10 })).toBe(105);
    expect(stepMs({ ...g, eaten: 1000 })).toBe(65);
    expect(stepMs({ ...g, settings: { speed: 'turbo', wrap: true }, eaten: 14 })).toBe(65);
    // Chill stays slower than Classic starts, however long the run.
    expect(stepMs({ ...g, settings: { speed: 'chill', wrap: false }, eaten: 1000 })).toBe(125);
  });
});

describe('snakePath', () => {
  const g = make({ snake: [P(5, 5), P(4, 5), P(4, 6)], dir: 'right' });
  /** The path's ends: the head's, then the tail's. */
  const ends = (path: ReturnType<typeof snakePath>) => [path[0].to, path[path.length - 1].from];

  it('slides the head in from the cell behind and the tail out of the cell it left', () => {
    const left = P(4, 7);
    expect(ends(snakePath(g, 0, left))).toEqual([P(4, 5), P(4, 7)]);
    expect(ends(snakePath(g, 0.5, left))).toEqual([P(4.5, 5), P(4, 6.5)]);
    expect(ends(snakePath(g, 1, left))).toEqual([P(5, 5), P(4, 6)]);
  });

  it('never cuts a corner: every link runs along one row or column', () => {
    for (const t of [0, 0.3, 0.7, 1]) for (const { from, to } of snakePath(g, t, P(4, 7))) expect(from.x === to.x || from.y === to.y).toBe(true);
  });

  it('keeps the tail still on the step it grows', () => {
    expect(ends(snakePath(g, 0.5, null))[1]).toEqual(P(4, 6));
  });

  it('crosses an edge by leaving the board, never by running back across it', () => {
    const wrapped = make({ snake: [P(0, 5), P(COLS - 1, 5), P(COLS - 2, 5)], dir: 'right' }, WRAP);
    const [head] = snakePath(wrapped, 0.25, P(COLS - 3, 5));
    expect(head).toEqual({ from: P(COLS - 1, 5), to: P(COLS - 0.75, 5) });
  });
});

describe('golden apple', () => {
  it('appears after every fifth apple, off the snake and the food', () => {
    for (let seed = 0; seed < 30; seed++) {
      const g = { ...start(newGame(WALLS, seed)), food: P(9, 8), eaten: 4, score: 4 };
      const out = tick(g);
      expect(out.eaten).toBe(5);
      expect(out.bonus).not.toBeNull();
      expect(out.bonus!.left).toBe(BONUS_TICKS);
      checkInvariants(out);
    }
    const none = tick({ ...start(newGame(WALLS, 3)), food: P(9, 8), eaten: 5 });
    expect(none.bonus).toBeNull();
    const tenth = tick({ ...start(newGame(WALLS, 3)), food: P(9, 8), eaten: 9 });
    expect(tenth.bonus).not.toBeNull();
  });

  it('is worth three points, grows the snake and does not count as an apple', () => {
    const g = make({ bonus: { at: P(9, 8), left: 10 }, score: 5, eaten: 5 });
    const out = tick(g);
    expect(out).toMatchObject({ score: 8, eaten: 5, bonus: null });
    expect(out.snake).toHaveLength(4);
    expect(stepMs(out)).toBe(stepMs(g));
  });

  it('disappears after 28 ticks', () => {
    let g = make({ bonus: { at: P(0, 0), left: BONUS_TICKS }, food: P(0, 1) }, WRAP);
    for (let i = 1; i < BONUS_TICKS; i++) {
      g = tick(g);
      expect(g.bonus?.left).toBe(BONUS_TICKS - i);
    }
    expect(g.bonus?.left).toBe(1);
    g = tick(g);
    expect(g.bonus).toBeNull();
    expect(g.phase).toBe('playing');
  });
});

/** Every cell in a back-and-forth path: row 0 left→right, row 1 right→left, … */
function serpentine(): Point[] {
  const out: Point[] = [];
  for (let y = 0; y < ROWS; y++) for (let i = 0; i < COLS; i++) out.push(P(y % 2 ? COLS - 1 - i : i, y));
  return out;
}

function dirBetween(from: Point, to: Point): Dir {
  if (to.x > from.x) return 'right';
  if (to.x < from.x) return 'left';
  return to.y > from.y ? 'down' : 'up';
}

describe('winning', () => {
  it('filling the whole board wins and ends the game', () => {
    const path = serpentine();
    const snake = path.slice(0, -1).reverse();
    const g = make({ snake, dir: dirBetween(path[path.length - 2], path[path.length - 1]), food: path[path.length - 1], score: 250, eaten: 252 });
    const out = tick(g);
    expect(out).toMatchObject({ phase: 'over', won: true, food: null, bonus: null, score: 251 });
    expect(out.snake).toHaveLength(COLS * ROWS);
    checkInvariants(out);
  });

  it('wins by eating a golden apple on the last cell too', () => {
    const path = serpentine();
    const snake = path.slice(0, -1).reverse();
    const g = make({ snake, dir: dirBetween(path[path.length - 2], path[path.length - 1]), food: null, bonus: { at: path[path.length - 1], left: 5 } });
    expect(tick(g)).toMatchObject({ phase: 'over', won: true });
  });

  it('brings the food back when only a golden apple filled the board and it expires', () => {
    const path = serpentine();
    // The snake covers path[1..254] (head at (1,15)), a golden apple about to expire sits on
    // path[0] and there is no food. Moving left onto the free (0,15) frees the tail cell too.
    const snake = path.slice(1, 255).reverse();
    const g = make({ snake, dir: 'left', food: null, bonus: { at: path[0], left: 1 } });
    const out = tick(g);
    expect(out.phase).toBe('playing');
    expect(out.bonus).toBeNull();
    expect(out.food).not.toBeNull();
    checkInvariants(out);
  });
});

describe('swipeDir', () => {
  it('ignores short swipes and exact diagonals', () => {
    expect(swipeDir(0, 0)).toBeNull();
    expect(swipeDir(17, 3)).toBeNull();
    expect(swipeDir(-10, 17.9)).toBeNull();
    expect(swipeDir(30, 30)).toBeNull();
    expect(swipeDir(Number.NaN, 40)).toBeNull();
  });

  it('picks the stronger axis', () => {
    expect(swipeDir(18, 0)).toBe('right');
    expect(swipeDir(-40, 12)).toBe('left');
    expect(swipeDir(5, 30)).toBe('down');
    expect(swipeDir(20, -21)).toBe('up');
  });

  it('honours a custom threshold', () => {
    expect(swipeDir(30, 0, 40)).toBeNull();
    expect(swipeDir(0, -41, 40)).toBe('up');
    expect(swipeDir(5, 0, 4)).toBe('right');
  });
});

describe('emptyCells', () => {
  it('excludes the snake and extra points', () => {
    const cells = emptyCells([P(0, 0), P(1, 0)], [P(2, 0), null]);
    expect(cells).toHaveLength(COLS * ROWS - 3);
    expect(cells.some((p) => p.y === 0 && p.x < 3)).toBe(false);
  });
});

// ---- Autopilot: a bot that looks one move ahead and avoids boxing itself in. ----

function reachable(g: Game): number {
  const blocked = new Uint8Array(COLS * ROWS);
  for (const p of g.snake) blocked[p.y * COLS + p.x] = 1;
  const head = g.snake[0];
  const stack = [head.y * COLS + head.x];
  blocked[stack[0]] = 2;
  let count = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const px = i % COLS;
    const py = (i - px) / COLS;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let x = px + dx;
      let y = py + dy;
      if (g.settings.wrap) {
        x = (x + COLS) % COLS;
        y = (y + ROWS) % ROWS;
      } else if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
      const j = y * COLS + x;
      if (blocked[j]) continue;
      blocked[j] = 2;
      count++;
      stack.push(j);
    }
  }
  return count;
}

function torus(a: Point, b: Point, wrap: boolean): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return wrap ? Math.min(dx, COLS - dx) + Math.min(dy, ROWS - dy) : dx + dy;
}

function botMove(g: Game, rand: () => number): Dir {
  const target = g.bonus?.at ?? g.food;
  const need = Math.min(g.snake.length, COLS * ROWS - g.snake.length - 1);
  const options = DIRS.filter((d) => d !== OPPOSITE[g.dir])
    .map((d) => {
      const next = tick(turn(g, d));
      const alive = next.phase !== 'over' || next.won;
      const room = alive ? reachable(next) : -1;
      const dist = target && alive ? torus(next.snake[0], target, g.settings.wrap) : 99;
      return { d, alive, room, dist, r: rand() };
    })
    .sort((a, b) => {
      const enoughA = a.room >= need;
      const enoughB = b.room >= need;
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (enoughA !== enoughB) return enoughA ? -1 : 1;
      if (!enoughA && a.room !== b.room) return b.room - a.room;
      if (a.dist !== b.dist) return a.dist - b.dist;
      return a.r - b.r;
    });
  return options[0].d;
}

function rng(seed: number): () => number {
  let s = seed;
  return () => {
    const r = nextRand(s);
    s = r.seed;
    return r.value;
  };
}

interface Run {
  final: Game;
  bonusesEaten: number;
  maxLength: number;
}

function autopilot(settings: Settings, seed: number, maxTicks: number, chaos = 0): Run {
  const rand = rng(seed ^ 0x9e3779b9);
  let g = start(newGame(settings, seed));
  let bonusesEaten = 0;
  let maxLength = g.snake.length;
  checkInvariants(g);
  for (let t = 0; t < maxTicks && g.phase === 'playing'; t++) {
    let input = turn(g, botMove(g, rand));
    // Chaos: mash random extra keys, including reverses and overflow, to fuzz the queue.
    if (chaos && rand() < chaos) for (let k = 0; k < 3; k++) input = turn(input, DIRS[Math.floor(rand() * 4)]);
    const next = tick(input);
    ok(next.ticks === g.ticks + 1, 'ticks count up by one');
    ok(next.score >= g.score && next.eaten >= g.eaten, 'score never drops');
    const gained = next.score - g.score;
    ok(gained === 0 || gained === 1 || gained === 3, `gained ${gained}`);
    if (gained === 3) bonusesEaten++;
    if (next.phase === 'playing') ok(next.snake.length === g.snake.length + (gained ? 1 : 0), 'grows only when eating');
    ok(next.snake.length === 3 + next.eaten + bonusesEaten, 'length matches apples eaten');
    ok(next.score === next.eaten + 3 * bonusesEaten, 'score matches apples eaten');
    ok(next.bonus === null || next.eaten >= 5, 'golden apple only after five apples');
    checkInvariants(next);
    maxLength = Math.max(maxLength, next.snake.length);
    g = next;
  }
  return { final: g, bonusesEaten, maxLength };
}

describe('autopilot simulation', () => {
  const SEEDS = Array.from({ length: 24 }, (_, i) => i * 7919 + 13);

  for (const settings of [WALLS, WRAP]) {
    const mode = settings.wrap ? 'wrap' : 'walls';
    it(`plays ${SEEDS.length} seeded games with ${mode} cleanly`, { timeout: 30_000 }, () => {
      let bonuses = 0;
      let longest = 0;
      let totalTicks = 0;
      for (const seed of SEEDS) {
        const run = autopilot(settings, seed, 700);
        bonuses += run.bonusesEaten;
        longest = Math.max(longest, run.maxLength);
        totalTicks += run.final.ticks;
      }
      // The bot is decent: it eats golden apples and grows well past the start.
      expect(bonuses).toBeGreaterThan(0);
      expect(longest).toBeGreaterThan(20);
      expect(totalTicks).toBeGreaterThan(SEEDS.length * 200);
    });

    it(`survives key-mashing chaos over ${SEEDS.length} seeds with ${mode}`, { timeout: 30_000 }, () => {
      for (const seed of SEEDS) expect(() => autopilot(settings, seed + 1, 400, 0.3)).not.toThrow();
    });
  }

  it('replays identically from the same seed', () => {
    const a = autopilot(WRAP, 99, 300);
    const b = autopilot(WRAP, 99, 300);
    expect(a.final).toEqual(b.final);
  });
});

// ---- Renderer: a smoke test against a recording fake context. ----

function fakeContext() {
  const calls: string[] = [];
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop.startsWith('create')) return () => gradient;
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${prop} got ${a}`);
        calls.push(prop);
      };
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('drawBoard', () => {
  it('draws every phase without throwing or passing bad numbers', () => {
    const base = make({ bonus: { at: P(3, 3), left: 10 }, food: P(4, 4) }, WRAP);
    const games: Game[] = [
      newGame(WALLS, 5),
      base,
      { ...base, phase: 'over' },
      { ...base, phase: 'over', won: true },
      { ...base, snake: [P(0, 5), P(15, 5), P(14, 5)] },
      { ...base, queue: ['up'] },
    ];
    for (const g of games) {
      const { ctx, calls } = fakeContext();
      drawBoard(ctx, g, 320, FALLBACK_COLORS, 1234);
      expect(calls.filter((c) => c === 'fill').length).toBeGreaterThan(COLS * ROWS);
      expect(calls).toContain('arc');
    }
  });

  it('draws part-way through a step, over ready-drawn cells and across an edge', () => {
    const g = make({ snake: [P(0, 5), P(15, 5), P(14, 5)], food: P(4, 4) }, WRAP);
    const apples = (progress: number) => {
      const { ctx, calls } = fakeContext();
      drawBoard(ctx, g, 320, FALLBACK_COLORS, 0, { progress, left: P(13, 5), bite: { at: P(0, 5), golden: false }, cells: {} as CanvasImageSource });
      expect(calls).toContain('drawImage');
      expect(calls.filter((c) => c === 'fill').length).toBeLessThan(COLS * ROWS); // the cells were not drawn again
      return calls.filter((c) => c === 'ellipse').length; // one leaf an apple
    };
    expect(apples(0.2)).toBe(2); // the one being eaten and the next
    expect(apples(0.9)).toBe(1);
  });
});

// ---- Store ----

function stored(values: Record<string, unknown> = {}) {
  const map = new Map(Object.entries(values).map(([k, v]) => [`hr:${k}`, JSON.stringify(v)]));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  });
  return map;
}

describe('Snake saves', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('defaults settings and repairs bad ones', () => {
    stored();
    expect(loadSettings()).toEqual({ speed: 'classic', wrap: false });
    stored({ 'snake:settings': { speed: 'ludicrous', wrap: 'yes' } });
    expect(loadSettings()).toEqual({ speed: 'classic', wrap: false });
    stored({ 'snake:settings': 'junk' });
    expect(loadSettings()).toEqual({ speed: 'classic', wrap: false });
  });

  it('round-trips settings', () => {
    stored();
    saveSettings({ speed: 'turbo', wrap: true });
    expect(loadSettings()).toEqual({ speed: 'turbo', wrap: true });
  });

  it('keeps a best per speed and edge rule, only raising it', () => {
    stored();
    expect(bestKey(WALLS)).toBe('classic:walls');
    expect(bestKey({ speed: 'turbo', wrap: true })).toBe('turbo:wrap');
    expect(loadBest(WALLS)).toBe(0);
    expect(recordBest(WALLS, 12)).toBe(true);
    expect(recordBest(WALLS, 9)).toBe(false);
    expect(recordBest(WALLS, 12)).toBe(false);
    expect(recordBest(WRAP, 4)).toBe(true);
    expect(recordBest(WALLS, 0)).toBe(false);
    expect(recordBest(WALLS, 2.5)).toBe(false);
    expect(loadBest(WALLS)).toBe(12);
    expect(loadBest(WRAP)).toBe(4);
    expect(loadBest({ speed: 'chill', wrap: false })).toBe(0);
  });

  it('drops corrupt best scores', () => {
    stored({ 'snake:best': { 'classic:walls': 'lots', 'turbo:wrap': 7, 'chill:walls': -3 } });
    expect(loadBests()).toEqual({ 'turbo:wrap': 7 });
    stored({ 'snake:best': [1, 2] });
    expect(loadBests()).toEqual({});
  });

  it('still works when storage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(loadSettings()).toEqual({ speed: 'classic', wrap: false });
    expect(() => saveSettings({ speed: 'chill', wrap: true })).not.toThrow();
    expect(recordBest(WALLS, 5)).toBe(true);
    expect(loadBest(WALLS)).toBe(0);
  });
});
