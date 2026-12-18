/** A mug of coffee with a handle on its +X side. Origin: base center (the hover pivot). */
import { TorusGeometry } from 'three';
import type { Part } from '../types.ts';
import { lathe, PartBuilder, place, rgb } from './shapes.ts';

export function mug(): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const body = rgb('cornflower');
  const inside = rgb('cream');
  const coffee = rgb('coffee');
  lathe(
    m,
    [
      { r: 0, y: 0, color: body },
      { r: 0.038, y: 0, color: body },
      { r: 0.042, y: 0.008, color: body },
      { r: 0.043, y: 0.098, color: body },
      { r: 0.037, y: 0.1, color: inside },
      { r: 0.036, y: 0.078, color: inside },
      { r: 0.036, y: 0.078, color: coffee },
      { r: 0, y: 0.078, color: coffee },
    ],
    12,
    place(),
  );
  const handle = new TorusGeometry(0.024, 0.0075, 4, 7, Math.PI);
  m.geometry(handle, body, place([0.04, 0.052, 0], [0, 0, -Math.PI / 2]));
  return part.build();
}
