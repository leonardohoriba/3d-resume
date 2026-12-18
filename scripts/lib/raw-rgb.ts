/**
 * Small helpers for raw RGB pixels (three bytes per pixel, row by row), as sharp's `.raw()` gives
 * them. Used by `pnpm backdrop` (scripts/build-backdrop.ts).
 */

export type RGB = [number, number, number];

/**
 * The mean color of `rows` full rows of a raw RGB image, from row `top`. Summed here on purpose:
 * sharp's `stats()` reads the whole input and ignores an `extract` before it.
 */
export function bandColor(raw: Uint8Array, width: number, top: number, rows: number): RGB {
  const height = Math.floor(raw.length / (width * 3));
  const first = Math.min(Math.max(0, top), height - 1);
  const last = Math.min(height, first + Math.max(1, rows));
  const sum: RGB = [0, 0, 0];
  for (let i = first * width * 3; i < last * width * 3; i += 3) {
    sum[0] += raw[i] ?? 0;
    sum[1] += raw[i + 1] ?? 0;
    sum[2] += raw[i + 2] ?? 0;
  }
  const count = (last - first) * width;
  return [sum[0] / count, sum[1] / count, sum[2] / count];
}
