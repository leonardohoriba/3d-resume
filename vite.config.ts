import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

/**
 * `vite preview` serves `dist/resume/index.html` at `/resume/`, but at `/resume` its SPA fallback
 * returns the home page. Redirect to the trailing slash, as a static host does.
 */
function previewTrailingSlash(): Plugin {
  return {
    name: 'preview-trailing-slash',
    configurePreviewServer(server) {
      const outDir = resolve(server.config.root, server.config.build.outDir);
      server.middlewares.use((req, res, next) => {
        const [pathname = '/', query] = (req.url ?? '/').split('?');
        const isPageDir =
          !pathname.endsWith('/') &&
          !extname(pathname) &&
          existsSync(join(outDir, pathname, 'index.html'));
        if (!isPageDir) return next();
        res.statusCode = 301;
        res.setHeader('Location', `${pathname}/${query ? `?${query}` : ''}`);
        res.end();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    // The desktop UI uses Preact directly; no React compat aliases needed.
    preact({ reactAliasesEnabled: false }),
    previewTrailingSlash(),
  ],
  // SITE_URL (no default; see src/app/site.ts) is public, so client code may read it.
  envPrefix: ['VITE_', 'SITE_URL'],
  build: {
    // Chrome/Edge 111, Firefox 114, Safari 16.4: every browser with solid WebGL2 and ES2022.
    target: 'baseline-widely-available',
    // All supported browsers handle <link rel="modulepreload">; skip the polyfill bytes.
    modulePreload: { polyfill: false },
    // Fonts and textures stay as hashed files so they can be cached immutably.
    assetsInlineLimit: 0,
    sourcemap: false,
    // The room chunk is mostly three.js (about 680 KB raw). The budgets that matter are in
    // gzip (CLAUDE.md, "Performance budgets"), so only warn above this raw size.
    chunkSizeWarningLimit: 750,
    // .vite/manifest.json maps source modules to emitted chunks for `pnpm budget`.
    manifest: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
