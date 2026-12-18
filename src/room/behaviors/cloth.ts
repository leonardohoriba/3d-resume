/**
 * `cloth`: the curtain. Its meshes get the cloth shader (`../shaders/cloth.ts`), which sways the
 * fabric in a light draft, pinned along the rod, and lets the sun glow through it. The sway is
 * ambient motion: it grows from the rest pose when motion starts, runs at 30 fps on the low tier,
 * and under reduced motion the curtain hangs still in its rest pose (the GLB's pleats).
 *
 * In a baked room (unlit materials, no lights) the fabric keeps its color unlit and still sways.
 */

import { Color, type Material, type Mesh, type Texture } from 'three';
import { type ClothMaterial, clothAxes, createClothMaterial, setClothTime } from '../shaders/cloth';
import type { BehaviorFactory } from './types';

/** The fields the cloth reads from the material it replaces. */
interface SourceMaterial extends Material {
  color?: Color;
  map?: Texture | null;
  isMeshBasicMaterial?: boolean;
}

export const cloth: BehaviorFactory<'cloth'> = ({ node, label }, ctx) => {
  node.updateWorldMatrix(true, false);
  const { across, normal } = clothAxes(node.matrixWorld);

  // One cloth material per source material (the curtain has one), restored on dispose.
  const swaps: Array<[Mesh, Material | Material[]]> = [];
  const made = new Map<Material, ClothMaterial>();
  node.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const source = mesh.material as SourceMaterial;
    let material = made.get(source);
    if (!material) {
      material = createClothMaterial({
        color: source.color?.clone() ?? new Color(1, 1, 1),
        opacity: source.opacity,
        lit: !source.isMeshBasicMaterial,
        vertexColors: source.vertexColors,
        map: source.map ?? null,
        normal,
        across,
      });
      made.set(source, material);
    }
    swaps.push([mesh, mesh.material]);
    mesh.material = material;
    // The sway reaches a few centimeters past the rest shape the bounds were computed for.
    mesh.frustumCulled = false;
  });

  let time = 0;
  const pose = (next: number): void => {
    time = next;
    for (const material of made.values()) setClothTime(material, next);
  };

  const stop = ctx.ambient.add({
    update: (_delta, ambientTime) => pose(ambientTime),
    rest: () => pose(0),
  });

  return {
    behavior: 'cloth',
    node,
    label,
    // Nothing to click, but it hides what is behind it.
    pointer: 'solid',
    inspect: () => ({ time, materials: made.size }),
    dispose() {
      stop();
      for (const [mesh, material] of swaps) {
        mesh.material = material;
        mesh.frustumCulled = true;
      }
      for (const material of made.values()) material.dispose();
    },
  };
};
