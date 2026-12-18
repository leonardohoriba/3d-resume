/**
 * `pnpm room:export-for-blender [--normals] [in.glb] [out.glb]`: writes a copy of the room GLB
 * that Blender's glTF importer opens cleanly, as the starting point of the GPU bake
 * (docs/bake-gpu.md). The default input is src/room/assets/room.glb and the default output
 * assets-src/room/export/room-for-blender.glb, a git-ignored working folder.
 *
 * The site's GLB is packed for the web: EXT_meshopt_compression, which Blender's importer reads
 * only from Blender 5.2, and KHR_mesh_quantization, whose dequantization offset and scale sit on
 * the mesh nodes and would turn into odd object scales in Blender. This copy:
 *
 * - drops meshopt compression and dequantizes every attribute to float;
 * - gives every mesh node its own mesh and applies the node's transform to the vertices, so mesh
 *   objects import with unit scale (even lightmap texel density). Interactive nodes hold no mesh
 *   (docs/room-contract.md), so their pivots and transforms stay as they are;
 * - keeps node names, node extras, `scene.extras`, materials (with KHR_materials_unlit), vertex
 *   colors, the screen and curtain UVs, and the welded vertices.
 *
 * Normals: by default the copy has none, like the site's GLB. Blender's importer shades a
 * primitive without NORMAL flat (4.2 to 5.2), and the welded mesh stays connected, which keeps
 * lightmap UV islands whole. `--normals` writes flat normals instead; flat normals split every
 * crease, which turns the room's 620 connected pieces into about 7,300, so use it only for an
 * importer that needs normals.
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { type Document, type Node, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { clearNodeTransform, dequantize, normals, weld } from '@gltf-transform/functions';
import { contractProblems, createRoomIO, passes, quietLogger, roomStats } from './lib/room-gltf.ts';

const ROOT = resolve(import.meta.dirname, '..');
/** Repository-relative when inside it, absolute otherwise. */
const show = (path: string) => (path.startsWith(`${ROOT}/`) ? relative(ROOT, path) : path);
const LOG = '[room:export-for-blender]';
const USAGE = 'usage: pnpm room:export-for-blender [--normals] [in.glb] [out.glb]';
/** Extensions Blender cannot read (meshopt before 5.2) or that this copy undoes. */
const WEB_ONLY = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
const FLOAT = 5126;

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const withNormals = args.includes('--normals');
const paths = args.filter((arg) => arg !== '--normals');
if (paths.length > 2 || paths.some((arg) => arg.startsWith('-'))) {
  console.error(`${LOG} ${USAGE}`);
  process.exit(1);
}
const inPath = resolve(paths[0] ?? join(ROOT, 'src/room/assets/room.glb'));
const outPath = resolve(paths[1] ?? join(ROOT, 'assets-src/room/export/room-for-blender.glb'));

/** Gives each node that shares a mesh with an earlier node its own copy. */
function unshareMeshes(document: Document): number {
  let copies = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    const owners = mesh
      .listParents()
      .filter((parent): parent is Node => parent.propertyType === 'Node');
    for (const node of owners.slice(1)) {
      node.setMesh(mesh.clone());
      copies++;
    }
  }
  return copies;
}

function vertexCount(document: Document): number {
  let count = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      count += primitive.getAttribute('POSITION')?.getCount() ?? 0;
    }
  }
  return count;
}

const io = await createRoomIO();
const document = await io.read(inPath);
const problems = contractProblems(document);
if (problems.length > 0) {
  for (const problem of problems) console.error(`${LOG} ${problem}`);
  process.exit(1);
}
const before = { ...roomStats(document), vertices: vertexCount(document) };

await document.transform(dequantize());
const copies = unshareMeshes(document);
for (const node of document.getRoot().listNodes()) {
  // Interactive nodes have no mesh, so only the quantization transforms of mesh nodes are cleared.
  if (node.getMesh()) clearNodeTransform(node);
}
if (withNormals) await document.transform(normals({ overwrite: true }), weld());
await document.transform(passes.prune());
for (const name of WEB_ONLY) document.disposeExtension(name);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, await io.writeBinary(document));

// Read the file back without the meshopt decoder: it must open with a plain glTF reader.
const plainIO = new NodeIO().setLogger(quietLogger).registerExtensions(ALL_EXTENSIONS);
const { json } = await plainIO.readAsJSON(outPath);
const check = await plainIO.read(outPath);
const failures = [
  ...WEB_ONLY.filter((name) => json.extensionsUsed?.includes(name)).map(
    (name) => `the output still uses ${name}.`,
  ),
  ...contractProblems(check),
];
for (const mesh of check.getRoot().listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    if (primitive.getAttribute('POSITION')?.getComponentType() !== FLOAT) {
      failures.push(`mesh "${mesh.getName()}" has non-float positions.`);
    }
    if (withNormals !== (primitive.getAttribute('NORMAL') !== null)) {
      failures.push(`mesh "${mesh.getName()}" ${withNormals ? 'lacks' : 'has'} NORMAL.`);
    }
  }
}
for (const node of check.getRoot().listNodes()) {
  const scale = node.getScale();
  if (node.getMesh() && scale.some((value) => Math.abs(value - 1) > 1e-6)) {
    failures.push(`mesh node "${node.getName()}" has scale ${scale.join(', ')}.`);
  }
}
if (failures.length > 0) {
  for (const failure of failures) console.error(`${LOG} ${failure}`);
  process.exit(1);
}

const after = { ...roomStats(check), vertices: vertexCount(check) };
const kb = (statSync(outPath).size / 1024).toFixed(1);
console.log(
  `${LOG} ${show(outPath)}: ${kb} KB, ${check.getRoot().listNodes().length} nodes, ` +
    `${after.triangles} triangles, ${after.vertices} vertices (was ${before.vertices}), ` +
    `${after.materials} materials, ${after.drawCalls} primitives, ` +
    (withNormals ? 'flat normals' : 'no normals (Blender shades them flat)') +
    (copies > 0 ? `, ${copies} shared meshes copied` : ''),
);
console.log(`${LOG} extensions: ${(json.extensionsUsed ?? []).join(', ') || 'none'}`);
console.log(`${LOG} scene.extras: ${JSON.stringify(json.scenes?.[json.scene ?? 0]?.extras ?? {})}`);
