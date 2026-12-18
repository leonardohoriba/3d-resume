/**
 * `pnpm budget [--dist <dir>] [--allow-missing]`: checks a production build against the
 * performance budgets (CLAUDE.md, "Performance budgets") and exits 1 when one is broken.
 *
 * Build first (`pnpm build`); the default build folder is `dist`. Vite's build manifest
 * (`<dist>/.vite/manifest.json`, from `build.manifest` in vite.config.ts) maps the source modules
 * to the emitted chunks:
 *
 * - entry: the `index.html` chunk and its static imports;
 * - room: the dynamic `src/room/index.ts` chunk and its static imports, minus the entry's;
 * - desktop: the dynamic `src/os/index.tsx` chunk and its static imports, minus the entry's.
 *   The apps are dynamic imports of the desktop chunk, loaded when their window opens, so they
 *   are not part of it.
 *
 * Fonts are split by view, from what the HTML and CSS reference:
 *
 * - room view: the fonts `index.html` preloads, plus the `@font-face` families the entry and room
 *   CSS set in `font-family` or `font` (a browser downloads a face only when text uses it, so a
 *   face the room view declares but never uses costs nothing there);
 * - desktop: the font files the desktop CSS links to, plus the families it sets, minus the
 *   fonts the room view has already loaded.
 *
 * Text (HTML, JS, CSS) is measured gzipped at level 9. Fonts, the GLB and the window's photo are
 * measured as stored, since they are already compressed. The photo (`pnpm backdrop`) is optional
 * and loads after the room is interactive: its rows appear only when the build has it. The scene
 * numbers come from src/room/assets/room.meta.json.
 * A chunk that is not in the manifest is reported as "missing", which fails the check unless
 * `--allow-missing` is passed. 1 KB = 1024 bytes, as in `ROOM_BUDGET`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  BACKDROP_PHOTO_BUDGET,
  type BackdropPhotoLevel,
  ROOM_BUDGET,
  type RoomMeta,
} from '../src/room/contract.ts';

export const KB = 1024;

/** The budgets this script checks. Sizes in bytes. */
export const BUDGETS = {
  /** `index.html`'s chunk and its static imports, gzipped. */
  entryJs: 25 * KB,
  /** The room chunk and its static imports outside the entry, gzipped. */
  roomJs: 200 * KB,
  /** The desktop chunk and its static imports outside the entry, gzipped. */
  desktopJs: 45 * KB,
  /** CSS loaded with the desktop chunk, gzipped. */
  desktopCss: 12 * KB,
  /** The fonts the room view preloads or uses, as stored. */
  roomFonts: 60 * KB,
  /** The fonts the desktop adds to the room view's, as stored. */
  desktopFonts: 50 * KB,
  /** room.glb with realtime lighting. */
  glb: ROOM_BUDGET.bytes,
  /** room.glb when room.meta.json says `lighting: "baked"`. */
  glbBaked: ROOM_BUDGET.bakedBytes,
  /** HTML, entry JS and CSS, the room view's fonts, room chunk and room.glb. */
  untilInteractive: 600 * KB,
  drawCalls: ROOM_BUDGET.drawCalls,
  triangles: ROOM_BUDGET.triangles,
  materials: ROOM_BUDGET.materials,
  /** The window's photo for the high tier, as stored. Fetched after the room is interactive. */
  backdropHigh: BACKDROP_PHOTO_BUDGET.high,
  /** The window's photo for the low tier, as stored. */
  backdropLow: BACKDROP_PHOTO_BUDGET.low,
} as const;

/** Manifest keys (source paths relative to the project root). */
export const MANIFEST_KEYS = {
  entry: 'index.html',
  room: 'src/room/index.ts',
  desktop: 'src/os/index.tsx',
  glb: 'src/room/assets/room.glb',
  backdropHigh: 'src/room/assets/backdrop-high.webp',
  backdropLow: 'src/room/assets/backdrop-low.webp',
} as const;

/** Where Vite writes the manifest, relative to the build folder. */
export const MANIFEST_FILE = '.vite/manifest.json';

/** The page that loads the room, relative to the build folder. */
export const HTML_FILE = 'index.html';

const FONT_FILE = /\.(woff2?|ttf|otf)$/i;

/** One entry of Vite's build manifest. */
export interface ManifestChunk {
  file: string;
  src?: string;
  name?: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
  assets?: string[];
}

export type Manifest = Record<string, ManifestChunk>;

