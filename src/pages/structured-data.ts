/**
 * schema.org structured data built from src/content. The static-pages build embeds it as JSON-LD
 * in the home page and in /resume/.
 */

import { education, experience, profile } from '../content';

export type JsonLd = Record<string, unknown>;

/**
 * A `Person` with what search engines use for a profile: name, job title, employer, e-mail,
 * linked profiles, schools and languages. `url` is included only when the site URL is known.
 */
export function personJsonLd(siteUrl: string | null): JsonLd {
  const current = experience[0];
  const role = current?.roles[0];
  const schools = [...new Set(education.map((entry) => entry.institution))];

  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: profile.name,
    url: siteUrl ? `${siteUrl}/` : undefined,
    jobTitle: role?.title,
    worksFor:
      current && role?.end === null
        ? { '@type': 'Organization', name: current.company }
        : undefined,
    homeLocation: { '@type': 'Place', name: profile.location },
    email: `mailto:${profile.email}`,
    sameAs: [profile.links.linkedin, profile.links.github],
    alumniOf: schools.map((name) => ({ '@type': 'CollegeOrUniversity', name })),
    knowsLanguage: profile.languages.map((language) => ({
      '@type': 'Language',
      name: language.name,
      alternateName: language.code,
    })),
  };
}

/**
 * Serializes JSON-LD for a `<script type="application/ld+json">` element. Escaping `<` keeps a
 * string such as `</script>` from closing the element early.
 */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
