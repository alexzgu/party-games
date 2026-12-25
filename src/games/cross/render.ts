// Draws a Jaywalkers board on a 2D canvas, in CSS pixels: the same game and size always draw the
// same picture. Colours come in resolved from tokens.css (readColors).
import { placeOf, trainIn } from './logic';
import { COLS, HOP, VIEW, WARN, type Dir, type Duck, type Game, type Row } from './state';

export interface Colors {
  grass: string; grassLine: string; road: string; roadLine: string; water: string; ripple: string; log: string; logEnd: string;
  bush: string; bushTop: string; train: string; lamp: string;
  cars: string[]; glass: string; beak: string; ink: string; paper: string;
  /** Each player's duck. */
  ducks: string[];
}

export function readColors(el: Element): Colors {
  const css = getComputedStyle(el);
  const v = (name: string): string => css.getPropertyValue(name).trim() || '#888';
  return {
    grass: v('--cross-grass'), grassLine: v('--cross-grass-2'), road: v('--cross-road'), roadLine: v('--cross-road-2'),
    water: v('--cross-water'), ripple: v('--cross-water-2'), log: v('--cross-log'), logEnd: v('--cross-log-2'),
    bush: v('--cross-bush'), bushTop: v('--cross-bush-2'), train: v('--cross-train'), lamp: v('--cross-lamp'),
    cars: ['--team-8', '--team-9', '--team-5', '--team-4'].map(v), glass: v('--cross-glass'), beak: v('--cross-beak'),
    ink: v('--ink-black'), paper: v('--ink-paper'), ducks: ['--cross-duck-1', '--cross-duck-2'].map(v),
  };
}

/** Sizes the canvas to `cell`-pixel cells, sharp on dense screens. */
export function fit(canvas: HTMLCanvasElement, cell: number): CanvasRenderingContext2D | null {
  const dpr = globalThis.devicePixelRatio || 1;
  const w = Math.round(cell * COLS * dpr), h = Math.round(cell * VIEW * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  ctx.fill();
}
function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, ry = r): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x, y, r, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

const TURN: Record<Dir, number> = { up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 };

/** Behind the start there is only grass, with a hedge nobody passes. */
const HEDGE: Row = { kind: 'grass', lane: null, bushes: [0, 1, 2, 3, 4, 5, 6, 7, 8] };
const GRASS: Row = { kind: 'grass', lane: null, bushes: [] };
const rowAt = (g: Game, row: number): Row => g.rows[row] ?? (row === -1 ? HEDGE : GRASS);

function ground(ctx: CanvasRenderingContext2D, c: number, colors: Colors, g: Game, row: number, y: number): void {
  const { kind, lane, bushes } = rowAt(g, row);
  const [base, line] = kind === 'road' ? [colors.road, colors.roadLine] : kind === 'water' ? [colors.water, colors.ripple] : kind === 'rail' ? [colors.roadLine, colors.road] : [colors.grass, colors.grassLine];
  ctx.fillStyle = base;
  ctx.fillRect(0, y, COLS * c, c + 1);
  ctx.fillStyle = line;
  if (kind === 'road' && rowAt(g, row + 1).kind === 'road') for (let x = 0.2; x < COLS; x += 1) ctx.fillRect(x * c, y - c * 0.03, c * 0.55, c * 0.06);
  if (kind === 'water') {
    const drift = ((lane?.speed ?? 0) * g.clock * 0.6) % 3;
    for (let i = -1; i < 5; i++) box(ctx, (i * 3 + drift + (row % 2)) * c, y + c * (i % 2 ? 0.25 : 0.7), c * 0.7, c * 0.06, c, line);
  }
  if (kind === 'rail') {
    for (let x = 0.1; x < COLS; x += 0.5) box(ctx, x * c, y + c * 0.12, c * 0.16, c * 0.76, c * 0.03, colors.logEnd);
    ctx.fillStyle = colors.paper;
    for (const k of [0.27, 0.67]) ctx.fillRect(0, y + c * k, COLS * c, c * 0.06);
  }
  if (kind === 'grass') for (let i = 0; i < COLS; i++) {
    const seed = (i * 7 + Math.abs(row) * 3) % 5;
    box(ctx, (i + 0.2 + seed * 0.12) * c, y + c * (0.25 + ((i * 3 + Math.abs(row)) % 4) * 0.14), c * 0.07, c * 0.18, c, line);
  }
  for (const b of bushes) {
    const x = (b + 0.5) * c, mid = y + c * 0.52;
    dot(ctx, x, mid + c * 0.08, c * 0.44, 'rgb(0 0 0 / 0.2)', c * 0.4);
    for (const [dx, dy, r] of [[-0.18, 0.08, 0.26], [0.19, 0.06, 0.25], [0, -0.13, 0.28]]) dot(ctx, x + dx * c, mid + dy * c, r * c, colors.bush);
    for (const [dx, dy] of [[-0.1, -0.2], [0.14, -0.04], [-0.2, 0.04]]) dot(ctx, x + dx * c, mid + dy * c, c * 0.08, colors.bushTop);
  }
}