/** Read access to a build folder. Paths are relative to it and use `/`. */
export interface BuildFiles {
  list(): string[];
  /** The file's bytes, or null when it does not exist. */
  read(path: string): Uint8Array | null;
}

/** A chunk with its static imports: manifest keys, JS files and CSS files. */
export interface ChunkGroup {
  keys: string[];
  js: string[];
  css: string[];
}

/**
 * The chunk at `key` plus everything it imports statically, recursively. Chunks and CSS files in
 * `exclude` (the entry, which is already loaded) are left out. Dynamic imports are not followed:
 * they load later, on their own. Null when `key` is not in the manifest.
 */
export function collectChunks(
  manifest: Manifest,
  key: string,
  exclude?: ChunkGroup | null,
): ChunkGroup | null {
  if (!manifest[key]) return null;
  const skip = new Set(exclude?.keys);
  const keys: string[] = [];
  const visit = (current: string): void => {
    if (skip.has(current)) return;
    skip.add(current);
    const chunk = manifest[current];
    if (!chunk) return;
    keys.push(current);
    for (const imported of chunk.imports ?? []) visit(imported);
  };
  visit(key);
  const skipCss = new Set(exclude?.css);
  const js = unique(keys.map((k) => manifest[k]?.file ?? '').filter((file) => file !== ''));
  const css = unique(keys.flatMap((k) => manifest[k]?.css ?? [])).filter((f) => !skipCss.has(f));
  return { keys, js, css };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

/** Size in bytes after gzip at level 9. */
export function gzipSize(data: Uint8Array): number {
  return gzipSync(data, { level: 9 }).length;
}

export interface SizeSum {
  bytes: number;
  /** Paths that are not in the build. */
  missing: string[];
}

/** Sums the sizes of `paths`, gzipped or as stored. */
export function sumSizes(files: BuildFiles, paths: readonly string[], gzip: boolean): SizeSum {
  let bytes = 0;
  const missing: string[] = [];
  for (const path of paths) {
    const data = files.read(path);
    if (data === null) missing.push(path);
    else bytes += gzip ? gzipSize(data) : data.byteLength;
  }
  return { bytes, missing };
}

/** Build paths of the fonts `index.html` preloads (`<link rel="preload" as="font">`). */
export function preloadedFonts(html: string): string[] {
  const paths: string[] = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = parseAttributes(tag);
    const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/);
    if (!rel.includes('preload') || attrs.get('as')?.toLowerCase() !== 'font') continue;
    const path = buildPath(attrs.get('href') ?? '', HTML_FILE);
    if (path) paths.push(path);
  }
  return unique(paths);
}

/** A stylesheet of the build: its path (relative URLs resolve against it) and its text. */
export interface Stylesheet {
  path: string;
  css: string;
}

/** One `@font-face` rule: its family (lowercase, unquoted) and the font file it loads. */
export interface FontFace {
  family: string;
  file: string;
}

const FONT_FACE_RULE = /@font-face\s*\{([^}]*)\}/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Build paths of the font files a piece of CSS links to with `url()`, in order. */
function fontUrlsIn(css: string, from: string): string[] {
  const paths: string[] = [];
  for (const [, double, single, bare] of css.matchAll(CSS_URL)) {
    const path = buildPath(double ?? single ?? bare ?? '', from);
    if (path && FONT_FILE.test(path)) paths.push(path);
  }
  return paths;
}

