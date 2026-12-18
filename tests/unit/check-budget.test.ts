// @vitest-environment node
/**
 * The pure parts of scripts/check-budget.ts, on small fixture manifests and in-memory builds.
 */
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  BUDGETS,
  type BudgetRow,
  type BuildFiles,
  collectChunks,
  evaluate,
  type FontFace,
  fontFaces,
  formatTable,
  formatValue,
  gzipSize,
  KB,
  linkedFonts,
  type Manifest,
  measureBudgets,
  parseArgs,
  preloadedFonts,
  sumSizes,
  usedFonts,
} from '../../scripts/check-budget.ts';
import type { RoomMeta } from '../../src/room/contract.ts';

function memoryFiles(entries: Record<string, Uint8Array | string>): BuildFiles {
  const encoder = new TextEncoder();
  const files = new Map(
    Object.entries(entries).map(([path, data]) => [
      path,
      typeof data === 'string' ? encoder.encode(data) : data,
    ]),
  );
  return { list: () => [...files.keys()].sort(), read: (path) => files.get(path) ?? null };
}

/** Deterministic bytes that gzip cannot shrink, so a size in KB stays about that size. */
function noise(length: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    bytes[i] = state >>> 24;
  }
  return bytes;
}

/** Shaped like Vite's manifest: the room and desktop import the entry and shared chunks. */
const MANIFEST: Manifest = {
  'index.html': {
    file: 'assets/index.js',
    src: 'index.html',
    isEntry: true,
    imports: ['_shared.js'],
    dynamicImports: ['src/room/index.ts', 'src/os/index.tsx'],
    css: ['assets/index.css'],
    assets: ['assets/room.glb', 'assets/nunito.woff2', 'assets/inter.woff2'],
  },
  '_shared.js': { file: 'assets/shared.js' },
  'src/room/index.ts': {
    file: 'assets/room.js',
    src: 'src/room/index.ts',
    isDynamicEntry: true,
    imports: ['index.html', '_shared.js', '_three.js'],
    dynamicImports: ['src/room/debug/DebugPanel.ts'],
  },
  '_three.js': { file: 'assets/three.js', imports: ['_shared.js'] },
  'src/room/debug/DebugPanel.ts': {
    file: 'assets/debug.js',
    isDynamicEntry: true,
    imports: ['src/room/index.ts', 'index.html'],
  },
  'src/os/index.tsx': {
    file: 'assets/os.js',
    src: 'src/os/index.tsx',
    isDynamicEntry: true,
    imports: ['index.html', '_preact.js'],
    css: ['assets/os.css', 'assets/index.css'],
  },
  '_preact.js': { file: 'assets/preact.js', css: ['assets/preact.css'] },
  'src/room/assets/room.glb': { file: 'assets/room.glb', src: 'src/room/assets/room.glb' },
};

const HTML = `<!doctype html><html><head>
<link
  rel="preload"
  href="/assets/nunito.woff2"
  as="font"
  type="font/woff2"
  crossorigin
/>
<script type="module" crossorigin src="/assets/index.js"></script>
<link rel="stylesheet" crossorigin href="/assets/index.css">
</head><body><h1>Hello</h1></body></html>`;

/**
 * Like the real entry CSS: both faces declared, minified the way Vite writes them, and only
 * Nunito used on the room view (Inter sits in a custom property nothing there reads).
 */
const INDEX_CSS =
  '@font-face{font-family:Nunito Variable;font-display:swap;src:url(/assets/nunito.woff2)format("woff2")}' +
  '@font-face{font-family:"Inter Variable";src:url(/assets/inter.woff2) format("woff2")}' +
  ':root{--font-hud:"Nunito Variable", "Nunito", Arial, sans-serif;--font-ui:"Inter Variable", Arial, sans-serif}' +
  '.hero{font-family:var(--font-hud)}' +
  'body { margin: 0 }'.repeat(100);

/** Like the real desktop CSS: Inter for the UI, Nunito for the sticky note. */
const OS_CSS =
  ':root{--os-font:"Inter Variable", "Inter", Arial, sans-serif;--os-font-note:"Nunito Variable", Arial, sans-serif}' +
  '.lh-os{font-family:var(--os-font)}.lh-note{font-family:var(--os-font-note)}' +
  '.window { color: red }'.repeat(100);

