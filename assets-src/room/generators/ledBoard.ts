/**
 * A square LED pixel board for the wall: a charcoal frame, plus a separate screen plane with 0..1
 * UVs that the runtime paints pixel art onto. Origin: center of the board's back, on the wall.
 * Faces +Z.
 */
import type { Part, Vec3 } from '../types.ts';
import { ball, chamferBox, mix, PartBuilder, place, rgb, rod, texturedQuad } from './shapes.ts';

export interface LedBoard {
  frame: Part;
  screen: Part;
  /** Center of the screen plane, in the board's space. */
  screenAt: Vec3;
}

export function ledBoard(size = 0.34, depth = 0.03): LedBoard {
  const frame = new PartBuilder();
  chamferBox(
    frame.slot('matte'),
    [size, size, depth],
    place([0, 0, depth / 2]),
    rgb('charcoal'),
    0.008,
  );
  const screenSize = size - 0.05;
  const screen = new PartBuilder();
  const off = rgb('ledOff');
  const lit = mix(off, rgb('cornflower'), 0.12);
  texturedQuad(screen.slot('glow'), screenSize, screenSize, place(), (_u, v) => mix(lit, off, v));
  return { frame: frame.build(), screen: screen.build(), screenAt: [0, 0, depth + 0.001] };
}

/** A cable through the given points (world space), with small joints so the bends look round. */
export function cable(points: readonly Vec3[], radius = 0.0045): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const color = rgb('cream');
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if (a && b) rod(m, a, b, radius, 5, color);
    if (b && i + 2 < points.length) ball(m, radius * 1.05, b, color);
  }
  return part.build();
}