/** A family name as CSS compares it: unquoted, lowercase, single spaces. */
function familyKey(name: string): string {
  return name
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * The `@font-face` rules of a stylesheet, each with the first font file its `src` lists (the one
 * a browser that reads the first format downloads). Rules without a local font file are skipped.
 */
export function fontFaces({ path, css }: Stylesheet): FontFace[] {
  const faces: FontFace[] = [];
  for (const [, body = ''] of stripComments(css).matchAll(FONT_FACE_RULE)) {
    const family = /(?:^|[;\s])font-family\s*:\s*([^;]+)/i.exec(body)?.[1];
    const src = /(?:^|[;\s])src\s*:\s*([^;]+)/i.exec(body)?.[1];
    const [file] = src ? fontUrlsIn(src, path) : [];
    if (family && file) faces.push({ family: familyKey(family), file });
  }
  return faces;
}

/** Build paths of every font file the stylesheets link to, in `@font-face` rules or elsewhere. */
export function linkedFonts(sheets: readonly Stylesheet[]): string[] {
  return unique(sheets.flatMap(({ path, css }) => fontUrlsIn(stripComments(css), path)));
}

/**
 * The font files of the `faces` whose family the stylesheets set in a `font-family` or `font`
 * declaration. `var()` resolves against every custom property the sheets define, so a family
 * stored in a custom property counts only where a declaration uses that property.
 */
export function usedFonts(sheets: readonly Stylesheet[], faces: readonly FontFace[]): string[] {
  const css = sheets
    .map((sheet) => stripComments(sheet.css).replace(FONT_FACE_RULE, ''))
    .join('\n');
  const properties = new Map<string, string[]>();
  for (const [, name = '', value = ''] of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]*)/g)) {
    properties.set(name, [...(properties.get(name) ?? []), value]);
  }
  const resolveVars = (value: string): string => {
    let current = value;
    for (let depth = 0; depth < 8 && current.includes('var('); depth++) {
      current = current.replace(
        /var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g,
        (_match, name: string, fallback?: string) =>
          [...(properties.get(name) ?? []), ...(fallback ? [fallback] : [])].join(','),
      );
    }
    return current;
  };
  const families = new Set<string>();
  // `(?<![\w-])` skips custom properties such as `--os-font:`.
  for (const [, value = ''] of css.matchAll(/(?<![\w-])font(?:-family)?\s*:\s*([^;}]+)/gi)) {
    for (const part of resolveVars(value).split(',')) {
      // In the `font` shorthand the first family follows the size: `600 14px/1.2 "Inter"`.
      const key = familyKey(part.trim().replace(/^.*\s(?=["'])/, ''));
      if (key) families.add(key);
    }
  }
  const used = (family: string): boolean =>
    families.has(family) || [...families].some((value) => value.endsWith(` ${family}`));
  return unique(faces.filter((face) => used(face.family)).map((face) => face.file));
}

function parseAttributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const body = tag.replace(/^<link\b/i, '').replace(/\/?>$/, '');
  for (const match of body.matchAll(
    /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
  )) {
    const [, name = '', double, single, bare] = match;
    attrs.set(name.toLowerCase(), double ?? single ?? bare ?? '');
  }
  return attrs;
}

/**
 * A URL found in the build file `from`, as a build path: root-relative URLs start at the build
 * folder, relative ones at `from`'s folder (`/assets/a.woff2` and `a.woff2` in `assets/x.css` are
 * both `assets/a.woff2`). External and `data:` URLs: null.
 */
function buildPath(href: string, from: string): string | null {
  const url = href.trim();
  if (url === '' || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(url)) return null;
  const path = url.replace(/[?#].*$/, '');
  return posix.normalize(
    path.startsWith('/') ? path.slice(1) : posix.join(posix.dirname(from), path),
  );
}

export type BudgetStatus = 'pass' | 'fail' | 'missing';

export interface BudgetRow {
  label: string;
  unit: 'bytes' | 'count';
  budget: number;
  /** Null when nothing could be measured. */
  actual: number | null;
  status: BudgetStatus;
  /** What was measured, or why it is missing. */
  note: string;
}

export interface BudgetInput {
  manifest: Manifest;
  files: BuildFiles;
  /** room.meta.json, or null when it could not be read. */
  meta: RoomMeta | null;
}

function judge(actual: number | null, budget: number): BudgetStatus {
  if (actual === null) return 'missing';
  return actual > budget ? 'fail' : 'pass';
}

function bytesRow(label: string, budget: number, sum: SizeSum | null, note: string): BudgetRow {
  if (!sum) return { label, unit: 'bytes', budget, actual: null, status: 'missing', note };
  if (sum.missing.length > 0) {
    return {
      label,
      unit: 'bytes',
      budget,
      actual: null,
      status: 'missing',
      note: `not in the build: ${sum.missing.join(', ')}`,
    };
  }
  return {
    label,
    unit: 'bytes',
    budget,
    actual: sum.bytes,
    status: judge(sum.bytes, budget),
    note,
  };
}

function notInManifest(key: string): string {
  return `${key} is not in the manifest`;
}

function fileList(paths: readonly string[]): string {
  return paths.length > 0 ? paths.join(', ') : 'nothing';
}

/** Measures the build against `BUDGETS`, one row per budget. */
export function measureBudgets({ manifest, files, meta }: BudgetInput): BudgetRow[] {
  const rows: BudgetRow[] = [];
  const entry = collectChunks(manifest, MANIFEST_KEYS.entry);
  const room = collectChunks(manifest, MANIFEST_KEYS.room, entry);
  const desktop = collectChunks(manifest, MANIFEST_KEYS.desktop, entry);

  const entryJs = entry ? sumSizes(files, entry.js, true) : null;
  const entryCss = entry ? sumSizes(files, entry.css, true) : null;
  const roomJs = room ? sumSizes(files, room.js, true) : null;
  const roomCss = room ? sumSizes(files, room.css, true) : null;

  rows.push(
    bytesRow(
      'Entry JS (gzip)',
      BUDGETS.entryJs,
      entryJs,
      entry ? fileList(entry.js) : notInManifest(MANIFEST_KEYS.entry),
    ),
    bytesRow(
      'Room chunk JS (gzip)',
      BUDGETS.roomJs,
      roomJs,
      room ? fileList(room.js) : notInManifest(MANIFEST_KEYS.room),
    ),
    bytesRow(
      'Desktop chunk JS (gzip)',
      BUDGETS.desktopJs,
      desktop ? sumSizes(files, desktop.js, true) : null,
      desktop ? fileList(desktop.js) : notInManifest(MANIFEST_KEYS.desktop),
    ),
    bytesRow(
      'Desktop chunk CSS (gzip)',
      BUDGETS.desktopCss,
      desktop ? sumSizes(files, desktop.css, true) : null,
      desktop ? fileList(desktop.css) : notInManifest(MANIFEST_KEYS.desktop),
    ),
  );

  const fonts = viewFonts(files, entry, room, desktop);
  rows.push(
    bytesRow(
      'Fonts on the room view',
      BUDGETS.roomFonts,
      fonts.room,
      entry ? fileList(fonts.roomFiles) : notInManifest(MANIFEST_KEYS.entry),
    ),
    bytesRow(
      'Desktop fonts',
      BUDGETS.desktopFonts,
      fonts.desktop,
      desktop ? fileList(fonts.desktopFiles) : notInManifest(MANIFEST_KEYS.desktop),
    ),
  );

  const baked = meta?.lighting === 'baked';
  const glbFile =
    manifest[MANIFEST_KEYS.glb]?.file ?? files.list().find((path) => path.endsWith('.glb'));
  const glb = glbFile ? sumSizes(files, [glbFile], false) : null;
  const glbRow = bytesRow(
    baked ? 'room.glb (baked)' : 'room.glb (realtime)',
    baked ? BUDGETS.glbBaked : BUDGETS.glb,
    glb,
    glbFile ?? 'no .glb in the build',
  );
  if (meta && glbRow.actual !== null && meta.bytes !== glbRow.actual) {
    glbRow.note += `; room.meta.json says ${meta.bytes} bytes, run pnpm room:meta`;
  }
  rows.push(glbRow);

  rows.push(
    untilInteractiveRow(files, { entryJs, entryCss, roomFonts: fonts.room, roomJs, roomCss, glb }),
  );

  // The window's photo, when the build has one: no photo is not a missing chunk.
  const photos: [BackdropPhotoLevel, string, number][] = [
    ['high', MANIFEST_KEYS.backdropHigh, BUDGETS.backdropHigh],
    ['low', MANIFEST_KEYS.backdropLow, BUDGETS.backdropLow],
  ];
  for (const [level, key, budget] of photos) {
    const file = manifest[key]?.file;
    if (!file) continue;
    rows.push(bytesRow(`Backdrop photo (${level})`, budget, sumSizes(files, [file], false), file));
  }

  const scene: [string, 'drawCalls' | 'triangles' | 'materials'][] = [
    ['Scene draw calls', 'drawCalls'],
    ['Scene triangles', 'triangles'],
    ['Scene materials', 'materials'],
  ];
  for (const [label, key] of scene) {
    const actual = meta ? meta[key] : null;
    rows.push({
      label,
      unit: 'count',
      budget: BUDGETS[key],
      actual,
      status: judge(actual, BUDGETS[key]),
      note: meta ? 'room.meta.json' : 'room.meta.json could not be read',
    });
  }
  return rows;
}

export interface ViewFonts {
  /** The fonts on the room view, or null when the entry is not in the manifest. */
  room: SizeSum | null;
  roomFiles: string[];
  /** The fonts the desktop adds, or null when the desktop is not in the manifest. */
  desktop: SizeSum | null;
  desktopFiles: string[];
}

/** Reads the stylesheets at `paths`, and lists the ones that are not in the build. */
function readStylesheets(
  files: BuildFiles,
  paths: readonly string[],
): { sheets: Stylesheet[]; missing: string[] } {
  const sheets: Stylesheet[] = [];
  const missing: string[] = [];
  for (const path of unique([...paths])) {
    const data = files.read(path);
    if (data === null) missing.push(path);
    else sheets.push({ path, css: new TextDecoder().decode(data) });
  }
  return { sheets, missing };
}

/**
 * The fonts each view loads (see the header comment). An unreadable `index.html` or stylesheet
 * shows in `missing`, since the list could then be incomplete.
 */
export function viewFonts(
  files: BuildFiles,
  entry: ChunkGroup | null,
  room: ChunkGroup | null,
  desktop: ChunkGroup | null,
): ViewFonts {
  const html = files.read(HTML_FILE);
  const roomCss = readStylesheets(files, [...(entry?.css ?? []), ...(room?.css ?? [])]);
  const desktopCss = readStylesheets(files, desktop?.css ?? []);
  const faces = [...roomCss.sheets, ...desktopCss.sheets].flatMap(fontFaces);

  const roomFiles = unique([
    ...(html ? preloadedFonts(new TextDecoder().decode(html)) : []),
    ...usedFonts(roomCss.sheets, faces),
  ]);
  const desktopFiles = unique([
    ...linkedFonts(desktopCss.sheets),
    ...usedFonts(desktopCss.sheets, faces),
  ]).filter((file) => !roomFiles.includes(file));

  const measure = (paths: string[], unread: string[]): SizeSum => {
    const sum = sumSizes(files, paths, false);
    return { bytes: sum.bytes, missing: [...unread, ...sum.missing] };
  };
  return {
    room: entry ? measure(roomFiles, [...(html ? [] : [HTML_FILE]), ...roomCss.missing]) : null,
    roomFiles,
    // The desktop's faces may be declared in the room view's CSS, so it needs those sheets too.
    desktop: desktop ? measure(desktopFiles, [...roomCss.missing, ...desktopCss.missing]) : null,
    desktopFiles,
  };
}

function untilInteractiveRow(
  files: BuildFiles,
  parts: Record<
    'entryJs' | 'entryCss' | 'roomFonts' | 'roomJs' | 'roomCss' | 'glb',
    SizeSum | null
  >,
): BudgetRow {
  const html = files.read(HTML_FILE);
  const sums: [string, SizeSum | null][] = [
    ['index.html', html ? { bytes: gzipSize(html), missing: [] } : null],
    ['entry JS', parts.entryJs],
    ['entry CSS', parts.entryCss],
    ['room-view fonts', parts.roomFonts],
    ['room JS', parts.roomJs],
    ['room CSS', parts.roomCss],
    ['room.glb', parts.glb],
  ];
  let bytes = 0;
  const missing: string[] = [];
  for (const [name, sum] of sums) {
    if (!sum || sum.missing.length > 0) missing.push(name);
    else bytes += sum.bytes;
  }
  const budget = BUDGETS.untilInteractive;
  const label = 'Until the room is interactive';
  const note = 'HTML, entry JS and CSS (gzip); room-view fonts; room JS and CSS (gzip); room.glb';
  // A partial sum that is already over budget is a failure; otherwise the gap is "missing".
  if (bytes > budget) {
    const partial = missing.length > 0 ? `; without ${missing.join(', ')}` : '';
    return { label, unit: 'bytes', budget, actual: bytes, status: 'fail', note: note + partial };
  }
  if (missing.length > 0) {
    return {
      label,
      unit: 'bytes',
      budget,
      actual: null,
      status: 'missing',
      note: `cannot measure ${missing.join(', ')} (${bytes} bytes counted)`,
    };
  }
  return { label, unit: 'bytes', budget, actual: bytes, status: 'pass', note };
}

export interface BudgetVerdict {
  ok: boolean;
  failed: number;
  missing: number;
}

/** Fails on any broken budget, and on any missing row unless `allowMissing`. */
export function evaluate(rows: readonly BudgetRow[], allowMissing: boolean): BudgetVerdict {
  const failed = rows.filter((row) => row.status === 'fail').length;
  const missing = rows.filter((row) => row.status === 'missing').length;
  return { ok: failed === 0 && (allowMissing || missing === 0), failed, missing };
}

export function formatValue(value: number | null, unit: BudgetRow['unit']): string {
  if (value === null) return '-';
  if (unit === 'count') return value.toLocaleString('en-US');
  if (value >= 1024 * KB) return `${(value / (1024 * KB)).toFixed(2)} MB`;
  return `${(value / KB).toFixed(1)} KB`;
}

const STATUS_TEXT: Record<BudgetStatus, string> = {
  pass: 'pass',
  fail: 'FAIL',
  missing: 'missing',
};

/** A plain-text table: budget, actual value, limit, result, and what was measured. */
export function formatTable(rows: readonly BudgetRow[]): string {
  const header = ['Budget', 'Actual', 'Limit', 'Result', 'Measured'];
  const body = rows.map((row) => [
    row.label,
    formatValue(row.actual, row.unit),
    formatValue(row.budget, row.unit),
    STATUS_TEXT[row.status],
    row.note,
  ]);
  const widths = header.map((title, i) =>
    Math.max(title.length, ...body.map((cells) => (cells[i] ?? '').length)),
  );
  const line = (cells: string[]) =>
    cells
      .map((cell, i) => {
        if (i === cells.length - 1) return cell;
        const width = widths[i] ?? 0;
        return i === 1 || i === 2 ? cell.padStart(width) : cell.padEnd(width);
      })
      .join('  ');
  const rule = widths.map((width) => '-'.repeat(width)).join('  ');
  return [line(header), rule, ...body.map(line)].join('\n');
}

export interface CliOptions {
  dist: string;
  allowMissing: boolean;
  help: boolean;
}

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { dist: 'dist', allowMissing: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--') continue; // `pnpm budget -- --dist x` passes the separator through.
    if (arg === '--allow-missing') options.allowMissing = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--dist=')) options.dist = arg.slice('--dist='.length);
    else if (arg === '--dist') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error('--dist needs a folder.');
      options.dist = value;
    } else throw new Error(`Unknown argument ${JSON.stringify(arg)}.`);
  }
  if (options.dist === '') throw new Error('--dist needs a folder.');
  return options;
}

/** Every file under `root`, as `BuildFiles`. */
export function folderFiles(root: string): BuildFiles {
  let listed: string[] | null = null;
  return {
    list: () => {
      listed ??= (readdirSync(root, { recursive: true, encoding: 'utf8' }) as string[])
        .filter((path) => statSync(join(root, path)).isFile())
        .map((path) => path.split(sep).join('/'))
        .sort();
      return listed;
    },
    read: (path) => {
      try {
        return readFileSync(join(root, path));
      } catch {
        return null;
      }
    },
  };
}

const USAGE = 'usage: pnpm budget [--dist <dir>] [--allow-missing]';
const LOG = '[budget]';

function main(): number {
  let options: CliOptions;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${LOG} ${(error as Error).message}\n${LOG} ${USAGE}`);
    return 1;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  const root = resolve(import.meta.dirname, '..');
  const dist = resolve(options.dist);
  // Relative inside the working directory, absolute outside it.
  const shown = dist.startsWith(`${process.cwd()}${sep}`) ? relative(process.cwd(), dist) : dist;
  const files = folderFiles(dist);
  const manifestBytes = files.read(MANIFEST_FILE);
  if (manifestBytes === null) {
    console.error(
      `${LOG} ${join(shown, MANIFEST_FILE)} not found. Run \`pnpm build\` first ` +
        '(vite.config.ts must keep build.manifest: true).',
    );
    return 1;
  }
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Manifest;

  const metaPath = join(root, 'src/room/assets/room.meta.json');
  let meta: RoomMeta | null = null;
  try {
    meta = JSON.parse(readFileSync(metaPath, 'utf8')) as RoomMeta;
  } catch {
    console.warn(`${LOG} ${relative(root, metaPath)} could not be read.`);
  }

  const rows = measureBudgets({ manifest, files, meta });
  const verdict = evaluate(rows, options.allowMissing);
  console.log(`${LOG} build: ${shown} (gzip level 9, 1 KB = 1024 bytes)\n`);
  console.log(formatTable(rows));
  console.log('');
  if (verdict.failed > 0) console.error(`${LOG} ${verdict.failed} budget(s) over the limit.`);
  if (verdict.missing > 0) {
    const how = options.allowMissing
      ? 'allowed by --allow-missing'
      : 'pass --allow-missing to allow';
    const log = options.allowMissing ? console.warn : console.error;
    log(`${LOG} ${verdict.missing} budget(s) could not be measured (${how}).`);
  }
  if (verdict.ok) console.log(`${LOG} OK`);
  return verdict.ok ? 0 : 1;
}

if (resolve(process.argv[1] ?? '') === import.meta.filename) process.exit(main());