const BUILD: Record<string, Uint8Array | string> = {
  'index.html': HTML,
  'assets/index.js': 'console.log("entry");'.repeat(200),
  'assets/shared.js': 'export const shared = 1;'.repeat(50),
  'assets/index.css': INDEX_CSS,
  'assets/room.js': noise(40 * KB, 2),
  'assets/three.js': noise(60 * KB, 3),
  'assets/debug.js': noise(300 * KB, 4),
  'assets/os.js': noise(10 * KB, 5),
  'assets/preact.js': noise(8 * KB, 6),
  'assets/os.css': OS_CSS,
  'assets/preact.css': '.dock { color: blue }'.repeat(10),
  'assets/nunito.woff2': noise(30 * KB, 7),
  'assets/inter.woff2': noise(20 * KB, 8),
  'assets/room.glb': noise(100 * KB, 9),
  '.vite/manifest.json': JSON.stringify(MANIFEST),
};

const META: RoomMeta = {
  bytes: 100 * KB,
  triangles: 12_135,
  materials: 3,
  drawCalls: 18,
  lighting: 'realtime',
  contract: 1,
  camera: { position: [3.5, 1.97, 3.9], target: [1.3, 0.95, 0.65], fov: 35 },
};

function measure(
  options: {
    build?: Record<string, Uint8Array | string>;
    manifest?: Manifest;
    meta?: RoomMeta | null;
  } = {},
): BudgetRow[] {
  return measureBudgets({
    manifest: options.manifest ?? MANIFEST,
    files: memoryFiles({ ...BUILD, ...options.build }),
    meta: options.meta === undefined ? META : options.meta,
  });
}

function without(manifest: Manifest, key: string): Manifest {
  const copy = { ...manifest };
  delete copy[key];
  return copy;
}

const withoutDesktop = without(MANIFEST, 'src/os/index.tsx');
const withoutRoom = without(MANIFEST, 'src/room/index.ts');

function row(rows: BudgetRow[], label: string): BudgetRow {
  const found = rows.find((candidate) => candidate.label === label);
  if (!found) throw new Error(`No row "${label}" in ${rows.map((r) => r.label).join(', ')}`);
  return found;
}

const gz = (path: string): number => {
  const data = memoryFiles(BUILD).read(path);
  if (!data) throw new Error(`No fixture file ${path}`);
  return gzipSize(data);
};

describe('collectChunks', () => {
  it('walks static imports and collects JS and CSS files', () => {
    expect(collectChunks(MANIFEST, 'index.html')).toEqual({
      keys: ['index.html', '_shared.js'],
      js: ['assets/index.js', 'assets/shared.js'],
      css: ['assets/index.css'],
    });
  });

  it('leaves out the excluded group and does not follow dynamic imports', () => {
    const entry = collectChunks(MANIFEST, 'index.html');
    expect(collectChunks(MANIFEST, 'src/room/index.ts', entry)).toEqual({
      keys: ['src/room/index.ts', '_three.js'],
      js: ['assets/room.js', 'assets/three.js'],
      css: [],
    });
  });

  it("drops the excluded group's CSS and keeps CSS from nested imports", () => {
    const entry = collectChunks(MANIFEST, 'index.html');
    expect(collectChunks(MANIFEST, 'src/os/index.tsx', entry)?.css).toEqual([
      'assets/os.css',
      'assets/preact.css',
    ]);
  });

  it('returns null for a chunk that is not in the manifest', () => {
    expect(collectChunks({ 'index.html': { file: 'a.js' } }, 'src/os/index.tsx')).toBeNull();
  });

  it('survives import cycles and lists each file once', () => {
    const cyclic: Manifest = {
      a: { file: 'a.js', imports: ['b', 'b'] },
      b: { file: 'b.js', imports: ['a'], css: ['x.css'] },
      c: { file: 'a.js', css: ['x.css'] },
    };
    expect(collectChunks(cyclic, 'a')).toEqual({
      keys: ['a', 'b'],
      js: ['a.js', 'b.js'],
      css: ['x.css'],
    });
  });
});

