/**
 * `pnpm room:meta [path/to/room.glb]`: rewrites room.meta.json next to the GLB (default:
 * src/room/assets/room.glb) from the file itself: size, triangles, materials, draw calls, lighting
 * mode and contract version. The camera pose comes from `scene.extras.camera` when the GLB has
 * one, else from assets-src/room/camera.ts.
 *
 * Fails when the GLB breaks the room contract. Over-budget numbers are reported as warnings.
 */
import { dirname, join, relative, resolve } from 'node:path';
import { defaultCamera } from '../assets-src/room/camera.ts';
import {
  budgetProblems,
  contractProblems,
  createRoomIO,
  sceneCamera,
  writeRoomMeta,
} from './lib/room-gltf.ts';

const ROOT = resolve(import.meta.dirname, '..');
/** Repository-relative when inside it, absolute otherwise. */
const show = (path: string) => (path.startsWith(`${ROOT}/`) ? relative(ROOT, path) : path);
const LOG = '[room:meta]';
const glbPath = resolve(process.argv[2] ?? join(ROOT, 'src/room/assets/room.glb'));
const metaPath = join(dirname(glbPath), 'room.meta.json');

const io = await createRoomIO();
const document = await io.read(glbPath);
const problems = contractProblems(document);
if (problems.length > 0) {
  for (const problem of problems) console.error(`${LOG} ${problem}`);
  process.exit(1);
}
const meta = writeRoomMeta(glbPath, metaPath, document, sceneCamera(document) ?? defaultCamera);
console.log(`${LOG} ${show(metaPath)}: ${JSON.stringify(meta)}`);
for (const problem of budgetProblems(meta)) console.warn(`${LOG} ${problem}`);
