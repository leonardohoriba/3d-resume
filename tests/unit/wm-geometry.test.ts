import { describe, expect, it } from 'vitest';
import {
  CASCADE_STEP,
  cascadeRect,
  clampRect,
  type Desk,
  fitSize,
  GRAB_MARGIN,
  MAXIMIZED_GAP,
  MIN_SIZE,
  maximizedRect,
  nextCascadeRect,
  resizeRect,
  TITLE_BAR_HEIGHT,
  workArea,
} from '../../src/os/wm/geometry.ts';

const desk: Desk = { width: 1440, height: 900, top: 32, bottom: 96 };
const size = { w: 720, h: 540 };

/** The title bar's visible span on screen, horizontally and vertically. */
function titleBarReachable(rect: { x: number; y: number; w: number }, d: Desk): boolean {
  const visibleWidth = Math.min(rect.x + rect.w, d.width) - Math.max(rect.x, 0);
  return (
    rect.y >= d.top &&
    rect.y + TITLE_BAR_HEIGHT <= d.height &&
    visibleWidth >= Math.min(GRAB_MARGIN, rect.w)
  );
}

describe('clampRect', () => {
  it('keeps the title bar reachable wherever the window is dragged', () => {
    const drags = [
      { x: -5000, y: 300 },
      { x: 5000, y: 300 },
      { x: 300, y: -400 },
      { x: 300, y: 5000 },
      { x: -5000, y: -5000 },
      { x: 5000, y: 5000 },
    ];
    for (const drag of drags) {
      const rect = clampRect({ ...drag, ...size }, desk);
      expect(titleBarReachable(rect, desk), JSON.stringify(rect)).toBe(true);
    }
  });

  it('never lets a window go above the menu bar', () => {
    expect(clampRect({ x: 100, y: 0, ...size }, desk).y).toBe(desk.top);
  });

  it('leaves a window that is already fine where it is', () => {
    const rect = { x: 200, y: 120, ...size };
    expect(clampRect(rect, desk)).toEqual(rect);
  });

  it('shrinks a window larger than the screen and grows one below the minimum', () => {
    const big = clampRect({ x: 0, y: 32, w: 4000, h: 4000 }, desk);
    expect(big.w).toBe(desk.width);
    expect(big.h).toBe(desk.height - desk.top);
    const tiny = clampRect({ x: 0, y: 32, w: 10, h: 10 }, desk);
    expect(tiny).toMatchObject({ w: MIN_SIZE.w, h: MIN_SIZE.h });
  });
});

describe('cascade', () => {
  it('centers the first window horizontally in the work area', () => {
    const first = cascadeRect(0, size, desk);
    expect(first.x).toBe((desk.width - size.w) / 2);
    expect(first.y).toBeGreaterThanOrEqual(workArea(desk).y);
    expect(first.y + first.h).toBeLessThanOrEqual(desk.height - desk.bottom);
  });

  it('steps each slot down and to the right, and starts over when out of room', () => {
    const first = cascadeRect(0, size, desk);
    const second = cascadeRect(1, size, desk);
    expect(second.x - first.x).toBe(CASCADE_STEP);
    expect(second.y - first.y).toBe(CASCADE_STEP);
    // Eventually the sequence wraps back to the first slot instead of leaving the screen.
    const slots = Array.from({ length: 40 }, (_, i) => cascadeRect(i, size, desk));
    expect(slots.some((r, i) => i > 0 && r.x === first.x && r.y === first.y)).toBe(true);
    for (const r of slots) expect(r.y + r.h).toBeLessThanOrEqual(desk.height - desk.bottom);
  });

  it('opens the next window one step from the window on top', () => {
    const top = { x: 300, y: 100, ...size };
    const next = nextCascadeRect([top], { w: 600, h: 400 }, desk);
    expect(next).toEqual({ x: 330, y: 130, w: 600, h: 400 });
  });

  it('falls back to a free slot when the step would leave the work area', () => {
    const top = { x: 700, y: 300, ...size };
    const next = nextCascadeRect([top], size, desk);
    expect(next).toEqual(cascadeRect(0, size, desk));
  });

  it('never opens a window exactly on top of another one', () => {
    const first = cascadeRect(0, size, desk);
    const offScreenTop = { x: -400, y: 500, ...size };
    const next = nextCascadeRect([first, offScreenTop], size, desk);
    expect(next).not.toMatchObject({ x: first.x, y: first.y });
  });

  it('fits a default size to a small screen', () => {
    const small: Desk = { width: 800, height: 600, top: 32, bottom: 96 };
    const fitted = fitSize({ w: 900, h: 620 }, small);
    expect(fitted.w).toBeLessThanOrEqual(small.width);
    expect(fitted.h).toBeLessThanOrEqual(small.height - small.top - small.bottom);
  });
});

describe('maximizedRect', () => {
  it('fills the work area between the menu bar and the dock, with a small gap', () => {
    const area = workArea(desk);
    expect(maximizedRect(desk)).toEqual({
      x: MAXIMIZED_GAP,
      y: area.y + MAXIMIZED_GAP,
      w: area.w - 2 * MAXIMIZED_GAP,
      h: area.h - 2 * MAXIMIZED_GAP,
    });
  });
});

describe('resizeRect', () => {
  const start = { x: 300, y: 200, ...size };

  it('grows from the bottom-right corner and keeps the origin', () => {
    expect(resizeRect(start, 'se', 50, 40, desk)).toEqual({ x: 300, y: 200, w: 770, h: 580 });
  });

  it('keeps the opposite corner fixed when resizing from the top-left', () => {
    const rect = resizeRect(start, 'nw', -50, -40, desk);
    expect(rect.x + rect.w).toBe(start.x + start.w);
    expect(rect.y + rect.h).toBe(start.y + start.h);
    expect(rect).toMatchObject({ x: 250, y: 160 });
  });

  it('stops at the minimum size', () => {
    const rect = resizeRect(start, 'e', -2000, 0, desk);
    expect(rect.w).toBe(MIN_SIZE.w);
    expect(rect.x).toBe(start.x);
  });

  it('never pulls the top edge under the menu bar', () => {
    const rect = resizeRect(start, 'n', 0, -1000, desk);
    expect(rect.y).toBe(desk.top);
    expect(rect.y + rect.h).toBe(start.y + start.h);
  });
});
