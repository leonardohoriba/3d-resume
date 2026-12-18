/**
 * A row of upright books of mixed sizes and colors, the last one leaning on its neighbor.
 * Origin: base center of the row, spines facing +Z.
 */
import type { PaletteColor } from '../palette.ts';
import type { Part } from '../types.ts';
import { chamferBox, chamferBoxSpan, mix, PartBuilder, place, random, rgb } from './shapes.ts';

const COVERS: readonly PaletteColor[] = [
  'plum',
  'cornflower',
  'terracotta',
  'sage',
  'mustard',
  'blush',
  'cream',
];

export function bookRow(count: number, seed: number, maxHeight = 0.2): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const rng = random(seed);
  const books = Array.from({ length: count }, (_, i) => ({
    thickness: 0.024 + rng() * 0.018,
    height: maxHeight * (0.78 + rng() * 0.22),
    depth: 0.14 + rng() * 0.03,
    color: rgb(COVERS[(i * 3 + Math.floor(rng() * 3)) % COVERS.length] ?? 'cream'),
  }));
  const total = books.reduce((sum, book) => sum + book.thickness + 0.002, 0);
  let x = -total / 2;
  books.forEach((book, i) => {
    const lean = i === count - 1 ? 0.24 : 0;
    // A leaning book's top rests on its neighbor, so its base slides away from it.
    const cx = x + book.thickness / 2 + Math.sin(lean) * book.height;
    const matrix = place([cx, 0, 0], [0, 0, lean]);
    chamferBox(
      m,
      [book.thickness, book.height, book.depth],
      matrix.clone().multiply(place([0, book.height / 2, 0])),
      book.color,
      0.003,
    );
    // A pale band across the spine.
    const band = mix(book.color, rgb('paper'), 0.55);
    const y = book.height * 0.72;
    chamferBoxSpan(
      m,
      [-book.thickness / 2 + 0.002, y - 0.008, book.depth / 2 - 0.001],
      [book.thickness / 2 - 0.002, y + 0.008, book.depth / 2 + 0.002],
      band,
      0.001,
      matrix,
    );
    x += book.thickness + 0.002;
  });
  return part.build();
}
