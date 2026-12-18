/**
 * Dev sandbox for `paintWallpaper`: paints it at a few sizes, in both themes, so desktops of
 * different shapes can be compared side by side: a 16:10 screen, a 16:9 screen and a portrait
 * phone. The monitor's texture in the room is not one of them: it has the display's aspect (about
 * 1.63) and its size follows the viewport and its pixel ratio (src/room/core/ScreenWallpaper.ts).
 * Pass `?w=<width>&h=<height>&theme=dark` to paint one size alone.
 */

import type { ResolvedTheme } from '../src/app/settings';
import { paintWallpaper } from '../src/app/wallpaper';

const grid = document.getElementById('grid');
const params = new URLSearchParams(location.search);

function add(width: number, height: number, theme: ResolvedTheme, displayWidth?: number): void {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  if (displayWidth) canvas.style.width = `${displayWidth}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const start = performance.now();
  paintWallpaper(ctx, width, height, theme);
  const ms = (performance.now() - start).toFixed(1);
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  caption.textContent = `${width}x${height} ${theme} (${ms} ms)`;
  figure.append(canvas, caption);
  grid?.append(figure);
}

const w = Number(params.get('w'));
const h = Number(params.get('h'));
const theme: ResolvedTheme = params.get('theme') === 'dark' ? 'dark' : 'light';

if (w > 0 && h > 0) {
  document.body.style.background = 'transparent';
  if (grid) grid.style.padding = '0';
  add(w, h, theme);
} else {
  for (const t of ['light', 'dark'] as const) {
    add(1280, 800, t, 640);
    add(1920, 1080, t, 640);
    add(390, 844, t, 195);
  }
}
