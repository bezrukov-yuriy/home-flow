/**
 * Приложение оформления: читает настройку темы из хранилища, применяет тему к странице
 * и следит за сменой системной темы, пока настройка — «как в системе».
 */
import { parseThemeSetting, resolveTheme, themeSettingText } from '../domain/appearance';
import type { Theme, ThemeSetting } from '../domain/appearance';
import type { AppearanceStorage, ColorSchemeApplier, ColorSchemeSource } from '../services/appearance';

/** Зависимости для создания приложения оформления. */
export interface AppearanceAppDependencies {
  readonly storage: AppearanceStorage;
  readonly source: ColorSchemeSource;
  readonly applier: ColorSchemeApplier;
}

/** Приложение оформления. */
export interface AppearanceApp {
  /** Читает настройку из хранилища, применяет тему и начинает следить за системной. */
  start(): void;
  /** Прекращает следить за системной темой; текущая тема остаётся. */
  stop(): void;
  /** Текущая настройка темы. */
  setting(): ThemeSetting;
  /** Тема, которую показывает страница. */
  theme(): Theme;
  /** Выбирает тему: сохраняет настройку и применяет её. Неудачная запись ничего не ломает. */
  set(setting: ThemeSetting): void;
}

/** Создаёт приложение оформления. */
export function createAppearanceApp(deps: AppearanceAppDependencies): AppearanceApp {
  let started = false;
  let setting: ThemeSetting = 'system';
  let unsubscribe: (() => void) | null = null;

  function apply(): void {
    deps.applier.apply(resolveTheme(setting, deps.source.prefersDark()));
  }

  return {
    start() {
      if (started) {
        return;
      }
      started = true;
      setting = parseThemeSetting(deps.storage.load());
      apply();
      // Системная тема сменилась: при настройке «как в системе» страница меняет палитру.
      unsubscribe = deps.source.subscribe(apply);
    },

    stop() {
      if (!started) {
        return;
      }
      started = false;
      if (unsubscribe !== null) {
        unsubscribe();
        unsubscribe = null;
      }
    },

    setting() {
      return setting;
    },

    theme() {
      return resolveTheme(setting, deps.source.prefersDark());
    },

    set(next) {
      setting = next;
      deps.storage.save(themeSettingText(next));
      apply();
    },
  };
}
