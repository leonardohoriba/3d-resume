import '../styles/apps-resume.css';

import { FileText, Printer } from 'lucide-preact';
import { site } from '../../app/site';
import {
  displayUrl,
  education,
  experience,
  formatPeriod,
  profile,
  skills,
  ui,
} from '../../content';
import { NEW_TAB, NewTabHint } from './common';
import type { AppProps } from './types';

/** Same separator as the static /resume/ page: a no-break space keeps each dot with its item. */
const STACK_SEPARATOR = ' · ';

/**
 * The resume as a sheet of paper inside the window, built from the same content as the static
 * /resume/ page and in the same order. The toolbar links to the printable page and any public PDF.
 */
export default function Resume({ windowId }: AppProps) {
  const id = (name: string) => `${windowId}-${name}`;
  const text = ui.resume;
  const { links, resumeUrl } = profile;

  return (
    <div class="app resume-app">
      <div class="resume-toolbar">
        {resumeUrl && (
          <a class="app-button" href={resumeUrl} {...NEW_TAB}>
            <FileText aria-hidden="true" />
            {text.openPdf}
            <NewTabHint />
          </a>
        )}
        <a class="app-button app-button--ghost" href={site.pages.resume.path} {...NEW_TAB}>
          <Printer aria-hidden="true" />
          {text.printable}
          <NewTabHint />
        </a>
      </div>

      <article class="resume-sheet" aria-labelledby={id('name')}>
        <header class="resume-sheet__header">
          <h3 id={id('name')} class="app-title resume-sheet__name">
            {profile.name}
          </h3>
          <p class="resume-sheet__headline">{profile.headline}</p>
          <ul class="resume-sheet__contact" aria-label={text.contact}>
            <li>{profile.location}</li>
            <li>
              <a href={`mailto:${profile.email}`}>{profile.email}</a>
            </li>
            <li>
              <a href={links.linkedin} {...NEW_TAB}>
                {displayUrl(links.linkedin)}
                <NewTabHint />
              </a>
            </li>
            <li>
              <a href={links.github} {...NEW_TAB}>
                {displayUrl(links.github)}
                <NewTabHint />
              </a>
            </li>
          </ul>
        </header>

        <section class="resume-section" aria-labelledby={id('summary')}>
          <h4 id={id('summary')} class="resume-section__title">
            {text.summary}
          </h4>
          <p>{profile.summary}</p>
        </section>

        <section class="resume-section" aria-labelledby={id('experience')}>
          <h4 id={id('experience')} class="resume-section__title">
            {text.experience}
          </h4>
          {experience.map((job) => (
            <div key={job.id} class="resume-job">
              <div class="resume-row">
                <h5 class="resume-job__company">
                  {job.company} <span class="resume-job__note">— {job.companyNote}</span>
                </h5>
                <p class="resume-row__aside">{job.location}</p>
              </div>
              {job.roles.map((role) => (
                <div key={`${role.title}-${role.start}`} class="resume-role">
                  <div class="resume-row">
                    <h6 class="resume-role__title">{role.title}</h6>
                    <p class="resume-row__aside">{formatPeriod(role.start, role.end)}</p>
                  </div>
                  <ul class="resume-role__highlights">
                    {role.highlights.map((highlight) => (
                      <li key={highlight}>{highlight}</li>
                    ))}
                  </ul>
                  {role.stack.length > 0 && (
                    <p class="resume-role__stack">
                      <span class="resume-role__stack-label">{text.stack}:</span>{' '}
                      {role.stack.join(STACK_SEPARATOR)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ))}
        </section>

        <section class="resume-section" aria-labelledby={id('skills')}>
          <h4 id={id('skills')} class="resume-section__title">
            {text.skills}
          </h4>
          <dl class="resume-skills">
            {skills.map((group) => (
              <div key={group.id} class="resume-skills__group">
                <dt>{group.label}</dt>
                <dd>{group.items.join(', ')}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section class="resume-section" aria-labelledby={id('education')}>
          <h4 id={id('education')} class="resume-section__title">
            {text.education}
          </h4>
          <ul class="resume-edu">
            {education.map((entry) => (
              <li key={entry.id}>
                <div class="resume-row">
                  <h5 class="resume-edu__institution">
                    {entry.shortName
                      ? `${entry.institution} (${entry.shortName})`
                      : entry.institution}
                  </h5>
                  <p class="resume-row__aside">{formatPeriod(entry.start, entry.end)}</p>
                </div>
                <p class="resume-edu__credential">
                  {entry.credential}, {entry.field}
                  {entry.note && <span class="resume-edu__note"> · {entry.note}</span>}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section class="resume-section" aria-labelledby={id('languages')}>
          <h4 id={id('languages')} class="resume-section__title">
            {text.languages}
          </h4>
          <ul class="resume-languages">
            {profile.languages.map((language) => (
              <li key={language.code}>
                <span class="resume-languages__name">{language.name}</span> (
                {language.level.toLowerCase()})
              </li>
            ))}
          </ul>
        </section>
      </article>
    </div>
  );
}
