import '../styles/apps-projects.css';

import { ArrowUpRight, TrendingUp } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { experience, formatPeriod, type Project, projects, ui } from '../../content';
import { cx } from '../util';
import {
  BackButton,
  escapeTo,
  NEW_TAB,
  NewTabHint,
  useBackLayer,
  useLandOnMount,
  useReturnPoint,
  withMetrics,
} from './common';
import type { AppProps } from './types';

/** How many stack tags a card shows before "+N". */
const CARD_TAGS = { featured: 4, other: 3 } as const;

/** Featured projects first; the content's order otherwise. */
function orderedProjects(list: readonly Project[] = projects): Project[] {
  return [...list.filter((p) => p.featured), ...list.filter((p) => !p.featured)];
}

/** The role a project belongs to: the company's role with the project's dates. */
function roleOf(project: Project): string | null {
  const job = experience.find((entry) => entry.id === project.experienceId);
  const role = job?.roles.find(
    (entry) => entry.start === project.period.start && entry.end === project.period.end,
  );
  return role?.title ?? null;
}

/**
 * A grid of project cards, featured ones first and larger. A card opens the project's detail in
 * the same window; "Back to projects" (or Esc) returns to the grid where it was left. On a phone the
 * browser's Back does too, before it leaves the desktop.
 */
export default function Projects({ windowId, compact }: AppProps) {
  const id = (name: string) => `${windowId}-${name}`;
  const text = ui.projectsApp;
  const [openId, setOpenId] = useState<string | null>(null);
  const returnPoint = useReturnPoint<HTMLDivElement>(openId === null);
  useBackLayer(compact && openId !== null, () => setOpenId(null));
  const ordered = orderedProjects();
  const open = ordered.find((project) => project.id === openId);
  const cardId = (projectId: string) => id(`card-${projectId}`);

  if (open) {
    return (
      <div ref={returnPoint.root} class="app proj">
        <ProjectDetail
          key={open.id}
          project={open}
          headingId={id(`detail-${open.id}`)}
          onBack={() => setOpenId(null)}
        />
      </div>
    );
  }

  const openProject = (projectId: string) => {
    returnPoint.leave(cardId(projectId));
    setOpenId(projectId);
  };

  const groups = [
    { key: 'featured', label: text.featured, items: ordered.filter((p) => p.featured) },
    { key: 'more', label: text.more, items: ordered.filter((p) => !p.featured) },
  ].filter((group) => group.items.length > 0);

  return (
    <div ref={returnPoint.root} class="app proj">
      {/* A div: a header here would be one more banner landmark (axe). */}
      <div class="proj-header">
        <h3 class="app-title">{ui.apps.projects}</h3>
        <p class="app-lead">{text.lead}</p>
      </div>
      {groups.map((group) => (
        <section key={group.key} class="proj-group" aria-labelledby={id(`group-${group.key}`)}>
          <h4 id={id(`group-${group.key}`)} class="app-eyebrow">
            {group.label}
          </h4>
          <ul class={cx('proj-grid', group.key === 'featured' && 'proj-grid--featured')}>
            {group.items.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                buttonId={cardId(project.id)}
                onOpen={() => openProject(project.id)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface ProjectCardProps {
  project: Project;
  buttonId: string;
  onOpen: () => void;
}

function ProjectCard({ project, buttonId, onOpen }: ProjectCardProps) {
  const text = ui.projectsApp;
  const limit = project.featured ? CARD_TAGS.featured : CARD_TAGS.other;
  const shown = project.stack.slice(0, limit);
  const hidden = project.stack.length - shown.length;

  return (
    <li class={cx('proj-card', project.featured && 'proj-card--featured')}>
      <p class="proj-card__meta">
        <span>{project.org}</span>
        <span aria-hidden="true"> · </span>
        <span class="proj-card__period">
          {formatPeriod(project.period.start, project.period.end)}
        </span>
      </p>
      <h5 class="proj-card__title">
        {/* The button stretches over the whole card, so the card is one click target. */}
        <button type="button" id={buttonId} class="proj-card__open" onClick={onOpen}>
          {project.title}
        </button>
      </h5>
      <p class="proj-card__summary">{project.summary}</p>
      {project.featured && (
        <p class="proj-card__impact">
          <TrendingUp aria-hidden="true" />
          <span>
            <span class="lh-sr-only">{text.impact}: </span>
            {withMetrics(project.impact)}
          </span>
        </p>
      )}
      {shown.length > 0 && (
        <ul class="app-tags proj-card__tags" aria-label={text.stack}>
          {shown.map((item) => (
            <li key={item} class="app-tag">
              {item}
            </li>
          ))}
          {hidden > 0 && (
            <li class="app-tag proj-card__more">
              <span aria-hidden="true">+{hidden}</span>
              <span class="lh-sr-only">
                {hidden} {text.moreStack}
              </span>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

interface ProjectDetailProps {
  project: Project;
  headingId: string;
  onBack: () => void;
}

function ProjectDetail({ project, headingId, onBack }: ProjectDetailProps) {
  const text = ui.projectsApp;
  const heading = useLandOnMount<HTMLHeadingElement>();
  const role = roleOf(project);
  const links = project.links ?? [];

  return (
    <article
      class="proj-detail app-view-in"
      aria-labelledby={headingId}
      onKeyDown={escapeTo(onBack)}
    >
      <BackButton label={text.back} onClick={onBack} />
      <header class="proj-detail__head">
        <p class="app-eyebrow proj-detail__org">{project.org}</p>
        <h3 id={headingId} ref={heading} tabIndex={-1} class="app-title proj-detail__title">
          {project.title}
        </h3>
      </header>

      <p class="proj-detail__summary">{project.summary}</p>

      <section class="proj-impact" aria-labelledby={`${headingId}-impact`}>
        <span class="proj-impact__icon" aria-hidden="true">
          <TrendingUp />
        </span>
        <div>
          <h4 id={`${headingId}-impact`} class="app-eyebrow">
            {text.impact}
          </h4>
          <p class="proj-impact__text">{withMetrics(project.impact)}</p>
        </div>
      </section>

      <dl class="proj-facts">
        {role && (
          <div>
            <dt>{text.role}</dt>
            <dd>{role}</dd>
          </div>
        )}
        <div>
          <dt>{text.period}</dt>
          <dd>{formatPeriod(project.period.start, project.period.end)}</dd>
        </div>
      </dl>

      {project.stack.length > 0 && (
        <section class="proj-detail__section" aria-labelledby={`${headingId}-stack`}>
          <h4 id={`${headingId}-stack`} class="app-eyebrow">
            {text.stack}
          </h4>
          <ul class="app-tags">
            {project.stack.map((item) => (
              <li key={item} class="app-tag">
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}

      {links.length > 0 && (
        <section class="proj-detail__section" aria-labelledby={`${headingId}-links`}>
          <h4 id={`${headingId}-links`} class="app-eyebrow">
            {text.links}
          </h4>
          <ul class="proj-links">
            {links.map((link) => (
              <li key={link.url}>
                <a class="app-button app-button--ghost" href={link.url} {...NEW_TAB}>
                  {link.label}
                  <ArrowUpRight aria-hidden="true" />
                  <NewTabHint />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
