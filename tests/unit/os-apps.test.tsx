import type { ComponentType } from 'preact';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findPhoneLike } from '../../scripts/lib/phone-guard.ts';
import type { AppId } from '../../src/app/apps.ts';
import { education, experience, profile, projects, skills, ui } from '../../src/content/index.ts';
import About from '../../src/os/apps/About.tsx';
import Contact from '../../src/os/apps/Contact.tsx';
import Experience from '../../src/os/apps/Experience.tsx';
import Projects from '../../src/os/apps/Projects.tsx';
import Resume from '../../src/os/apps/Resume.tsx';
import Skills from '../../src/os/apps/Skills.tsx';
import type { AppProps } from '../../src/os/apps/types.ts';

const WINDOW_ID = 'lh-win-test';

const APPS: [AppId, ComponentType<AppProps>][] = [
  ['about', About],
  ['experience', Experience],
  ['projects', Projects],
  ['skills', Skills],
  ['resume', Resume],
  ['contact', Contact],
];

let container: HTMLElement;
let openApp: ReturnType<typeof vi.fn<(appId: AppId) => void>>;

/** Renders a fresh app (any previous one is unmounted, so no state carries over). */
function mount(App: ComponentType<AppProps>, appId: AppId, compact = false): void {
  act(() => {
    render(null, container);
    render(
      <App appId={appId} windowId={WINDOW_ID} compact={compact} openApp={openApp} />,
      container,
    );
  });
}

/** Lets `setTimeout(0)` work and pending promises settle. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const $ = <T extends Element = HTMLElement>(selector: string) =>
  container.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string) =>
  Array.from(container.querySelectorAll<T>(selector));
const text = () => container.textContent ?? '';
const byText = <T extends HTMLElement = HTMLElement>(selector: string, label: string) =>
  $$<T>(selector).find((element) => element.textContent?.trim() === label);
const click = (element: Element | null | undefined) => {
  if (!element) throw new Error('Nothing to click.');
  act(() => (element as HTMLElement).click());
};
const press = (target: Element, key: string) => {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
};

/** What a visitor or a crawler could read: the markup, minus the icons' SVG path data. */
const renderedHtml = () => container.innerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '');

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  openApp = vi.fn<(appId: AppId) => void>();
});

afterEach(() => {
  act(() => render(null, container));
  container.remove();
  vi.restoreAllMocks();
});

describe('About', () => {
  beforeEach(() => mount(About, 'about'));

  it('shows the name, the headline and the initials avatar', () => {
    expect($('h3')?.textContent).toBe(profile.name);
    expect(text()).toContain(profile.headline);
    expect(text()).toContain(profile.location);
    expect($('.about-avatar')?.textContent).toBe('LH');
  });

  it('links to the e-mail address, LinkedIn and GitHub', () => {
    const hrefs = $$<HTMLAnchorElement>('.about-links a').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      `mailto:${profile.email}`,
      profile.links.linkedin,
      profile.links.github,
    ]);
    for (const link of $$<HTMLAnchorElement>('.about-links a[target="_blank"]')) {
      expect(link.rel).toContain('noopener');
    }
  });

  it('tells the story and lists the languages with their levels', () => {
    for (const paragraph of profile.story) expect(text()).toContain(paragraph);
    for (const language of profile.languages) {
      expect(text()).toContain(language.name);
      expect(text()).toContain(language.level);
    }
  });

  it('opens Experience, Projects and Resume', () => {
    for (const appId of ['experience', 'projects', 'resume'] as const) {
      const button = $$('.about-next__btn').find((b) => b.textContent?.includes(ui.apps[appId]));
      click(button);
      expect(openApp).toHaveBeenLastCalledWith(appId);
    }
    expect(openApp).toHaveBeenCalledTimes(3);
  });
});

