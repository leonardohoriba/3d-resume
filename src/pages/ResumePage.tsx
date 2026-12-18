/**
 * The resume as a plain, printable HTML page, rendered to a string at build time by
 * scripts/build-static-pages.ts and served at /resume/. It ships no JavaScript: it must read
 * well with scripts off, in search results and on paper. Everything comes from src/content.
 */

import {
  displayUrl,
  type Education,
  type Experience,
  education,
  experience,
  formatPeriod,
  profile,
  type Role,
  skills,
  ui,
} from '../content';

/** A no-break space keeps each dot on the line of the item before it when the list wraps. */
const STACK_SEPARATOR = ' · ';

function RoleBlock({ role }: { role: Role }) {
  return (
    <div class="role">
      <div class="role__header">
        <h4 class="role__title">{role.title}</h4>
        <p class="role__period">{formatPeriod(role.start, role.end)}</p>
      </div>
      <ul class="role__highlights">
        {role.highlights.map((highlight) => (
          <li key={highlight}>{highlight}</li>
        ))}
      </ul>
      {role.stack.length > 0 && (
        <p class="role__stack">
          <span class="role__stack-label">{ui.resume.stack}:</span>{' '}
          {role.stack.join(STACK_SEPARATOR)}
        </p>
      )}
    </div>
  );
}

function ExperienceBlock({ job }: { job: Experience }) {
  return (
    <article class="job">
      <header class="job__header">
        <h3 class="job__company">
          {job.company} <span class="job__note">— {job.companyNote}</span>
        </h3>
        <p class="job__location">{job.location}</p>
      </header>
      {job.roles.map((role) => (
        <RoleBlock key={`${role.title}-${role.start}`} role={role} />
      ))}
    </article>
  );
}

function EducationBlock({ entry }: { entry: Education }) {
  const name = entry.shortName ? `${entry.institution} (${entry.shortName})` : entry.institution;
  return (
    <li class="edu">
      <div class="edu__header">
        <h3 class="edu__institution">{name}</h3>
        <p class="edu__period">{formatPeriod(entry.start, entry.end)}</p>
      </div>
      <p class="edu__credential">
        {entry.credential}, {entry.field}
        {entry.note && <span class="edu__note"> · {entry.note}</span>}
      </p>
    </li>
  );
}

function ResumePdfLink() {
  const { resumeUrl } = profile;
  if (!resumeUrl) return null;
  return (
    <a
      href={resumeUrl}
      target="_blank"
      rel="noopener"
      aria-label={`${ui.resume.openPdf} ${ui.appCommon.newTab}`}
    >
      {ui.resume.openPdf}
    </a>
  );
}

export function ResumePage() {
  const { links } = profile;
  return (
    <div class="resume">
      <nav class="resume__nav" aria-label="Site">
        <a href="/">← {ui.resume.backToSite}</a>
        <ResumePdfLink />
      </nav>

      <header class="resume__header">
        <h1 class="resume__name">{profile.name}</h1>
        <p class="resume__headline">{profile.headline}</p>
        <ul class="resume__contact" aria-label={ui.resume.contact}>
          <li>{profile.location}</li>
          <li>
            <a href={`mailto:${profile.email}`}>{profile.email}</a>
          </li>
          <li>
            <a href={links.linkedin} rel="me">
              {displayUrl(links.linkedin)}
            </a>
          </li>
          <li>
            <a href={links.github} rel="me">
              {displayUrl(links.github)}
            </a>
          </li>
        </ul>
      </header>

      <main>
        <section class="section" aria-labelledby="summary">
          <h2 class="section__title" id="summary">
            {ui.resume.summary}
          </h2>
          <p class="summary">{profile.summary}</p>
        </section>

        <section class="section" aria-labelledby="experience">
          <h2 class="section__title" id="experience">
            {ui.resume.experience}
          </h2>
          {experience.map((job) => (
            <ExperienceBlock key={job.id} job={job} />
          ))}
        </section>

        <section class="section" aria-labelledby="skills">
          <h2 class="section__title" id="skills">
            {ui.resume.skills}
          </h2>
          <dl class="skills">
            {skills.map((group) => (
              <div class="skills__group" key={group.id}>
                <dt>{group.label}</dt>
                <dd>{group.items.join(', ')}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section class="section" aria-labelledby="education">
          <h2 class="section__title" id="education">
            {ui.resume.education}
          </h2>
          <ul class="edu-list">
            {education.map((entry) => (
              <EducationBlock key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>

        <section class="section" aria-labelledby="languages">
          <h2 class="section__title" id="languages">
            {ui.resume.languages}
          </h2>
          <ul class="languages">
            {profile.languages.map((language) => (
              <li key={language.code}>
                <span class="languages__name">{language.name}</span> ({language.level.toLowerCase()}
                )
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer class="resume__footer">
        <a href="/">← {ui.resume.backToSite}</a>
        <ResumePdfLink />
      </footer>
    </div>
  );
}
