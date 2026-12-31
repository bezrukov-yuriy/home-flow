import { beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_COLORS } from '../domain/appearance';
import {
  createAppearanceStorage,
  createBrowserColorSchemeApplier,
  createMatchMediaColorSchemeSource,
} from './appearance';
import type { ColorSchemeHost } from './appearance';

/** Окно браузера с управляемым prefers-color-scheme. */
function fakeHost(initiallyDark: boolean): { host: ColorSchemeHost; setDark(dark: boolean): void } {
  const listeners = new Set<() => void>();
  let matches = initiallyDark;
  const host: ColorSchemeHost = {
    matchMedia(query) {
      expect(query).toBe('(prefers-color-scheme: dark)');
      return {
        get matches() {
          return matches;
        },
        addEventListener(type, listener) {
          expect(type).toBe('change');
          listeners.add(listener);
        },
        removeEventListener(type, listener) {
          expect(type).toBe('change');
          listeners.delete(listener);
        },
      };
    },
  };
  return {
    host,
    setDark(dark: boolean) {
      matches = dark;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

/** Хранилище на памяти с методами localStorage. */
function memoryStorage(): Storage & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
    removeItem(key) {
      data.delete(key);
    },
    key(index) {
      return [...data.keys()][index] ?? null;
    },
    clear() {
      data.clear();
    },
  };
}

describe('createAppearanceStorage', () => {
  it('saves and loads the setting text under its key', () => {
    const mem = memoryStorage();
    const storage = createAppearanceStorage('theme', () => mem);

    expect(storage.load()).toBeNull();
    expect(storage.save('light')).toBe(true);
    expect(storage.load()).toBe('light');
    expect(mem.data.get('theme')).toBe('light');
  });

  it('does not throw when the storage is unavailable', () => {
    const storage = createAppearanceStorage('theme', () => {
      throw new DOMException('Storage is disabled', 'SecurityError');
    });

    expect(storage.load()).toBeNull();
    expect(storage.save('dark')).toBe(false);
  });
});

describe('createMatchMediaColorSchemeSource', () => {
  it('reports the system theme and its changes until unsubscribed', () => {
    const fake = fakeHost(false);
    const source = createMatchMediaColorSchemeSource(() => fake.host);

    expect(source.prefersDark()).toBe(false);
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);

    fake.setDark(true);
    expect(source.prefersDark()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    fake.setDark(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('answers "dark" and reports nothing in a browser without matchMedia', () => {
    const source = createMatchMediaColorSchemeSource(() => ({}));

    expect(source.prefersDark()).toBe(true);
    const listener = vi.fn();
    source.subscribe(listener)();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('createBrowserColorSchemeApplier', () => {
  beforeEach(() => {
    document.head.innerHTML = '<meta name="theme-color" content="#161411" />';
    document.documentElement.removeAttribute('style');
  });

  it('sets color-scheme on <html> and the page colour in <meta name="theme-color">', () => {
    const applier = createBrowserColorSchemeApplier(THEME_COLORS);

    applier.apply('light');

    expect(document.documentElement.style.getPropertyValue('color-scheme')).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#f5f3ef');

    applier.apply('dark');

    expect(document.documentElement.style.getPropertyValue('color-scheme')).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#161411');
  });

  it('works without a theme-color meta element', () => {
    document.head.innerHTML = '';

    expect(() => createBrowserColorSchemeApplier(THEME_COLORS).apply('light')).not.toThrow();
    expect(document.documentElement.style.getPropertyValue('color-scheme')).toBe('light');
  });
});
