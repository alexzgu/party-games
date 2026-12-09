// Draws a Solo Snake board on a 2D canvas. No state of its own: the same game, size, colours
// and time always draw the same picture. Colours come in resolved (see readColors) so the board
// follows the Dark and Light themes.
import { BONUS_TICKS, COLS, ROWS, type Dir, type Game, type Point } from './state';

export interface BoardColors {
  /** The board behind the cells. */
  board: string;
  /** The two checkerboard cell shades. */
  cellA: string;
  cellB: string;
  snake: string;
  /** The head's bright side; the gradient runs from this to `snake`. */
  head: string;
  eye: string;
  pupil: string;
  apple: string;
  leaf: string;
  bonus: string;
  /** The golden apple's countdown ring. */
  ring: string;
  /** The snake after a crash. */
  dead: string;
}

export const FALLBACK_COLORS: BoardColors = {
  board: '#0b0818',
  cellA: '#1c1536',
  cellB: '#221a40',
  snake: '#3ddc84',
  head: '#8ff0b6',
  eye: '#ffffff',
  pupil: '#120d24',
  apple: '#ff4d6d',
  leaf: '#3ddc84',
  bonus: '#ffd166',
  ring: '#ffd166',
  dead: '#8a80ad',
};

/** Resolves the board colours from the theme's CSS custom properties on `el`. */
export function readColors(el: Element): BoardColors {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback;
  const f = FALLBACK_COLORS;
  return {
    board: v('--bg-sunk', f.board),
    cellA: v('--bg-raised', f.cellA),
    cellB: v('--surface', f.cellB),
    snake: v('--c-snake', v('--c-good', f.snake)),
    head: v('--c-snake-head', f.head),
    eye: v('--ink-paper', f.eye),
    pupil: v('--ink-black', f.pupil),
    apple: v('--c-bad', f.apple),
    leaf: v('--c-good', f.leaf),
    bonus: v('--c-gold', f.bonus),
    ring: v('--c-gold', f.ring),
    dead: v('--text-faint', f.dead),
  };
}

/**
 * Sizes a canvas to `size` CSS pixels square, sharp on high-density screens, and sets the
 * transform so drawBoard can work in CSS pixels. Returns the context (null without 2D support).
 */
