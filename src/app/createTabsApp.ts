import { resolveInitialTab, tabPageTitle } from '../domain/tabPage';
import { hiddenTabsText, parseHiddenTabs, visibleTabs, withTabHidden } from '../domain/tabVisibility';
import type { PageLocation } from '../services/pageLocation';
import type { HiddenTabsStorage, TabStorage } from '../services/storage';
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
  /** Хранит список скрытых вкладок — какие вкладки не показывать в переключателе. */
  readonly hiddenTabs: HiddenTabsStorage;
  /** Вызывается после каждой смены вкладки, в том числе после открытия вкладки при запуске. */
  readonly onSwitch?: (id: string) => void;
}

/** Приложение вкладок: переключатель, скрытые вкладки, адрес страницы, заголовок и запомненная вкладка. */
export interface TabsApp {
  /**
   * Открывает вкладку при запуске и ставит заголовок активной вкладке.
   * Открывается вкладка из адреса страницы; без неё, с пустым или неизвестным id — запомненная
   * при прошлом переключении; если и такой нет — остаётся активная в разметке.
   * Скрытая вкладка считается отсутствующей: названная адресом или запомненная, она не открывается.
   */
  start(): void;
  /**
   * Перечитывает скрытые вкладки из хранилища — после загрузки конфигурации из файла.
   * Если активная вкладка оказалась скрытой, открывается первая видимая — как при обычном переключении.
   */
  refresh(): void;
  /** id скрытых вкладок в порядке переключателя. */
  hiddenTabs(): readonly string[];
  /**
   * Скрывает или показывает вкладку и запоминает это в хранилище. Скрыть последнюю видимую
   * вкладку нельзя: ничего не меняется. Неудачная запись ничего не ломает: вкладка скрывается.
   */
  setTabHidden(id: string, isHidden: boolean): void;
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
  let hidden: readonly string[] = [];
  // До start() переключатель только настраивается: смена активной вкладки из-за скрытых
  // вкладок не попадает в адрес и хранилище — нужную вкладку откроет сам start().
  let reporting = false;

  const tabs = createTabs(deps.definitions, (id) => {
    if (!reporting) {
      return;
    }
    deps.location.replaceTab(id);
    deps.location.setTitle(tabPageTitle(id));
    deps.storage.save(id);
    deps.onSwitch?.(id);
  });

  /** Показывает скрытые вкладки и ставит заголовок активной — она могла смениться. */
  function applyHiddenTabs(next: readonly string[]): void {
    hidden = next;
    tabs.setHidden(next);
    deps.location.setTitle(tabPageTitle(tabs.activeId()));
  }

  return {
    start() {
      // Заголовок ставится здесь же: активная вкладка могла смениться из-за скрытых вкладок,
      // а смена вкладки при запуске сообщается только если вкладка действительно переключилась.
      applyHiddenTabs(parseHiddenTabs(deps.hiddenTabs.load(), known));
      reporting = true;
      const initial = resolveInitialTab(deps.location.readTab(), deps.storage.load(), visibleTabs(known, hidden));
      if (initial !== null) {
        tabs.select(initial);
      }
    },

    refresh() {
      applyHiddenTabs(parseHiddenTabs(deps.hiddenTabs.load(), known));
    },

    hiddenTabs() {
      return hidden;
    },

    setTabHidden(id, isHidden) {
      const next = withTabHidden(hidden, id, isHidden, known);
      if (next === hidden) {
        return;
      }
      deps.hiddenTabs.save(hiddenTabsText(next));
      applyHiddenTabs(next);
    },
  };
}
