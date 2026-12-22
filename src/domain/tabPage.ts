/** Начало заголовка страницы; дальше идёт id активной вкладки. */
export const PAGE_TITLE_PREFIX = 'homeFlow - ';

/** Заголовок страницы для вкладки: «homeFlow - <id>», например «homeFlow - todo». */
export function tabPageTitle(tabId: string): string {
  return `${PAGE_TITLE_PREFIX}${tabId}`;
}

/**
 * Вкладка, которую нужно открыть при запуске страницы.
 *
 * Адрес страницы главнее: если в нём (`?tab=todo`) названа существующая вкладка, открывается она.
 * Иначе — вкладка, запомненная при прошлом переключении. Если и её нет — ничего не запоминали
 * или такой вкладки больше нет, — возвращается null: остаётся активная в разметке вкладка.
 */
export function resolveInitialTab(
  requested: string | null,
  remembered: string | null,
  known: readonly string[],
): string | null {
  if (requested !== null && known.includes(requested)) {
    return requested;
  }
  if (remembered !== null && known.includes(remembered)) {
    return remembered;
  }
  return null;
}
