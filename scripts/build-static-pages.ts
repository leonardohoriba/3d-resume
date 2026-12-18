/**
 * Post-build step, run by `pnpm build` right after `vite build`. It works on `dist/`:
 *
 * - renders `dist/resume/index.html` from src/pages/ResumePage.tsx: plain HTML, inlined CSS, no
 *   JavaScript;
 * - adds Open Graph tags and a JSON-LD `Person` to `dist/index.html`, plus a `<noscript>` link to
 *   /resume/ (unless the source index.html already has one), and inlines its entry stylesheet;
 * - writes `robots.txt`, and `sitemap.xml` when `SITE_URL` is set.
 *
 * Without `SITE_URL` (hosting is not decided yet) it skips the sitemap and every absolute URL (the
 * canonical links, `og:url` and the social card's `og:image`), and logs a notice. With it, the
 * social card (`OG_IMAGE` in src/app/site.ts, from `pnpm og`) is linked with its type, size and alt
 * text, after a check that the file in dist/ is what `OG_IMAGE` says. Every page it writes is
 * checked for phone-like strings first.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { loadEnv } from 'vite';
import { absoluteUrl, OG_IMAGE, parseSiteUrl, SITE_URL_ENV, site } from '../src/app/site.ts';
import { ui } from '../src/content/index.ts';
import { ResumePage } from '../src/pages/ResumePage.tsx';
import { personJsonLd, serializeJsonLd } from '../src/pages/structured-data.ts';
import { ICON_LINKS, type OgImage, socialTags } from './lib/head.ts';
import {
  compactCss,
  escapeHtml,
  fontFacesOf,
  hasTag,
  inlineStylesheet,
  insertBlock,
  removeBlock,
  renderTag,
} from './lib/html.ts';
import { imageInfo } from './lib/image-size.ts';
import { assertNoPhoneNumber } from './lib/phone-guard.ts';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const LOG = '[static-pages]';

const rel = (file: string) => relative(ROOT, file);

function write(file: string, content: string): void {
  assertNoPhoneNumber(content, rel(file));
  mkdirSync(resolve(file, '..'), { recursive: true });
  writeFileSync(file, content);
  const bytes = Buffer.byteLength(content);
  const size = bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
  console.log(`${LOG} wrote ${rel(file)} (${size})`);
}

/**
 * The social card in dist/, checked against `OG_IMAGE`: null (with a warning) when it is missing,
 * an error when its type or size is not what the tags would announce.
 */
function findOgImage(): OgImage | null {
  const file = join(DIST, OG_IMAGE.path);
  if (!existsSync(file)) {
    console.warn(`${LOG} ${rel(file)} not found; the pages link no social image. Run \`pnpm og\`.`);
    return null;
  }
  const info = imageInfo(readFileSync(file));
  if (
    info?.type !== OG_IMAGE.type ||
    info.width !== OG_IMAGE.width ||
    info.height !== OG_IMAGE.height
  ) {
    const found = info ? `${info.type} ${info.width}×${info.height}` : 'an unreadable image';
    throw new Error(
      `${LOG} ${rel(file)} is ${found}, not the ${OG_IMAGE.type} ${OG_IMAGE.width}×${OG_IMAGE.height} that OG_IMAGE (src/app/site.ts) declares. Run \`pnpm og\`.`,
    );
  }
  return { ...OG_IMAGE };
}

const jsonLdScript = (siteUrl: string | null) =>
  `<script type="application/ld+json">${serializeJsonLd(personJsonLd(siteUrl))}</script>`;

/** The hashed Inter file that the main build emitted, so /resume/ shares it with the desktop. */
function findInterFont(): string | null {
  const dir = join(DIST, 'assets');
  if (!existsSync(dir)) return null;
  const file = readdirSync(dir).find((name) =>
    /^inter-latin-wght-normal-[\w-]+\.woff2$/.test(name),
  );
  return file ? `/assets/${file}` : null;
}

