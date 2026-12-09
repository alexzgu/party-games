import { shuffle } from '../random';
import { seeded } from './seed';
import { REVEAL_STAGES, type RevealStyle } from './types';

const COLS = 4;
const ROWS = 3;
const TILE_COUNTS = [2, 4, 7, 10, 12];
const BLUR_WIDTHS = [10, 18, 30, 52];
const ZOOM = [4, 2.8, 1.9, 1.35, 1];
const LAST = REVEAL_STAGES - 1;
export const clampStage = (stage: number) => Number.isNaN(stage) ? 0 : Math.max(0, Math.min(LAST, Math.floor(stage)));

/** Row-major tile visibility, with earlier tiles always retained. */
export function stageGrid(seed: number, stage: number): boolean[] {
  const indices = Array.from({ length: COLS * ROWS }, (_, i) => i);
  const open = new Set(shuffle(indices, seeded(seed)).slice(0, TILE_COUNTS[clampStage(stage)]));
  return indices.map((i) => open.has(i));
}

export function zoomRect(seed: number, stage: number, w: number, h: number) {
  const rand = seeded(seed);
  const z = ZOOM[clampStage(stage)];
  const width = w / z, height = h / z;
  // Start within the middle 60%. Subsequent crops share that center until they meet an edge.
  const offset = (size: number, crop: number) =>
    Math.max(0, Math.min(size - crop, size * (0.325 + 0.35 * rand()) - crop / 2));
  return { x: offset(w, width), y: offset(h, height), w: width, h: height };
}

function sourceSize(source: CanvasImageSource) {
  if ('videoWidth' in source) return [source.videoWidth, source.videoHeight];
  if ('naturalWidth' in source) return [source.naturalWidth, source.naturalHeight];
  if ('displayWidth' in source) return [source.displayWidth, source.displayHeight];
  const { width, height } = source;
  return [typeof width === 'number' ? width : width.baseVal.value,
    typeof height === 'number' ? height : height.baseVal.value];
}

/** Paint into a dedicated display canvas. Keep source and scratch detached from the page. */
export function renderReveal(source: CanvasImageSource, style: RevealStyle, stage: number, seed: number,
  target: HTMLCanvasElement, scratch?: HTMLCanvasElement): void {
  stage = clampStage(stage);
  const ctx = target.getContext('2d');
  const { width: w, height: h } = target;
  if (!ctx || !w || !h || source === target) return;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, w, h);
    if (stage === LAST) {
      ctx.drawImage(source, 0, 0, w, h);
    } else if (style === 'blur') {
      const small = scratch && scratch !== target && scratch !== source ? scratch : target.ownerDocument.createElement('canvas');
      small.width = BLUR_WIDTHS[stage];
      small.height = Math.max(1, Math.round(small.width * h / w));
      const down = small.getContext('2d');
      if (!down) return;
      down.imageSmoothingEnabled = true;
      down.imageSmoothingQuality = 'high';
      down.drawImage(source, 0, 0, small.width, small.height);
      ctx.drawImage(small, 0, 0, w, h);
    } else {
      const [sw, sh] = sourceSize(source);
      if (!sw || !sh) return;
      if (style === 'zoom') {
        const r = zoomRect(seed, stage, sw, sh);
        ctx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, w, h);
      } else {
        const grid = stageGrid(seed, stage);
        for (let i = 0; i < grid.length; i++) {
          const col = i % COLS, row = Math.floor(i / COLS);
          const x = Math.round(col * w / COLS), y = Math.round(row * h / ROWS);
          const tw = Math.round((col + 1) * w / COLS) - x, th = Math.round((row + 1) * h / ROWS) - y;
          if (!tw || !th) continue;
          if (grid[i]) {
            const sx = Math.round(col * sw / COLS), sy = Math.round(row * sh / ROWS);
            const cw = Math.round((col + 1) * sw / COLS) - sx, ch = Math.round((row + 1) * sh / ROWS) - sy;
            if (cw && ch) ctx.drawImage(source, sx, sy, cw, ch, x, y, tw, th);
          } else {
            ctx.fillStyle = (col + row) % 2 ? '#222938' : '#2a3343';
            ctx.fillRect(x, y, tw, th);
            ctx.fillStyle = '#384355';
            ctx.fillRect(x, y, tw, 1);
            ctx.fillRect(x, y, 1, th);
          }
        }
      }
    }
  } finally {
    ctx.restore();
  }
}
