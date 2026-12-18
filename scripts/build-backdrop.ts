/**
 * `pnpm backdrop [--source <photo>]`: prepares the photo seen through the window.
 *
 * With `--source`, the photo first becomes the master, assets-src/room/backdrop/source.jpg:
 * turned upright, at most 4096 px wide, without metadata (no camera or location data). Then, from
 * the master and assets-src/room/backdrop/backdrop.config.ts, it writes next to the room:
 *
 * - `src/room/assets/backdrop-high.webp` and `backdrop-low.webp`: the photo, cropped, graded to sit
 *   in the room's light (less saturation, a warm haze, more of it toward the top) and with its top
 *   and bottom edges faded to plain colors, each within its budget (`BACKDROP_PHOTO_BUDGET`);
 * - `src/room/assets/backdrop.meta.json`: where the photo goes. Its surface covers everything the
 *   orbit (every pose in the limits, portrait framing included) can see through the window, read
 *   from room.glb's `backdrop` node and room.meta.json's camera; the image spans that width.
 *
 * The room fetches the photo once it is up (src/room/core/backdropPhoto.ts). Delete the three
 * files to go back to the procedural skyline. After a change, check `pnpm review:shots`, then run
 * `pnpm poster` and `pnpm og`.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { Vector3 } from 'three';
import { backdropPhoto as config } from '../assets-src/room/backdrop/backdrop.config.ts';
import {
  BACKDROP_PHOTO_BUDGET,
  type BackdropPhotoLevel,
  type BackdropPhotoMeta,
  type BackdropPlacement,
} from '../src/room/contract.ts';
import {
  findBackdropOpening,
  orbitPositions,
  placeImage,
  roomOrbitRange,
  SKYLINE_NEAREST,
  surfaceFor,
  visibleRegion,
  type WindowOpening,
} from './lib/backdrop-view.ts';
import { bandColor, type RGB } from './lib/raw-rgb.ts';
import { createRoomIO, readRoomMeta } from './lib/room-gltf.ts';

const ROOT = resolve(import.meta.dirname, '..');
const LOG = '[backdrop]';
const MASTER = join(ROOT, 'assets-src/room/backdrop/source.jpg');
const ASSETS = join(ROOT, 'src/room/assets');
const GLB = join(ASSETS, 'room.glb');
const ROOM_META = join(ASSETS, 'room.meta.json');
const META_OUT = join(ASSETS, 'backdrop.meta.json');
const CREDITS = join(ROOT, 'CREDITS.md');
/** The master's largest width. */
const MASTER_WIDTH = 4096;
/** The lowest WebP quality the script tries before giving up on a budget. */
const MIN_QUALITY = 40;
const LEVELS: readonly BackdropPhotoLevel[] = ['high', 'low'];

const show = (path: string): string => relative(ROOT, path);
const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`;
const round = (value: number): number => Math.round(value * 1e4) / 1e4;
const roundPlacement = (p: BackdropPlacement): BackdropPlacement => ({
  from: round(p.from),
  to: round(p.to),
  bottom: round(p.bottom),
  top: round(p.top),
});

function fail(message: string): never {
  console.error(`${LOG} ${message}`);
  process.exit(1);
}

function argument(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index < 0) return null;
  const value = process.argv[index + 1];
  if (!value) fail(`${name} needs a file`);
  return value;
}

function hexToRgb(hex: string): RGB {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) fail(`not a #rrggbb color: ${hex}`);
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = ([r, g, b]: RGB): string => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;

/** Writes the master from a photo: upright, at most `MASTER_WIDTH` wide, no metadata. */
async function writeMaster(source: string): Promise<void> {
  if (!existsSync(source)) fail(`no such file: ${source}`);
  mkdirSync(join(ROOT, 'assets-src/room/backdrop'), { recursive: true });
  // sharp drops the metadata (EXIF, GPS, XMP) unless asked to keep it.
  await sharp(source)
    .rotate()
    .resize({ width: MASTER_WIDTH, withoutEnlargement: true })
    .jpeg({ quality: 88, mozjpeg: true })
    .toFile(MASTER);
  console.log(`${LOG} ${show(MASTER)}: ${kb(statSync(MASTER).size)}, from ${source}`);
}

/** The window opening, from room.glb's `backdrop` node. */
async function readOpening(): Promise<WindowOpening> {
  const io = await createRoomIO();
  const opening = findBackdropOpening(await io.read(GLB));
  if (!opening) fail(`${show(GLB)} has no backdrop node with an opening`);
  return opening;
}

/**
 * A composite's result as raw three-channel pixels. Compositing adds an alpha channel, so it goes
 * through PNG and drops it.
 */
async function flatten(composite: Sharp): Promise<Buffer> {
  return sharp(await composite.png().toBuffer())
    .removeAlpha()
    .raw()
    .toBuffer();
}

