// @vitest-environment node
/**
 * Checks room GLBs against the room contract (docs/room-contract.md): the committed
 * src/room/assets/room.glb with its meta file, and a small baked room built in memory.
 *
 * The rules follow `scene.extras.lighting`. Every room shares the names, the behaviors (checked
 * with the runtime's own parser), the pivots, the screen UVs and the scene budgets. A realtime
 * room (`pnpm room:build`) uses only the Matte, Glow and Sheer materials, has vertex colors on
 * every primitive and weighs at most 350 KB. A baked room (the GPU bake, docs/bake-gpu.md) carries
 * the light in base color textures on TEXCOORD_0, has no COLOR_0 on its baked meshes, keeps the
 * unlit and cloth meshes as they were, and weighs at most 1.5 MB.
 *
 * Rebuild with `pnpm room:build` when the manifest changes.
 */
import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, type Material, type Node, type Primitive } from '@gltf-transform/core';
import { KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoomIO, readRoomMeta, roomStats } from '../../scripts/lib/room-gltf.ts';
import {
  NODE_NAME_PATTERN,
  PRESS_KEY_CODES,
  ROOM_BEHAVIORS,
  ROOM_BUDGET,
  ROOM_CONTRACT_VERSION,
  ROOM_MATERIALS,
} from '../../src/room/contract.ts';
import { parseExtras } from '../../src/room/interaction/extras.ts';

const ASSETS = resolve(import.meta.dirname, '../../src/room/assets');
const GLB = join(ASSETS, 'room.glb');
const META = join(ASSETS, 'room.meta.json');

/** A room GLB as the checks see it: the parsed document and the file size in bytes. */
interface RoomFile {
  document: Document;
  bytes: number;
}

/** A contract check: the problems it found in the file, none when the file passes. */
type Check = (file: RoomFile) => string[];

const UNLIT = 'KHR_materials_unlit';

const extras = (node: Node) => node.getExtras() as Record<string, unknown>;
const sceneExtras = (document: Document) =>
  (document.getRoot().getDefaultScene()?.getExtras() ?? {}) as Record<string, unknown>;
const lightingOf = (file: RoomFile): unknown => sceneExtras(file.document).lighting;
const withBehavior = (document: Document, behavior?: string) =>
  document
    .getRoot()
    .listNodes()
    .filter((node) =>
      behavior === undefined
        ? extras(node).behavior !== undefined
        : extras(node).behavior === behavior,
    );

/** Every primitive in the file, with its mesh's name for the messages. */
function primitives(document: Document): Array<[string, Primitive]> {
  return document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives().map((p): [string, Primitive] => [mesh.getName(), p]));
}

// --- Checks for every room ----------------------------------------------------------------------

