/**
 * `pnpm og`: renders the social card, `public/og.png` (1200×630): the room at a three-quarter
 * pose with the hero's greeting and headline over it, in the hero's own type and scrim.
 *
 * `pnpm og` builds first, then this script serves `dist/` with `vite preview` (or uses the preview
 * already running on port 4173), opens the room in headless Chromium at twice the card's size, with
 * ambient motion at rest, and scales the screenshot down with sharp, which smooths the edges. The
 * build picks the file up on its next run: `og:image` and its size, type and alt text go into both
 * pages' heads when `SITE_URL` is set (scripts/build-static-pages.ts).
 *
 * The card is a render of our own room, so it needs no entry in CREDITS.md. Rerun this after
 * changing the room, the hero's text (index.html) or its style (src/styles/base.css), and update
 * `OG_IMAGE.alt` (src/app/site.ts) if the picture changes.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { OG_IMAGE } from '../src/app/site.ts';
import { PREVIEW_URL, startPreview } from './lib/preview.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'public', OG_IMAGE.path.replace(/^\//, ''));
const LOG = '[og]';
/** Social networks fetch the card on every share preview: keep it small. */
const BUDGET_BYTES = 200 * 1024;
/** Rendered at this multiple of the card's size, then scaled down. */
const SUPERSAMPLE = 2;

/**
 * The pose, relative to the home pose: a little more from the side and closer, so the desk and its
 * screen sit right of center, the window and the city fill the top left, and the text has the
 * bottom left.
 */
const POSE = { azimuth: 0.2, polar: 0.03, distanceScale: 0.95 } as const;

/**
 * The hero, restyled for a card: the greeting and the headline only, larger, with the same scrim. A
 * card is read as a thumbnail, so the type is bigger than on the page.
 */
const CARD_CSS = `
  .hud__corner, .loader, .room-status { display: none !important; }
  .hud { padding: 0 64px 60px; justify-content: flex-end; }
  .hero { max-width: 820px; margin: 0; }
  .hero__name { font-size: 86px; line-height: 1; letter-spacing: -0.02em; }
  .hero__headline { margin-top: 18px; font-size: 34px; line-height: 1.22; max-width: 600px; }
`;

async function capture(): Promise<void> {
  const browser = await chromium.launch({
    // SwiftShader lets headless Chromium render WebGL without a GPU.
    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    const viewport = { width: OG_IMAGE.width, height: OG_IMAGE.height };
    const context = await browser.newContext({
      viewport,
      screen: viewport,
      deviceScaleFactor: SUPERSAMPLE,
      // No motion: ambient animations rest and the canvas shows without its fade.
      reducedMotion: 'reduce',
      colorScheme: 'light',
    });
    const page = await context.newPage();
    // The high tier (shadows, antialiasing), and the test hook for the pose.
    await page.goto(`${PREVIEW_URL}/?e2e&tier=high`);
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
    await page.addStyleTag({ content: CARD_CSS });
    await page.evaluate(async (pose) => {
      const room = window.__room;
      if (!room) throw new Error('The room test hook is missing.');
      await room.setAmbientTime(0);
      const home = room.homePose();
      await room.setPose({
        azimuth: home.azimuth + pose.azimuth,
        polar: home.polar + pose.polar,
        distance: home.distance * pose.distanceScale,
      });
      await document.fonts.ready;
    }, POSE);
    // Two frames, so the pose and the restyled hero are both on screen.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );

    const shot = await page.screenshot({ type: 'png' });
    const png = await sharp(shot)
      .resize(OG_IMAGE.width, OG_IMAGE.height, { kernel: 'lanczos3' })
      .png({ palette: true, quality: 92, effort: 10, dither: 0.6, compressionLevel: 9 })
      .toBuffer();
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    writeFileSync(OUT, png);
    const { width, height } = await sharp(png).metadata();
    const kb = (png.length / 1024).toFixed(1);
    const note = png.length > BUDGET_BYTES ? ` (over the ${BUDGET_BYTES / 1024} KB goal)` : '';
    console.log(`${LOG} public${OG_IMAGE.path}: ${width}×${height}, ${kb} KB${note}`);
    await context.close();
  } finally {
    await browser.close();
  }
}

const server = await startPreview(ROOT, LOG);
try {
  await capture();
} finally {
  server?.kill();
}
