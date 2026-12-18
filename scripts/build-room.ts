/**
 * `pnpm room:build`: builds src/room/assets/room.glb and room.meta.json from
 * assets-src/room/room.manifest.ts.
 *
 * 1. Generates every item (procedural generators and recolored kit models) and bakes palette
 *    colors and fake AO into vertex colors.
 * 2. Optimizes: dedup, flatten, join (static meshes per material), weld, prune, then meshopt
 *    (reorder, quantize, EXT_meshopt_compression). Interactive nodes keep their pivots.
 * 3. Checks the contract and the budgets, writes the GLB and the meta file.
 *
 * The output is deterministic: the same manifest always produces the same bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { defaultCamera, roomCavities, roomItems } from '../assets-src/room/room.manifest.ts';
import { Kit } from './lib/kit.ts';
import { buildRoomDocument, nameStaticNodes } from './lib/room-builder.ts';
import {
  budgetProblems,
  contractProblems,
  createRoomIO,
  moveInteractiveMeshesToChildren,
  passes,
  writeRoomMeta,
} from './lib/room-gltf.ts';

const ROOT = resolve(import.meta.dirname, '..');
const KIT_DIR = join(ROOT, 'assets-src/vendor/kenney-furniture-kit');
const GLB = join(ROOT, 'src/room/assets/room.glb');
const META = join(ROOT, 'src/room/assets/room.meta.json');
const LOG = '[room:build]';

const io = await createRoomIO();
const kit = new Kit(io, KIT_DIR);
const document = await buildRoomDocument({ items: roomItems, cavities: roomCavities, kit });

await document.transform(
  passes.dedup(),
  passes.flatten(),
  passes.join(true),
  passes.weld(),
  passes.prune(),
);
nameStaticNodes(document);
moveInteractiveMeshesToChildren(document);
await document.transform(passes.meshopt());

const problems = contractProblems(document);
if (problems.length > 0) {
  for (const problem of problems) console.error(`${LOG} ${problem}`);
  process.exit(1);
}

mkdirSync(dirname(GLB), { recursive: true });
const glb = await io.writeBinary(document);
writeFileSync(GLB, glb);
const meta = writeRoomMeta(GLB, META, document, defaultCamera);

const sha = createHash('sha256').update(glb).digest('hex').slice(0, 12);
console.log(`${LOG} kit models: ${kit.used.join(', ')}`);
console.log(
  `${LOG} ${relative(ROOT, GLB)}: ${(meta.bytes / 1024).toFixed(1)} KB, ${meta.triangles} triangles, ` +
    `${meta.materials} materials, ${meta.drawCalls} draw calls (sha256 ${sha})`,
);

const over = budgetProblems(meta);
for (const problem of over) console.error(`${LOG} ${problem}`);
if (over.length > 0) process.exit(1);