const COMMON_CHECKS: Record<string, Check> = {
  'declares its lighting mode and contract version on the scene': ({ document }) => {
    const { lighting, contract } = sceneExtras(document);
    const problems: string[] = [];
    if (lighting !== 'realtime' && lighting !== 'baked') {
      problems.push(`scene.extras.lighting is ${JSON.stringify(lighting)}`);
    }
    if (contract !== ROOM_CONTRACT_VERSION) {
      problems.push(`scene.extras.contract is ${JSON.stringify(contract)}`);
    }
    return problems;
  },

  'has exactly one focusScreen node, with its display size': ({ document }) => {
    const screens = withBehavior(document, 'focusScreen');
    const [screen] = screens;
    if (screens.length !== 1 || !screen) return [`${screens.length} focusScreen nodes`];
    const { width, height } = extras(screen);
    const size = [width, height].every((value) => typeof value === 'number' && value > 0);
    return size ? [] : [`${screen.getName()}: width and height must be positive numbers`];
  },

  'uses only known behaviors, with parameters of the right type': ({ document }) =>
    withBehavior(document)
      .filter((node) => parseExtras(extras(node), node.getName()) === null)
      .map((node) => `${node.getName()}: invalid behavior extras ${JSON.stringify(extras(node))}`),

  'gives every node a unique PascalCase name': ({ document }) => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const node of document.getRoot().listNodes()) {
      const name = node.getName();
      if (!NODE_NAME_PATTERN.test(name)) problems.push(`"${name}" is not PascalCase`);
      if (seen.has(name)) problems.push(`"${name}" is used more than once`);
      seen.add(name);
    }
    return problems;
  },

  'has one pressKey keycap per key code': ({ document }) => {
    const codes = withBehavior(document, 'pressKey')
      .map((node) => String(extras(node).code))
      .sort();
    const expected = [...PRESS_KEY_CODES].sort();
    return codes.join() === expected.join()
      ? []
      : [`pressKey codes ${codes.join(', ')}; expected ${expected.join(', ')}`];
  },

  'includes every behavior the room uses today': ({ document }) =>
    ROOM_BEHAVIORS.filter((behavior) => withBehavior(document, behavior).length === 0).map(
      (behavior) => `no ${behavior} node`,
    ),

  'keeps interactive pivots clean: unit scale, mesh on a child': ({ document }) =>
    withBehavior(document).flatMap((node) => {
      const problems: string[] = [];
      const name = node.getName();
      if (node.getScale().some((value) => value !== 1)) problems.push(`${name} is scaled`);
      if (node.getMesh()) problems.push(`${name} holds a mesh itself`);
      if (!node.listChildren().some((child) => child.getMesh())) {
        problems.push(`${name} has no mesh on a child`);
      }
      return problems;
    }),

  'keeps 0..1 UVs where the runtime maps a texture or a shader': ({ document }) => {
    const problems: string[] = [];
    for (const behavior of ['focusScreen', 'ledBoard', 'cloth']) {
      for (const node of withBehavior(document, behavior)) {
        const name = node.getName();
        const list = node.listChildren().flatMap((c) => c.getMesh()?.listPrimitives() ?? []);
        if (list.length === 0) problems.push(`${name} has no mesh`);
        for (const primitive of list) {
          const uv = primitive.getAttribute('TEXCOORD_0');
          if (!uv) {
            problems.push(`${name} has no TEXCOORD_0`);
            continue;
          }
          const values = [...uv.getMinNormalized([]), ...uv.getMaxNormalized([])];
          if (values.some((value) => value < 0 || value > 1))
            problems.push(`${name} UVs leave 0..1`);
        }
      }
    }
    return problems;
  },

  'stays within the scene budgets': ({ document }) => {
    const stats = roomStats(document);
    return (['triangles', 'materials', 'drawCalls'] as const)
      .filter((key) => stats[key] > ROOM_BUDGET[key])
      .map((key) => `${key} ${stats[key]} > ${ROOM_BUDGET[key]}`);
  },
};

// --- Realtime rules -----------------------------------------------------------------------------

const REALTIME_CHECKS: Record<string, Check> = {
  'uses only the Matte, Glow and Sheer materials': ({ document }) => {
    const names: string[] = Object.values(ROOM_MATERIALS);
    return document
      .getRoot()
      .listMaterials()
      .map((material) => material.getName())
      .filter((name) => !names.includes(name))
      .map((name) => `unexpected material "${name}"`);
  },

  'has vertex colors on every primitive': ({ document }) =>
    primitives(document)
      .filter(([, primitive]) => !primitive.getAttribute('COLOR_0'))
      .map(([mesh]) => `${mesh} has no COLOR_0`),

  'weighs at most 350 KB': ({ bytes }) =>
    bytes <= ROOM_BUDGET.bytes ? [] : [`${bytes} bytes > ${ROOM_BUDGET.bytes}`],
};

// --- Baked rules --------------------------------------------------------------------------------

/**
 * The materials a baked room keeps from the realtime one: the unlit ones (the screen, the LED
 * board, the backdrop, the lamp shade) and the curtain's, which the cloth shader replaces. Every
 * other material is baked.
 */
function keptMaterials(document: Document): Set<Material> {
  const kept = new Set<Material>();
  for (const material of document.getRoot().listMaterials()) {
    if (material.getExtension(UNLIT)) kept.add(material);
  }
  for (const node of withBehavior(document, 'cloth')) {
    node.traverse((child) => {
      for (const primitive of child.getMesh()?.listPrimitives() ?? []) {
        const material = primitive.getMaterial();
        if (material) kept.add(material);
      }
    });
  }
  return kept;
}

