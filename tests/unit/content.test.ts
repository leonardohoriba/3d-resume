import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findPhoneLike } from '../../scripts/lib/phone-guard.ts';
import { APP_IDS } from '../../src/app/apps.ts';
import { PARTIAL_DATE_RE, YEAR_MONTH_RE } from '../../src/content/format.ts';
import * as content from '../../src/content/index.ts';
import {
  compareDates,
  education,
  experience,
  formatPeriod,
  profile,
  projects,
  skills,
  ui,
} from '../../src/content/index.ts';

const CONTENT_DIR = resolve(import.meta.dirname, '../../src/content');
const KEBAB_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Every string reachable from a value, skipping functions. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) strings(item, out);
  return out;
}

describe('ids', () => {
  it.each([
    ['experience', experience],
    ['projects', projects],
    ['education', education],
    ['skills', skills],
  ] as const)('%s ids are unique kebab-case', (_name, list) => {
    const ids = list.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(KEBAB_ID);
  });

  it('every project points at an existing experience', () => {
    const ids = new Set(experience.map((job) => job.id));
    for (const project of projects) expect(ids, project.id).toContain(project.experienceId);
  });
});

describe('dates', () => {
  it('roles use YYYY-MM and end after they start', () => {
    for (const job of experience) {
      expect(job.roles.length, job.id).toBeGreaterThan(0);
      for (const role of job.roles) {
        expect(role.start, `${job.id} start`).toMatch(YEAR_MONTH_RE);
        if (role.end !== null) expect(role.end, `${job.id} end`).toMatch(YEAR_MONTH_RE);
        expect(compareDates(role.start, role.end), `${job.id} ${role.title}`).toBeLessThan(0);
      }
    }
  });

  it('roles are newest first and only the newest role of a company can be current', () => {
    for (const job of experience) {
      job.roles.forEach((role, index) => {
        const older = job.roles[index + 1];
        if (older) expect(compareDates(older.start, role.start), job.id).toBeLessThan(0);
        if (index > 0) expect(role.end, `${job.id} ${role.title}`).not.toBeNull();
      });
    }
  });

  it('experiences are newest first', () => {
    const starts = experience.map((job) => job.roles[0]?.start ?? '');
    expect([...starts].sort().reverse()).toEqual(starts);
  });

  it('education uses YYYY or YYYY-MM and ends after it starts', () => {
    for (const entry of education) {
      expect(entry.start, entry.id).toMatch(PARTIAL_DATE_RE);
      expect(entry.end, entry.id).toMatch(PARTIAL_DATE_RE);
      expect(compareDates(entry.start, entry.end), entry.id).toBeLessThan(0);
    }
  });

  it('a project period is the period of a role at its company', () => {
    for (const project of projects) {
      const job = experience.find((entry) => entry.id === project.experienceId);
      const match = job?.roles.some(
        (role) => role.start === project.period.start && role.end === project.period.end,
      );
      expect(match, project.id).toBe(true);
    }
  });

  it('formats periods the way the CV writes them', () => {
    expect(formatPeriod('2025-06', null)).toBe('Jun 2025 – Present');
    expect(formatPeriod('2019', '2023')).toBe('2019 – 2023');
    expect(formatPeriod('2022-08', '2022-12')).toBe('Aug – Dec 2022');
    expect(formatPeriod('2023-07', '2024-02')).toBe('Jul 2023 – Feb 2024');
    expect(() => formatPeriod('2023-13', null)).toThrow();
  });
});