describe('Experience', () => {
  const tab = (label: string) => byText<HTMLButtonElement>('[role="tab"]', label);
  const panel = (name: 'experience' | 'education') => $(`#${WINDOW_ID}-panel-${name}`);

  it('lists every company and shows the first one in detail', () => {
    mount(Experience, 'experience');
    const items = $$('.xp-item').map(
      (item) => item.querySelector('.xp-item__company')?.textContent,
    );
    expect(items).toEqual(experience.map((job) => job.company));
    const first = experience[0];
    expect($('.xp-detail h3')?.textContent).toBe(first?.company);
    for (const role of first?.roles ?? []) expect(text()).toContain(role.title);
    expect($('.xp-item[aria-current="true"]')?.textContent).toContain(first?.company);
  });

  it('shows another company when it is picked, with its period formatted', () => {
    mount(Experience, 'experience');
    click($$('.xp-item')[2]);
    expect($('.xp-detail h3')?.textContent).toBe(experience[2]?.company);
    expect($('.xp-role__period')?.textContent).toBe('Mar 2022 – Jul 2023');
  });

  it('emphasizes the metrics exactly as the CV writes them', () => {
    mount(Experience, 'experience');
    const metrics = $$('.app-metric').map((metric) => metric.textContent);
    expect(metrics).toContain('from 100% to 5%');
    expect(metrics).toContain('more than 5x');
  });

  it('switches to Education with a click and with the arrow keys', () => {
    mount(Experience, 'experience');
    expect(tab(ui.experienceApp.experienceTab)?.getAttribute('aria-selected')).toBe('true');
    expect(panel('education')?.hidden).toBe(true);

    click(tab(ui.experienceApp.educationTab));
    expect(tab(ui.experienceApp.educationTab)?.getAttribute('aria-selected')).toBe('true');
    expect(panel('education')?.hidden).toBe(false);
    expect(panel('experience')?.hidden).toBe(true);
    const institutions = $$('.edu-card__title').map((title) => title.textContent);
    expect(institutions).toHaveLength(education.length);
    expect(institutions.join(' ')).toContain('Instituto Militar de Engenharia (IME)');
    expect(institutions.join(' ')).toContain('University of Ottawa');
    expect(institutions.join(' ')).toContain('University of São Paulo (USP/Esalq)');

    const tablist = $('[role="tablist"]') as HTMLElement;
    press(tablist, 'ArrowRight');
    expect(tab(ui.experienceApp.experienceTab)?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab(ui.experienceApp.experienceTab));
    press(tablist, 'End');
    expect(tab(ui.experienceApp.educationTab)?.getAttribute('aria-selected')).toBe('true');
  });

  it('wires every tab to its panel', () => {
    mount(Experience, 'experience');
    for (const element of $$('[role="tab"]')) {
      const target = $(`#${element.getAttribute('aria-controls')}`);
      expect(target?.getAttribute('role')).toBe('tabpanel');
      expect(target?.getAttribute('aria-labelledby')).toBe(element.id);
    }
  });

  it('in the compact layout, opens a company from the list and comes back', async () => {
    mount(Experience, 'experience', true);
    expect($('.xp-detail')).toBeNull();
    expect($$('.xp-item')).toHaveLength(experience.length);

    click($$('.xp-item')[1]);
    expect($('.xp-list')).toBeNull();
    expect($('[role="tablist"]')).toBeNull();
    expect($('.xp-detail h3')?.textContent).toBe(experience[1]?.company);
    await settle();
    expect(document.activeElement).toBe($('.xp-detail h3'));

    click(byText('.app-back', ui.experienceApp.back));
    expect($('.xp-detail')).toBeNull();
    expect($$('.xp-item')).toHaveLength(experience.length);
    await settle();
    expect(document.activeElement?.id).toBe(`${WINDOW_ID}-company-${experience[1]?.id}`);
  });

  it('in the compact layout, Esc in a company goes back to the list', () => {
    mount(Experience, 'experience', true);
    click($$('.xp-item')[0]);
    press($('.xp-detail h3') as HTMLElement, 'Escape');
    expect($('.xp-detail')).toBeNull();
  });
});

describe('Projects', () => {
  const cardTitles = () => $$('.proj-card__open').map((button) => button.textContent);

  it('lists every project, featured ones first', () => {
    mount(Projects, 'projects');
    const featured = projects.filter((p) => p.featured).map((p) => p.title);
    const others = projects.filter((p) => !p.featured).map((p) => p.title);
    expect(cardTitles()).toEqual([...featured, ...others]);
    expect($$('.proj-group h4').map((h) => h.textContent)).toEqual([
      ui.projectsApp.featured,
      ui.projectsApp.more,
    ]);
    expect($$('.proj-grid--featured .proj-card')).toHaveLength(featured.length);
  });

  it('opens a project in the same window and goes back to the grid', async () => {
    mount(Projects, 'projects');
    const project = projects[2];
    if (!project) throw new Error('Missing project.');
    click(byText('.proj-card__open', project.title));

    expect($('.proj-grid')).toBeNull();
    expect($('.proj-detail h3')?.textContent).toBe(project.title);
    expect(text()).toContain(project.summary);
    expect(text()).toContain(project.impact);
    for (const item of project.stack) expect(text()).toContain(item);
    await settle();
    expect(document.activeElement).toBe($('.proj-detail h3'));

    click(byText('.app-back', ui.projectsApp.back));
    expect($('.proj-detail')).toBeNull();
    expect(cardTitles()).toHaveLength(projects.length);
    await settle();
    expect(document.activeElement?.textContent).toBe(project.title);
  });

  it('closes the detail on Esc and marks the event as handled', () => {
    mount(Projects, 'projects');
    click($('.proj-card__open'));
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      $('.proj-detail h3')?.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect($('.proj-detail')).toBeNull();
  });

  it('shows no links section for a project without links, and no TODO', () => {
    mount(Projects, 'projects');
    const project = projects.find((p) => !p.links?.length);
    if (!project) return;
    click(byText('.proj-card__open', project.title));
    expect(byText('h4', ui.projectsApp.links)).toBeUndefined();
    expect(text()).not.toMatch(/TODO/);
  });

  it('names the role the project belongs to', () => {
    mount(Projects, 'projects');
    click(byText('.proj-card__open', 'S3 lakehouse'));
    expect($('.proj-facts')?.textContent).toContain('Data Engineer');
    expect($('.proj-facts')?.textContent).toContain('Mar 2024 – Jun 2025');
  });
});

