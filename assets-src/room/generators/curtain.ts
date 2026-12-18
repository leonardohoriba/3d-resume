/**
 * A sheer curtain panel: a grid with soft pleats baked into its rest shape, for the runtime's cloth
 * shader. Origin: top center, where it hangs from the rod. The panel hangs down (-Y) in its local
 * XY plane and the pleats bulge toward +Z. UVs: u across (0 at -X), v down (0 at the pinned top),
 * which is the glTF convention.
 */
import type { Part } from '../types.ts';
import { mix, PartBuilder, rgb, v3 } from './shapes.ts';

export interface CurtainOptions {
  width: number;
  height: number;
  columns: number;
  rows: number;
  /** Number of pleat waves across the width. */
  pleats: number;
  /** Pleat depth at the top and at the hem, in meters. */
  depthTop: number;
  depthHem: number;
}

export function curtain(o: CurtainOptions): Part {
  const part = new PartBuilder();
  const target = part.slot('sheer');
  const top = rgb('paper');
  const hem = mix(rgb('cream'), rgb('blush'), 0.15);
  const ids: number[][] = [];
  for (let row = 0; row <= o.rows; row++) {
    const v = row / o.rows;
    const amplitude = o.depthTop + (o.depthHem - o.depthTop) * v;
    const line: number[] = [];
    for (let column = 0; column <= o.columns; column++) {
      const u = column / o.columns;
      const z = amplitude * Math.sin(u * Math.PI * 2 * o.pleats);
      const p = v3((u - 0.5) * o.width, -v * o.height, z + amplitude);
      line.push(target.vertex(p, mix(top, hem, v * v), [u, v]));
    }
    ids.push(line);
  }
  for (let row = 0; row < o.rows; row++) {
    for (let column = 0; column < o.columns; column++) {
      const a = ids[row + 1]?.[column];
      const b = ids[row + 1]?.[column + 1];
      const c = ids[row]?.[column + 1];
      const d = ids[row]?.[column];
      if (a === undefined || b === undefined || c === undefined || d === undefined) continue;
      target.triangle(a, b, c);
      target.triangle(a, c, d);
    }
  }
  return part.build();
}
