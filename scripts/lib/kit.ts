/**
 * Reads models from the vendored Kenney Furniture Kit (CC0, see CREDITS.md) and turns them into
 * room parts: node transforms baked in, re-anchored at the base center, and every kit material
 * replaced by a palette color in the vertex colors. Kit normals and UVs are dropped.
 */
import { join } from 'node:path';
import type { NodeIO } from '@gltf-transform/core';
import { Matrix4, Vector3 } from 'three';
import {
  mix,
  PartBuilder,
  place,
  rgb,
  texturedQuad,
} from '../../assets-src/room/generators/shapes.ts';
import type { KitFaceSource, KitModel, KitSource, Part } from '../../assets-src/room/types.ts';

interface KitMesh {
  material: string;
  /** Anchored positions: base center at the origin. */
  positions: Vector3[];
  indices: number[];
}

export class Kit {
  private readonly cache = new Map<KitModel, Promise<KitMesh[]>>();
  private readonly io: NodeIO;
  private readonly dir: string;

  constructor(io: NodeIO, dir: string) {
    this.io = io;
    this.dir = dir;
  }

  /** Files read so far, for the build log. */
  get used(): KitModel[] {
    return [...this.cache.keys()].sort();
  }

  private load(model: KitModel): Promise<KitMesh[]> {
    let pending = this.cache.get(model);
    if (!pending) {
      pending = this.read(model);
      this.cache.set(model, pending);
    }
    return pending;
  }

  private async read(model: KitModel): Promise<KitMesh[]> {
    const document = await this.io.read(join(this.dir, `${model}.glb`));
    const meshes: KitMesh[] = [];
    const scene = document.getRoot().getDefaultScene() ?? document.getRoot().listScenes()[0];
    if (!scene) throw new Error(`kit: ${model}.glb has no scene.`);
    scene.traverse((node) => {
      const mesh = node.getMesh();
      if (!mesh) return;
      const matrix = new Matrix4().fromArray(node.getWorldMatrix());
      for (const primitive of mesh.listPrimitives()) {
        const position = primitive.getAttribute('POSITION');
        const index = primitive.getIndices();
        if (!position || !index) throw new Error(`kit: ${model}.glb has a non-indexed primitive.`);
        const element = [0, 0, 0];
        const positions = Array.from({ length: position.getCount() }, (_, i) => {
          position.getElement(i, element);
          return new Vector3(element[0], element[1], element[2]).applyMatrix4(matrix);
        });
        const indices = Array.from({ length: index.getCount() }, (_, i) => index.getScalar(i));
        meshes.push({ material: primitive.getMaterial()?.getName() ?? '', positions, indices });
      }
    });
    // Anchor: base center, using only the vertices that triangles reference.
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const mesh of meshes) {
      for (const i of mesh.indices) {
        const p = mesh.positions[i];
        if (p) {
          min.min(p);
          max.max(p);
        }
      }
    }
    const offset = new Vector3(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2);
    for (const mesh of meshes) for (const p of mesh.positions) p.add(offset);
    return meshes;
  }

  /** The model as a recolored part. */
  async part(source: KitSource): Promise<Part> {
    const meshes = await this.load(source.model);
    const part = new PartBuilder();
    for (const mesh of meshes) {
      if (source.omit?.includes(mesh.material)) continue;
      const colorName = source.colors[mesh.material];
      if (!colorName) {
        throw new Error(
          `kit: ${source.model} uses material "${mesh.material}" with no palette color.`,
        );
      }
      const color = rgb(colorName);
      const target = part.slot(source.glow?.includes(mesh.material) ? 'glow' : 'matte');
      const ids = mesh.positions.map((p) => target.vertex(p, color));
      for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
        const [a, b, c] = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
        const [ia, ib, ic] = [ids[a ?? -1], ids[b ?? -1], ids[c ?? -1]];
        if (ia !== undefined && ib !== undefined && ic !== undefined) target.triangle(ia, ib, ic);
      }
    }
    return part.build();
  }

  /**
   * One flat quad of the model, rebuilt as a centered plane with UVs. Returns the plane (in its
   * own frame: XY plane, facing +Z) and the frame's placement in the model's anchored space.
   */
  async face(
    source: KitFaceSource,
  ): Promise<{ part: Part; frame: Matrix4; width: number; height: number }> {
    const meshes = await this.load(source.model);
    const mesh = meshes.find((m) => m.material === source.material);
    if (!mesh) throw new Error(`kit: ${source.model} has no material "${source.material}".`);
    const used = [...new Set(mesh.indices)]
      .map((i) => mesh.positions[i])
      .filter((p) => p !== undefined);
    const [i0, i1, i2] = mesh.indices;
    const [a, b, c] = [
      mesh.positions[i0 ?? -1],
      mesh.positions[i1 ?? -1],
      mesh.positions[i2 ?? -1],
    ];
    if (used.length !== 4 || !a || !b || !c) {
      throw new Error(`kit: ${source.model}/${source.material} is not a single quad.`);
    }
    const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize();
    if (normal.z < 0) normal.negate();
    const right = new Vector3(1, 0, 0).projectOnPlane(normal).normalize();
    const up = new Vector3().crossVectors(normal, right);
    const center = used.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(used.length);
    const along = (axis: Vector3) => used.map((p) => p.clone().sub(center).dot(axis));
    const width = Math.max(...along(right)) - Math.min(...along(right));
    const height = Math.max(...along(up)) - Math.min(...along(up));
    const frame = new Matrix4()
      .makeBasis(right, up, normal)
      .setPosition(center.clone().addScaledVector(normal, source.lift));
    const part = new PartBuilder();
    const [top, bottom] = [rgb(source.colors[0]), rgb(source.colors[1])];
    texturedQuad(part.slot('glow'), width, height, place(), (_u, v) => mix(top, bottom, v));
    return { part: part.build(), frame, width, height };
  }
}
