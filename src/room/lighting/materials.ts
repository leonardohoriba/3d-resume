/**
 * Material conversions for the loaded room. GLTFLoader builds `MeshStandardMaterial` for lit
 * materials and `MeshBasicMaterial` for `KHR_materials_unlit`; the room swaps them for cheaper
 * ones (see docs/room-contract.md, "Materials").
 *
 * GLTFLoader shares one material instance between every mesh with the same material and vertex
 * layout, and the conversions keep that sharing. A behavior that gives one node its own texture
 * (the screen, the LED board) must clone the material first.
 */

import {
  type Color,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  type Texture,
} from 'three';

/** The fields the conversions read from a loaded material. */
interface LoadedMaterial extends Material {
  color?: Color;
  map?: Texture | null;
  isMeshBasicMaterial?: boolean;
}

function isMesh(object: Object3D): object is Mesh {
  return (object as Mesh).isMesh === true;
}

function materialsOf(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

/** Copies what every conversion keeps: name, blending, sidedness and user data. */
function keepBase<T extends Material>(target: T, source: Material): T {
  target.name = source.name;
  target.transparent = source.transparent;
  target.opacity = source.opacity;
  target.side = source.side;
  target.alphaTest = source.alphaTest;
  target.depthWrite = source.depthWrite;
  target.vertexColors = source.vertexColors;
  target.userData = { ...source.userData };
  return target;
}

/**
 * Realtime lighting. Unlit materials (`Glow`: screens, lamp shade, the view out of the window)
 * stay `MeshBasicMaterial`. Lit ones (`Matte` and `Sheer`) become flat-shaded
 * `MeshLambertMaterial`, colored by the vertex colors. The `cloth` behavior then swaps the
 * curtain's material for its own shader, which copies the color, opacity and lit or unlit look.
 */
export function toRealtimeMaterial(source: Material): Material {
  const loaded = source as LoadedMaterial;
  if (loaded.isMeshBasicMaterial) {
    const basic = new MeshBasicMaterial({ map: loaded.map ?? null });
    if (loaded.color) basic.color.copy(loaded.color);
    return keepBase(basic, source);
  }
  const lambert = new MeshLambertMaterial({ map: loaded.map ?? null, flatShading: true });
  if (loaded.color) lambert.color.copy(loaded.color);
  return keepBase(lambert, source);
}

/** Baked lighting: the light is in the texture (or the vertex colors), so everything is unlit. */
export function toBakedMaterial(source: Material): Material {
  const loaded = source as LoadedMaterial;
  const basic = new MeshBasicMaterial({ map: loaded.map ?? null });
  if (loaded.color) basic.color.copy(loaded.color);
  return keepBase(basic, source);
}

/**
 * Replaces every mesh material under `root` with `convert(material)`. Meshes that shared a
 * material share its replacement. The replaced materials are disposed; their textures are not,
 * since the replacements keep them.
 */
export function convertMaterials(root: Object3D, convert: (source: Material) => Material): void {
  const replaced = new Map<Material, Material>();
  const swap = (material: Material): Material => {
    let next = replaced.get(material);
    if (!next) {
      next = convert(material);
      replaced.set(material, next);
    }
    return next;
  };
  root.traverse((object) => {
    if (!isMesh(object)) return;
    object.material = Array.isArray(object.material)
      ? object.material.map(swap)
      : swap(object.material);
  });
  for (const old of replaced.keys()) old.dispose();
}

/**
 * Shadow flags from the contract: static opaque geometry always casts, a node with
 * `extras.castShadow` casts with its whole subtree, and every opaque lit mesh receives.
 * Interactive nodes without the hint (the backdrop, the screen) do not cast, and translucent
 * meshes (the curtain) neither cast nor receive.
 */
export function applyShadowFlags(root: Object3D): void {
  const visit = (node: Object3D, hinted: boolean, interactive: boolean): void => {
    const casts = hinted || node.userData.castShadow === true;
    const inInteractive = interactive || typeof node.userData.behavior === 'string';
    if (isMesh(node)) {
      const materials = materialsOf(node);
      const opaque = materials.every((m) => !m.transparent);
      const lit = materials.some((m) => !(m as LoadedMaterial).isMeshBasicMaterial);
      node.castShadow = opaque && (casts || !inInteractive);
      node.receiveShadow = opaque && lit;
    }
    for (const child of node.children) visit(child, casts, inInteractive);
  };
  visit(root, false, false);
}

/** Disposes every geometry, material and texture under `root`. */
export function disposeObject(root: Object3D): void {
  const textures = new Set<Texture>();
  const materials = new Set<Material>();
  root.traverse((object) => {
    if (!isMesh(object)) return;
    object.geometry.dispose();
    for (const material of materialsOf(object)) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if ((value as Texture | null)?.isTexture) textures.add(value as Texture);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}
