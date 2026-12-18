import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { hasTag, insertBlock, removeBlock } from '../../scripts/lib/html.ts';
import { findPhoneLike } from '../../scripts/lib/phone-guard.ts';
import { absoluteUrl, parseSiteUrl, site } from '../../src/app/site.ts';
import { education, experience, profile, skills, ui } from '../../src/content/index.ts';
import { ResumePage } from '../../src/pages/ResumePage.tsx';
import { personJsonLd, serializeJsonLd } from '../../src/pages/structured-data.ts';

const html = render(h(ResumePage, null));

describe('ResumePage', () => {
  it('lists every company, role, school and skill group', () => {
    for (const job of experience) {
      expect(html).toContain(job.company);
      for (const role of job.roles) expect(html).toContain(role.title);
    }
    for (const entry of education) expect(html).toContain(entry.institution);
    for (const group of skills) expect(html).toContain(group.label);
  });

  it('shows the e-mail, LinkedIn and GitHub, and no phone number', () => {
    expect(html).toContain(`href="mailto:${profile.email}"`);
    expect(html).toContain(`href="${profile.links.linkedin}"`);
    expect(html).toContain(`href="${profile.links.github}"`);
    expect(findPhoneLike(html)).toEqual([]);
    expect(html).not.toMatch(/href="tel:/i);
  });

  it.each([null, 'https://example.com/cv.pdf'])('uses %j as the optional PDF link', (url) => {
    const previousUrl = profile.resumeUrl;
    profile.resumeUrl = url;
    try {
      const page = render(h(ResumePage, null));
      if (url === null) {
        expect(page).not.toContain(ui.resume.openPdf);
      } else {
        const doc = new DOMParser().parseFromString(page, 'text/html');
        for (const section of ['nav', 'footer']) {
          const link = doc.querySelector<HTMLAnchorElement>(`${section} a[href="${url}"]`);
          expect(link?.textContent).toBe(ui.resume.openPdf);
          expect(link?.target).toBe('_blank');
          expect(link?.rel).toBe('noopener');
        }
      }
    } finally {
      profile.resumeUrl = previousUrl;
    }
  });

  it('needs no JavaScript', () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it('has one h1 and labelled sections', () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    for (const id of ['summary', 'experience', 'skills', 'education', 'languages']) {
      expect(html).toContain(`aria-labelledby="${id}"`);
      expect(html).toContain(`id="${id}"`);
    }
  });
});

describe('personJsonLd', () => {
  it('describes the person from the content', () => {
    const data = personJsonLd(null);
    expect(data['@type']).toBe('Person');
    expect(data.name).toBe(profile.name);
    expect(data.alternateName).toBeUndefined();
    expect(data.jobTitle).toBe('Software Engineer');
    expect(data.email).toBe(`mailto:${profile.email}`);
    expect(data.sameAs).toEqual([profile.links.linkedin, profile.links.github]);
    expect(data.alumniOf).toHaveLength(new Set(education.map((e) => e.institution)).size);
    expect(data.knowsLanguage).toHaveLength(profile.languages.length);
    expect(data.url).toBeUndefined();
  });

  it('adds the site URL only when it is known', () => {
    expect(personJsonLd('https://example.com').url).toBe('https://example.com/');
  });

  it('serializes without a way to close the script element', () => {
    expect(serializeJsonLd({ name: '</script><script>alert(1)</script>' })).not.toContain('<');
  });
});

describe('parseSiteUrl', () => {
  it.each([undefined, null, '', '   '])('treats %j as unset', (raw) => {
    expect(parseSiteUrl(raw)).toBeNull();
  });

  it('normalizes the trailing slash', () => {
    expect(parseSiteUrl('https://example.com/')).toBe('https://example.com');
    expect(parseSiteUrl(' https://example.com/base/ ')).toBe('https://example.com/base');
    expect(absoluteUrl('https://example.com', '/resume/')).toBe('https://example.com/resume/');
  });

  it.each([
    'example.com',
    'ftp://example.com',
    'https://example.com/?a=1',
    'https://example.com/#x',
  ])('rejects %j', (raw) => {
    expect(() => parseSiteUrl(raw)).toThrow(/SITE_URL/);
  });
});

describe('site metadata', () => {
  it('matches the title and description in the source index.html', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../index.html'), 'utf8');
    const doc = new DOMParser().parseFromString(source, 'text/html');
    expect(doc.title).toBe(site.pages.home.title);
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      site.pages.home.description,
    );
  });
});

describe('html helpers', () => {
  const page = '<html>\n  <head>\n    <title>x</title>\n  </head>\n  <body></body>\n</html>\n';

  it('inserts a marked block with the anchor indentation, and replaces it on a second run', () => {
    const once = insertBlock(page, 'head', '<meta name="a" content="1" />', /<\/head>/);
    expect(once).toContain(
      '    <title>x</title>\n  <!-- static-pages:head -->\n  <meta name="a" content="1" />\n  <!-- /static-pages:head -->\n  </head>',
    );
    expect(insertBlock(once, 'head', '<meta name="a" content="1" />', /<\/head>/)).toBe(once);
    expect(removeBlock(once, 'head')).toBe(page);
  });

  it('detects existing tags by name, property or rel', () => {
    const head = '<meta property="og:title" content="x"><link rel="canonical" href="/">';
    expect(hasTag(head, { property: 'og:title', content: 'y' })).toBe(true);
    expect(hasTag(head, { rel: 'canonical', href: '/' })).toBe(true);
    expect(hasTag(head, { name: 'description', content: 'y' })).toBe(false);
  });
});
