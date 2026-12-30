import { describe, expect, it } from 'vitest';
import { anchorPoint, clampInto, isDoubleTap, isTap, placeIn, readPoint } from './drag';
import { countdown, pause, reset, running, start, timeLeft, toggle } from './countdown';

describe('dragging a floating box', () => {
  it('keeps the box wholly on screen', () => {
    const size = { w: 100, h: 50 }, area = { w: 375, h: 667 };
    expect(clampInto({ x: -40, y: 900 }, size, area)).toEqual({ x: 8, y: 609 });
    expect(clampInto({ x: 400, y: -5 }, size, area)).toEqual({ x: 267, y: 8 });
    expect(clampInto({ x: 120, y: 300 }, size, area)).toEqual({ x: 120, y: 300 });
  });

  it('keeps corners and relative spots across small↔big foldable screen switches', () => {
    const bubble = { w: 52, h: 52 };
    const small = { w: 390, h: 667 };
    const big = { w: 820, h: 1180 };

    // Bottom-right on the small screen stays bottom-right on the big screen and back again.
    const br = anchorPoint({ x: 330, y: 607 }, bubble, small);
    expect(br).toEqual({ x: 330, y: 607, rx: 1, ry: 1 });
    expect(placeIn(br, bubble, big)).toEqual({ x: 760, y: 1120 });
    expect(placeIn(br, bubble, small)).toEqual({ x: 330, y: 607 });

    // Bottom-left and top-right stay in their corners too.
    const bl = anchorPoint({ x: 8, y: 607 }, bubble, small);
    expect(placeIn(bl, bubble, big)).toEqual({ x: 8, y: 1120 });
    const tr = anchorPoint({ x: 330, y: 8 }, bubble, small);
    expect(placeIn(tr, bubble, big)).toEqual({ x: 760, y: 8 });

    // Mid-height on the right edge stays mid-height on the right edge.
    const midRight = anchorPoint({ x: 330, y: 308 }, bubble, small);
    const onBig = placeIn(midRight, bubble, big);
    expect(onBig.x).toBe(760);
    expect(onBig.y).toBeGreaterThan(550);
    expect(onBig.y).toBeLessThan(580);

    // Safe area insets are respected when placing in the new area.
    const insetBig = { w: 820, h: 1180, insets: { top: 20, right: 16, bottom: 34, left: 16 } };
    expect(placeIn(br, bubble, insetBig)).toEqual({ x: 744, y: 1086 });
    expect(placeIn({ x: 0, y: 0, rx: 0, ry: 0 }, bubble, insetBig)).toEqual({ x: 24, y: 28 });
  });

  it('handles legacy saved points without fractions and oversized boxes cleanly', () => {
    const bubble = { w: 52, h: 52 };
    expect(placeIn({ x: 330, y: 607 }, bubble, { w: 390, h: 667 })).toEqual({ x: 330, y: 607 });
    expect(anchorPoint({ x: 10, y: 10 }, { w: 500, h: 500 }, { w: 300, h: 300 })).toEqual({ x: 8, y: 8, rx: 0, ry: 0 });
    expect(readPoint({ x: 12, y: 34 })).toEqual({ x: 12, y: 34 });
    expect(readPoint({ x: 12, y: 34, rx: 1.5, ry: -0.2 })).toEqual({ x: 12, y: 34, rx: 1, ry: 0 });
    expect(readPoint({ x: 12, y: 34, rx: Number.NaN, ry: 0.5 })).toEqual({ x: 12, y: 34 });
    expect(readPoint({ x: Number.NaN, y: 0 })).toBeNull();
    expect(readPoint(null)).toBeNull();
  });

  it('tells a tap from a drag', () => {
    expect(isTap({ x: 10, y: 10 }, { x: 14, y: 13 })).toBe(true);
    expect(isTap({ x: 10, y: 10 }, { x: 30, y: 10 })).toBe(false);
  });

  it('tells a double tap: two quick taps on bare spots close together, nothing else', () => {
    const press = (x: number, time: number, bareTap = true) => ({ at: { x, y: 10 }, time, bareTap });
    expect(isDoubleTap(press(10, 0), press(14, 300))).toBe(true);
    expect(isDoubleTap(null, press(10, 0))).toBe(false);
    expect(isDoubleTap(press(10, 0), press(10, 600))).toBe(false);
    expect(isDoubleTap(press(10, 0), press(60, 200))).toBe(false);
    expect(isDoubleTap(press(10, 0, false), press(10, 200))).toBe(false);
    expect(isDoubleTap(press(10, 0), press(10, 200, false))).toBe(false);
  });
});

describe('countdown', () => {
  it('runs, pauses and resumes', () => {
    let c = start(countdown(20_000), 1000);
    expect(timeLeft(c, 6000)).toBe(15_000);
    c = pause(c, 6000);
    expect(timeLeft(c, 60_000)).toBe(15_000);
    c = toggle(c, 70_000);
    expect(running(c, 71_000)).toBe(true);
    expect(timeLeft(c, 71_000)).toBe(14_000);
  });

  it('stops at zero and starts over from full', () => {
    const c = start(countdown(10_000), 0);
    expect(timeLeft(c, 12_000)).toBe(0);
    expect(running(c, 12_000)).toBe(false);
    expect(timeLeft(toggle(c, 12_000), 12_000)).toBe(10_000);
    expect(reset(c, 30_000)).toEqual({ length: 30_000, left: 30_000, since: null });
  });
});