describe('gzip sizes', () => {
  it('measures gzip at level 9', () => {
    const text = new TextEncoder().encode('const room = 1;\n'.repeat(500));
    expect(gzipSize(text)).toBe(gzipSync(text, { level: 9 }).length);
    expect(gzipSize(text)).toBeLessThan(text.byteLength / 10);
  });

  it('sums each file gzipped on its own, and reports files that are not in the build', () => {
    const files = memoryFiles(BUILD);
    expect(
      sumSizes(files, ['assets/index.js', 'assets/shared.js', 'assets/gone.js'], true),
    ).toEqual({
      bytes: gz('assets/index.js') + gz('assets/shared.js'),
      missing: ['assets/gone.js'],
    });
  });

  it('sums stored sizes when gzip is off', () => {
    const files = memoryFiles(BUILD);
    expect(sumSizes(files, ['assets/nunito.woff2', 'assets/inter.woff2'], false)).toEqual({
      bytes: 50 * KB,
      missing: [],
    });
  });
});

describe('preloadedFonts', () => {
  it('finds font preloads in any attribute order and quoting', () => {
    const html = `
      <link rel="preload" href="/assets/a.woff2" as="font" crossorigin>
      <link as='font' crossorigin href='/assets/b.woff2?v=2' rel='preload'>
      <link rel=preload as=font href=assets/c.woff2>
      <link rel="stylesheet" href="/assets/index.css">
      <link rel="modulepreload" href="/assets/room.js">
      <link rel="preload" as="image" href="/poster.webp">
      <link rel="preload" as="font" href="https://fonts.example.com/x.woff2">
      <link rel="preload" href="/assets/a.woff2" as="font">`;
    expect(preloadedFonts(html)).toEqual(['assets/a.woff2', 'assets/b.woff2', 'assets/c.woff2']);
  });

  it('reads the multi-line link Vite writes', () => {
    expect(preloadedFonts(HTML)).toEqual(['assets/nunito.woff2']);
  });
});

describe('fonts in stylesheets', () => {
  it('reads @font-face rules, minified or not, with URLs relative to the sheet', () => {
    const css = `/* @font-face{font-family:Gone;src:url(gone.woff2)} */
      @font-face{font-family:Nunito Variable;src:url(/assets/nunito.woff2)format("woff2")}
      @font-face {
        font-family: 'Inter  Variable';
        src: url("inter.woff2?v=4") format("woff2"), url(inter.woff) format("woff");
      }
      @font-face{font-family:Remote;src:url(https://fonts.example.com/r.woff2)}
      @font-face{font-family:NoFile;font-display:swap}`;
    expect(fontFaces({ path: 'assets/index.css', css })).toEqual([
      { family: 'nunito variable', file: 'assets/nunito.woff2' },
      { family: 'inter variable', file: 'assets/inter.woff2' },
    ]);
  });

  it('lists every font file a stylesheet links to', () => {
    const css =
      '@font-face{font-family:X;src:url(./x.woff2)}.a{background:url(/bg.png)}' +
      '.b{mask:url("../fonts/y.ttf")}.c{background:url(data:image/png;base64,AAAA)}';
    expect(linkedFonts([{ path: 'assets/os.css', css }])).toEqual([
      'assets/x.woff2',
      'fonts/y.ttf',
    ]);
  });

  describe('usedFonts', () => {
    const faces: FontFace[] = [
      { family: 'nunito variable', file: 'n.woff2' },
      { family: 'inter variable', file: 'i.woff2' },
      { family: 'mono', file: 'm.woff2' },
    ];
    const used = (css: string) => usedFonts([{ path: 'assets/x.css', css }], faces);

    it('counts a family stored in a custom property only where a declaration reads it', () => {
      expect(
        used(
          ':root{--font-hud:"Nunito Variable";--font-ui:"Inter Variable"}' +
            '.hero{font-family:var(--font-hud)}',
        ),
      ).toEqual(['n.woff2']);
    });

    it('resolves nested var() and fallbacks', () => {
      expect(
        used(
          ':root{--a:var(--b);--b:Mono}p{font-family:var(--a)}' +
            'h1{font-family:var(--none, "Inter Variable")}',
        ),
      ).toEqual(['i.woff2', 'm.woff2']);
    });

    it('reads the font shorthand, quoted or not', () => {
      expect(
        used('p{font:600 14px/1.2 Inter Variable,sans-serif}b{font: italic 12px "Mono"}'),
      ).toEqual(['i.woff2', 'm.woff2']);
    });

    it('ignores other font properties and the @font-face rules themselves', () => {
      expect(
        used(
          '@font-face{font-family:Mono;src:url(m.woff2)}' +
            'p{font-size:14px;font-weight:600;-webkit-font-smoothing:antialiased;font:inherit}',
        ),
      ).toEqual([]);
    });

    it('reads custom properties and declarations across sheets', () => {
      const sheets = [
        { path: 'assets/a.css', css: ':root{--ui:"Inter Variable"}' },
        { path: 'assets/b.css', css: 'body{font-family:var(--ui)}' },
      ];
      expect(usedFonts(sheets, faces)).toEqual(['i.woff2']);
    });
  });
});

