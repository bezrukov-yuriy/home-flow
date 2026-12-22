import { tabPageTitle } from '../domain/tabPage';
import type { PageLocation } from '../services/pageLocation';
import type { TabDefinition } from '../ui/tabs';
import { createTabs } from '../ui/tabs';

/** Зависимости для создания приложения вкладок. */
export interface TabsAppDependencies {
  /** Вкладки в порядке переключателя; первая активна, если в адресе не задана другая. */
  readonly definitions: readonly TabDefinition[];
  /** Адрес страницы и заголовок, который показывает вкладка браузера. */
  readonly location: PageLocation;
  /** Вызывается после каждой смены вкладки, в том числе после открытия вкладки из адреса при запуске. */
  readonly onSwitch?: (id: string) => void;
}

/** Приложение вкладок: переключатель, адрес страницы и заголовок. */
export interface TabsApp {
  /** Открывает вкладку из адреса страницы — неизвестный id игнорируется — и ставит заголовок активной вкладке. */
  start(): void;
}

/**
 * Создаёт приложение вкладок.
 *
 * При смене вкладки её id записывается в параметр `tab` адреса страницы (`?tab=todo`)
 * без добавления записи в историю браузера, а заголовок страницы становится «homeFlow - <id>».
 */
export function createTabsApp(deps: TabsAppDependencies): TabsApp {
  const tabs = createTabs(deps.definitions, (id) => {
    deps.location.replaceTab(id);
    deps.location.setTitle(tabPageTitle(id));
    deps.onSwitch?.(id);
  });

  return {
    start() {
      const requested = deps.location.readTab();
      if (requested !== null) {
        tabs.select(requested);
      }
      deps.location.setTitle(tabPageTitle(tabs.activeId()));
    },
  };
}
