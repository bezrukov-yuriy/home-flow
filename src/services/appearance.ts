/**
 * Оформление страницы: хранилище настройки темы, источник системной темы
 * и применение темы к странице.
 */
import type { Theme } from '../domain/appearance';

/** Хранилище настройки темы: значение настройки текстом под одним ключом. */
export interface AppearanceStorage {
  /** Сохранённый текст или null, если ничего не сохранено или хранилище недоступно. */
  load(): string | null;
  /** Возвращает false, если сохранить не удалось. */
  save(text: string): boolean;
}

/** Создаёт хранилище настройки темы с заданным ключом. */
export function createAppearanceStorage(
  key: string,
  getStorage: () => Storage = () => window.localStorage,
): AppearanceStorage {
  return {
    load() {
      try {
        return getStorage().getItem(key);
      }
      catch {
        return null;
      }
    },
    save(text) {
      try {
        getStorage().setItem(key, text);
        return true;
      }
      catch {
        return false;
      }
    },
  };
}

/** Источник системной темы: узнаёт prefers-color-scheme и смену темы системы. */
export interface ColorSchemeSource {
  /** true, если в системе выбрана тёмная тема. */
  prefersDark(): boolean;
  /** Подписывает слушателя на смену системной темы; возвращает функцию отписки. */
  subscribe(listener: () => void): () => void;
}

/** То, что нужно от списка медиазапроса: совпадает ли он и смена совпадения. */
export interface MediaQueryListLike {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

/** То, что нужно от окна браузера для работы с prefers-color-scheme. */
export interface ColorSchemeHost {
  /** В старом браузере matchMedia может отсутствовать. */
  matchMedia?(query: string): MediaQueryListLike;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Источник без matchMedia (старый браузер): система считается тёмной, смена не сообщается. */
const FALLBACK_SOURCE: ColorSchemeSource = {
  prefersDark: () => true,
  subscribe: () => () => {},
};

/**
 * Создаёт источник системной темы через matchMedia окна браузера.
 * Без matchMedia всегда отвечает «тёмная тема» — палитра остаётся прежней.
 */
export function createMatchMediaColorSchemeSource(
  getHost: () => ColorSchemeHost = () => window,
): ColorSchemeSource {
  const host = getHost();
  if (typeof host.matchMedia !== 'function') {
    return FALLBACK_SOURCE;
  }
  const query = host.matchMedia(DARK_QUERY);
  return {
    prefersDark: () => query.matches,
    subscribe(listener) {
      query.addEventListener('change', listener);
      return () => query.removeEventListener('change', listener);
    },
  };
}

/** Применяет тему к странице. */
export interface ColorSchemeApplier {
  /**
   * Ставит `color-scheme` на `<html>` — по нему браузер выбирает палитру `light-dark()`
   * и окрашивает системные элементы, — и обновляет `<meta name="theme-color">`.
   */
  apply(theme: Theme): void;
}

/**
 * Создаёт применение темы через документ браузера.
 * `themeColors` — цвет страницы для каждой темы (`THEME_COLORS` в `domain/appearance.ts`):
 * сервис не исполняет код `domain/`, поэтому цвета передаются из `main.ts`.
 */
export function createBrowserColorSchemeApplier(
  themeColors: Readonly<Record<Theme, string>>,
  getDocument: () => Document = () => document,
): ColorSchemeApplier {
  return {
    apply(theme) {
      const doc = getDocument();
      doc.documentElement.style.setProperty('color-scheme', theme);
      for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
        meta.setAttribute('content', themeColors[theme]);
      }
    },
  };
}