/** The lamps at a railway: red and blinking while a train is on its way or on the board. */
function lamps(ctx: CanvasRenderingContext2D, g: Game, row: Row, c: number, y: number, colors: Colors): void {
  const due = trainIn(row.lane!, g.clock);
  const on = due < WARN && Math.floor(g.clock * 6) % 2 === 0;
  for (const x of [0.22, COLS - 0.22]) {
    dot(ctx, x * c, y + c * 0.5, c * 0.17, colors.ink);
    if (on) { ctx.globalAlpha = 0.35; dot(ctx, x * c, y + c * 0.5, c * 0.32, colors.lamp); ctx.globalAlpha = 1; }
    dot(ctx, x * c, y + c * 0.5, c * 0.11, on ? colors.lamp : due < WARN ? colors.logEnd : colors.grassLine);
  }
}

function duck(ctx: CanvasRenderingContext2D, d: Duck, body: string, c: number, colors: Colors, yOf: (row: number) => number): void {
  const down = d.out !== null;
  const t = Math.min(1, d.hop / HOP);
  const x = (d.from.x + (d.x - d.from.x) * t + 0.5) * c;
  const y = yOf(d.from.row + (d.row - d.from.row) * t) + 0.5 * c;
  const lift = !down ? Math.sin(t * Math.PI) * 0.16 : 0;
  const r = c * (0.33 + lift * 0.25);
  ctx.save();
  ctx.translate(x, y - lift * c);
  if (!down) dot(ctx, 0, c * (0.1 + lift), r * 0.95, 'rgb(0 0 0 / 0.25)', r * 0.8);
  ctx.rotate(!down ? TURN[d.facing] : 0.5);
  if (down) ctx.scale(1.25, 0.72); // squashed, never gone
  // Seen from above: tail, body, wings, beak, head.
  dot(ctx, 0, r * 0.85, r * 0.3, body);
  dot(ctx, 0, r * 0.15, r * 0.82, body, r * 0.95);
  for (const s of [-1, 1]) dot(ctx, s * r * 0.62, r * 0.25, r * 0.28, colors.paper, r * 0.5);
  box(ctx, -r * 0.24, -r * 1.3, r * 0.48, r * 0.6, r * 0.2, colors.beak);
  dot(ctx, 0, -r * 0.45, r * 0.55, body);
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = Math.max(1, r * 0.12);
  for (const s of [-1, 1]) {
    const ex = s * r * 0.27, ey = -r * 0.62, e = r * 0.13;
    if (!down) dot(ctx, ex, ey, e, colors.ink);
    else {
      ctx.beginPath();
      ctx.moveTo(ex - e, ey - e); ctx.lineTo(ex + e, ey + e);
      ctx.moveTo(ex + e, ey - e); ctx.lineTo(ex - e, ey + e);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Where a duck off the screen is: an arrow at that edge, with how many rows away. */
function away(ctx: CanvasRenderingContext2D, d: Duck, g: Game, body: string, c: number, colors: Colors, font: string): void {
  const above = d.row > g.cam + VIEW - 0.6;
  if (!above && d.row > g.cam - 0.6) return;
  const x = Math.max(0.8, Math.min(COLS - 0.8, d.x + 0.5)) * c;
  const rows = Math.max(1, Math.round(above ? d.row - (g.cam + VIEW - 1) : g.cam - d.row));
  const y = above ? c * 0.42 : VIEW * c - c * 0.42;
  box(ctx, x - c * 0.7, y - c * 0.3, c * 1.4, c * 0.6, c * 0.3, body);
  ctx.fillStyle = colors.ink;
  ctx.font = `800 ${Math.round(c * 0.4)}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${above ? '▲' : '▼'} ${rows}`, x, y);
  ctx.textBaseline = 'alphabetic';
}

export function draw(ctx: CanvasRenderingContext2D, g: Game, c: number, colors: Colors, font = 'sans-serif'): void {
  const yOf = (row: number) => (g.cam + VIEW - 1 - row) * c;
  // From the top down, so what stands in a row laps over the one above it.
  for (let n = Math.ceil(g.cam + VIEW); n >= Math.floor(g.cam) - 1; n--) {
    const y = yOf(n), row = rowAt(g, n), { lane } = row;
    ground(ctx, c, colors, g, n, y);
    if (!lane) continue;
    const right = lane.speed > 0;
    for (const t of lane.things) {
      const x = placeOf(lane, t, g.clock) * c, w = t.len * c;
      if (x > COLS * c || x + w < 0) continue;
      if (row.kind === 'water') {
        box(ctx, x, y + c * 0.12, w, c * 0.76, c * 0.38, colors.log);
        for (let k = 0.7; k < t.len - 0.5; k += 0.9) box(ctx, x + k * c, y + c * (0.32 + (k % 2 > 1 ? 0.22 : 0)), c * 0.45, c * 0.06, c, colors.logEnd);
        dot(ctx, x + (right ? w - c * 0.2 : c * 0.2), y + c / 2, c * 0.13, colors.logEnd, c * 0.27);
      } else if (row.kind === 'rail') {
        for (let k = 0; k + 3 <= t.len; k += 3.25) {
          box(ctx, x + k * c, y + c * 0.08, c * 3.1, c * 0.84, c * 0.16, colors.train);
          for (let w2 = 0.35; w2 < 2.8; w2 += 0.65) box(ctx, x + (k + w2) * c, y + c * 0.24, c * 0.42, c * 0.3, c * 0.06, colors.glass);
          ctx.fillStyle = colors.paper;
          ctx.fillRect(x + k * c, y + c * 0.68, c * 3.1, c * 0.07);
        }
      } else {
        const paint = colors.cars[t.look % colors.cars.length];
        for (const k of [0.18, t.len - 0.42]) for (const s of [0.06, 0.82]) box(ctx, x + k * c, y + c * s, c * 0.26, c * 0.12, c * 0.04, colors.ink);
        box(ctx, x, y + c * 0.12, w, c * 0.76, c * 0.2, paint);
        const front = (k: number, len: number) => (right ? x + w - (k + len) * c : x + k * c);
        box(ctx, front(0.3, 0.2), y + c * 0.22, c * 0.2, c * 0.56, c * 0.07, colors.glass);
        if (t.len > 1.6) box(ctx, front(0.62, t.len - 0.74), y + c * 0.18, (t.len - 0.74) * c, c * 0.64, c * 0.08, colors.paper);
        else box(ctx, front(1, 0.14), y + c * 0.24, c * 0.14, c * 0.52, c * 0.05, colors.glass);
        for (const s of [0.2, 0.68]) box(ctx, front(0.02, 0.09), y + c * s, c * 0.09, c * 0.13, c * 0.04, colors.ducks[0]);
      }
    }
    if (row.kind === 'rail') lamps(ctx, g, row, c, y, colors);
  }
  // Ducks go over the traffic, a squashed one too, so nobody loses sight of theirs; one still up on top.
  g.ducks.forEach((d, i) => { if (d.out && d.out !== 'behind') duck(ctx, d, colors.ducks[i], c, colors, yOf); });
  g.ducks.forEach((d, i) => { if (!d.out) duck(ctx, d, colors.ducks[i], c, colors, yOf); });
  if (g.mine !== null) g.ducks.forEach((d, i) => { if (i !== g.mine && !d.out) away(ctx, d, g, colors.ducks[i], c, colors, font); });
}