describe('measureBudgets', () => {
  it('passes a build within every budget', () => {
    const rows = measure();
    expect(rows.map((r) => [r.label, r.status])).toEqual([
      ['Entry JS (gzip)', 'pass'],
      ['Room chunk JS (gzip)', 'pass'],
      ['Desktop chunk JS (gzip)', 'pass'],
      ['Desktop chunk CSS (gzip)', 'pass'],
      ['Fonts on the room view', 'pass'],
      ['Desktop fonts', 'pass'],
      ['room.glb (realtime)', 'pass'],
      ['Until the room is interactive', 'pass'],
      ['Scene draw calls', 'pass'],
      ['Scene triangles', 'pass'],
      ['Scene materials', 'pass'],
    ]);
    expect(evaluate(rows, false)).toEqual({ ok: true, failed: 0, missing: 0 });
  });

  it('counts the room chunk without the entry and without its dynamic imports', () => {
    const rows = measure();
    expect(row(rows, 'Entry JS (gzip)').actual).toBe(
      gz('assets/index.js') + gz('assets/shared.js'),
    );
    expect(row(rows, 'Room chunk JS (gzip)').actual).toBe(
      gz('assets/room.js') + gz('assets/three.js'),
    );
    expect(row(rows, 'Desktop chunk CSS (gzip)').actual).toBe(
      gz('assets/os.css') + gz('assets/preact.css'),
    );
  });

  it('adds up what loads until the room is interactive', () => {
    const total =
      gz('index.html') +
      gz('assets/index.js') +
      gz('assets/shared.js') +
      gz('assets/index.css') +
      30 * KB + // the preloaded font, stored size
      gz('assets/room.js') +
      gz('assets/three.js') +
      100 * KB; // room.glb, stored size
    expect(row(measure(), 'Until the room is interactive').actual).toBe(total);
  });

  it('checks the window photo only when the build has it', () => {
    const manifest: Manifest = {
      ...MANIFEST,
      'src/room/assets/backdrop-high.webp': {
        file: 'assets/backdrop-high.webp',
        src: 'src/room/assets/backdrop-high.webp',
      },
      'src/room/assets/backdrop-low.webp': {
        file: 'assets/backdrop-low.webp',
        src: 'src/room/assets/backdrop-low.webp',
      },
    };
    const build = {
      'assets/backdrop-high.webp': noise(200 * KB, 12),
      'assets/backdrop-low.webp': noise(120 * KB, 13),
    };
    const rows = measure({ manifest, build });
    expect(row(rows, 'Backdrop photo (high)')).toMatchObject({
      actual: 200 * KB,
      status: 'pass',
      note: 'assets/backdrop-high.webp',
    });
    expect(row(rows, 'Backdrop photo (low)')).toMatchObject({ actual: 120 * KB, status: 'fail' });
    // It loads after the room is interactive.
    expect(row(rows, 'Until the room is interactive').actual).toBe(
      row(measure(), 'Until the room is interactive').actual,
    );
    // Without a photo there is no row, and nothing is missing.
    expect(measure().some((r) => r.label.startsWith('Backdrop photo'))).toBe(false);
  });

  it('fails a budget that is over its limit', () => {
    const rows = measure({ build: { 'assets/index.js': noise(30 * KB, 10) } });
    const entry = row(rows, 'Entry JS (gzip)');
    expect(entry.status).toBe('fail');
    expect(entry.actual).toBeGreaterThan(BUDGETS.entryJs);
    expect(evaluate(rows, true)).toEqual({ ok: false, failed: 1, missing: 0 });
  });

  it('counts the fonts the room view preloads or uses, not the ones it only declares', () => {
    expect(row(measure(), 'Fonts on the room view')).toMatchObject({
      actual: 30 * KB,
      status: 'pass',
      note: 'assets/nunito.woff2',
    });
  });

  it('counts a font the room view uses without preloading it', () => {
    const build = {
      'index.html': HTML.replace(/<link\s+rel="preload"[^>]*>/, ''),
      'assets/index.css': `@font-face{font-family:Hero;src:url(hero.woff2)}h1{font:700 3rem Hero}${INDEX_CSS}`,
      'assets/hero.woff2': noise(40 * KB, 11),
    };
    expect(preloadedFonts(build['index.html'])).toEqual([]);
    expect(row(measure({ build }), 'Fonts on the room view')).toMatchObject({
      actual: 70 * KB,
      status: 'fail',
      note: 'assets/hero.woff2, assets/nunito.woff2',
    });
  });

  it('counts the fonts the desktop adds to the room view', () => {
    // The desktop also uses Nunito (the sticky note), which the room view has already loaded.
    expect(row(measure(), 'Desktop fonts')).toMatchObject({
      actual: 20 * KB,
      status: 'pass',
      note: 'assets/inter.woff2',
    });
  });

  it('counts a font file the desktop CSS links to, and fails over the desktop limit', () => {
    const build = {
      'assets/os.css': `@font-face{font-family:Mono;src:url(mono.woff2)}${OS_CSS}`,
      'assets/mono.woff2': noise(40 * KB, 12),
    };
    const desktopFonts = row(measure({ build }), 'Desktop fonts');
    expect(desktopFonts).toMatchObject({ actual: 60 * KB, status: 'fail' });
    expect(desktopFonts.budget).toBe(BUDGETS.desktopFonts);
    expect(desktopFonts.note).toBe('assets/mono.woff2, assets/inter.woff2');
  });

  it('uses the baked limit for room.glb when the meta says the lighting is baked', () => {
    const build = { 'assets/room.glb': noise(1024 * KB, 12) };
    expect(row(measure({ build }), 'room.glb (realtime)').status).toBe('fail');
    const baked = measure({ build, meta: { ...META, bytes: 1024 * KB, lighting: 'baked' } });
    expect(row(baked, 'room.glb (baked)')).toMatchObject({
      budget: BUDGETS.glbBaked,
      status: 'pass',
    });
  });

  it('notes a stale room.meta.json', () => {
    const note = row(measure({ meta: { ...META, bytes: 1 } }), 'room.glb (realtime)').note;
    expect(note).toContain('pnpm room:meta');
  });

  it('fails the scene numbers from room.meta.json', () => {
    const rows = measure({ meta: { ...META, triangles: 60_001, materials: 5 } });
    expect(row(rows, 'Scene triangles').status).toBe('fail');
    expect(row(rows, 'Scene materials').status).toBe('fail');
    expect(row(rows, 'Scene draw calls').status).toBe('pass');
  });
});