const BAKED_CHECKS: Record<string, Check> = {
  'gives every baked material a base color texture on TEXCOORD_0': ({ document }) => {
    const kept = keptMaterials(document);
    return document
      .getRoot()
      .listMaterials()
      .filter((material) => !kept.has(material))
      .flatMap((material) => {
        const name = material.getName();
        const info = material.getBaseColorTextureInfo();
        if (!material.getBaseColorTexture() || !info) return [`${name} has no base color texture`];
        const texCoord = info.getTexCoord();
        return texCoord === 0 ? [] : [`${name} maps its texture on TEXCOORD_${texCoord}`];
      });
  },

  'puts TEXCOORD_0 and no COLOR_0 on every baked mesh': ({ document }) => {
    const kept = keptMaterials(document);
    return primitives(document).flatMap(([mesh, primitive]) => {
      const material = primitive.getMaterial();
      if (material && kept.has(material)) return [];
      const problems: string[] = [];
      if (!material) problems.push(`${mesh} has no material`);
      if (!primitive.getAttribute('TEXCOORD_0')) problems.push(`${mesh} has no TEXCOORD_0`);
      // The runtime keeps vertex colors, so they would darken the bake a second time.
      if (primitive.getAttribute('COLOR_0')) problems.push(`${mesh} has COLOR_0`);
      return problems;
    });
  },

  'keeps vertex colors on the unlit and cloth meshes': ({ document }) => {
    const kept = keptMaterials(document);
    return primitives(document)
      .filter(([, primitive]) => {
        const material = primitive.getMaterial();
        return material !== null && kept.has(material) && !primitive.getAttribute('COLOR_0');
      })
      .map(([mesh]) => `${mesh} has no COLOR_0`);
  },

  'weighs at most 1.5 MB': ({ bytes }) =>
    bytes <= ROOM_BUDGET.bakedBytes ? [] : [`${bytes} bytes > ${ROOM_BUDGET.bakedBytes}`],
};

/** The checks for a lighting mode: the common ones, then the mode's own. */
function checksFor(lighting: unknown): Record<string, Check> {
  return { ...COMMON_CHECKS, ...(lighting === 'baked' ? BAKED_CHECKS : REALTIME_CHECKS) };
}

/** Every problem the file has, for its lighting mode. */
function contractProblems(file: RoomFile): string[] {
  return Object.values(checksFor(lightingOf(file))).flatMap((check) => check(file));
}

// --- The committed room -------------------------------------------------------------------------

const io = await createRoomIO();
const committed: RoomFile = { document: await io.read(GLB), bytes: statSync(GLB).size };
const committedLighting = lightingOf(committed);

describe(`room.glb (lighting: ${JSON.stringify(committedLighting)})`, () => {
  for (const [name, check] of Object.entries(checksFor(committedLighting))) {
    it(name, () => {
      expect(check(committed)).toEqual([]);
    });
  }
});

describe('room.meta.json', () => {
  it('matches the GLB', () => {
    const meta = readRoomMeta(META);
    expect(meta.bytes).toBe(committed.bytes);
    expect({
      triangles: meta.triangles,
      materials: meta.materials,
      drawCalls: meta.drawCalls,
    }).toEqual(roomStats(committed.document));
    expect(meta.lighting).toBe(committedLighting);
    expect(meta.contract).toBe(sceneExtras(committed.document).contract);
  });

  it('carries a camera pose', () => {
    const { camera } = readRoomMeta(META);
    expect(camera.position).toHaveLength(3);
    expect(camera.target).toHaveLength(3);
    expect(camera.fov).toBeGreaterThan(0);
  });
});

