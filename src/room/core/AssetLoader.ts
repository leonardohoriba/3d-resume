/**
 * Loads room.glb with real progress. The loader reports three stages:
 *
 * - `engine`: the room chunk (three.js and this code) has loaded. `createRoom` reports it.
 * - `assets`: the GLB bytes, read from the response stream and measured against
 *   `room.meta.json`'s `bytes`.
 * - `compile`: parsing the GLB, preparing the materials and compiling the shaders.
 */

import type { Camera, Object3D, Scene, WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type LoadStage = 'engine' | 'assets' | 'compile';

export const LOAD_STAGES: readonly LoadStage[] = ['engine', 'assets', 'compile'];

export interface LoadProgress {
  stage: LoadStage;
  /** Progress within the stage, 0 to 1. */
  value: number;
}

export type ProgressCallback = (progress: LoadProgress) => void;

/**
 * Reads a response body to the end, calling `onProgress` with the fraction of `expectedBytes`
 * received. The fraction never reaches 1 before the stream ends and never exceeds it.
 */
export async function readWithProgress(
  response: Response,
  expectedBytes: number,
  onProgress: (fraction: number) => void,
): Promise<ArrayBuffer> {
  if (!response.ok) throw new Error(`room.glb: HTTP ${response.status}`);
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = await response.arrayBuffer();
    onProgress(1);
    return buffer;
  }

  let buffer = new Uint8Array(Math.max(expectedBytes, 1));
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.byteLength > buffer.byteLength) {
      // The file is larger than room.meta.json says (a stale meta): grow and carry on.
      const grown = new Uint8Array(Math.max(buffer.byteLength * 2, received + value.byteLength));
      grown.set(buffer.subarray(0, received));
      buffer = grown;
    }
    buffer.set(value, received);
    received += value.byteLength;
    onProgress(Math.min(received / Math.max(expectedBytes, received), 0.999));
  }
  onProgress(1);
  return buffer.buffer.slice(0, received);
}

export interface LoadRoomOptions {
  /** URL of room.glb, or a fetch the entry started early so the download overlaps the room chunk. */
  source: string | Promise<Response>;
  expectedBytes: number;
  onProgress?: ProgressCallback;
}

/** Downloads and parses the GLB. Reports `assets`, then the start of `compile`. */
export async function loadRoomGltf({
  source,
  expectedBytes,
  onProgress,
}: LoadRoomOptions): Promise<GLTF> {
  onProgress?.({ stage: 'assets', value: 0 });
  const response = await (typeof source === 'string' ? fetch(source) : source);
  const bytes = await readWithProgress(response, expectedBytes, (value) =>
    onProgress?.({ stage: 'assets', value }),
  );

  onProgress?.({ stage: 'compile', value: 0 });
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(bytes, '');
  onProgress?.({ stage: 'compile', value: 0.4 });
  return gltf;
}

/** Compiles every program the scene needs before the first frame, so that frame does not stall. */
export async function compileScene(
  renderer: WebGLRenderer,
  scene: Scene | Object3D,
  camera: Camera,
  onProgress?: ProgressCallback,
): Promise<void> {
  await renderer.compileAsync(scene, camera);
  onProgress?.({ stage: 'compile', value: 1 });
}
