/**
 * Converts three.js geometry built in Node into glTF-Transform primitives. Only the attributes the
 * room uses are carried over: `position`, `color` (linear RGB) and `uv`. Normals are left out on
 * purpose: the room is flat-shaded, and glTF loaders compute flat normals when they are missing.
 */
import type { Document, Material, Primitive } from '@gltf-transform/core';
import type { BufferGeometry } from 'three';

const SEMANTICS = [
  ['position', 'POSITION', 'VEC3'],
  ['color', 'COLOR_0', 'VEC3'],
  ['uv', 'TEXCOORD_0', 'VEC2'],
] as const;

export function primitiveFromGeometry(
  document: Document,
  geometry: BufferGeometry,
  material: Material,
): Primitive {
  const root = document.getRoot();
  const buffer = root.listBuffers()[0] ?? document.createBuffer();
  const primitive = document.createPrimitive().setMaterial(material);
  for (const [name, semantic, type] of SEMANTICS) {
    if (!geometry.hasAttribute(name)) continue;
    const attribute = geometry.getAttribute(name);
    const size = type === 'VEC2' ? 2 : 3;
    if (attribute.itemSize !== size) {
      throw new Error(
        `threeToGltf: "${name}" has item size ${attribute.itemSize}, expected ${size}.`,
      );
    }
    const array = new Float32Array(attribute.count * size);
    for (let i = 0; i < attribute.count; i++) {
      for (let k = 0; k < size; k++) array[i * size + k] = attribute.getComponent(i, k);
    }
    primitive.setAttribute(
      semantic,
      document.createAccessor().setType(type).setArray(array).setBuffer(buffer),
    );
  }
  if (!primitive.getAttribute('POSITION'))
    throw new Error('threeToGltf: geometry has no position.');
  const index = geometry.getIndex();
  if (index) {
    const indices = new Uint32Array(index.count);
    for (let i = 0; i < index.count; i++) indices[i] = index.getX(i);
    primitive.setIndices(
      document.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer),
    );
  }
  return primitive;
}
