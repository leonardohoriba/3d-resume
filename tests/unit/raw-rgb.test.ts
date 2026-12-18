// @vitest-environment node
/** Raw RGB helpers (scripts/lib/raw-rgb.ts), used by `pnpm backdrop`. */
import { describe, expect, it } from 'vitest';
import { bandColor } from '../../scripts/lib/raw-rgb.ts';

/** A 2-pixel-wide image whose rows are the given colors. */
function image(rows: Array<[number, number, number]>): Uint8Array {
  return Uint8Array.from(rows.flatMap((row) => [...row, ...row]));
}

describe('bandColor', () => {
  const sky: [number, number, number] = [230, 228, 220];
  const city: [number, number, number] = [60, 55, 50];
  const raw = image([sky, sky, city, city, city, city]);

  it('averages only the rows asked for, not the whole image', () => {
    expect(bandColor(raw, 2, 0, 2)).toEqual(sky);
    expect(bandColor(raw, 2, 2, 4)).toEqual(city);
    expect(bandColor(raw, 2, 1, 2)).toEqual([145, 141.5, 135]);
  });

  it('reads at least one row and stops at the bottom edge', () => {
    expect(bandColor(raw, 2, 0, 0)).toEqual(sky);
    expect(bandColor(raw, 2, 5, 3)).toEqual(city);
  });
});
