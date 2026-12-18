/** A chunky wooden toy block with a raised square on its front and top. Origin: base center. */
import type { PaletteColor } from '../palette.ts';
import type { Part } from '../types.ts';
import { chamferBox, chamferBoxSpan, mix, PartBuilder, place, rgb } from './shapes.ts';

export function toyBlock(color: PaletteColor, size = 0.058): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const base = rgb(color);
  const inlay = mix(base, rgb('paper'), 0.45);
  const h = size / 2;
  const inset = size * 0.28;
  chamferBox(m, [size, size, size], place([0, h, 0]), base, size * 0.13);
  chamferBoxSpan(m, [-inset, h - inset, h - 0.001], [inset, h + inset, h + 0.0025], inlay, 0.0015);
  chamferBoxSpan(m, [-inset, size - 0.001, -inset], [inset, size + 0.0025, inset], inlay, 0.0015);
  return part.build();
}
