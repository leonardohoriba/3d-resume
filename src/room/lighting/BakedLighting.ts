/**
 * Baked lighting: a GPU-baked GLB carries the light in its textures (docs/room-contract.md,
 * "Baked GLB from Blender"). Every material becomes `MeshBasicMaterial`, keeping its map and
 * vertex colors, and the scene has no lights and no shadow map.
 */

import type { Object3D, Scene } from 'three';
import type { LightingMode } from './LightingMode';
import { convertMaterials, toBakedMaterial } from './materials';

export class BakedLighting implements LightingMode {
  readonly kind = 'baked' as const;

  apply(room: Object3D, _scene: Scene): void {
    convertMaterials(room, toBakedMaterial);
    room.traverse((object) => {
      object.castShadow = false;
      object.receiveShadow = false;
    });
  }

  invalidateShadows(): void {}

  dispose(): void {}
}
