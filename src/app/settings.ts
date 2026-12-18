/**
 * Visitor settings: theme and sound, persisted in localStorage, plus the system's reduced-motion
 * preference. Storage can be missing or throw (private mode, blocked cookies, a full quota), so
 * every access is guarded and the settings then simply live in memory.
 */

import { computed, effect, type ReadonlySignal, type Signal, signal } from '@preact/signals-core';

export type ThemePreference = 'light' | 'dark' | 'auto';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'auto'];
export const SETTINGS_STORAGE_KEY = 'lh-site:settings:v1';

interface StoredSettings {
  theme: ThemePreference;
  muted: boolean;
}

const DEFAULTS: Readonly<StoredSettings> = { theme: 'auto', muted: false };

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The part of `MediaQueryList` the settings use, so tests can pass a fake. */
export interface MediaQueryLike {
  readonly matches: boolean;
  addEventListener?(type: 'change', listener: (event: { matches: boolean }) => void): void;
  removeEventListener?(type: 'change', listener: (event: { matches: boolean }) => void): void;
}

export interface SettingsOptions {
  /** Where to persist. Defaults to `localStorage` when reachable; null keeps settings in memory. */
  storage?: SettingsStorage | null;
  /** Media query source. Defaults to `window.matchMedia` when present. */
  matchMedia?: ((query: string) => MediaQueryLike) | null;
}

export interface Settings {
  /** The visitor's choice. `auto` follows the system. */
  readonly theme: Signal<ThemePreference>;
  readonly muted: Signal<boolean>;
  /** The theme to render: `theme`, with `auto` resolved from the system preference. */
  readonly resolvedTheme: ReadonlySignal<ResolvedTheme>;
  /** True when the system asks for reduced motion. Read-only: it follows the media query. */
  readonly reducedMotion: ReadonlySignal<boolean>;
  /** Stops persisting and listening to media queries. */
  dispose(): void;
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEME_PREFERENCES as readonly string[]).includes(value);
}

function defaultStorage(): SettingsStorage | null {
  try {
    // Reading the property itself throws a SecurityError when storage is blocked.
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function defaultMatchMedia(): ((query: string) => MediaQueryLike) | null {
  return typeof globalThis.matchMedia === 'function'
    ? (query) => globalThis.matchMedia(query)
    : null;
}

function readStored(storage: SettingsStorage | null): StoredSettings {
  if (!storage) return { ...DEFAULTS };
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed: unknown = JSON.parse(raw);
    const value = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<
      string,
      unknown
    >;
    return {
      theme: isThemePreference(value.theme) ? value.theme : DEFAULTS.theme,
      muted: typeof value.muted === 'boolean' ? value.muted : DEFAULTS.muted,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function watchMedia(
  matchMedia: ((query: string) => MediaQueryLike) | null,
  query: string,
): { value: ReadonlySignal<boolean>; dispose: () => void } {
  const matches = signal(false);
  let list: MediaQueryLike | null = null;
  try {
    list = matchMedia?.(query) ?? null;
  } catch {
    list = null;
  }
  if (!list) return { value: matches, dispose: () => {} };

  const source = list;
  matches.value = source.matches;
  const onChange = (event: { matches: boolean }) => {
    matches.value = event.matches;
  };
  source.addEventListener?.('change', onChange);
  return { value: matches, dispose: () => source.removeEventListener?.('change', onChange) };
}

export function createSettings(options: SettingsOptions = {}): Settings {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const matchMedia = options.matchMedia === undefined ? defaultMatchMedia() : options.matchMedia;

  const initial = readStored(storage);
  const theme = signal<ThemePreference>(initial.theme);
  const muted = signal<boolean>(initial.muted);

  const motion = watchMedia(matchMedia, '(prefers-reduced-motion: reduce)');
  const dark = watchMedia(matchMedia, '(prefers-color-scheme: dark)');
  const resolvedTheme = computed<ResolvedTheme>(() => {
    if (theme.value !== 'auto') return theme.value;
    return dark.value.value ? 'dark' : 'light';
  });

  // Persist on every change, but not on startup, so a visitor who never touches a setting
  // leaves nothing in storage.
  let firstRun = true;
  const stopPersisting = effect(() => {
    const snapshot: StoredSettings = { theme: theme.value, muted: muted.value };
    if (firstRun) {
      firstRun = false;
      return;
    }
    if (!storage) return;
    try {
      storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Blocked or full storage: the setting still applies for this visit.
    }
  });

  return {
    theme,
    muted,
    resolvedTheme,
    reducedMotion: motion.value,
    dispose() {
      stopPersisting();
      motion.dispose();
      dark.dispose();
    },
  };
}

/** The app-wide settings. Tests build their own with `createSettings()`. */
export const settings: Settings = createSettings();
