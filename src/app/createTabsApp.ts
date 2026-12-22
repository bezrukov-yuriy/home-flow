import { resolveInitialTab, tabPageTitle } from '../domain/tabPage';
import type { PageLocation } from '../services/pageLocation';
import type { TabStorage } from '../services/storage';
import type { TabDefinition } from '../ui/tabs';
import { createTabs } from '../ui/tabs';

/** Зависимости для создания приложения вкладок. */
export interface TabsAppDependencies {
  /** Вкладки в порядке переключателя; первая активна, если ни адрес, ни хранилище не задают другую. */
  readonly definitions: readonly TabDefinition[];
  /** Адрес страницы и заголовок, который показывает вкладка браузера. */
  readonly location: PageLocation;
  /** Хранит id активной вкладки, чтобы при следующем открытии страницы она открылась снова. */
  readonly storage: TabStorage;
  /** Вызывается после каждой смены вкладки, в том числе после открытия вкладки при запуске. */
  readonly onSwitch?: (id: string) => void;
}

/** Приложение вкладок: переключатель, адрес страницы, заголовок и запомненная вкладка. */
export interface TabsApp {
  /**
   * Открывает вкладку при запуске и ставит заголовок активной вкладке.
   * Открывается вкладка из адреса страницы; без неё, с пустым или неизвестным id — запомненная
   * при прошлом переключении; если и такой нет — остаётся активная в разметке.
   */
  start(): void;
}

/**
 * Создаёт приложение вкладок.
 *
 * При смене вкладки её id записывается в параметр `tab` адреса страницы (`?tab=todo`)
 * без добавления записи в историю браузера, запоминается в хранилище и становится заголовком
 * страницы «homeFlow - <id>». Неудачная запись в хранилище ничего не ломает: вкладка переключается.
 */
export function createTabsApp(deps: TabsAppDependencies): TabsApp {
  const known = deps.definitions.map((tab) => tab.id);
  const tabs = createTabs(deps.definitions, (id) => {
    deps.location.replaceTab(id);
    deps.location.setTitle(tabPageTitle(id));
    deps.storage.save(id);
    deps.onSwitch?.(id);
  });

  return {
    start() {
      const initial = resolveInitialTab(deps.location.readTab(), deps.storage.load(), known);
      if (initial !== null) {
        tabs.select(initial);
      }
      deps.location.setTitle(tabPageTitle(tabs.activeId()));
    },
  };
}
