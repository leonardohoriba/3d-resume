/**
 * Types for the site's content. The data lives in the sibling files and comes only from the CV;
 * see docs/content-guide.md before editing it.
 */

/** A month as `YYYY-MM`, for example `2025-06`. */
export type YearMonth = string;

/** A year (`YYYY`) or a month (`YYYY-MM`), for entries the CV dates only by year. */
export type PartialDate = string;

export interface ProfileLinks {
  /** Full https URL of the LinkedIn profile. */
  linkedin: string;
  /** Full https URL of the GitHub profile (it must include the username). */
  github: string;
}

export interface Language {
  /** English name of the language, for example `Portuguese`. */
  name: string;
  /** BCP 47 code, for example `pt`. Used by structured data. */
  code: string;
  /** Proficiency as the CV states it, for example `Full professional`. */
  level: string;
}

export interface Profile {
  /** The name the site uses everywhere. */
  name: string;
  headline: string;
  location: string;
  /** One paragraph in the first person: who Leonardo is and what he does now. */
  summary: string;
  /** The longer story for the About app, one string per paragraph, in the first person. */
  story: string[];
  /** Public e-mail address. Pages show it; they never show a phone number. */
  email: string;
  links: ProfileLinks;
  languages: Language[];
  /** Path or URL of a profile photo, or null to show the initials avatar. */
  avatar: string | null;
  /** Public HTTPS link to the resume PDF, or null to omit the PDF link. */
  resumeUrl: string | null;
}

export interface Role {
  title: string;
  start: YearMonth;
  /** Null while the role is current. */
  end: YearMonth | null;
  /** What Leonardo did and achieved, one sentence per item, as the CV states it. */
  highlights: string[];
  /** Technologies the CV names for this role. */
  stack: string[];
}

export interface Experience {
  /** Stable kebab-case id, unique among experiences. Projects reference it. */
  id: string;
  company: string;
  /** Short description of the company, for example `Payments fintech`. */
  companyNote: string;
  location: string;
  /** Newest first. */
  roles: Role[];
}

export interface Education {
  /** Stable kebab-case id, unique among education entries. */
  id: string;
  institution: string;
  /** Common short name, for example `IME`, or null. */
  shortName: string | null;
  /** Degree or status, for example `B.Eng.` or `Research Student`. */
  credential: string;
  field: string;
  /** Extra detail from the CV, or null. */
  note: string | null;
  start: PartialDate;
  end: PartialDate;
}

export interface SkillGroup {
  /** Stable kebab-case id, unique among skill groups. */
  id: string;
  label: string;
  items: string[];
}

export interface ProjectLink {
  label: string;
  /** Full https URL. */
  url: string;
}

export interface Project {
  /** Stable kebab-case id, unique among projects. */
  id: string;
  title: string;
  /** Display name of the organization the project was built for. */
  org: string;
  /** Id of the matching entry in `experience.ts`. */
  experienceId: string;
  /**
   * The dates of the role the project belongs to. The CV does not date individual projects, so
   * this is the window the work happened in, not the project's own start and end.
   */
  period: { start: YearMonth; end: YearMonth | null };
  /** What the project is, in one or two sentences. */
  summary: string;
  /** The outcome, with metrics exactly as the CV states them. */
  impact: string;
  stack: string[];
  /** Public links (repository, write-up, demo). Omitted when there is none. */
  links?: ProjectLink[];
  /** Featured projects come first and get the large cards in the Projects app. */
  featured: boolean;
}
