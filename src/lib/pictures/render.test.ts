import { expect, it, vi } from 'vitest';
import { renderReveal, stageGrid, zoomRect } from './render';

it('deals a deterministic, strictly growing tile mask', () => {
  for (let seed = 0; seed < 70; seed++) {
    let prev: boolean[] = [];
    [2, 4, 7, 10, 12].forEach((count, stage) => {
      const grid = stageGrid(seed, stage);
      expect(grid).toHaveLength(12);
      expect(grid.filter(Boolean)).toHaveLength(count);
      expect(grid).toEqual(stageGrid(seed, stage));
      expect(prev.every((v, i) => !v || grid[i])).toBe(true);
      prev = grid;
    });
  }
  expect(stageGrid(1, -1)).toEqual(stageGrid(1, 0));
  expect(stageGrid(1, 99)).toEqual(stageGrid(1, 4));
  expect(stageGrid(1, 0)).not.toEqual(stageGrid(2, 0));
});

it('zooms out around a deterministic inner crop without going out of bounds', () => {
  const w = 512, h = 384;
  for (let seed = 0; seed < 70; seed++) {
    let prev = zoomRect(seed, 0, w, h);
    expect(prev).toEqual(zoomRect(seed, 0, w, h));
    expect(prev.x / w).toBeGreaterThanOrEqual(0.2);
    expect(prev.y / h).toBeGreaterThanOrEqual(0.2);
    expect((prev.x + prev.w) / w).toBeLessThanOrEqual(0.8);
    expect((prev.y + prev.h) / h).toBeLessThanOrEqual(0.8);
    for (let stage = 1; stage <= 4; stage++) {
      const r = zoomRect(seed, stage, w, h);
      expect(r.w * r.h).toBeGreaterThan(prev.w * prev.h);
      expect(r.x).toBeLessThanOrEqual(prev.x);
      expect(r.y).toBeLessThanOrEqual(prev.y);
      expect(r.x + r.w).toBeGreaterThanOrEqual(prev.x + prev.w);
      expect(r.y + r.h).toBeGreaterThanOrEqual(prev.y + prev.h);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(w + 1e-10);
      expect(r.y + r.h).toBeLessThanOrEqual(h + 1e-10);
      prev = r;
    }
    expect(prev).toEqual({ x: 0, y: 0, w, h });
  }
});

const canvas = (width: number, height: number) => {
  const ctx = { save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(),
    fillRect: vi.fn(), imageSmoothingEnabled: false, imageSmoothingQuality: 'low' };
  const raw = { width, height, getContext: () => ctx };
  return { ctx, raw, el: raw as unknown as HTMLCanvasElement };
};

it('never puts the original source on the blur target until stage four', () => {
  const source = canvas(512, 384), target = canvas(512, 384), scratch = canvas(1, 1);
  for (const [stage, width] of [10, 18, 30, 52].entries()) {
    renderReveal(source.el, 'blur', stage, 12, target.el, scratch.el);
    expect(scratch.raw.width).toBe(width);
    expect(scratch.ctx.drawImage).toHaveBeenLastCalledWith(source.el, 0, 0, width, scratch.raw.height);
    expect(target.ctx.drawImage).toHaveBeenLastCalledWith(scratch.el, 0, 0, 512, 384);
  }
  expect(target.ctx.imageSmoothingEnabled).toBe(true);
  expect(target.ctx.imageSmoothingQuality).toBe('high');
  expect(target.ctx.drawImage.mock.calls.every(([image]) => image === scratch.el)).toBe(true);
  renderReveal(source.el, 'blur', 4, 12, target.el, scratch.el);
  expect(target.ctx.drawImage).toHaveBeenLastCalledWith(source.el, 0, 0, 512, 384);
});

it('only draws visible tile regions and uses the exact seeded crop for zoom', () => {
  const source = canvas(512, 384), target = canvas(513, 383);
  renderReveal(source.el, 'tiles', 2, 99, target.el);
  expect(target.ctx.drawImage).toHaveBeenCalledTimes(7);
  expect(target.ctx.fillRect).toHaveBeenCalledTimes(15);
  const positions = stageGrid(99, 2).flatMap((open, i) => open ? [[i % 4 * 128, Math.floor(i / 4) * 128]] : []);
  expect(target.ctx.drawImage.mock.calls.map((args) => args.slice(1, 3))).toEqual(positions);
  renderReveal(source.el, 'zoom', 3, 99, target.el);
  const r = zoomRect(99, 3, 512, 384);
  expect(target.ctx.drawImage).toHaveBeenLastCalledWith(source.el, r.x, r.y, r.w, r.h, 0, 0, 513, 383);
  for (const style of ['tiles', 'zoom'] as const) {
    renderReveal(source.el, style, 4, 99, target.el);
    expect(target.ctx.drawImage).toHaveBeenLastCalledWith(source.el, 0, 0, 513, 383);
  }
});