describe('missing chunks', () => {
  it('reports chunks that are not in the manifest as missing', () => {
    const rows = measure({ manifest: withoutDesktop });
    for (const label of ['Desktop chunk JS (gzip)', 'Desktop chunk CSS (gzip)', 'Desktop fonts']) {
      expect(row(rows, label)).toMatchObject({ actual: null, status: 'missing' });
      expect(row(rows, label).note).toContain('src/os/index.tsx');
    }
  });

  it('fails on missing rows unless they are allowed', () => {
    const rows = measure({ manifest: withoutDesktop });
    expect(evaluate(rows, false)).toEqual({ ok: false, failed: 0, missing: 3 });
    expect(evaluate(rows, true)).toEqual({ ok: true, failed: 0, missing: 3 });
  });

  it('reports the fonts as missing when a stylesheet they come from is not in the build', () => {
    const files = memoryFiles(BUILD);
    const rows = measureBudgets({
      manifest: MANIFEST,
      files: { list: files.list, read: (p) => (p === 'assets/index.css' ? null : files.read(p)) },
      meta: META,
    });
    // The desktop's faces are declared in the entry CSS, so its fonts cannot be listed either.
    for (const label of [
      'Fonts on the room view',
      'Desktop fonts',
      'Until the room is interactive',
    ]) {
      expect(row(rows, label)).toMatchObject({ actual: null, status: 'missing' });
    }
    expect(row(rows, 'Fonts on the room view').note).toContain('assets/index.css');
    expect(row(rows, 'Desktop fonts').note).toContain('assets/index.css');
  });

  it('reports a file the manifest names but the build lacks', () => {
    const files = memoryFiles(BUILD);
    const rows = measureBudgets({
      manifest: MANIFEST,
      files: { list: files.list, read: (p) => (p === 'assets/three.js' ? null : files.read(p)) },
      meta: META,
    });
    expect(row(rows, 'Room chunk JS (gzip)')).toMatchObject({ status: 'missing' });
    expect(row(rows, 'Room chunk JS (gzip)').note).toContain('assets/three.js');
  });

  it('marks the total missing while the room chunk is, unless the rest is already over', () => {
    expect(row(measure({ manifest: withoutRoom }), 'Until the room is interactive')).toMatchObject({
      actual: null,
      status: 'missing',
    });
    const heavy = measure({ manifest: withoutRoom, build: { 'assets/room.glb': noise(700 * KB) } });
    expect(row(heavy, 'Until the room is interactive').status).toBe('fail');
  });

  it('reports the scene rows as missing without room.meta.json', () => {
    const rows = measure({ meta: null });
    expect(row(rows, 'Scene triangles').status).toBe('missing');
    expect(row(rows, 'room.glb (realtime)').status).toBe('pass');
  });
});

