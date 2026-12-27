import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Theme, ThemeSetting } from '../domain/appearance';
import type {
  AppearanceStorage,
  ColorSchemeApplier,
  ColorSchemeSource,
} from '../services/appearance';
import { createAppearanceApp } from './createAppearanceApp';

/** Хранилище на памяти: load возвращает то, что последним записал save. */
interface MemoryStorage extends AppearanceStorage {
  readonly save: Mock<(text: string) => boolean>;
}

function memoryStorage(stored: string | null = null): MemoryStorage {
  let value = stored;
  const save = vi.fn<(text: string) => boolean>().mockImplementation((text) => {
    value = text;
    return true;
  });
  return { load: () => value, save };
}

/** Источник системной темы: управляемая настройка и записываемые слушатели. */
interface FakeSource extends ColorSchemeSource {
  /** Меняет системную тему и сообщает об этом слушателям — как matchMedia('change'). */
  change(dark: boolean): void;
  /** Число подписанных слушателей. */
  listenerCount(): number;
}

function fakeSource(prefersDark: boolean): FakeSource {
  let dark = prefersDark;
  const listeners = new Set<() => void>();
  return {
    prefersDark: () => dark,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    change(next) {
      dark = next;
      for (const listener of listeners) {
        listener();
      }
    },
    listenerCount() {
      return listeners.size;
    },
  };
}

/** Применяющее устройство: запоминает темы по порядку. */
function recordingApplier(): ColorSchemeApplier & { readonly themes: Theme[] } {
  const themes: Theme[] = [];
  return { apply: (theme) => void themes.push(theme), themes };
}

describe('createAppearanceApp', () => {
  it('follows the system when nothing is stored', () => {
    const applier = recordingApplier();
    const app = createAppearanceApp({ storage: memoryStorage(null), source: fakeSource(false), applier });

    app.start();

    expect(app.setting()).toBe('system');
    expect(app.theme()).toBe('light');
    expect(applier.themes).toEqual(['light']);
  });

  it('shows the dark system theme', () => {
    const applier = recordingApplier();
    const app = createAppearanceApp({ storage: memoryStorage(null), source: fakeSource(true), applier });

    app.start();

    expect(app.theme()).toBe('dark');
    expect(applier.themes).toEqual(['dark']);
  });

  it('shows the stored theme whatever the system says', () => {
    const app = createAppearanceApp({ storage: memoryStorage('light'), source: fakeSource(true), applier: recordingApplier() });

    app.start();

    expect(app.setting()).toBe('light');
    expect(app.theme()).toBe('light');
  });

  it('reads an unknown stored value as the system setting', () => {
    const app = createAppearanceApp({
      storage: memoryStorage('{"theme":"dark"}'),
      source: fakeSource(false),
      applier: recordingApplier(),
    });

    app.start();

    expect(app.setting()).toBe('system');
    expect(app.theme()).toBe('light');
  });

  it('applies the theme again when the system theme changes', () => {
    const applier = recordingApplier();
    const source = fakeSource(false);
    const app = createAppearanceApp({ storage: memoryStorage(null), source, applier });
    app.start();

    source.change(true);

    expect(app.theme()).toBe('dark');
    expect(applier.themes).toEqual(['light', 'dark']);
  });

  it('keeps an explicit theme when the system theme changes', () => {
    const applier = recordingApplier();
    const source = fakeSource(false);
    const app = createAppearanceApp({ storage: memoryStorage('dark'), source, applier });
    app.start();

    source.change(true);

    expect(app.theme()).toBe('dark');
    expect(applier.themes).toEqual(['dark', 'dark']);
  });

  it('stops listening after stop: a later system change applies nothing', () => {
    const applier = recordingApplier();
    const source = fakeSource(false);
    const app = createAppearanceApp({ storage: memoryStorage(null), source, applier });
    app.start();

    app.stop();
    expect(source.listenerCount()).toBe(0);
    source.change(true);

    expect(applier.themes).toEqual(['light']);
  });

  it('subscribes once on a repeated start and again after a restart', () => {
    const source = fakeSource(false);
    const app = createAppearanceApp({ storage: memoryStorage(null), source, applier: recordingApplier() });

    app.start();
    app.start();
    expect(source.listenerCount()).toBe(1);

    app.stop();
    app.stop();
    expect(source.listenerCount()).toBe(0);

    app.start();
    expect(source.listenerCount()).toBe(1);
    expect(app.theme()).toBe('light');
  });

  it('saves the chosen setting and applies it', () => {
    const applier = recordingApplier();
    const storage = memoryStorage(null);
    const app = createAppearanceApp({ storage, source: fakeSource(true), applier });
    app.start();

    app.set('light');

    expect(app.setting()).toBe('light');
    expect(app.theme()).toBe('light');
    expect(storage.save).toHaveBeenCalledWith('light');
    expect(storage.load()).toBe('light');
    expect(applier.themes).toEqual(['dark', 'light']);
  });

  it('applies the chosen setting even when the storage is unavailable', () => {
    const applier = recordingApplier();
    const app = createAppearanceApp({
      storage: { load: () => null, save: () => false },
      source: fakeSource(true),
      applier,
    });
    app.start();

    app.set('system');

    expect(app.setting()).toBe('system');
    expect(app.theme()).toBe('dark');
  });

  it('switching back to the system setting follows the system again', () => {
    const app = createAppearanceApp({ storage: memoryStorage('light'), source: fakeSource(true), applier: recordingApplier() });
    app.start();

    app.set('system');

    expect(app.theme()).toBe('dark');
  });

  it('does nothing before start', () => {
    const applier = recordingApplier();
    const source = fakeSource(true);
    const app = createAppearanceApp({ storage: memoryStorage('light'), source, applier });

    app.stop();

    expect(app.setting()).toBe('system');
    expect(applier.themes).toEqual([]);
  });
});

describe('createAppearanceApp with a dark system', () => {
  it.each<[ThemeSetting, Theme]>([
    ['system', 'dark'],
    ['light', 'light'],
    ['dark', 'dark'],
  ])('resolves %s to %s', (setting, theme) => {
    const app = createAppearanceApp({
      storage: memoryStorage(null),
      source: fakeSource(true),
      applier: recordingApplier(),
    });
    app.start();

    app.set(setting);

    expect(app.theme()).toBe(theme);
  });
});
