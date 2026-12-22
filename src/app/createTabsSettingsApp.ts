/**
 * Приложение настройки вкладок: связывает окно с галочками (ui/tabsSettingsView.ts)
 * с переключателем вкладок (createTabsApp), который скрывает и показывает вкладки
 * и хранит список скрытых в хранилище.
 */
import { lastVisibleTab } from '../domain/tabVisibility';
import type { TabDefinition } from '../ui/tabs';
import type { TabSetting, TabsSettingsView } from '../ui/tabsSettingsView';
import type { TabsApp } from './createTabsApp';

/** Зависимости для создания приложения настройки вкладок. */
export interface TabsSettingsAppDependencies {
  /** Вкладки в порядке переключателя; название вкладки — текст её кнопки. */
  readonly definitions: readonly TabDefinition[];
  /** Переключатель вкладок: знает скрытые вкладки и меняет их список. */
  readonly tabs: Pick<TabsApp, 'hiddenTabs' | 'setTabHidden'>;
  readonly view: TabsSettingsView;
}

/** Приложение настройки вкладок. */
export interface TabsSettingsApp {
  start(): void;
  stop(): void;
  /** Открывает окно; открытое окно показывает вкладки заново. */
  open(): void;
}

/** Название вкладки — текст её кнопки в переключателе; без текста — id. */
function tabTitle(definition: TabDefinition): string {
  return definition.button.textContent?.trim() || definition.id;
}

/** Создаёт приложение настройки вкладок. */
export function createTabsSettingsApp(deps: TabsSettingsAppDependencies): TabsSettingsApp {
  let started = false;
  let toggleListener: (() => void) | null = null;

  /** Строки окна: название вкладки, скрыта ли она и не единственная ли она видимая. */
  function settings(): readonly TabSetting[] {
    const hidden = deps.tabs.hiddenTabs();
    const known = deps.definitions.map((tab) => tab.id);
    const locked = lastVisibleTab(known, hidden);
    return deps.definitions.map((tab) => ({
      id: tab.id,
      title: tabTitle(tab),
      hidden: hidden.includes(tab.id),
      locked: tab.id === locked,
    }));
  }

  function render(): void {
    deps.view.render(settings());
  }

  return {
    start() {
      if (started) {
        return;
      }
      started = true;
      toggleListener = deps.view.onToggle((id) => {
        deps.tabs.setTabHidden(id, !deps.tabs.hiddenTabs().includes(id));
        render();
      });
    },

    stop() {
      if (!started) {
        return;
      }
      started = false;
      if (toggleListener !== null) {
        toggleListener();
        toggleListener = null;
      }
    },

    open() {
      render();
      deps.view.open();
    },
  };
}