/** One photo file: cropped, scaled, graded and faded, at the highest quality within budget. */
async function renderLevel(
  level: BackdropPhotoLevel,
  crop: { left: number; top: number; width: number; height: number },
): Promise<{ data: Buffer; width: number; height: number; quality: number }> {
  const { width: outWidth, quality: startQuality } = config.output[level];
  const { grade } = config;

  // Each step is its own pipeline, so the operations run in this order.
  const scaled = await sharp(MASTER)
    .extract(crop)
    .resize({ width: outWidth })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = scaled.info;
  const asRaw = { raw: { width, height, channels: 3 as const } };
  const toned = await sharp(scaled.data, asRaw)
    .modulate({ saturation: grade.saturation, brightness: grade.brightness })
    .raw()
    .toBuffer();
  const haze = hexToRgb(grade.hazeColor);
  const k = grade.haze;
  const evenHaze = await sharp(toned, asRaw)
    .linear([1 - k, 1 - k, 1 - k], [haze[0] * k, haze[1] * k, haze[2] * k])
    .raw()
    .toBuffer();
  // More haze toward the top, where the view is farthest.
  const depthRows = Math.max(1, Math.round(grade.depthHazeEnd * height));
  const hazed = await flatten(
    sharp(evenHaze, asRaw).composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
            <defs>
              <linearGradient id="depth" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="${css(haze)}" stop-opacity="${grade.depthHaze}"/>
                <stop offset="1" stop-color="${css(haze)}" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <rect x="0" y="0" width="${width}" height="${depthRows}" fill="url(#depth)"/>
          </svg>`,
        ),
        top: 0,
        left: 0,
      },
    ]),
  );

  // The edges fade to plain colors: the texture repeats its edge rows beyond the image.
  const skyRows = Math.max(1, Math.round(grade.skyFade * height));
  const groundRows = Math.max(1, Math.round(grade.groundFade * height));
  const sky = bandColor(hazed, width, 0, Math.ceil(skyRows / 3));
  const groundBand = Math.ceil(groundRows / 3);
  const ground = mix(bandColor(hazed, width, height - groundBand, groundBand), haze, 0.5);
  const overlay = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${css(sky)}" stop-opacity="1"/>
          <stop offset="1" stop-color="${css(sky)}" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="ground" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stop-color="${css(ground)}" stop-opacity="1"/>
          <stop offset="1" stop-color="${css(ground)}" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${width}" height="${skyRows}" fill="url(#sky)"/>
      <rect x="0" y="${height - groundRows}" width="${width}" height="${groundRows}" fill="url(#ground)"/>
    </svg>`,
  );
  const graded = await flatten(
    sharp(hazed, asRaw).composite([{ input: overlay, top: 0, left: 0 }]),
  );

  const budget = BACKDROP_PHOTO_BUDGET[level];
  for (let quality = startQuality; quality >= MIN_QUALITY; quality -= 4) {
    const data = await sharp(graded, asRaw)
      .webp({ quality, effort: 6, smartSubsample: true })
      .toBuffer();
    if (data.length <= budget) return { data, width, height, quality };
  }
  fail(
    `${level}: over ${kb(budget)} even at quality ${MIN_QUALITY}; lower output.${level}.width in backdrop.config.ts`,
  );
}

function checkCredit(): void {
  if (config.credit.kind !== 'third-party') return;
  const credits = readFileSync(CREDITS, 'utf8');
  if (!credits.includes(config.credit.source)) {
    fail(`CREDITS.md has no entry with ${config.credit.source} (backdrop.config.ts, credit)`);
  }
}

async function main(): Promise<void> {
  const source = argument('--source');
  if (source) await writeMaster(resolve(source));
  if (!existsSync(MASTER)) fail(`no master at ${show(MASTER)}: run pnpm backdrop --source <photo>`);
  checkCredit();
  if (config.radius >= SKYLINE_NEAREST) {
    fail(`radius ${config.radius} must be under ${SKYLINE_NEAREST}, in front of the skyline`);
  }

  // What the orbit can see through the window, on the photo's cylinder.
  const opening = await readOpening();
  const { camera } = readRoomMeta(ROOM_META);
  const eyes = orbitPositions(roomOrbitRange(camera));
  const visible = visibleRegion(eyes, opening, config.radius);
  const homeView = visibleRegion([new Vector3(...camera.position)], opening, config.radius);

  const masterInfo = await sharp(MASTER).metadata();
  const masterWidth = masterInfo.width ?? 0;
  const masterHeight = masterInfo.height ?? 0;
  const crop = {
    left: Math.round(config.crop.x * masterWidth),
    top: Math.round(config.crop.y * masterHeight),
    width: Math.round(config.crop.width * masterWidth),
    height: Math.round(config.crop.height * masterHeight),
  };
  if (crop.left + crop.width > masterWidth || crop.top + crop.height > masterHeight) {
    fail('the crop goes beyond the master');
  }
  const image = placeImage(visible, crop.width / crop.height, config);
  const surface = surfaceFor(visible, config.margin);

  const files = {} as BackdropPhotoMeta['files'];
  for (const level of LEVELS) {
    const out = await renderLevel(level, crop);
    const path = join(ASSETS, `backdrop-${level}.webp`);
    writeFileSync(path, out.data);
    files[level] = { width: out.width, height: out.height, bytes: out.data.length };
    console.log(
      `${LOG} ${show(path)}: ${out.width}×${out.height}, ${kb(out.data.length)} (quality ${out.quality}, budget ${kb(BACKDROP_PHOTO_BUDGET[level])})`,
    );
  }

  const meta: BackdropPhotoMeta = {
    radius: config.radius,
    image: roundPlacement(image),
    surface: roundPlacement(surface),
    files,
  };
  writeFileSync(META_OUT, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${LOG} ${show(META_OUT)}: ${JSON.stringify(meta)}`);

  // How the default view frames the image (u from the image's left, v from its top).
  const u = (angle: number) => (image.to - angle) / (image.to - image.from);
  const v = (y: number) => (image.top - y) / (image.top - image.bottom);
  console.log(
    `${LOG} the default view shows u ${u(homeView.to).toFixed(2)}–${u(homeView.from).toFixed(2)}, v ${v(homeView.top).toFixed(2)}–${v(homeView.bottom).toFixed(2)} of the image`,
  );
  console.log(
    `${LOG} the orbit sees angles ${visible.from.toFixed(2)}…${visible.to.toFixed(2)} rad, heights ${visible.bottom.toFixed(2)}…${visible.top.toFixed(2)} m; the image spans ${image.bottom.toFixed(2)}…${image.top.toFixed(2)} m`,
  );
}

await main();
