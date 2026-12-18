import { Check, LogOut, Moon, Sun, Volume2, VolumeX } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { THEME_PREFERENCES } from '../app/settings';
import { initials } from '../content/profile';
import { ui } from '../content/ui-strings';
import { APPS } from './apps/registry';
import { Clock } from './Clock';
import { type OSContextValue, useOS } from './context';
import { cx } from './util';

interface ActionEntry {
  kind: 'item' | 'radio' | 'check';
  label: string;
  onSelect(): void;
  /** Radio and check items only. */
  checked?: boolean;
  disabled?: boolean;
}

type MenuEntry =
  | ActionEntry
  | { kind: 'separator' }
  | { kind: 'group'; label: string; entries: ActionEntry[] };

interface TopMenu {
  id: string;
  label: ComponentChildren;
  /** Accessible name, when the visible label needs more words (the monogram). It must contain the
   *  visible text, so speech input can name the control by what it shows. */
  ariaLabel?: string;
  class?: string;
  entries: MenuEntry[];
}

const item = (label: string, onSelect: () => void, disabled = false): ActionEntry => ({
  kind: 'item',
  label,
  onSelect,
  disabled,
});

/**
 * The menus, rebuilt on every render from the current state. The compact layout keeps only the
 * site menu: it holds the theme and the sound, whose buttons do not fit the narrow bar.
 */
function buildMenus(os: OSContextValue, compact: boolean): TopMenu[] {
  const { wm, settings } = os;
  const focused = wm.focused.value;
  const windows = wm.windows.value;
  const anyMinimized = windows.some((w) => w.minimized);
  const othersVisible = windows.some((w) => w.id !== focused?.id && !w.minimized);
  const focusedTitle = focused ? APPS[focused.appId].title : null;
  const showAbout = () => {
    os.aboutSiteOpen.value = true;
  };

  const site: TopMenu = {
    id: 'site',
    label: (
      <span class="lh-monogram" aria-hidden="true">
        {initials()}
      </span>
    ),
    // "LH Site menu": the visible monogram, then what it is.
    ariaLabel: `${initials()} ${ui.desktop.systemMenu}`,
    class: 'lh-menubar__top--site',
    entries: [
      item(ui.desktop.aboutThisSite, showAbout),
      { kind: 'separator' },
      {
        kind: 'group',
        label: ui.theme.label,
        entries: THEME_PREFERENCES.map((pref) => ({
          kind: 'radio',
          label: ui.theme[pref],
          checked: settings.theme.value === pref,
          onSelect: () => {
            settings.theme.value = pref;
          },
        })),
      },
      { kind: 'separator' },
      {
        kind: 'check',
        label: ui.sound.label,
        checked: !settings.muted.value,
        onSelect: () => {
          settings.muted.value = !settings.muted.value;
        },
      },
      { kind: 'separator' },
      item(ui.desktop.exitToRoom, os.exit),
    ],
  };
  if (compact) return [site];

  const app: TopMenu = {
    id: 'app',
    label: focusedTitle ?? ui.desktop.desktopName,
    class: 'lh-menubar__top--app',
    entries: focused
      ? [
          item(`${ui.desktop.hideApp} ${focusedTitle}`, () => os.minimizeWindow(focused.id)),
          item(ui.desktop.hideOthers, () => wm.minimizeOthers(focused.id), !othersVisible),
          { kind: 'separator' },
          item(`${ui.desktop.closeWindow} ${focusedTitle}`, () => os.closeWindow(focused.id)),
        ]
      : [
          item(ui.desktop.showAll, wm.restoreAll, !anyMinimized),
          item(ui.desktop.showWelcome, () => {
            os.noteVisible.value = true;
          }),
        ],
  };

  const windowMenu: TopMenu = {
    id: 'window',
    label: ui.desktop.windowMenu,
    entries: [
      item(ui.desktop.minimizeWindow, () => focused && os.minimizeWindow(focused.id), !focused),
      item(
        focused?.maximized ? ui.desktop.restoreWindow : ui.desktop.maximizeWindow,
        () => focused && os.toggleMaximize(focused.id),
        !focused,
      ),
      item(ui.desktop.closeWindow, () => focused && os.closeWindow(focused.id), !focused),
      item(ui.desktop.showAll, wm.restoreAll, !anyMinimized),
      { kind: 'separator' },
      windows.length > 0
        ? {
            kind: 'group',
            label: ui.desktop.openWindows,
            entries: windows
              .slice()
              .sort((a, b) => a.appId.localeCompare(b.appId))
              .map((w) => ({
                kind: 'radio',
                label: APPS[w.appId].title,
                checked: w.id === focused?.id,
                onSelect: () => os.openApp(w.appId),
              })),
          }
        : item(ui.desktop.noWindows, () => {}, true),
    ],
  };

  const help: TopMenu = {
    id: 'help',
    label: ui.desktop.helpMenu,
    entries: [
      item(ui.desktop.showWelcome, () => {
        os.noteVisible.value = true;
      }),
      item(ui.desktop.aboutThisSite, showAbout),
      { kind: 'separator' },
      item(ui.desktop.viewResume, () => os.openApp('resume')),
      item(ui.desktop.getInTouch, () => os.openApp('contact')),
    ],
  };

  return [site, app, windowMenu, help];
}