describe('the desktop chunk', () => {
  /**
   * Shaped like the real build: the entry has no static imports, the room and the desktop share
   * chunks, and each app is a dynamic import of the desktop chunk that imports it back.
   */
  const LAZY_APPS: Manifest = {
    'index.html': {
      file: 'assets/index.js',
      src: 'index.html',
      isEntry: true,
      dynamicImports: ['src/hud/musicPlayer.ts', 'src/os/index.tsx', 'src/room/index.ts'],
      css: ['assets/index.css'],
      assets: ['assets/room.glb', 'assets/nunito.woff2', 'assets/inter.woff2'],
    },
    '_settings.js': { file: 'assets/settings.js', imports: ['index.html'] },
    '_wallpaper.js': { file: 'assets/wallpaper.js' },
    '_common.js': { file: 'assets/common.js', imports: ['src/os/index.tsx', 'index.html'] },
    'src/hud/musicPlayer.ts': {
      file: 'assets/musicPlayer.js',
      isDynamicEntry: true,
      imports: ['index.html', '_settings.js'],
      css: ['assets/musicPlayer.css'],
    },
    'src/room/index.ts': {
      file: 'assets/room.js',
      isDynamicEntry: true,
      imports: ['index.html', '_settings.js', '_wallpaper.js'],
    },
    'src/os/index.tsx': {
      file: 'assets/os.js',
      isDynamicEntry: true,
      imports: ['index.html', '_settings.js', '_wallpaper.js'],
      dynamicImports: ['src/os/apps/About.tsx', 'src/os/apps/Terminal.tsx'],
      css: ['assets/os.css'],
    },
    'src/os/apps/About.tsx': {
      file: 'assets/About.js',
      isDynamicEntry: true,
      imports: ['src/os/index.tsx', 'index.html', '_common.js'],
      css: ['assets/About.css'],
    },
    'src/os/apps/Terminal.tsx': {
      file: 'assets/Terminal.js',
      isDynamicEntry: true,
      imports: ['src/os/index.tsx', '_settings.js'],
      css: ['assets/Terminal.css'],
    },
    'src/room/assets/room.glb': { file: 'assets/room.glb', src: 'src/room/assets/room.glb' },
  };

  const files = memoryFiles({
    ...BUILD,
    '.vite/manifest.json': JSON.stringify(LAZY_APPS),
    'assets/settings.js': noise(3 * KB, 20),
    'assets/wallpaper.js': noise(4 * KB, 21),
    'assets/common.js': noise(2 * KB, 22),
    'assets/About.js': noise(30 * KB, 23),
    'assets/About.css': '.about { color: green }'.repeat(50),
    'assets/Terminal.js': noise(30 * KB, 24),
    'assets/Terminal.css': '.term { color: black }'.repeat(50),
    'assets/musicPlayer.js': noise(5 * KB, 25),
    'assets/musicPlayer.css': '.player { color: gray }'.repeat(50),
  });
  const size = (path: string): number => {
    const data = files.read(path);
    if (!data) throw new Error(`No fixture file ${path}`);
    return gzipSize(data);
  };

  it('is src/os/index.tsx and its static imports: shared chunks in, the entry and apps out', () => {
    const entry = collectChunks(LAZY_APPS, 'index.html');
    expect(collectChunks(LAZY_APPS, 'src/os/index.tsx', entry)).toEqual({
      keys: ['src/os/index.tsx', '_settings.js', '_wallpaper.js'],
      js: ['assets/os.js', 'assets/settings.js', 'assets/wallpaper.js'],
      css: ['assets/os.css'],
    });
  });

  it('is what the desktop rows measure', () => {
    const rows = measureBudgets({ manifest: LAZY_APPS, files, meta: META });
    expect(row(rows, 'Desktop chunk JS (gzip)')).toMatchObject({
      actual: size('assets/os.js') + size('assets/settings.js') + size('assets/wallpaper.js'),
      status: 'pass',
      note: 'assets/os.js, assets/settings.js, assets/wallpaper.js',
    });
    expect(row(rows, 'Desktop chunk CSS (gzip)')).toMatchObject({
      actual: size('assets/os.css'),
      note: 'assets/os.css',
    });
    // Counting the lazy apps would break the budget.
    expect(size('assets/About.js') + size('assets/Terminal.js')).toBeGreaterThan(BUDGETS.desktopJs);
  });

  it('counts a chunk the room and the desktop share in both', () => {
    const rows = measureBudgets({ manifest: LAZY_APPS, files, meta: META });
    expect(row(rows, 'Room chunk JS (gzip)').actual).toBe(
      size('assets/room.js') + size('assets/settings.js') + size('assets/wallpaper.js'),
    );
  });
});

