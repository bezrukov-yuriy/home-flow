/** Начало заголовка страницы; дальше идёт id активной вкладки. */
export const PAGE_TITLE_PREFIX = 'homeFlow - ';

/** Заголовок страницы для вкладки: «homeFlow - <id>», например «homeFlow - todo». */
export function tabPageTitle(tabId: string): string {
  return `${PAGE_TITLE_PREFIX}${tabId}`;
}
