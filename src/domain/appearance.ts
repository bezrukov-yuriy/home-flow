/**
 * Оформление: выбор темы — светлая, тёмная или как в системе.
 * Настройка устройства: хранится текстом под ключом `theme`, в файл конфигурации
 * и в облако не входит. Чистая логика без DOM и хранилища.
 */

/** Темы, между которыми выбирает настройка. */
export type Theme = 'light' | 'dark';

/** Настройка темы: следовать системе или показывать заданную тему. */
export type ThemeSetting = Theme | 'system';

/** Все значения настройки темы — в порядке переключателя. */
export const THEME_SETTINGS: readonly ThemeSetting[] = ['system', 'light', 'dark'];

/**
 * Цвет фона страницы для каждой темы — тот же, что у токена `--color-bg` в `src/styles.css`
 * и у `theme_color` манифеста (тёмный). Его получает `<meta name="theme-color">`:
 * по нему браузер окрашивает адресную строку и панель вкладок.
 */
export const THEME_COLORS: Readonly<Record<Theme, string>> = {
  light: '#f5f3ef',
  dark: '#161411',
};

/**
 * Читает сохранённую настройку темы. Пустой текст, null и неизвестное значение
 * означают `system`: страница следует системе.
 */
export function parseThemeSetting(text: string | null | undefined): ThemeSetting {
  return text === 'light' || text === 'dark' ? text : 'system';
}

/** Текст хранилища для настройки темы: значение настройки как есть. */
export function themeSettingText(setting: ThemeSetting): string {
  return setting;
}

/**
 * Тема, которую показывает страница: заданная настройкой, а при `system` —
 * тема системы (`prefers-color-scheme: dark`).
 */
export function resolveTheme(setting: ThemeSetting, systemPrefersDark: boolean): Theme {
  if (setting === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return setting;
}
