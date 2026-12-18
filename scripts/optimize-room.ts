/**
 * `pnpm room:optimize <in.glb> [out.glb]`: prepares a room GLB exported from Blender (for example
 * with baked lighting, see docs/room-contract.md) for the site, then writes room.meta.json next to
 * the output. The default output is src/room/assets/room.glb.
 *
 * Passes: dedup; join static meshes that share a material (interactive subtrees are left alone);
 * weld; prune (keeps UVs and anything with extras); textures to WebP, at most 2048 px, with
 * sharp; interactive meshes moved to `<Name>Mesh` children so quantization keeps their pivots;
 * meshopt (reorder, quantize, EXT_meshopt_compression).
 *
 * `flatten` is skipped on purpose: a Blender scene may parent meshes under an interactive empty,
 * and flattening would detach them from it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import { defaultCamera } from '../assets-src/room/camera.ts';
import {
  budgetProblems,
  contractProblems,
  createRoomIO,
  moveInteractiveMeshesToChildren,
  passes,
  sceneCamera,
  writeRoomMeta,
} from './lib/room-gltf.ts';

const ROOT = resolve(import.meta.dirname, '..');
/** Repository-relative when inside it, absolute otherwise. */
const show = (path: string) => (path.startsWith(`${ROOT}/`) ? relative(ROOT, path) : path);
const LOG = '[room:optimize]';
const [input, output] = process.argv.slice(2);
if (!input) {
  console.error(`${LOG} usage: pnpm room:optimize <in.glb> [out.glb]`);
  process.exit(1);
}
const inPath = resolve(input);
const outPath = resolve(output ?? join(ROOT, 'src/room/assets/room.glb'));

const io = await createRoomIO();
const document = await io.read(inPath);
const before = contractProblems(document);
if (before.length > 0) {
  for (const problem of before) console.error(`${LOG} ${problem}`);
  process.exit(1);
}

await document.transform(
  passes.dedup(),
  passes.join(false),
  passes.weld(),
  passes.prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 88 }),
);
moveInteractiveMeshesToChildren(document);
await document.transform(passes.meshopt());

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, await io.writeBinary(document));
const meta = writeRoomMeta(
  outPath,
  join(dirname(outPath), 'room.meta.json'),
  document,
  sceneCamera(document) ?? defaultCamera,
);
console.log(`${LOG} ${show(outPath)}: ${JSON.stringify(meta)}`);
const over = budgetProblems(meta);
for (const problem of over) console.error(`${LOG} ${problem}`);
if (over.length > 0) process.exit(1);
