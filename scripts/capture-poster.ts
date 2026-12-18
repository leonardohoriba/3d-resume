/**
 * `pnpm poster`: renders the stills that replace the 3D room when it cannot run (no WebGL, or a
 * lost context): `public/poster.webp` (landscape) and `public/poster-portrait.webp`.
 *
 * `pnpm poster` builds first, then this script serves `dist/` with `vite preview` (or uses the
 * preview already running on port 4173), opens the room in headless Chromium at the default pose,
 * with ambient motion at rest and the hero hidden, and encodes each screenshot to WebP with sharp.
 * Under SwiftShader (no GPU) each still takes a few seconds.
 *
 * The posters are renders of our own room, so they need no entry in CREDITS.md. Rerun this after
 * changing the room (`pnpm room:build`) or its framing (src/room/core/CameraRig.ts).
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'public');
const BASE_URL = 'http://127.0.0.1:4173';
const LOG = '[poster]';
/** The posters should stay small: they load only when the room cannot run, often on a phone. */
const BUDGET_BYTES = 120 * 1024;

interface Still {
  file: string;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  /** WebP quality (0 to 100). */
  quality: number;
}

const STILLS: readonly Still[] = [
  {
    file: 'poster.webp',
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1,
    quality: 80,
  },
  {
    file: 'poster-portrait.webp',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    quality: 74,
  },
];

async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url);
    return response.ok;
  } catch {
    return false;
  }
}

/** Serves `dist/` unless a preview already runs. Returns the process to stop, or null. */
async function startPreview(): Promise<ChildProcess | null> {
  if (await reachable(BASE_URL)) {
    console.log(`${LOG} Using the preview already running at ${BASE_URL}.`);
    return null;
  }
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/ is missing: run `pnpm build` first (`pnpm poster` does).');
  }
  const vite = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(process.execPath, [vite, 'preview'], { cwd: ROOT, stdio: 'ignore' });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await reachable(BASE_URL)) return server;
    await new Promise((done) => setTimeout(done, 200));
  }
  server.kill();
  throw new Error(`vite preview did not answer at ${BASE_URL}.`);
}

async function capture(): Promise<void> {
  const browser = await chromium.launch({
    // SwiftShader lets headless Chromium render WebGL without a GPU.
    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    mkdirSync(OUT_DIR, { recursive: true });
    for (const still of STILLS) {
      const context = await browser.newContext({
        viewport: still.viewport,
        screen: still.viewport,
        deviceScaleFactor: still.deviceScaleFactor,
        // No motion: ambient animations rest and the canvas shows without its fade.
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      const page = await context.newPage();
      // The high tier (shadows, antialiasing) on every still, and the test hook for the pose.
      await page.goto(`${BASE_URL}/?e2e&tier=high`);
      await page.waitForFunction(() => document.documentElement.dataset.room === 'ready', null, {
        timeout: 120_000,
      });
      await page.waitForFunction(() => window.__room !== undefined);
      // The window's photo loads after the room and fades in: wait until it has settled.
      await page.waitForFunction(
        () => {
          const photo = window.__room?.behavior('Backdrop')?.photo;
          return photo !== 'loading' && photo !== 'fading';
        },
        null,
        { timeout: 60_000 },
      );
      await page.evaluate(async () => {
        const room = window.__room;
        if (!room) throw new Error('The room test hook is missing.');
        await room.setAmbientTime(0);
        await room.setPose(room.homePose());
        // The HUD (hero, scrim, loader) hides the way it does while the camera flies in.
        document.documentElement.dataset.appPhase = 'entering';
      });
      await page.locator('main.hud').waitFor({ state: 'hidden' });
      const png = await page.screenshot({ type: 'png' });
      const webp = await sharp(png).webp({ quality: still.quality, effort: 6 }).toBuffer();
      writeFileSync(join(OUT_DIR, still.file), webp);
      const { width, height } = await sharp(webp).metadata();
      const kb = (webp.length / 1024).toFixed(1);
      const note = webp.length > BUDGET_BYTES ? ` (over the ${BUDGET_BYTES / 1024} KB goal)` : '';
      console.log(`${LOG} public/${still.file}: ${width}×${height}, ${kb} KB${note}`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

const server = await startPreview();
try {
  await capture();
} finally {
  server?.kill();
}
