/**
 * A desktop tower in a cream case: drive bays, a power button with a small green light, vents
 * and feet. Origin: base center. The front faces +Z.
 */
import type { Part } from '../types.ts';
import { chamferBox, chamferBoxSpan, cylinder, PartBuilder, place, rgb, shade } from './shapes.ts';

export function pcTower(width = 0.2, height = 0.42, depth = 0.42): Part {
  const part = new PartBuilder();
  const m = part.slot('matte');
  const case_ = rgb('cream');
  const dark = rgb('graphite');
  const front = depth / 2;
  const feet = 0.014;
  chamferBox(
    m,
    [width, height - feet, depth],
    place([0, feet + (height - feet) / 2, 0]),
    case_,
    0.014,
  );
  for (const x of [-width / 2 + 0.03, width / 2 - 0.03]) {
    for (const z of [-front + 0.04, front - 0.04]) {
      chamferBoxSpan(m, [x - 0.015, 0, z - 0.015], [x + 0.015, feet, z + 0.015], dark, 0.003);
    }
  }
  // Front panel, slightly proud of the case.
  const panel = shade(case_, 0.93);
  chamferBoxSpan(
    m,
    [-width / 2 + 0.012, feet + 0.012, front - 0.004],
    [width / 2 - 0.012, height - 0.012, front + 0.008],
    panel,
    0.006,
  );
  // Two drive bays.
  for (const y of [height - 0.07, height - 0.115]) {
    chamferBoxSpan(
      m,
      [-width / 2 + 0.03, y - 0.016, front + 0.006],
      [width / 2 - 0.03, y + 0.016, front + 0.011],
      shade(case_, 0.85),
      0.003,
    );
    chamferBoxSpan(
      m,
      [-0.02, y - 0.003, front + 0.01],
      [0.04, y + 0.003, front + 0.013],
      dark,
      0.001,
    );
  }
  // Power button and its light.
  const button = place([0, height * 0.52, front + 0.006], [Math.PI / 2, 0, 0]);
  cylinder(m, 0.017, 0.008, 10, button, rgb('steel'));
  chamferBoxSpan(
    part.slot('glow'),
    [-0.004, height * 0.43 - 0.003, front + 0.007],
    [0.004, height * 0.43 + 0.003, front + 0.011],
    rgb('powerLed'),
    0.001,
  );
  // Vents.
  for (let i = 0; i < 4; i++) {
    const y = feet + 0.05 + i * 0.018;
    chamferBoxSpan(
      m,
      [-width / 2 + 0.035, y - 0.003, front + 0.007],
      [width / 2 - 0.035, y + 0.003, front + 0.011],
      shade(case_, 0.75),
      0.001,
    );
  }
  return part.build();
}
