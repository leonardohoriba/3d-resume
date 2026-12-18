/** A rounded mousepad with a contrasting rim. Origin: base center. */
import type { Part } from '../types.ts';
import { PartBuilder, place, rgb, roundedSlab } from './shapes.ts';

export function mousepad(width = 0.25, depth = 0.21): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  roundedSlab(m, width, depth, 0.003, 0.022, place(), rgb('plum'));
  roundedSlab(m, width - 0.012, depth - 0.012, 0.0036, 0.017, place(), rgb('blush'));
  return part.build();
}
