/**
 * A lighting mode prepares the loaded room for one way of lighting it. The GLB picks the mode in
 * `scene.extras.lighting` (GLTFLoader copies it to `scene.userData.lighting`):
 *
 * - `realtime`: lights in the scene, Lambert materials, an optional static shadow map;
 * - `baked`: the light is in the textures, every material is unlit and the scene has no lights.
 */

import type { Object3D, Scene } from 'three';
import type { LightingMode as LightingKind } from '../contract';

export type { LightingKind };

export interface LightingMode {
  readonly kind: LightingKind;
  /** Converts the room's materials and adds the lights. Call once, before compiling. */
  apply(room: Object3D, scene: Scene): void;
  /** Asks for the shadow map to be drawn again on the next frame. No-op without shadows. */
  invalidateShadows(): void;
  /** Removes the lights. The room's materials go with the room. */
  dispose(): void;
}

/** The lighting kind a loaded GLB asks for. Anything unexpected falls back to `realtime`. */
export function readLightingKind(root: Object3D): LightingKind {
  const value: unknown = root.userData.lighting;
  if (value === 'realtime' || value === 'baked') return value;
  console.warn(`[room] Unknown scene lighting ${JSON.stringify(value)}; using realtime.`);
  return 'realtime';
}
