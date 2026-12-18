/**
 * The open hutch that sits on the desk: a cubby tower on each side, a long shelf across the top
 * and a back board under the crown. The middle stays open for the monitor.
 * Origin: center of the back edge, at the desk top. Faces +Z.
 */
import type { Part, Vec3 } from '../types.ts';
import { chamferBoxSpan, mix, PartBuilder, rgb } from './shapes.ts';

export interface HutchOptions {
  width: number;
  depth: number;
  height: number;
  /** Outer width of each side tower. */
  tower: number;
  /** Shelf heights inside the left and right towers (top surfaces, above the desk top). */
  leftShelves: readonly number[];
  rightShelves: readonly number[];
  /** Height of the long top shelf's surface. */
  topShelf: number;
}

const BOARD = 0.024;

/** Surfaces to put things on, in the hutch's space: each is the center of a shelf's front half. */
export interface HutchLayout {
  left: Vec3[];
  right: Vec3[];
  top: number;
  /** X centers of the two towers. */
  leftX: number;
  rightX: number;
}

export function hutchLayout(o: HutchOptions): HutchLayout {
  const leftX = -o.width / 2 + o.tower / 2;
  const rightX = o.width / 2 - o.tower / 2;
  const z = o.depth / 2;
  return {
    left: [0, ...o.leftShelves].map((y) => [leftX, y, z] as Vec3),
    right: [0, ...o.rightShelves].map((y) => [rightX, y, z] as Vec3),
    top: o.topShelf,
    leftX,
    rightX,
  };
}

export function hutch(o: HutchOptions): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const wood = rgb('wood');
  const back = mix(rgb('wood'), rgb('woodShade'), 0.35);
  const w = o.width / 2;
  const d = o.depth;
  const H = o.height;
  const shelf = (x0: number, x1: number, y: number) =>
    chamferBoxSpan(m, [x0, y - BOARD, 0.012], [x1, y, d - 0.004], wood, 0.005);

  // Outer sides run full height; inner sides stop under the top shelf.
  chamferBoxSpan(m, [-w, 0, 0], [-w + BOARD, H, d], wood, 0.007);
  chamferBoxSpan(m, [w - BOARD, 0, 0], [w, H, d], wood, 0.007);
  chamferBoxSpan(
    m,
    [-w + o.tower - BOARD, 0, 0],
    [-w + o.tower, o.topShelf - BOARD, d],
    wood,
    0.006,
  );
  chamferBoxSpan(m, [w - o.tower, 0, 0], [w - o.tower + BOARD, o.topShelf - BOARD, d], wood, 0.006);

  for (const y of o.leftShelves) shelf(-w + BOARD, -w + o.tower - BOARD, y);
  for (const y of o.rightShelves) shelf(w - o.tower + BOARD, w - BOARD, y);
  shelf(-w + BOARD, w - BOARD, o.topShelf);

  // Backs of the towers and the board under the crown.
  chamferBoxSpan(m, [-w + BOARD, 0, 0], [-w + o.tower - BOARD, o.topShelf, 0.012], back, 0.003);
  chamferBoxSpan(m, [w - o.tower + BOARD, 0, 0], [w - BOARD, o.topShelf, 0.012], back, 0.003);
  chamferBoxSpan(m, [-w + BOARD, o.topShelf, 0], [w - BOARD, H - BOARD, 0.012], back, 0.003);

  // Crown, slightly wider than the sides.
  chamferBoxSpan(m, [-w - 0.012, H - BOARD, 0], [w + 0.012, H + 0.004, d + 0.016], wood, 0.009);
  return part.build();
}