describe('the chair', () => {
  // The room's corner is at the origin, the window wall is x = 0 and the desk runs along z < 1.
  // Facing the desk means facing -Z, and the swivel must never swing the seat toward the window
  // wall (-X) or the corner (-X and -Z), at rest or at either end of its sway.
  it('faces the desk across its whole swivel', () => {
    const chair = committed.document
      .getRoot()
      .listNodes()
      .find((node) => node.getName() === 'Chair');
    expect(chair).toBeDefined();
    if (!chair) return;
    const maxAngle = extras(chair).maxAngle;
    expect(typeof maxAngle).toBe('number');
    const rest = new Quaternion();
    new Matrix4().fromArray(chair.getWorldMatrix()).decompose(new Vector3(), rest, new Vector3());
    const up = new Vector3(0, 1, 0);
    for (const angle of [-(maxAngle as number), 0, maxAngle as number]) {
      // The same turn the swivel behavior applies: the rest pose, then a yaw around local +Y.
      const pose = rest.clone().multiply(new Quaternion().setFromAxisAngle(up, angle));
      const forward = new Vector3(0, 0, 1).applyQuaternion(pose);
      expect(forward.z, `forward ${forward.toArray()} at ${angle}`).toBeLessThanOrEqual(-0.85);
      expect(forward.x, `forward ${forward.toArray()} at ${angle}`).toBeGreaterThanOrEqual(0);
    }
  });
});

// --- A baked room, built in memory --------------------------------------------------------------

/** A 1×1 PNG: stands in for a baked atlas. */
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

/**
 * A minimal baked room that follows the contract, shaped like a `pnpm room:optimize` output: a
 * baked static mesh, the unlit lamp shade, and one interactive node per behavior with its mesh on
 * a `<Name>Mesh` child. Baked meshes use the `BakedRoom` material (texture, UVs, no vertex
 * colors); the screen, LED board and backdrop stay unlit `Glow`, and the curtain stays `Sheer`.
 * Each mesh is one triangle.
 */
