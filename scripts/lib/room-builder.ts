/**
 * Turns the room manifest into a glTF-Transform document, before optimization:
 *
 * - static items are baked into world space as unnamed nodes, which `join` later merges into one
 *   `Static<Material>` mesh per material;
 * - interactive items become named nodes at their pivot (unit scale) carrying the behavior extras;
 * - fake AO is multiplied into the vertex colors, using world positions.
 */
import { Document, type Material } from '@gltf-transform/core';
import { KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { type BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
import { cavityOcclusion, contactOcclusion } from '../../assets-src/room/ao.ts';
import { place } from '../../assets-src/room/generators/shapes.ts';
import type { Cavity, MaterialSlot, Part, RoomItem } from '../../assets-src/room/types.ts';
import {
  NODE_NAME_PATTERN,
  ROOM_CONTRACT_VERSION,
  ROOM_MATERIALS,
  type RoomSceneExtras,
} from '../../src/room/contract.ts';
import type { Kit } from './kit.ts';
import { quietLogger } from './room-gltf.ts';
import { primitiveFromGeometry } from './threeToGltf.ts';

export interface BuildInput {
  items: readonly RoomItem[];
  cavities: readonly Cavity[];
  kit: Kit;
}

export async function buildRoomDocument(input: BuildInput): Promise<Document> {
  checkNames(input.items);
  const document = new Document().setLogger(quietLogger);
  document.createBuffer();
  const scene = document.createScene('Room');
  document.getRoot().setDefaultScene(scene);
  const materials = materialFactory(document);

  for (const item of input.items) {
    const { part, frame } = await resolve(item, input.kit);
    const world = place(item.position, item.rotation, item.scale ?? 1).multiply(frame);
    const translation = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    world.decompose(translation, rotation, scale);
    const occlusion = item.occlusion ?? 'contact';
    const ao = (p: Vector3) => {
      if (occlusion === 'none') return 1;
      const cavity = cavityOcclusion(p, input.cavities);
      return occlusion === 'contact' ? cavity * contactOcclusion(p) : cavity;
    };

    if (item.interactive) {
      // Geometry keeps only the scale; the node carries position and rotation (the pivot).
      const local = new Matrix4().makeScale(scale.x, scale.y, scale.z);
      const mesh = document.createMesh(item.name);
      for (const piece of part) {
        const geometry = piece.geometry.clone();
        shadeByWorldPosition(
          geometry.getAttribute('position') as BufferAttribute,
          geometry.getAttribute('color') as BufferAttribute,
          world,
          ao,
        );
        geometry.applyMatrix4(local);
        mesh.addPrimitive(primitiveFromGeometry(document, geometry, materials(piece.material)));
      }
      const node = document
        .createNode(item.name)
        .setTranslation(translation.toArray())
        .setRotation(rotation.toArray() as [number, number, number, number])
        .setMesh(mesh)
        .setExtras({ ...item.interactive, ...(item.castShadow ? { castShadow: true } : {}) });
      scene.addChild(node);
      continue;
    }

    for (const piece of part) {
      const geometry = piece.geometry.clone();
      shadeByWorldPosition(
        geometry.getAttribute('position') as BufferAttribute,
        geometry.getAttribute('color') as BufferAttribute,
        world,
        ao,
      );
      geometry.applyMatrix4(world);
      // No texture ever lands on merged geometry, and a stray UV set would keep it from merging.
      geometry.deleteAttribute('uv');
      // Unnamed on purpose: `join` merges unnamed nodes that share a material.
      const mesh = document
        .createMesh()
        .addPrimitive(primitiveFromGeometry(document, geometry, materials(piece.material)));
      scene.addChild(document.createNode().setMesh(mesh));
    }
  }

  const extras: RoomSceneExtras = { lighting: 'realtime', contract: ROOM_CONTRACT_VERSION };
  scene.setExtras({ ...extras });
  return document;
}

/** Names the meshes that `join` produced from the unnamed static nodes: `Static<Material>`. */
export function nameStaticNodes(document: Document): void {
  const scene = document.getRoot().getDefaultScene();
  const seen = new Set<string>();
  for (const node of scene?.listChildren() ?? []) {
    const mesh = node.getMesh();
    if (node.getName() || !mesh) continue;
    const materials = [
      ...new Set(mesh.listPrimitives().map((p) => p.getMaterial()?.getName() ?? 'None')),
    ];
    const name = `Static${materials.join('')}`;
    if (seen.has(name)) {
      throw new Error(
        `room: static geometry for ${name} did not merge into one mesh; check its attributes.`,
      );
    }
    seen.add(name);
    node.setName(name);
    mesh.setName(name);
    node.setExtras({ castShadow: true });
  }
}

function materialFactory(document: Document): (slot: MaterialSlot) => Material {
  const cache = new Map<MaterialSlot, Material>();
  return (slot) => {
    const cached = cache.get(slot);
    if (cached) return cached;
    const material = document
      .createMaterial(ROOM_MATERIALS[slot])
      .setBaseColorFactor([1, 1, 1, 1])
      .setMetallicFactor(0)
      .setRoughnessFactor(1);
    if (slot === 'glow') {
      const unlit = document.createExtension(KHRMaterialsUnlit);
      material.setExtension('KHR_materials_unlit', unlit.createUnlit());
    }
    if (slot === 'sheer') {
      material.setBaseColorFactor([1, 1, 1, 0.72]).setAlphaMode('BLEND').setDoubleSided(true);
    }
    cache.set(slot, material);
    return material;
  };
}

async function resolve(item: RoomItem, kit: Kit): Promise<{ part: Part; frame: Matrix4 }> {
  const source = item.source;
  switch (source.kind) {
    case 'procedural':
      return { part: source.build(), frame: new Matrix4() };
    case 'kit':
      return { part: await kit.part(source), frame: new Matrix4() };
    case 'kitFace': {
      const face = await kit.face(source);
      const declared = item.interactive;
      if (declared?.behavior === 'focusScreen') {
        // The manifest states the display size; make sure it matches the model it sits on.
        const scale = item.scale ?? 1;
        const [width, height] = [face.width * scale, face.height * scale];
        if (
          Math.abs(width - declared.width) > 0.001 ||
          Math.abs(height - declared.height) > 0.001
        ) {
          throw new Error(
            `room: ${item.name} declares ${declared.width} x ${declared.height} m but the face measures ${width.toFixed(4)} x ${height.toFixed(4)} m.`,
          );
        }
      }
      return { part: face.part, frame: face.frame };
    }
  }
}

function shadeByWorldPosition(
  position: BufferAttribute,
  color: BufferAttribute,
  world: Matrix4,
  factor: (p: Vector3) => number,
): void {
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(world);
    const f = factor(p);
    if (f === 1) continue;
    color.setXYZ(i, color.getX(i) * f, color.getY(i) * f, color.getZ(i) * f);
  }
}

function checkNames(items: readonly RoomItem[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (!NODE_NAME_PATTERN.test(item.name))
      throw new Error(`room: item name "${item.name}" is not PascalCase.`);
    if (seen.has(item.name)) throw new Error(`room: item name "${item.name}" is used twice.`);
    seen.add(item.name);
  }
}
