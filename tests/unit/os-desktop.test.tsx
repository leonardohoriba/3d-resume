import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettings } from '../../src/app/settings.ts';
import { initials } from '../../src/content/profile.ts';
import { ui } from '../../src/content/ui-strings.ts';
import { DESKTOP_VISITED_KEY, type VisitStorage } from '../../src/os/firstVisit.ts';
import { mountOS, type OSHandle } from '../../src/os/index.tsx';

class MemoryStorage implements VisitStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

/** Lets pending renders, effects and `focusSoon` timeouts run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

/** Waits until `check` stops throwing (lazy app chunks load asynchronously). */
async function until(check: () => void, timeout = 2000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
      await settle();
    }
  }
}

let container: HTMLElement;
let os: OSHandle;
let onExit: ReturnType<typeof vi.fn<() => void>>;
let storage: MemoryStorage;

function mount(): OSHandle {
  os = mountOS(container, {
    onExit,
    settings: createSettings({ storage: null, matchMedia: null }),
    storage,
  });
  return os;
}

const root = () => container.querySelector<HTMLElement>('.lh-os');
const dialogs = () => Array.from(container.querySelectorAll<HTMLElement>('[role="dialog"]'));
const dialog = (title: string) =>
  dialogs().find((d) => {
    const label = d.getAttribute('aria-labelledby');
    return label && container.querySelector(`#${label}`)?.textContent?.includes(title);
  });
const visibleDialogs = () => dialogs().filter((d) => !d.hidden);
const press = (target: EventTarget, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  onExit = vi.fn<() => void>();
  storage = new MemoryStorage();
});

afterEach(() => {
  os?.unmount();
  container.remove();
});

describe('mountOS', () => {
  it('mounts hidden, then shows and hides with a fade', async () => {
    mount();
    expect(root()?.hidden).toBe(true);
    expect(os.visible).toBe(false);

    await os.show();
    expect(root()?.hidden).toBe(false);
    expect(root()?.dataset.state).toBe('open');
    expect(os.visible).toBe(true);

    await os.hide();
    expect(root()?.hidden).toBe(true);
    expect(root()?.dataset.state).toBe('closed');
    expect(os.visible).toBe(false);
  });

  it('opens About on the first visit only', async () => {
    mount();
    await os.show();
    await until(() => expect(dialog(ui.apps.about)).toBeTruthy());
    expect(storage.getItem(DESKTOP_VISITED_KEY)).not.toBeNull();
    os.unmount();

    container.replaceChildren();
    mount();
    await os.show();
    await settle();
    expect(dialogs()).toHaveLength(0);
  });

  it('opens the app it is asked to show', async () => {
    storage.setItem(DESKTOP_VISITED_KEY, '1');
    mount();
    await os.show('projects');
    await until(() => expect(dialog(ui.apps.projects)).toBeTruthy());
    expect(dialog(ui.apps.about)).toBeUndefined();
  });
});

