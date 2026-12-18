import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSettings,
  type MediaQueryLike,
  SETTINGS_STORAGE_KEY,
  type SettingsStorage,
} from '../../src/app/settings.ts';

class MemoryStorage implements SettingsStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

class ThrowingStorage implements SettingsStorage {
  getItem(): string | null {
    throw new DOMException('Access is denied', 'SecurityError');
  }
  setItem(): void {
    throw new DOMException('Quota exceeded', 'QuotaExceededError');
  }
}

/** A controllable `matchMedia`: `set(query, matches)` fires a change like the browser does. */
function fakeMedia(initial: Record<string, boolean> = {}) {
  const state = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<(event: { matches: boolean }) => void>>();
  const matchMedia = (query: string): MediaQueryLike => ({
    get matches() {
      return state.get(query) ?? false;
    },
    addEventListener: (_type, listener) => {
      const set = listeners.get(query) ?? new Set();
      set.add(listener);
      listeners.set(query, set);
    },
    removeEventListener: (_type, listener) => {
      listeners.get(query)?.delete(listener);
    },
  });
  const set = (query: string, matches: boolean) => {
    state.set(query, matches);
    for (const listener of listeners.get(query) ?? []) listener({ matches });
  };
  return { matchMedia, set };
}

const REDUCE = '(prefers-reduced-motion: reduce)';
const DARK = '(prefers-color-scheme: dark)';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('persistence', () => {
  it('starts from the defaults and writes nothing until a setting changes', () => {
    const storage = new MemoryStorage();
    const settings = createSettings({ storage, matchMedia: null });
    expect(settings.theme.value).toBe('auto');
    expect(settings.muted.value).toBe(false);
    expect(storage.data.size).toBe(0);
  });

  it('saves changes and reads them back in a new session', () => {
    const storage = new MemoryStorage();
    const first = createSettings({ storage, matchMedia: null });
    first.theme.value = 'dark';
    first.muted.value = true;
    expect(JSON.parse(storage.getItem(SETTINGS_STORAGE_KEY) ?? '{}')).toEqual({
      theme: 'dark',
      muted: true,
    });
    first.dispose();

    const second = createSettings({ storage, matchMedia: null });
    expect(second.theme.value).toBe('dark');
    expect(second.muted.value).toBe(true);
  });

  it.each([
    ['broken JSON', '{not json'],
    ['a non-object', '42'],
    ['unknown values', JSON.stringify({ theme: 'sepia', muted: 'yes' })],
  ])('falls back to the defaults for %s', (_label, raw) => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, raw);
    const settings = createSettings({ storage, matchMedia: null });
    expect(settings.theme.value).toBe('auto');
    expect(settings.muted.value).toBe(false);
  });

  it('keeps valid fields when another is invalid', () => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ theme: 'light', muted: 'nope' }));
    const settings = createSettings({ storage, matchMedia: null });
    expect(settings.theme.value).toBe('light');
    expect(settings.muted.value).toBe(false);
  });

  it('stops saving after dispose', () => {
    const storage = new MemoryStorage();
    const settings = createSettings({ storage, matchMedia: null });
    settings.dispose();
    settings.muted.value = true;
    expect(storage.data.size).toBe(0);
  });
});

describe('unavailable storage', () => {
  it('works in memory when storage throws on every call', () => {
    const settings = createSettings({ storage: new ThrowingStorage(), matchMedia: null });
    expect(settings.theme.value).toBe('auto');
    expect(() => {
      settings.theme.value = 'light';
      settings.muted.value = true;
    }).not.toThrow();
    expect(settings.theme.value).toBe('light');
    expect(settings.resolvedTheme.value).toBe('light');
    expect(settings.muted.value).toBe(true);
  });

  it('works in memory when there is no storage at all', () => {
    const settings = createSettings({ storage: null, matchMedia: null });
    settings.muted.value = true;
    expect(settings.muted.value).toBe(true);
  });

  it('survives a localStorage getter that throws (blocked site data)', () => {
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    const settings = createSettings({ matchMedia: null });
    settings.theme.value = 'dark';
    expect(settings.theme.value).toBe('dark');
  });

  it('uses localStorage by default', () => {
    const settings = createSettings({ matchMedia: null });
    settings.muted.value = true;
    expect(localStorage.getItem(SETTINGS_STORAGE_KEY)).toContain('"muted":true');
    settings.dispose();
  });
});

describe('derived values', () => {
  it('follows the reduced-motion media query, live', () => {
    const media = fakeMedia({ [REDUCE]: true });
    const settings = createSettings({ storage: null, matchMedia: media.matchMedia });
    expect(settings.reducedMotion.value).toBe(true);
    media.set(REDUCE, false);
    expect(settings.reducedMotion.value).toBe(false);
    settings.dispose();
    media.set(REDUCE, true);
    expect(settings.reducedMotion.value).toBe(false);
  });

  it('assumes full motion and a light system when media queries are unavailable', () => {
    const settings = createSettings({ storage: null, matchMedia: null });
    expect(settings.reducedMotion.value).toBe(false);
    expect(settings.resolvedTheme.value).toBe('light');
  });

  it('resolves auto from the system and lets an explicit choice win', () => {
    const media = fakeMedia({ [DARK]: true });
    const settings = createSettings({ storage: null, matchMedia: media.matchMedia });
    expect(settings.resolvedTheme.value).toBe('dark');
    media.set(DARK, false);
    expect(settings.resolvedTheme.value).toBe('light');
    settings.theme.value = 'dark';
    expect(settings.resolvedTheme.value).toBe('dark');
  });
});
