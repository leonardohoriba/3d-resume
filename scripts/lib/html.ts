/**
 * Small string helpers for post-processing built HTML. The inputs are Vite's own output and our
 * own templates, so plain string operations are enough; there is no HTML parser here.
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for use in element content or a double-quoted attribute. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

/** A `<link>`: its rel and href, and the type and sizes an icon declares. */
export interface LinkTag {
  rel: string;
  href: string;
  type?: string;
  sizes?: string;
}

export type MetaTag =
  | { name: string; content: string }
  | { property: string; content: string }
  | LinkTag;

/** Renders a `<meta>` (name or property) or a `<link>` (rel, href, then type and sizes if set). */
export function renderTag(tag: MetaTag): string {
  if ('rel' in tag) {
    const attrs = (['rel', 'href', 'type', 'sizes'] as const)
      .filter((key) => tag[key] !== undefined)
      .map((key) => `${key}="${escapeHtml(tag[key] ?? '')}"`);
    return `<link ${attrs.join(' ')} />`;
  }
  const [key, value] = 'name' in tag ? ['name', tag.name] : ['property', tag.property];
  return `<meta ${key}="${escapeHtml(value)}" content="${escapeHtml(tag.content)}" />`;
}

/** Whether `html` already declares this tag's name, property or rel. */
export function hasTag(html: string, tag: MetaTag): boolean {
  const [key, value] =
    'rel' in tag
      ? ['rel', tag.rel]
      : 'name' in tag
        ? ['name', tag.name]
        : ['property', tag.property];
  return new RegExp(`<(?:meta|link)\\b[^>]*\\b${key}=["']${escapeRegExp(value)}["']`, 'i').test(
    html,
  );
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const blockStart = (id: string) => `<!-- static-pages:${id} -->`;
const blockEnd = (id: string) => `<!-- /static-pages:${id} -->`;

/** Removes a block that a previous run inserted, so running the script twice is harmless. */
export function removeBlock(html: string, id: string): string {
  const pattern = new RegExp(
    `\\s*${escapeRegExp(blockStart(id))}[\\s\\S]*?${escapeRegExp(blockEnd(id))}`,
    'g',
  );
  return html.replace(pattern, '');
}

/**
 * Inserts `content`, wrapped in marker comments and indented like the anchor's line, on its own
 * lines before or after the first match of `anchor`. An earlier block with the same id is replaced.
 */
export function insertBlock(
  html: string,
  id: string,
  content: string,
  anchor: RegExp,
  position: 'before' | 'after' = 'before',
): string {
  const clean = removeBlock(html, id);
  const match = anchor.exec(clean);
  if (!match) throw new Error(`static-pages: anchor ${anchor} not found for block "${id}".`);

  const lineStart = clean.lastIndexOf('\n', match.index) + 1;
  const indent = /^[ \t]*/.exec(clean.slice(lineStart))?.[0] ?? '';
  const block = [blockStart(id), ...content.split('\n'), blockEnd(id)]
    .map((line) => `${indent}${line}`)
    .join('\n');

  if (position === 'after') {
    const end = match.index + match[0].length;
    return `${clean.slice(0, end)}\n${block}${clean.slice(end)}`;
  }
  // The anchor starts its line: put the block on the lines above it.
  if (clean.slice(lineStart, match.index).trim() === '') {
    return `${clean.slice(0, lineStart)}${block}\n${clean.slice(lineStart)}`;
  }
  return `${clean.slice(0, match.index)}\n${block}\n${indent}${clean.slice(match.index)}`;
}

/** Drops comments and indentation from a stylesheet before it is inlined. */
export function compactCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

/** The `@font-face` rules of a stylesheet that declare `family` (quoted or not). */
export function fontFacesOf(css: string, family: string): string[] {
  const name = escapeRegExp(family);
  const declares = new RegExp(`font-family\\s*:\\s*(["']?)${name}\\1\\s*(?:;|$)`, 'i');
  return [...css.matchAll(/@font-face\s*\{[^}]*\}/gi)]
    .map(([rule]) => rule)
    .filter((rule) => declares.test(rule.replace(/[{}]/g, ';')));
}

/**
 * Replaces the stylesheet `<link>` to `href` with the stylesheet's text in a `<style>`, and keeps
 * the link, disabled, right after it. A disabled stylesheet is neither fetched nor applied, and
 * Vite's preload helper (which lazy chunks call with the entry stylesheet among their
 * dependencies) finds the link and does not load the file again. `read` is called only when the
 * link is there; without one (a second run) the page is returned unchanged.
 */
export function inlineStylesheet(html: string, href: string, read: () => string): string {
  const link = new RegExp(
    `<link\\b(?=[^>]*\\brel=["']stylesheet["'])(?=[^>]*\\bhref=["']${escapeRegExp(href)}["'])(?![^>]*\\bdisabled\\b)[^>]*?\\s*/?>`,
    'i',
  );
  const match = link.exec(html);
  if (!match) return html;
  const css = read().trim();
  if (/<\/style/i.test(css)) throw new Error(`${href} cannot be inlined: it contains "</style".`);
  const indent = /[ \t]*$/.exec(html.slice(0, match.index))?.[0] ?? '';
  const block = [
    `${blockStart('css')}`,
    `<style>${css}</style>`,
    match[0].replace(/\s*\/?>$/, ' disabled>'),
    blockEnd('css'),
  ].join(`\n${indent}`);
  return `${html.slice(0, match.index)}${block}${html.slice(match.index + match[0].length)}`;
}
