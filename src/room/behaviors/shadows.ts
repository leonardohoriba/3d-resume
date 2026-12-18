import type { Mesh, Object3D } from 'three';

/**
 * Whether any mesh under `node` draws into the shadow map. The lighting sets the flags before
 * behaviors are built, and only when the tier has a shadow map, so this is false on the low tier
 * and in a baked room: a behavior then never asks for a shadow update.
 */
export function castsShadow(node: Object3D): boolean {
  let casts = false;
  node.traverse((object) => {
    if ((object as Mesh).isMesh && object.castShadow) casts = true;
  });
  return casts;
}