describe('Skills', () => {
  it('shows every group with all of its items', () => {
    mount(Skills, 'skills');
    expect($$('.skills-group h4').map((h) => h.textContent)).toEqual(skills.map((g) => g.label));
    for (const group of skills) for (const item of group.items) expect(text()).toContain(item);
  });
});

describe('Resume', () => {
  beforeEach(() => mount(Resume, 'resume'));

  it.each([null, 'https://example.com/cv.pdf'])('uses %j as the optional PDF link', (url) => {
    const previousUrl = profile.resumeUrl;
    profile.resumeUrl = url;
    try {
      mount(Resume, 'resume');
      const link = byText<HTMLAnchorElement>('a', `${ui.resume.openPdf} ${ui.appCommon.newTab}`);
      if (url === null) {
        expect(link).toBeUndefined();
      } else {
        expect(link?.getAttribute('href')).toBe(url);
        expect(link?.target).toBe('_blank');
        expect(link?.rel).toContain('noopener');
      }
    } finally {
      profile.resumeUrl = previousUrl;
    }
  });

  it('links to the printable page', () => {
    const link = $$<HTMLAnchorElement>('a').find((a) =>
      a.textContent?.includes(ui.resume.printable),
    );
    expect(link?.getAttribute('href')).toBe('/resume/');
  });

  it('carries the same content as the static resume', () => {
    expect(text()).toContain(profile.summary);
    for (const job of experience) {
      expect(text()).toContain(job.company);
      for (const role of job.roles)
        for (const line of role.highlights) expect(text()).toContain(line);
    }
    for (const entry of education) expect(text()).toContain(entry.institution);
    for (const group of skills) expect(text()).toContain(group.label);
  });
});

describe('Contact', () => {
  const copyButton = () => $<HTMLButtonElement>('.contact-copy');

  it('shows the e-mail address and the profile links', () => {
    mount(Contact, 'contact');
    expect(text()).toContain(profile.email);
    const hrefs = $$<HTMLAnchorElement>('a').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(`mailto:${profile.email}`);
    expect(hrefs).toContain(profile.links.linkedin);
    expect(hrefs).toContain(profile.links.github);
    expect($('form')).toBeNull();
  });

  it('copies the address to the clipboard and confirms it', async () => {
    const writeText = vi.fn<(data: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as unknown as Clipboard);
    mount(Contact, 'contact');

    expect(copyButton()?.textContent).toBe(ui.contact.copyEmail);
    click(copyButton());
    await act(settle);
    expect(writeText).toHaveBeenCalledWith(profile.email);
    expect(copyButton()?.textContent).toBe(ui.contact.copied);
    expect($('[role="status"]')?.textContent).toBe(ui.contact.copiedStatus);
  });

  it('says so when copying fails', async () => {
    const writeText = vi.fn<(data: string) => Promise<void>>().mockRejectedValue(new Error('no'));
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as unknown as Clipboard);
    mount(Contact, 'contact');

    click(copyButton());
    await act(settle);
    expect($('[role="status"]')?.textContent).toBe(ui.contact.copyFailed);
    expect(copyButton()?.textContent).toBe(ui.contact.copyEmail);
  });
});

describe('every app', () => {
  it.each(APPS)('%s shows no phone number, in either layout', (appId, App) => {
    for (const compact of [false, true]) {
      mount(App, appId, compact);
      expect(findPhoneLike(renderedHtml()), `${appId} compact=${compact}`).toEqual([]);
      expect($('a[href^="tel:"]')).toBeNull();
    }
  });

  it('shows no phone number in any view: education and every project', () => {
    mount(Experience, 'experience');
    click(byText('[role="tab"]', ui.experienceApp.educationTab));
    expect(findPhoneLike(renderedHtml())).toEqual([]);
    for (const job of experience) {
      mount(Experience, 'experience', true);
      click(byText('.xp-item__company', job.company)?.closest('button'));
      expect(findPhoneLike(renderedHtml()), job.id).toEqual([]);
    }
    for (const project of projects) {
      mount(Projects, 'projects');
      click(byText('.proj-card__open', project.title));
      expect(findPhoneLike(renderedHtml()), project.id).toEqual([]);
      click(byText('.app-back', ui.projectsApp.back));
    }
  });

  it.each(APPS)('%s prefixes its ids with the window id and keeps them unique', (appId, App) => {
    mount(App, appId);
    const ids = $$('[id]').map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.startsWith(`${WINDOW_ID}-`), id).toBe(true);
  });

  it.each(APPS)('%s starts its headings at h3', (appId, App) => {
    mount(App, appId);
    expect($$('h1, h2')).toHaveLength(0);
    expect($('h3, h4, h5, h6')?.tagName).toBe('H3');
  });
});
