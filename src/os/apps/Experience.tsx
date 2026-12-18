import '../styles/apps-experience.css';

import { CalendarDays, ChevronRight, GraduationCap, MapPin } from 'lucide-preact';
import { useRef, useState } from 'preact/hooks';
import {
  education,
  experience,
  formatPeriod,
  type Experience as Job,
  profile,
  ui,
} from '../../content';
import { cx } from '../util';
import {
  BackButton,
  escapeTo,
  scrollParent,
  useBackLayer,
  useLandOnMount,
  useReturnPoint,
  withMetrics,
} from './common';
import type { AppProps } from './types';

type Tab = 'experience' | 'education';
const TABS: readonly Tab[] = ['experience', 'education'];

/** The whole stay at a company: the oldest role's start to the newest role's end. */
function tenure(job: Job): string {
  const newest = job.roles[0];
  const oldest = job.roles.at(-1);
  if (!newest || !oldest) return '';
  return formatPeriod(oldest.start, newest.end);
}

/**
 * Work history and education in two tabs. Experience is master-detail: companies on the left and
 * the selected one's roles on the right. In the compact layout the list comes first, a tap opens
 * the company, and "Back" returns to the list.
 */
export default function Experience({ windowId, compact }: AppProps) {
  const id = (name: string) => `${windowId}-${name}`;
  const text = ui.experienceApp;
  const [tab, setTab] = useState<Tab>('experience');
  const [selectedId, setSelectedId] = useState(experience[0]?.id ?? '');
  /** Compact layout only: whether the company detail replaces the list. */
  const [detailOpen, setDetailOpen] = useState(false);
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const showList = !compact || !detailOpen;
  const returnPoint = useReturnPoint<HTMLDivElement>(showList);
  // The phone's Back returns from a company to the list before it leaves the desktop.
  useBackLayer(!showList, () => setDetailOpen(false));

  const selected = experience.find((job) => job.id === selectedId) ?? experience[0];
  const itemId = (jobId: string) => id(`company-${jobId}`);

  const selectTab = (next: Tab, focus = false) => {
    setTab(next);
    if (focus) tabRefs.current[next]?.focus();
  };

  const onTabKeyDown = (event: KeyboardEvent) => {
    const index = TABS.indexOf(tab);
    let next: Tab | undefined;
    if (event.key === 'ArrowRight') next = TABS[(index + 1) % TABS.length];
    else if (event.key === 'ArrowLeft') next = TABS[(index - 1 + TABS.length) % TABS.length];
    else if (event.key === 'Home') next = TABS[0];
    else if (event.key === 'End') next = TABS.at(-1);
    if (!next) return;
    event.preventDefault();
    selectTab(next, true);
  };

  const openCompany = (jobId: string) => {
    if (compact) {
      returnPoint.leave(itemId(jobId));
      setDetailOpen(true);
    } else if (jobId !== selectedId) {
      // The next company's roles start at the top, wherever the last one was scrolled to.
      const scroller = scrollParent(returnPoint.root.current);
      if (scroller) scroller.scrollTop = 0;
    }
    setSelectedId(jobId);
  };

  /** Up and Down move between companies in the list. */
  const onListKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = Array.from(
      (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('.xp-item'),
    );
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  };

  const tabLabel: Record<Tab, string> = {
    experience: text.experienceTab,
    education: text.educationTab,
  };

  // Compact layout, a company open: its detail fills the window, without the tabs.
  if (!showList && selected) {
    return (
      <div ref={returnPoint.root} class="app xp xp--compact">
        <CompanyDetail
          key={selected.id}
          job={selected}
          headingId={id(`detail-${selected.id}`)}
          onBack={() => setDetailOpen(false)}
        />
      </div>
    );
  }

  return (
    <div ref={returnPoint.root} class={cx('app', 'xp', compact && 'xp--compact')}>
      <div class="xp-tabs-row">
        <div class="app-tabs" role="tablist" aria-label={text.tabs} onKeyDown={onTabKeyDown}>
          {TABS.map((name) => (
            <button
              key={name}
              ref={(element) => {
                tabRefs.current[name] = element;
              }}
              type="button"
              role="tab"
              id={id(`tab-${name}`)}
              class="app-tab"
              aria-selected={tab === name}
              aria-controls={id(`panel-${name}`)}
              tabIndex={tab === name ? 0 : -1}
              onClick={() => selectTab(name)}
            >
              {tabLabel[name]}
            </button>
          ))}
        </div>
      </div>

      <div
        role="tabpanel"
        id={id('panel-experience')}
        aria-labelledby={id('tab-experience')}
        hidden={tab !== 'experience'}
        class="xp-panel"
      >
        <div class="xp-split">
          <ul class="xp-list" aria-label={text.companies} onKeyDown={onListKeyDown}>
            {experience.map((job) => {
              const current = !compact && job.id === selected?.id;
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    id={itemId(job.id)}
                    class={cx('xp-item', current && 'is-selected')}
                    aria-current={current ? 'true' : undefined}
                    onClick={() => openCompany(job.id)}
                  >
                    <span class="xp-item__company">{job.company}</span>
                    <span class="xp-item__role">{job.roles[0]?.title}</span>
                    <span class="xp-item__period">{tenure(job)}</span>
                    {compact && <ChevronRight class="xp-item__chevron" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {!compact && selected && (
            <CompanyDetail
              key={selected.id}
              job={selected}
              headingId={id(`detail-${selected.id}`)}
            />
          )}
        </div>
      </div>

      <div
        role="tabpanel"
        id={id('panel-education')}
        aria-labelledby={id('tab-education')}
        hidden={tab !== 'education'}
        class="xp-panel"
      >
        <EducationList headingPrefix={id('edu')} />
      </div>
    </div>
  );
}

interface CompanyDetailProps {
  job: Job;
  headingId: string;
  /** Set in the compact layout, where the detail replaces the list. */
  onBack?: () => void;
}

function CompanyDetail({ job, headingId, onBack }: CompanyDetailProps) {
  const text = ui.experienceApp;
  const heading = useLandOnMount<HTMLHeadingElement>();
  // Only the compact layout moves focus: on a wide window the list keeps it while browsing.
  const headingRef = onBack ? heading : undefined;

  return (
    <article
      class="xp-detail app-view-in"
      aria-labelledby={headingId}
      onKeyDown={onBack ? escapeTo(onBack) : undefined}
    >
      {onBack && <BackButton label={text.back} onClick={onBack} />}
      <header class="xp-detail__head">
        <h3 id={headingId} ref={headingRef} tabIndex={onBack ? -1 : undefined} class="app-title">
          {job.company}
        </h3>
        <p class="app-subtitle">{job.companyNote}</p>
        <p class="xp-meta">
          <span>
            <MapPin aria-hidden="true" />
            {job.location}
          </span>
          <span>
            <CalendarDays aria-hidden="true" />
            {tenure(job)}
          </span>
        </p>
      </header>

      <ol class={cx('xp-roles', job.roles.length > 1 && 'xp-roles--timeline')}>
        {job.roles.map((role) => (
          <li key={`${role.title}-${role.start}`} class="xp-role">
            <div class="xp-role__head">
              <h4 class="xp-role__title">{role.title}</h4>
              <p class="xp-role__period">{formatPeriod(role.start, role.end)}</p>
            </div>
            <ul class="xp-role__highlights">
              {role.highlights.map((highlight) => (
                <li key={highlight}>{withMetrics(highlight)}</li>
              ))}
            </ul>
            {role.stack.length > 0 && (
              <ul class="app-tags xp-role__stack" aria-label={text.stack}>
                {role.stack.map((item) => (
                  <li key={item} class="app-tag">
                    {item}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}

function EducationList({ headingPrefix }: { headingPrefix: string }) {
  const text = ui.experienceApp;
  return (
    <div class="edu app-view-in">
      <ul class="edu-list">
        {education.map((entry) => (
          <li key={entry.id} class="edu-card">
            <span class="edu-card__icon" aria-hidden="true">
              <GraduationCap />
            </span>
            <div class="edu-card__body">
              <h3 class="edu-card__title" id={`${headingPrefix}-${entry.id}`}>
                {entry.institution}
                {entry.shortName && <span class="edu-card__short"> ({entry.shortName})</span>}
              </h3>
              <p class="edu-card__credential">
                {entry.credential}, {entry.field}
              </p>
              {entry.note && <p class="edu-card__note">{entry.note}</p>}
            </div>
            <p class="edu-card__period">{formatPeriod(entry.start, entry.end)}</p>
          </li>
        ))}
      </ul>

      <section class="edu-languages" aria-labelledby={`${headingPrefix}-languages`}>
        <h3 id={`${headingPrefix}-languages`} class="app-eyebrow">
          {text.languages}
        </h3>
        <ul class="app-tags">
          {profile.languages.map((language) => (
            <li key={language.code} class="app-tag edu-lang">
              {language.name} <span class="edu-lang__level">· {language.level}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