describe('output and arguments', () => {
  it('formats sizes in KB and MB, and counts with separators', () => {
    expect(formatValue(25 * KB, 'bytes')).toBe('25.0 KB');
    expect(formatValue(BUDGETS.glbBaked, 'bytes')).toBe('1.50 MB');
    expect(formatValue(60_000, 'count')).toBe('60,000');
    expect(formatValue(null, 'bytes')).toBe('-');
  });

  it('prints one line per budget with its result', () => {
    const rows = measure({ manifest: withoutDesktop });
    const lines = formatTable(rows).split('\n');
    expect(lines).toHaveLength(rows.length + 2);
    expect(lines[0]).toMatch(/^Budget\s+Actual\s+Limit\s+Result\s+Measured$/);
    expect(formatTable(rows)).toContain('missing');
    expect(formatTable(measure({ meta: { ...META, drawCalls: 41 } }))).toMatch(
      /Scene draw calls\s+41\s+40\s+FAIL/,
    );
  });

  it('parses --dist, --allow-missing and the pnpm separator', () => {
    expect(parseArgs([])).toEqual({ dist: 'dist', allowMissing: false, help: false });
    expect(parseArgs(['--', '--dist', 'out', '--allow-missing'])).toEqual({
      dist: 'out',
      allowMissing: true,
      help: false,
    });
    expect(parseArgs(['--dist=/tmp/x']).dist).toBe('/tmp/x');
    expect(() => parseArgs(['--dist'])).toThrow('--dist needs a folder');
    expect(() => parseArgs(['--fast'])).toThrow('Unknown argument');
  });
});