function buildResumePage(siteUrl: string | null, ogImage: OgImage | null): void {
  const page = site.pages.resume;
  const font = findInterFont();
  if (!font)
    console.warn(`${LOG} Inter was not found in dist/assets; /resume/ falls back to Arial.`);

  const fontFace = font
    ? `@font-face {\nfont-family: "Inter Variable";\nfont-style: normal;\nfont-display: swap;\nfont-weight: 100 900;\nsrc: url("${font}") format("woff2");\n}`
    : '';
  // The metric-matched Inter fallback, so the swap to Inter shifts nothing.
  const fallbacks = fontFacesOf(
    compactCss(readFileSync(join(ROOT, 'src/styles/font-fallbacks.css'), 'utf8')),
    'Inter Fallback',
  );
  if (fallbacks.length === 0)
    throw new Error(`${LOG} "Inter Fallback" is missing from font-fallbacks.css.`);
  const css = compactCss(readFileSync(join(ROOT, 'src/pages/resume-page.css'), 'utf8'));

  const head = [
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${escapeHtml(page.title)}</title>`,
    renderTag({ name: 'description', content: page.description }),
    '<meta name="color-scheme" content="light dark" />',
    '<meta name="theme-color" content="#faf6f0" media="(prefers-color-scheme: light)" />',
    '<meta name="theme-color" content="#1d1a24" media="(prefers-color-scheme: dark)" />',
    ...ICON_LINKS.map(renderTag),
    ...socialTags(page, siteUrl, ogImage).map(renderTag),
    font ? `<link rel="preload" href="${font}" as="font" type="font/woff2" crossorigin />` : '',
    `<style>\n${[fontFace, ...fallbacks, css].filter(Boolean).join('\n')}\n</style>`,
    jsonLdScript(siteUrl),
  ].filter(Boolean);

  const body = render(h(ResumePage, null));
  const html = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    ...head.map((line) => `  ${line}`),
    '</head>',
    '<body>',
    body,
    '</body>',
    '</html>',
    '',
  ].join('\n');

  write(join(DIST, 'resume', 'index.html'), html);
}

/**
 * Inlines the entry stylesheet (the hero's and the HUD's, about 3 KB gzipped) into index.html, so
 * the first paint waits for no request but the page itself (see `inlineStylesheet`). The file
 * stays in dist/: `pnpm budget` reads it.
 */
function inlineEntryCss(html: string): string {
  const manifestFile = join(DIST, '.vite', 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Record<
    string,
    { css?: string[] }
  >;
  return (manifest['index.html']?.css ?? []).reduce(
    (out, css) => inlineStylesheet(out, `/${css}`, () => readFileSync(join(DIST, css), 'utf8')),
    html,
  );
}

function updateHomePage(siteUrl: string | null, ogImage: OgImage | null): void {
  const file = join(DIST, 'index.html');
  const source = readFileSync(join(ROOT, 'index.html'), 'utf8');
  let html = inlineEntryCss(readFileSync(file, 'utf8'));
  const resumePath = site.pages.resume.path;

  // Tags the source index.html already declares win; only the missing ones are added.
  const existing = removeBlock(html, 'head');
  const tags = socialTags(site.pages.home, siteUrl, ogImage).filter(
    (tag) => !hasTag(existing, tag),
  );
  const noscriptLink = new RegExp(
    `<noscript\\b[^>]*>[\\s\\S]*?href=["']${resumePath}["'][\\s\\S]*?</noscript>`,
    'i',
  );
  const addNoscript = !noscriptLink.test(source);

  const head = [...tags.map(renderTag), jsonLdScript(siteUrl)];
  // Without JavaScript "Open computer" cannot work, so the resume link takes its place.
  if (addNoscript)
    head.push('<noscript><style>.open-computer { display: none; }</style></noscript>');
  html = insertBlock(html, 'head', head.join('\n'), /<\/head>/i);

  if (addNoscript) {
    const link = `<noscript><a class="hero__resume-link" href="${resumePath}">${escapeHtml(ui.hud.resumeLink)}</a></noscript>`;
    const button = /<button\b[^>]*\bid="open-computer"[^>]*>[\s\S]*?<\/button>/i;
    html = button.test(html)
      ? insertBlock(html, 'noscript', link, button, 'after')
      : insertBlock(html, 'noscript', link, /<\/body>/i);
  }

  write(file, html);
}

function writeCrawlerFiles(siteUrl: string | null): void {
  const robots = ['User-agent: *', 'Allow: /'];
  const sitemap = join(DIST, 'sitemap.xml');

  if (siteUrl) {
    robots.push('', `Sitemap: ${absoluteUrl(siteUrl, '/sitemap.xml')}`);
    const urls = Object.values(site.pages).map(
      (page) => `  <url><loc>${escapeHtml(absoluteUrl(siteUrl, page.path))}</loc></url>`,
    );
    write(
      sitemap,
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls,
        '</urlset>',
        '',
      ].join('\n'),
    );
  } else {
    rmSync(sitemap, { force: true });
  }

  write(join(DIST, 'robots.txt'), `${robots.join('\n')}\n`);
}

function main(): void {
  if (!existsSync(join(DIST, 'index.html'))) {
    console.error(
      `${LOG} dist/index.html not found. Run \`pnpm build\`, which runs vite build first.`,
    );
    process.exit(1);
  }

  // Same sources as Vite: .env files, then the process environment.
  const env = loadEnv('production', ROOT, '');
  const siteUrl = parseSiteUrl(env[SITE_URL_ENV]);
  const ogImage = findOgImage();

  buildResumePage(siteUrl, ogImage);
  updateHomePage(siteUrl, ogImage);
  writeCrawlerFiles(siteUrl);

  if (siteUrl) {
    console.log(`${LOG} site URL: ${siteUrl}`);
  } else {
    console.info(
      `${LOG} notice: ${SITE_URL_ENV} is not set, so sitemap.xml and the absolute canonical and Open Graph URLs were skipped. When hosting is decided, build with ${SITE_URL_ENV}=https://<domain> pnpm build.`,
    );
  }
}

main();
