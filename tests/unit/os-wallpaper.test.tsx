import { describe, expect, it } from 'vitest';
import { paintWallpaper, type WallpaperContext } from '../../src/app/wallpaper.ts';

/**
 * A Canvas 2D stand-in that records drawing calls, with coordinates divided by the canvas height,
 * so pictures painted at different sizes can be compared. happy-dom has no canvas.
 */
function recorder(height: number) {
  const calls: string[] = [];
  const unit = (n: number) => (n / height).toFixed(4);
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {
      calls.push('begin');
    },
    moveTo(x: number, y: number) {
      calls.push(`M${unit(x)},${unit(y)}`);
    },
    lineTo(x: number, y: number) {
      calls.push(`L${unit(x)},${unit(y)}`);
    },
    closePath() {},
    fill() {
      calls.push(`fill ${ctx.fillStyle}`);
    },
    stroke() {},
    fillRect() {
      calls.push(`rect ${ctx.fillStyle}`);
    },
  };
  return { ctx: ctx as unknown as WallpaperContext, calls };
}

function paint(width: number, height: number, theme: 'light' | 'dark') {
  const { ctx, calls } = recorder(height);
  paintWallpaper(ctx, width, height, theme);
  return calls;
}

/** Recorded x coordinates are absolute; shift them so pictures centered alike compare equal. */
function centered(calls: string[], width: number, height: number): string[] {
  const shift = width / 2 / height;
  return calls.map((call) =>
    call.replace(/^([ML])(-?[\d.]+),/, (_, op: string, x: string) => {
      return `${op}${(Number(x) - shift).toFixed(3)},`;
    }),
  );
}

describe('paintWallpaper', () => {
  it('is deterministic', () => {
    expect(paint(1280, 800, 'light')).toEqual(paint(1280, 800, 'light'));
    expect(paint(1280, 800, 'dark')).toEqual(paint(1280, 800, 'dark'));
  });

  it('paints the same picture on the 1280x800 monitor and a 1440x900 screen', () => {
    const monitor = centered(paint(1280, 800, 'light'), 1280, 800);
    const screen = centered(paint(1440, 900, 'light'), 1440, 900);
    expect(screen).toEqual(monitor);
  });

  it('differs between the light and the dark theme', () => {
    expect(paint(1280, 800, 'dark')).not.toEqual(paint(1280, 800, 'light'));
  });

  it('covers any size and does nothing on an empty canvas', () => {
    for (const [w, h] of [
      [390, 844],
      [2560, 1440],
      [1, 1],
    ] as const) {
      expect(paint(w, h, 'light').length).toBeGreaterThan(100);
    }
    expect(paint(0, 800, 'light')).toEqual([]);
  });
});
