/**
 * Serves `dist/` with `vite preview` for scripts that drive a browser over the build (the social
 * card, Lighthouse). Reuses a preview that already runs on the port.
 */

import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** The preview's address (vite.config.ts, `preview`). */
export const PREVIEW_URL = 'http://127.0.0.1:4173';

async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Starts `vite preview` in `root` unless one already answers at `PREVIEW_URL`. Returns the process
 * to stop when done, or null when an existing preview was reused.
 */
export async function startPreview(root: string, log: string): Promise<ChildProcess | null> {
  if (await reachable(PREVIEW_URL)) {
    console.log(`${log} Using the preview already running at ${PREVIEW_URL}.`);
    return null;
  }
  if (!existsSync(join(root, 'dist', 'index.html'))) {
    throw new Error('dist/ is missing: run `pnpm build` first.');
  }
  const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(process.execPath, [vite, 'preview'], { cwd: root, stdio: 'ignore' });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await reachable(PREVIEW_URL)) return server;
    await new Promise((done) => setTimeout(done, 200));
  }
  server.kill();
  throw new Error(`vite preview did not answer at ${PREVIEW_URL}.`);
}