function bakedRoom(): Document {
  const document = new Document();
  const buffer = document.createBuffer();
  const accessor = (type: 'VEC2' | 'VEC3', values: number[]) =>
    document.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);
  const unlit = document.createExtension(KHRMaterialsUnlit);

  const atlas = document.createTexture('BakedRoom').setImage(PNG).setMimeType('image/png');
  const baked = document
    .createMaterial('BakedRoom')
    .setBaseColorTexture(atlas)
    .setMetallicFactor(0)
    .setRoughnessFactor(1);
  const glow = document.createMaterial('Glow').setExtension(UNLIT, unlit.createUnlit());
  const sheer = document
    .createMaterial('Sheer')
    .setAlphaMode('BLEND')
    .setDoubleSided(true)
    .setBaseColorFactor([1, 1, 1, 0.72]);

  const mesh = (name: string, material: Material) => {
    const primitive = document
      .createPrimitive()
      .setMaterial(material)
      .setAttribute('POSITION', accessor('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0]))
      .setAttribute('TEXCOORD_0', accessor('VEC2', [0, 0, 1, 0, 0, 1]));
    if (material !== baked) {
      primitive.setAttribute('COLOR_0', accessor('VEC3', [1, 1, 1, 1, 1, 1, 1, 1, 1]));
    }
    return document.createMesh(name).addPrimitive(primitive);
  };

  const scene = document
    .createScene('Room')
    .setExtras({ lighting: 'baked', contract: ROOM_CONTRACT_VERSION });
  document.getRoot().setDefaultScene(scene);
  scene.addChild(document.createNode('StaticBaked').setMesh(mesh('StaticBaked', baked)));
  scene.addChild(document.createNode('StaticGlow').setMesh(mesh('StaticGlow', glow)));

  const opening = { center: [0, 1.6, 1.55], size: [1.8, 1.3], normal: [1, 0, 0] };
  const interactive: Array<[string, Record<string, unknown>, Material]> = [
    ['Screen', { behavior: 'focusScreen', width: 0.52, height: 0.3 }, glow],
    ['KeyControlLeft', { behavior: 'pressKey', code: 'ControlLeft', travel: 0.0035 }, baked],
    ['KeyC', { behavior: 'pressKey', code: 'KeyC', travel: 0.0035 }, baked],
    ['KeyV', { behavior: 'pressKey', code: 'KeyV', travel: 0.0035 }, baked],
    ['Mug', { behavior: 'hoverScale', scale: 1.12 }, baked],
    ['Chair', { behavior: 'swivel', maxAngle: 0.5 }, baked],
    ['LedScreen', { behavior: 'ledBoard', columns: 32, rows: 16 }, glow],
    ['Curtain', { behavior: 'cloth', columns: 8, rows: 12 }, sheer],
    ['Radio', { behavior: 'toggleMusic', label: 'Radio' }, baked],
    ['Backdrop', { behavior: 'backdrop', opening }, glow],
  ];
  for (const [name, behaviorExtras, material] of interactive) {
    const child = document.createNode(`${name}Mesh`).setMesh(mesh(`${name}Mesh`, material));
    scene.addChild(document.createNode(name).setExtras(behaviorExtras).addChild(child));
  }
  return document;
}

/** Writes the document as a GLB and reads it back, as the committed file is read. */
async function writeAndRead(document: Document): Promise<RoomFile> {
  const glb = await io.writeBinary(document);
  return { document: await io.readBinary(glb), bytes: glb.byteLength };
}

function nodeNamed(document: Document, name: string): Node {
  const node = document
    .getRoot()
    .listNodes()
    .find((candidate) => candidate.getName() === name);
  if (!node) throw new Error(`No node ${name}`);
  return node;
}

function primitiveOf(document: Document, nodeName: string): Primitive {
  const primitive = nodeNamed(document, nodeName).getMesh()?.listPrimitives()[0];
  if (!primitive) throw new Error(`No primitive on ${nodeName}`);
  return primitive;
}

describe('a baked room (built in memory)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes the contract with the baked rules', async () => {
    const file = await writeAndRead(bakedRoom());
    expect(lightingOf(file)).toBe('baked');
    expect(Object.keys(checksFor(lightingOf(file)))).toEqual(
      expect.arrayContaining(Object.keys(BAKED_CHECKS)),
    );
    expect(contractProblems(file)).toEqual([]);
  });

  it('would fail the realtime rules, which therefore do not apply to it', async () => {
    const file = await writeAndRead(bakedRoom());
    const realtime = Object.values(REALTIME_CHECKS).flatMap((check) => check(file));
    expect(realtime).toEqual(
      expect.arrayContaining(['unexpected material "BakedRoom"', 'ChairMesh has no COLOR_0']),
    );
  });

  it('rejects vertex colors on a baked mesh', async () => {
    const document = bakedRoom();
    const colors = document
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array(9).fill(1))
      .setBuffer(document.getRoot().listBuffers()[0] ?? null);
    primitiveOf(document, 'ChairMesh').setAttribute('COLOR_0', colors);
    expect(contractProblems(await writeAndRead(document))).toEqual(['ChairMesh has COLOR_0']);
  });

  it('rejects a baked material without a texture and a baked mesh without TEXCOORD_0', async () => {
    const document = bakedRoom();
    const bare = document.createMaterial('BakedProps');
    primitiveOf(document, 'MugMesh').setMaterial(bare).setAttribute('TEXCOORD_0', null);
    expect(contractProblems(await writeAndRead(document))).toEqual([
      'BakedProps has no base color texture',
      'MugMesh has no TEXCOORD_0',
    ]);
  });

  it('rejects a cloth or unlit mesh without vertex colors', async () => {
    const document = bakedRoom();
    primitiveOf(document, 'CurtainMesh').setAttribute('COLOR_0', null);
    expect(contractProblems(await writeAndRead(document))).toEqual(['CurtainMesh has no COLOR_0']);
  });

  it('allows 1.5 MB, not more', () => {
    const document = bakedRoom();
    expect(contractProblems({ document, bytes: ROOM_BUDGET.bakedBytes })).toEqual([]);
    expect(contractProblems({ document, bytes: ROOM_BUDGET.bakedBytes + 1 })).toEqual([
      `${ROOM_BUDGET.bakedBytes + 1} bytes > ${ROOM_BUDGET.bakedBytes}`,
    ]);
  });

  it('still enforces names and behaviors', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const document = bakedRoom();
    nodeNamed(document, 'Mug').setName('Chair');
    nodeNamed(document, 'KeyV').setExtras({ behavior: 'pressKey', code: 'KeyV', travel: '3 mm' });
    nodeNamed(document, 'Radio').setExtras({ behavior: 'playMusic' });
    expect(contractProblems(await writeAndRead(document))).toEqual(
      expect.arrayContaining([
        'KeyV: invalid behavior extras {"behavior":"pressKey","code":"KeyV","travel":"3 mm"}',
        'Radio: invalid behavior extras {"behavior":"playMusic"}',
        '"Chair" is used more than once',
        'no toggleMusic node',
      ]),
    );
  });
});