/**
 * The menus on the left of the menu bar, following the ARIA menubar pattern: one tab stop, Left
 * and Right move between menus, Down or Enter opens one, Up and Down move inside it, Esc closes it
 * and Tab leaves it.
 */
function Menus({ compact }: { compact: boolean }) {
  const os = useOS();
  const menus = buildMenus(os, compact);
  const count = menus.length;
  const visible = os.visible.value;
  const [open, setOpen] = useState<number | null>(null);
  const [roving, setRoving] = useState(0);
  const focusOnOpen = useRef<'first' | 'last' | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const tops = useRef<(HTMLButtonElement | null)[]>([]);

  const itemsOf = () =>
    Array.from(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);

  useEffect(() => {
    if (!visible) setOpen(null);
  }, [visible]);

  // Focus goes into a menu opened from the keyboard in the same commit that renders it. A plain
  // effect would wait for the next frame, and a key pressed meanwhile would reach the menu's
  // button instead of its items.
  useLayoutEffect(() => {
    const target = focusOnOpen.current;
    focusOnOpen.current = null;
    if (open === null || !target) return;
    const items = itemsOf();
    (target === 'first' ? items[0] : items[items.length - 1])?.focus();
  }, [open]);

  useEffect(() => {
    if (open === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!bar.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const openMenu = (index: number, focus: 'first' | 'last' | null) => {
    focusOnOpen.current = focus;
    setRoving(index);
    setOpen(index);
  };

  const focusTop = (index: number) => {
    setRoving(index);
    tops.current[index]?.focus();
  };

  const step = (index: number, delta: number) => (index + delta + count) % count;

  const onTopKeyDown = (index: number, event: KeyboardEvent) => {
    const key = event.key;
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      event.preventDefault();
      const next = step(index, key === 'ArrowRight' ? 1 : -1);
      focusTop(next);
      if (open !== null) openMenu(next, null);
    } else if (key === 'ArrowDown') {
      event.preventDefault();
      openMenu(index, 'first');
    } else if (key === 'ArrowUp') {
      event.preventDefault();
      openMenu(index, 'last');
    } else if (key === 'Home' || key === 'End') {
      event.preventDefault();
      focusTop(key === 'Home' ? 0 : count - 1);
    } else if (key === 'Escape' && open !== null) {
      event.preventDefault();
      setOpen(null);
    }
  };

  const onMenuKeyDown = (index: number, event: KeyboardEvent) => {
    const items = itemsOf();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const key = event.key;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      const delta = key === 'ArrowDown' ? 1 : -1;
      const from = at < 0 ? (delta > 0 ? -1 : 0) : at;
      items[(from + delta + items.length) % items.length]?.focus();
    } else if (key === 'Home' || key === 'End') {
      event.preventDefault();
      (key === 'Home' ? items[0] : items[items.length - 1])?.focus();
    } else if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(null);
      focusTop(index);
    } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      event.preventDefault();
      const next = step(index, key === 'ArrowRight' ? 1 : -1);
      focusTop(next);
      openMenu(next, 'first');
    } else if (key === 'Tab') {
      setOpen(null);
    }
  };

  const activate = (index: number, entry: ActionEntry) => {
    if (entry.disabled) return;
    setOpen(null);
    entry.onSelect();
    // Back to the menu's button, unless the action moved focus somewhere (a window, a panel).
    setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body || bar.current?.contains(active)) {
        tops.current[index]?.focus();
      }
    }, 0);
  };

  const renderAction = (index: number, entry: ActionEntry, key: string) => {
    const content = (
      <>
        <span class="lh-menu__check" aria-hidden="true">
          {entry.kind !== 'item' && entry.checked && <Check />}
        </span>
        <span class="lh-menu__label">{entry.label}</span>
      </>
    );
    const common = {
      key,
      type: 'button' as const,
      tabIndex: -1,
      class: 'lh-menu__item',
      'aria-disabled': entry.disabled ? ('true' as const) : undefined,
      onClick: () => activate(index, entry),
      onPointerEnter: (event: PointerEvent) => (event.currentTarget as HTMLElement).focus(),
    };
    if (entry.kind === 'radio') {
      return (
        <button {...common} role="menuitemradio" aria-checked={Boolean(entry.checked)}>
          {content}
        </button>
      );
    }
    if (entry.kind === 'check') {
      return (
        <button {...common} role="menuitemcheckbox" aria-checked={Boolean(entry.checked)}>
          {content}
        </button>
      );
    }
    return (
      <button {...common} role="menuitem">
        {content}
      </button>
    );
  };

  return (
    <div
      ref={bar}
      class="lh-menubar__menus"
      role="menubar"
      aria-label={ui.desktop.menuBar}
      onFocusOut={(event: FocusEvent) => {
        const next = event.relatedTarget as Node | null;
        if (next && !bar.current?.contains(next)) setOpen(null);
      }}
    >
      {menus.map((top, index) => {
        const id = `lh-menu-${top.id}`;
        const isOpen = open === index;
        return (
          <div class="lh-menubar__slot" role="none" key={top.id}>
            <button
              type="button"
              id={id}
              ref={(element) => {
                tops.current[index] = element;
              }}
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-label={top.ariaLabel}
              // The compact layout has fewer menus: the tab stop stays on one that exists.
              tabIndex={Math.min(roving, count - 1) === index ? 0 : -1}
              class={cx('lh-menubar__top', top.class, isOpen && 'is-open')}
              onClick={(event) => {
                if (isOpen) setOpen(null);
                else openMenu(index, event.detail === 0 ? 'first' : null);
              }}
              onPointerEnter={() => {
                if (open !== null && !isOpen) {
                  openMenu(index, null);
                  tops.current[index]?.focus();
                }
              }}
              onKeyDown={(event) => onTopKeyDown(index, event)}
              onFocus={() => setRoving(index)}
            >
              {top.label}
            </button>
            {isOpen && (
              <div
                ref={menu}
                role="menu"
                aria-labelledby={id}
                class="lh-menu lh-glass lh-glass--strong"
                onKeyDown={(event) => onMenuKeyDown(index, event)}
              >
                {top.entries.map((entry, i) => {
                  const key = `${top.id}-${i}`;
                  if (entry.kind === 'separator') {
                    return <hr key={key} class="lh-menu__sep" />;
                  }
                  if (entry.kind === 'group') {
                    return (
                      // biome-ignore lint/a11y/useSemanticElements: the ARIA menu pattern groups radio items with role="group"; a fieldset is not allowed in a menu.
                      <div key={key} role="group" aria-label={entry.label} class="lh-menu__group">
                        <div class="lh-menu__heading" aria-hidden="true">
                          {entry.label}
                        </div>
                        {entry.entries.map((child, j) => renderAction(index, child, `${key}-${j}`))}
                      </div>
                    );
                  }
                  return renderAction(index, entry, key);
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ThemeToggle() {
  const { settings } = useOS();
  const dark = settings.resolvedTheme.value === 'dark';
  const label = dark ? ui.theme.toLight : ui.theme.toDark;
  return (
    <button
      type="button"
      class="lh-status-btn"
      aria-label={label}
      title={label}
      onClick={() => {
        settings.theme.value = dark ? 'light' : 'dark';
      }}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );
}

function SoundToggle() {
  const { settings } = useOS();
  const muted = settings.muted.value;
  const label = muted ? ui.sound.unmute : ui.sound.mute;
  return (
    <button
      type="button"
      class="lh-status-btn"
      aria-label={label}
      title={label}
      onClick={() => {
        settings.muted.value = !muted;
      }}
    >
      {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
    </button>
  );
}

/**
 * The slim top bar. Left: the site menu (the "LH" monogram), the active app, Window and Help.
 * Right: theme, sound, the clock and the always-visible "Exit" button. The compact layout keeps
 * the site menu (which holds the theme and the sound), the clock and "Exit".
 */
export function MenuBar() {
  const os = useOS();
  const compact = os.compact.value;
  return (
    <header class="lh-menubar">
      {/* The glass is its own layer: an element with backdrop-filter would stop the menus inside
          it from blurring what is behind them. */}
      <div class="lh-menubar__glass" aria-hidden="true" />
      <Menus compact={compact} />
      <div class="lh-menubar__status">
        {!compact && <ThemeToggle />}
        {!compact && <SoundToggle />}
        <Clock compact={compact} />
        <button type="button" class="lh-exit" onClick={os.exit}>
          <LogOut aria-hidden="true" />
          <span>{ui.desktop.exit}</span>
        </button>
      </div>
    </header>
  );
}