describe('desktop', () => {
  beforeEach(async () => {
    storage.setItem(DESKTOP_VISITED_KEY, '1');
    mount();
    await os.show();
    await settle();
  });

  it('calls onExit from the always-visible Exit button', () => {
    const exit = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === ui.desktop.exit,
    );
    expect(exit).toBeTruthy();
    exit?.click();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('opens a window from the dock, focuses it, and marks the app as open', async () => {
    const tile = container.querySelector<HTMLButtonElement>('[data-dock-app="projects"]');
    tile?.click();
    await until(() => expect(dialog(ui.apps.projects)).toBeTruthy());
    const win = dialog(ui.apps.projects);
    await until(() => expect(document.activeElement).toBe(win));
    expect(tile?.textContent).toContain(ui.desktop.appOpen);
    // The Projects app loads lazily inside the window, under its own heading.
    await until(() =>
      expect(win?.querySelector('.lh-window__body h3')?.textContent).toBe(ui.apps.projects),
    );

    // A second click focuses the same window instead of opening another one.
    tile?.click();
    await settle();
    expect(dialogs()).toHaveLength(1);
  });

  it('closes the focused window on Esc and moves focus back to the dock', async () => {
    container.querySelector<HTMLButtonElement>('[data-dock-app="contact"]')?.click();
    await until(() => expect(dialog(ui.apps.contact)).toBeTruthy());
    const win = dialog(ui.apps.contact) as HTMLElement;
    await until(() => expect(document.activeElement).toBe(win));

    press(win, 'Escape');
    await settle();
    expect(dialogs()).toHaveLength(0);
    expect(document.activeElement?.getAttribute('data-dock-app')).toBe('contact');
  });

  it('leaves a text field on the first Esc and closes the window on the second', async () => {
    os.open('about');
    await until(() => expect(dialog(ui.apps.about)).toBeTruthy());
    const win = dialog(ui.apps.about) as HTMLElement;
    const input = document.createElement('input');
    win.querySelector('.lh-window__body')?.append(input);
    input.focus();

    press(input, 'Escape');
    await settle();
    expect(dialogs()).toHaveLength(1);
    expect(document.activeElement).toBe(win);

    press(win, 'Escape');
    await settle();
    expect(dialogs()).toHaveLength(0);
  });

  it('minimizes from the window controls and restores from the dock', async () => {
    os.open('skills');
    await until(() => expect(dialog(ui.apps.skills)).toBeTruthy());
    const win = dialog(ui.apps.skills) as HTMLElement;
    win.querySelector<HTMLButtonElement>('.lh-ctl--min')?.click();
    await settle();
    expect(visibleDialogs()).toHaveLength(0);

    container.querySelector<HTMLButtonElement>('[data-dock-app="skills"]')?.click();
    await settle();
    expect(visibleDialogs()).toHaveLength(1);
  });

  it('opens a menu from the keyboard and closes it with Esc', async () => {
    const site = container.querySelector<HTMLButtonElement>('#lh-menu-site');
    // The accessible name contains the visible monogram (WCAG 2.5.3, label in name).
    expect(site?.getAttribute('aria-label')).toBe(`${initials()} ${ui.desktop.systemMenu}`);
    site?.focus();
    press(site as HTMLElement, 'ArrowDown');
    await settle();

    const menu = container.querySelector('[role="menu"]');
    expect(menu).toBeTruthy();
    expect(site?.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.textContent).toContain(ui.desktop.aboutThisSite);

    press(document.activeElement as HTMLElement, 'ArrowDown');
    expect(document.activeElement?.getAttribute('role')).toBe('menuitemradio');

    press(document.activeElement as HTMLElement, 'Escape');
    await settle();
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(site);
  });

  it('exits from the site menu too', async () => {
    const site = container.querySelector<HTMLButtonElement>('#lh-menu-site');
    site?.focus();
    press(site as HTMLElement, 'ArrowUp');
    await settle();
    const last = document.activeElement as HTMLButtonElement;
    expect(last.textContent).toContain(ui.desktop.exitToRoom);
    last.click();
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe('site menu settings', () => {
  it('holds the theme and the sound, so the compact layout keeps them', async () => {
    const settings = createSettings({ storage: null, matchMedia: null });
    os = mountOS(container, { onExit, settings, storage });
    await os.show();
    await settle();
    const site = container.querySelector<HTMLButtonElement>('#lh-menu-site');
    site?.click();
    await settle();
    const sound = container.querySelector<HTMLButtonElement>('[role="menuitemcheckbox"]');
    expect(sound?.textContent).toContain(ui.sound.label);
    expect(sound?.getAttribute('aria-checked')).toBe('true');
    sound?.click();
    expect(settings.muted.value).toBe(true);
    await settle();

    site?.click();
    await settle();
    const dark = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    ).find((item) => item.textContent?.includes(ui.theme.dark));
    dark?.click();
    expect(settings.theme.value).toBe('dark');
    await settle();
    site?.click();
    await settle();
    expect(container.querySelector('[role="menuitemcheckbox"]')?.getAttribute('aria-checked')).toBe(
      'false',
    );
  });
});
