// Pure parts of dragging a floating element: keeping it on screen and telling a tap from a drag.

/**
 * Top-left corner in px, plus optional normalized fractions (`rx`, `ry` in 0..1) within the
 * box's usable travel range so a floating control keeps its relative spot across resizes,
 * rotations, and foldable small↔big screen transitions.
 */
export interface Point { x: number; y: number; rx?: number; ry?: number }
export interface Size { w: number; h: number }
export type Area = Size & { insets?: typeof zeroInsets };

const zeroInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export function safeInsets() {
  const style = getComputedStyle(document.documentElement);
  const px = (side: string) => {
    const value = style.getPropertyValue('--safe-' + side).trim();
    return /^\d*\.?\d+px$/.test(value) ? parseFloat(value) : 0;
  };
  return { top: px('top'), right: px('right'), bottom: px('bottom'), left: px('left') };
}

/** A movement shorter than this (px) is a tap, not a drag. */
export const TAP_SLOP = 8;

/** True while a press has moved too little to count as a drag. */
export const isTap = (from: Point, to: Point, slop = TAP_SLOP): boolean => Math.hypot(to.x - from.x, to.y - from.y) < slop;

/** Two taps this close in time (ms) and place (px) are a double tap. */
const DOUBLE_MS = 350;
const DOUBLE_SLOP = 24;

/** A press that ended: where, when, and whether it was a tap on a bare spot (not a drag, not a button). */
export interface Press { at: Point; time: number; bareTap: boolean }

/** True when `next` is the second tap of a double tap; a drag or a button press between them breaks it. */
export const isDoubleTap = (last: Press | null, next: Press): boolean =>
  !!last && last.bareTap && next.bareTap && next.time - last.time <= DOUBLE_MS && isTap(last.at, next.at, DOUBLE_SLOP);

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function bounds(size: Size, area: Area, margin = 8) {
  const { left, right, top, bottom } = area.insets ?? zeroInsets;
  const minX = left + margin;
  const maxX = Math.max(minX, area.w - size.w - right - margin);
  const minY = top + margin;
  const maxY = Math.max(minY, area.h - size.h - bottom - margin);
  return { minX, maxX, minY, maxY };
}

/** Whether `p` carries valid normalized fractions (`rx`, `ry`). */
export const hasAnchor = (p: Point | null | undefined): p is Point & { rx: number; ry: number } =>
  !!p && typeof p.rx === 'number' && Number.isFinite(p.rx) && typeof p.ry === 'number' && Number.isFinite(p.ry);

/** Reads a persisted `Point` defensively, preserving finite `rx`/`ry` when present. */
export function readPoint(raw: unknown): Point | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<Point>;
  if (typeof p.x !== 'number' || !Number.isFinite(p.x) || typeof p.y !== 'number' || !Number.isFinite(p.y)) return null;
  return hasAnchor(p as Point) ? { x: p.x, y: p.y, rx: clamp01(p.rx!), ry: clamp01(p.ry!) } : { x: p.x, y: p.y };
}

/**
 * The top-left corner `p` moved so a box of `size` sits wholly inside `area`, `margin` px from
 * its edges (a box bigger than the area sits at its top-left margin).
 */
export function clampInto(p: Point, size: Size, area: Area, margin = 8): Point {
  const { minX, maxX, minY, maxY } = bounds(size, area, margin);
  return { x: Math.max(minX, Math.min(p.x, maxX)), y: Math.max(minY, Math.min(p.y, maxY)) };
}

/** Clamps `p` into `area` and records its normalized `(rx, ry)` anchor within the usable travel range. */
export function anchorPoint(p: Point, size: Size, area: Area, margin = 8): Point {
  const clamped = clampInto(p, size, area, margin);
  const { minX, maxX, minY, maxY } = bounds(size, area, margin);
  const spanX = maxX - minX, spanY = maxY - minY;
  return {
    x: clamped.x,
    y: clamped.y,
    rx: spanX > 0 ? clamp01((clamped.x - minX) / spanX) : 0,
    ry: spanY > 0 ? clamp01((clamped.y - minY) / spanY) : 0,
  };
}

/** Places `p` inside `area`, using its normalized `(rx, ry)` anchor when available so corners stay corners across resizes. */
export function placeIn(p: Point, size: Size, area: Area, margin = 8): Point {
  if (!hasAnchor(p)) return clampInto(p, size, area, margin);
  const { minX, maxX, minY, maxY } = bounds(size, area, margin);
  return {
    x: Math.round(minX + clamp01(p.rx) * (maxX - minX)),
    y: Math.round(minY + clamp01(p.ry) * (maxY - minY)),
  };
}