export function fitCanvas(canvas: HTMLCanvasElement, size: number, dpr = globalThis.devicePixelRatio || 1): CanvasRenderingContext2D | null {
  const px = Math.max(1, Math.round(size * dpr));
  if (canvas.width !== px) canvas.width = px;
  if (canvas.height !== px) canvas.height = px;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(px / size, 0, 0, px / size, 0, 0);
  return ctx;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

const EYE_DIR: Record<Dir, Point> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

function drawApple(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, body: string, leaf: string, glow: number): void {
  ctx.save();
  ctx.shadowColor = body;
  ctx.shadowBlur = r * glow;
  const grad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.25, body);
  grad.addColorStop(1, body);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.05, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Leaf.
  ctx.fillStyle = leaf;
  ctx.beginPath();
  ctx.ellipse(cx + r * 0.3, cy - r * 0.95, r * 0.36, r * 0.17, -0.6, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draws the whole board into a `size`×`size` square (CSS pixels) at the context's origin.
 * `now` (ms) only animates the golden apple's shimmer.
 */
export function drawBoard(ctx: CanvasRenderingContext2D, g: Game, size: number, colors: BoardColors = FALLBACK_COLORS, now = 0): void {
  const cw = size / COLS;
  const ch = size / ROWS;
  const cell = Math.min(cw, ch);
  const center = (p: Point): [number, number] => [(p.x + 0.5) * cw, (p.y + 0.5) * ch];

  // Board and checkerboard cells.
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = colors.board;
  roundedRect(ctx, 0, 0, size, size, cell * 0.6);
  ctx.fill();
  const gap = Math.max(0.5, cell * 0.06);
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? colors.cellA : colors.cellB;
      roundedRect(ctx, x * cw + gap, y * ch + gap, cw - gap * 2, ch - gap * 2, cell * 0.22);
      ctx.fill();
    }
  }

  // Regular apple.
  if (g.food) {
    const [cx, cy] = center(g.food);
    drawApple(ctx, cx, cy, cell * 0.34, colors.apple, colors.leaf, 0.9);
  }

  // Golden apple with its countdown ring.
  if (g.bonus) {
    const [cx, cy] = center(g.bonus.at);
    const pulse = 1 + 0.06 * Math.sin(now / 160);
    drawApple(ctx, cx, cy, cell * 0.33 * pulse, colors.bonus, colors.leaf, 1.4);
    // Shimmer: a soft highlight sweeping across the apple.
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.33 * pulse, 0, Math.PI * 2);
    ctx.clip();
    const sweep = ((now / 900) % 1) * cell * 1.6 - cell * 0.8;
    const sh = ctx.createLinearGradient(cx + sweep - cell * 0.2, cy, cx + sweep + cell * 0.2, cy);
    sh.addColorStop(0, 'rgba(255,255,255,0)');
    sh.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    sh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sh;
    ctx.fillRect(cx - cell, cy - cell, cell * 2, cell * 2);
    ctx.restore();
    // Ring: the share of time left, clockwise from the top.
    const left = Math.max(0, Math.min(1, g.bonus.left / BONUS_TICKS));
    ctx.save();
    ctx.strokeStyle = colors.ring;
    ctx.lineWidth = Math.max(1, cell * 0.07);
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
    ctx.stroke();
    ctx.restore();
  }

  // Snake: round-capped links between neighbouring segments, so the body reads as one pill.
  const dead = g.phase === 'over' && !g.won;
  const body = dead ? colors.dead : colors.snake;
  const n = g.snake.length;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = cell * 0.74;
  ctx.strokeStyle = body;
  ctx.fillStyle = body;
  for (let i = n - 1; i >= 1; i--) {
    const a = g.snake[i];
    const b = g.snake[i - 1];
    ctx.globalAlpha = 1 - 0.35 * (i / Math.max(1, n - 1));
    const [ax, ay] = center(a);
    const [bx, by] = center(b);
    ctx.beginPath();
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1) {
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    } else {
      // A wrap-around link: draw the segment alone rather than a line across the board.
      ctx.arc(ax, ay, cell * 0.37, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Head: a gradient disc with eyes looking the way it is going.
  if (n > 0) {
    const head = g.snake[0];
    const [hx, hy] = center(head);
    const facing = g.phase === 'playing' && g.queue.length ? g.queue[0] : g.dir;
    const d = EYE_DIR[facing];
    const r = cell * 0.44;
    const grad = ctx.createRadialGradient(hx + d.x * r * 0.4, hy + d.y * r * 0.4, r * 0.1, hx, hy, r);
    grad.addColorStop(0, dead ? colors.dead : colors.head);
    grad.addColorStop(1, body);
    ctx.save();
    if (!dead) {
      ctx.shadowColor = colors.snake;
      ctx.shadowBlur = cell * 0.4;
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Two eyes either side of the direction of travel, nudged forward.
    const px = -d.y;
    const py = d.x;
    const er = cell * 0.12;
    for (const side of [-1, 1]) {
      const ex = hx + d.x * r * 0.35 + px * side * r * 0.45;
      const ey = hy + d.y * r * 0.35 + py * side * r * 0.45;
      ctx.fillStyle = colors.eye;
      ctx.beginPath();
      ctx.arc(ex, ey, er, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors.pupil;
      ctx.beginPath();
      if (dead) {
        // Crossed-out eyes after a crash.
        ctx.strokeStyle = colors.pupil;
        ctx.lineWidth = Math.max(1, er * 0.45);
        ctx.moveTo(ex - er * 0.6, ey - er * 0.6);
        ctx.lineTo(ex + er * 0.6, ey + er * 0.6);
        ctx.moveTo(ex + er * 0.6, ey - er * 0.6);
        ctx.lineTo(ex - er * 0.6, ey + er * 0.6);
        ctx.stroke();
      } else {
        ctx.arc(ex + d.x * er * 0.35, ey + d.y * er * 0.35, er * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

