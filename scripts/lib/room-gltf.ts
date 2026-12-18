/**
 * glTF plumbing shared by the room scripts and the contract test: the I/O setup (meshopt codecs),
 * scene statistics, the optimization passes and room.meta.json.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { type Document, Logger, type Node, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import {
  type CameraPose,
  isRoomBehavior,
  type LightingMode,
  ROOM_BUDGET,
  ROOM_CONTRACT_VERSION,
  type RoomMeta,
} from '../../src/room/contract.ts';

export async function createRoomIO(): Promise<NodeIO> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  return new NodeIO()
    .setLogger(quietLogger)
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });
}

/** Warnings and errors only: the transforms log every pruned property at the default level. */
export const quietLogger = new Logger(Logger.Verbosity.WARN);

export function hasBehavior(node: Node): boolean {
  const extras = node.getExtras() as { behavior?: unknown };
  return extras.behavior !== undefined;
}

/** Whether the node or one of its ancestors carries a behavior. */
export function inInteractiveSubtree(node: Node): boolean {
  for (let current: Node | null = node; current; current = current.getParentNode()) {
    if (hasBehavior(current)) return true;
  }
  return false;
}

export interface RoomStats {
  triangles: number;
  materials: number;
  drawCalls: number;
}

/** Counts what the default scene renders: one draw call per primitive per mesh instance. */
export function roomStats(document: Document): RoomStats {
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  let triangles = 0;
  let drawCalls = 0;
  scene?.traverse((node) => {
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      drawCalls++;
      const count =
        primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0;
      if (primitive.getMode() === 4) triangles += count / 3;
    }
  });
  return { triangles, materials: root.listMaterials().length, drawCalls };
}

/**
 * Keeps interactive pivots intact through quantization: `quantize` folds a dequantization offset
 * and scale into the transform of each node that holds a mesh, which would move a pivot node's
 * origin. So every interactive node hands its mesh to a child named `<Name>Mesh`, and the
 * correction lands on the child.
 */
export function moveInteractiveMeshesToChildren(document: Document): void {
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || !hasBehavior(node)) continue;
    const child = document.createNode(`${node.getName()}Mesh`).setMesh(mesh);
    node.setMesh(null).addChild(child);
  }
}

/** Optimization passes shared by both pipelines; the caller adds the pipeline-specific ones. */
export const passes = {
  dedup: () => dedup(),
  /** Only for generated GLBs, whose scene is flat by construction (it would break subtrees). */
  flatten: () => flatten(),
  /** Merges static meshes that share a material; interactive subtrees are left alone. */
  join: (keepNamed: boolean) => join({ keepNamed, filter: (node) => !inInteractiveSubtree(node) }),
  weld: () => weld(),
  /** Keep UVs (the screens and the curtain have no texture yet) and anything with extras. */
  prune: () => prune({ keepAttributes: true, keepExtras: true, keepLeaves: false }),
  /** Runs reorder and quantize, then marks the file for EXT_meshopt_compression on write. */
  meshopt: () => meshopt({ encoder: MeshoptEncoder, level: 'high' }),
};

export function sceneExtras(document: Document): {
  lighting?: unknown;
  contract?: unknown;
  camera?: unknown;
} {
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  return (scene?.getExtras() ?? {}) as { lighting?: unknown; contract?: unknown; camera?: unknown };
}

/** Problems with the contract that no build should ship. Empty when the document is valid. */
export function contractProblems(document: Document): string[] {
  const problems: string[] = [];
  const extras = sceneExtras(document);
  if (extras.lighting !== 'realtime' && extras.lighting !== 'baked') {
    problems.push(
      `scene.extras.lighting must be "realtime" or "baked", got ${JSON.stringify(extras.lighting)}.`,
    );
  }
  if (extras.contract !== ROOM_CONTRACT_VERSION) {
    problems.push(
      `scene.extras.contract must be ${ROOM_CONTRACT_VERSION}, got ${JSON.stringify(extras.contract)}.`,
    );
  }
  const names = new Map<string, number>();
  let screens = 0;
  for (const node of document.getRoot().listNodes()) {
    const name = node.getName();
    if (name) names.set(name, (names.get(name) ?? 0) + 1);
    const behavior = (node.getExtras() as { behavior?: unknown }).behavior;
    if (behavior === undefined) continue;
    if (!isRoomBehavior(behavior))
      problems.push(`Node "${name}" has unknown behavior ${JSON.stringify(behavior)}.`);
    if (behavior === 'focusScreen') screens++;
  }
  for (const [name, count] of names)
    if (count > 1) problems.push(`Node name "${name}" is used ${count} times.`);
  if (screens !== 1) problems.push(`Expected exactly one focusScreen node, found ${screens}.`);
  return problems;
}

/** `scene.extras.camera` when it is a valid pose (a Blender export may set one), else null. */
export function sceneCamera(document: Document): CameraPose | null {
  const camera = sceneExtras(document).camera as Partial<CameraPose> | undefined;
  const isVec3 = (v: unknown): v is [number, number, number] =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number');
  if (
    !camera ||
    !isVec3(camera.position) ||
    !isVec3(camera.target) ||
    typeof camera.fov !== 'number'
  ) {
    return null;
  }
  return { position: camera.position, target: camera.target, fov: camera.fov };
}

/** Budget problems for the file's lighting mode. */
export function budgetProblems(meta: RoomMeta): string[] {
  const bytes = meta.lighting === 'baked' ? ROOM_BUDGET.bakedBytes : ROOM_BUDGET.bytes;
  const checks = [
    ['bytes', meta.bytes, bytes],
    ['triangles', meta.triangles, ROOM_BUDGET.triangles],
    ['materials', meta.materials, ROOM_BUDGET.materials],
    ['drawCalls', meta.drawCalls, ROOM_BUDGET.drawCalls],
  ] as const;
  return checks
    .filter(([, value, budget]) => value > budget)
    .map(([name, value, budget]) => `over budget: ${name} ${value} > ${budget}`);
}

export function writeRoomMeta(
  glbPath: string,
  metaPath: string,
  document: Document,
  camera: CameraPose,
): RoomMeta {
  const extras = sceneExtras(document);
  const meta: RoomMeta = {
    bytes: statSync(glbPath).size,
    ...roomStats(document),
    lighting: (extras.lighting as LightingMode | undefined) ?? 'realtime',
    contract: typeof extras.contract === 'number' ? extras.contract : ROOM_CONTRACT_VERSION,
    camera,
  };
  writeFileSync(metaPath, `${formatJson(meta)}\n`);
  return meta;
}

export function readRoomMeta(metaPath: string): RoomMeta {
  return JSON.parse(readFileSync(metaPath, 'utf8')) as RoomMeta;
}

/** JSON laid out the way Biome formats it: objects expanded, short arrays of scalars inline. */
export function formatJson(value: unknown, indent = ''): string {
  if (Array.isArray(value)) {
    if (value.every((item) => item === null || typeof item !== 'object')) {
      return `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
    }
    const inner = `${indent}  `;
    return `[\n${value.map((item) => `${inner}${formatJson(item, inner)}`).join(',\n')}\n${indent}]`;
  }
  if (value && typeof value === 'object') {
    const inner = `${indent}  `;
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    return `{\n${entries.map(([key, item]) => `${inner}${JSON.stringify(key)}: ${formatJson(item, inner)}`).join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}
