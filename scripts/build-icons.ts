/**
 * `pnpm icons`: renders the favicon PNGs and writes the web app manifest, all into public/, from
 * the hand-drawn `public/favicon.svg` (the "LH" monogram on a terracotta tile, the desktop's
 * monogram colors) and the site metadata in src/app/site.ts.
 *
 * - `favicon-32.png`: for browsers that do not read SVG icons;
 * - `icon-192.png` and `icon-512.png`: the manifest's icons;
 * - `site.webmanifest`: name, description, colors and icons.
 *
 * There is no touch icon: browsers that look for one fall back to these. The output is
 * committed; rerun this after editing the SVG or the site's name. tests/unit/head.test.ts checks
 * that the files exist, have these sizes and match the site metadata.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { PNG_ICONS, webManifest } from './lib/head.ts';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC = join(ROOT, 'public');
const LOG = '[icons]';

async function main(): Promise<void> {
  const svg = readFileSync(join(PUBLIC, 'favicon.svg'));
  // The SVG's viewBox is 64 units wide; librsvg rasterizes it at 72 dpi per unit.
  const viewBox = 64;
  for (const { file, size } of PNG_ICONS) {
    const png = await sharp(svg, { density: (72 * size) / viewBox })
      .resize(size, size)
      .png({ compressionLevel: 9, palette: true, quality: 95, effort: 10 })
      .toBuffer();
    writeFileSync(join(PUBLIC, file), png);
    console.log(`${LOG} public/${file}: ${size}×${size}, ${(png.length / 1024).toFixed(1)} KB`);
  }
  writeFileSync(join(PUBLIC, 'site.webmanifest'), `${JSON.stringify(webManifest(), null, 2)}\n`);
  console.log(`${LOG} public/site.webmanifest`);
}

if (resolve(process.argv[1] ?? '') === import.meta.filename) await main();