describe('links', () => {
  it('every URL in the content uses https', () => {
    const urls = strings(content).filter((value) => /^[a-z][a-z0-9+.-]*:\/\//i.test(value));
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url).toMatch(/^https:\/\//);
  });

  it('the GitHub URL names a user', () => {
    const url = new URL(profile.links.github);
    expect(url.protocol).toBe('https:');
    expect(url.hostname).toBe('github.com');
    expect(url.pathname).toMatch(/^\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/?$/);
  });

  it('the LinkedIn URL is a profile URL', () => {
    const url = new URL(profile.links.linkedin);
    expect(url.hostname).toMatch(/(^|\.)linkedin\.com$/);
    expect(url.pathname).toMatch(/^\/in\/[\w-]+\/?$/);
  });

  it('project links, when present, use https', () => {
    for (const project of projects) {
      for (const link of project.links ?? []) expect(link.url, project.id).toMatch(/^https:\/\//);
    }
  });

  it('the resume PDF link, when present, uses https', () => {
    expect(profile.resumeUrl === null || profile.resumeUrl.startsWith('https://')).toBe(true);
  });

  it('the e-mail address looks like one', () => {
    expect(profile.email).toMatch(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i);
  });
});

describe('no phone numbers', () => {
  // Synthetic numbers in reserved ranges. A real number never appears in this repository.
  it('the shared pattern catches common phone shapes', () => {
    for (const sample of [
      '+1 (555) 010-0199',
      '+1 555 010 0199',
      '(11) 95555-0100',
      '+55 11 5555-0100',
      '11955550100',
      'call 555.010.0199 now',
    ]) {
      expect(findPhoneLike(sample), sample).toHaveLength(1);
    }
  });

  it('the shared pattern leaves dates, ranges and metrics alone', () => {
    for (const sample of [
      '2019 – 2023',
      'Jun 2025 – Present',
      '2024-03',
      '2026-11-29',
      'more than 100 TB',
      '300+ instruments',
      'from 100% to 5%',
      'U+0152-0153',
    ]) {
      expect(findPhoneLike(sample), sample).toEqual([]);
    }
  });

  it('no content value looks like a phone number', () => {
    const values = strings(content);
    expect(values.length).toBeGreaterThan(100);
    for (const value of values) expect(findPhoneLike(value), value).toEqual([]);
  });

  it('no file in src/content contains a phone-like string, comments included', () => {
    const files = readdirSync(CONTENT_DIR).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(5);
    for (const name of files) {
      expect(findPhoneLike(readFileSync(join(CONTENT_DIR, name), 'utf8')), name).toEqual([]);
    }
  });

  it('the profile has no phone field', () => {
    expect(Object.keys(profile).join(' ')).not.toMatch(/phone|mobile|tel/i);
  });
});

describe('projects', () => {
  it('derives about eight projects from the CV', () => {
    expect(projects.length).toBeGreaterThanOrEqual(6);
    expect(projects.length).toBeLessThanOrEqual(10);
  });

  it('features exactly the projects at the current employer, listed first', () => {
    const current = experience.find((job) => job.roles.some((role) => role.end === null));
    for (const project of projects) {
      expect(project.featured, project.id).toBe(project.experienceId === current?.id);
    }
    const firstNotFeatured = projects.findIndex((project) => !project.featured);
    expect(projects.slice(firstNotFeatured).every((project) => !project.featured)).toBe(true);
  });

  it('every project has a title, a summary and an impact', () => {
    for (const project of projects) {
      expect(project.title.trim(), project.id).not.toBe('');
      expect(project.summary.trim(), project.id).not.toBe('');
      expect(project.impact.trim(), project.id).not.toBe('');
    }
  });
});

describe('ui strings', () => {
  it('names every app', () => {
    expect(Object.keys(ui.apps).sort()).toEqual([...APP_IDS].sort());
  });

  it('has the labels the plan fixes', () => {
    expect(ui.hud.openComputer).toBe('Open computer');
    expect(ui.desktop.exit).toBe('Exit');
    expect(ui.desktop.exitToRoom).toBe('Exit to room');
    expect(ui.resume.openPdf).toBe('Open PDF');
  });

  it('has no empty label', () => {
    for (const label of strings(ui)) expect(label.trim()).not.toBe('');
  });
});
