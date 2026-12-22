import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { PageLocation } from '../services/pageLocation';
import type { HiddenTabsStorage } from '../services/storage';
import type { TabDefinition } from '../ui/tabs';
import { createTabsSettingsView } from '../ui/tabsSettingsView';
import { createTabsApp } from './createTabsApp';
import type { TabsApp } from './createTabsApp';
import type { TabsSettingsApp } from './createTabsSettingsApp';
import { createTabsSettingsApp } from './createTabsSettingsApp';

const TAB_IDS: readonly string[] = ['schedule', 'todo', 'daily', 'shopping'];

/** Разметка настоящей страницы: <main> с переключателем вкладок и <dialog> — окно настройки вкладок. */
function loadPageMarkup(): void {
  // В happy-dom import.meta.url — не файловый адрес, путь берётся от корня проекта.
  const html = readFileSync('plan.html', 'utf8');
  const main = /<main>[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
  const dialog = /<dialog id="tabs-dialog"[\s\S]*?<\/dialog>/.exec(html)?.[0] ?? '';
  document.body.innerHTML = main + dialog;
}

function element<T extends HTMLElement>(id: string, constructor: { new (): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof constructor)) {
    throw new Error(`в разметке страницы нет элемента #${id}`);
  }
  return found;
}

/** Хранилище на памяти: load возвращает то, что последним записал save; save считает вызовы. */
interface MemoryStorage extends HiddenTabsStorage {
  readonly save: Mock<(text: string) => boolean>;
}

function memoryStorage(): MemoryStorage {
  let stored: string | null = null;
  const save = vi.fn<(text: string) => boolean>().mockImplementation((text) => {
    stored = text;
    return true;
  });
  return { load: () => stored, save };
}

describe('createTabsSettingsApp', () => {
  let location: PageLocation;
  let hiddenSave: Mock<(text: string) => boolean>;
  let hiddenTabs: MemoryStorage;
  let tabsApp: TabsApp;
  let app: TabsSettingsApp;

  /** Кнопка вкладки в переключателе. */
  function tabButton(id: string): HTMLButtonElement {
    return element(`tab-${id}`, HTMLButtonElement);
  }

  /** Галочка вкладки в окне. */
  function box(id: string): HTMLInputElement | undefined {
    const index = TAB_IDS.indexOf(id);
    return element('tabs-settings', HTMLElement).querySelectorAll('input')[index];
  }

  /** Действие пользователя: поставить или снять галочку вкладки. */
  function setBox(id: string, checked: boolean): void {
    const input = box(id);
    if (input === undefined) {
      throw new Error(`в окне нет галочки вкладки «${id}»`);
    }
    input.checked = checked;
    input.dispatchEvent(new Event('change'));
  }

  beforeEach(() => {
    loadPageMarkup();
    const definitions: readonly TabDefinition[] = TAB_IDS.map((id) => ({
      id,
      button: element(`tab-${id}`, HTMLButtonElement),
      panel: element(`panel-${id}`, HTMLElement),
    }));
    location = { readTab: () => null, replaceTab: vi.fn<(id: string) => void>(), setTitle: vi.fn<(title: string) => void>() };
    hiddenTabs = memoryStorage();
    hiddenSave = hiddenTabs.save;
    tabsApp = createTabsApp({ definitions, location, storage: memoryStorage(), hiddenTabs });
    tabsApp.start();
    app = createTabsSettingsApp({
      definitions,
      tabs: tabsApp,
      view: createTabsSettingsView({ dialog: element('tabs-dialog', HTMLDialogElement) }),
    });
    app.start();
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('open() lists the tabs of the switcher under the names of their buttons, all checked', () => {
    app.open();

    expect(element('tabs-dialog', HTMLDialogElement).open).toBe(true);
    expect([...element('tabs-settings', HTMLElement).querySelectorAll('.tabs-setting-title')].map((title) => title.textContent)).toEqual([
      'Режим дня',
      'Задачи',
      'Ежедневные задачи',
      'Покупки',
    ]);
    for (const id of TAB_IDS) {
      expect(box(id)?.checked, id).toBe(true);
      expect(box(id)?.disabled, id).toBe(false);
    }
  });

  it('a cleared box hides the tab in the switcher and saves the list; a set box shows the tab again', () => {
    app.open();

    setBox('todo', false);

    expect(tabButton('todo').hidden).toBe(true);
    expect(tabButton('schedule').hidden).toBe(false);
    expect(tabsApp.hiddenTabs()).toEqual(['todo']);
    expect(hiddenSave).toHaveBeenCalledTimes(1);
    expect(hiddenSave).toHaveBeenCalledWith('["todo"]');
    expect(hiddenTabs.load()).toBe('["todo"]');

    setBox('todo', true);

    expect(tabButton('todo').hidden).toBe(false);
    expect(tabsApp.hiddenTabs()).toEqual([]);
    expect(hiddenTabs.load()).toBe('[]');
  });

  it('clearing the box of the active tab opens the first visible tab', () => {
    app.open();
    tabButton('shopping').click();

    setBox('shopping', false);

    expect(tabButton('schedule').getAttribute('aria-selected')).toBe('true');
    expect(element('panel-schedule', HTMLElement).hidden).toBe(false);
    expect(location.replaceTab).toHaveBeenLastCalledWith('schedule');
  });

  it('the last visible tab cannot be hidden: its box is disabled and nothing saves', () => {
    app.open();
    setBox('todo', false);
    setBox('daily', false);
    setBox('shopping', false);
    hiddenSave.mockClear();

    expect(box('schedule')?.checked).toBe(true);
    expect(box('schedule')?.disabled).toBe(true);

    setBox('schedule', false);

    expect(tabsApp.hiddenTabs()).toEqual(['todo', 'daily', 'shopping']);
    expect(tabButton('schedule').hidden).toBe(false);
    expect(hiddenSave).not.toHaveBeenCalled();
  });

  it('an open window follows the tabs hidden by a loaded configuration', () => {
    app.open();

    hiddenTabs.save('["daily"]');
    tabsApp.refresh();
    app.open();

    expect(box('daily')?.checked).toBe(false);
    expect(box('daily')?.disabled).toBe(false);
    expect(tabButton('daily').hidden).toBe(true);
  });

  it('before start and after stop a box changes nothing', () => {
    app.stop();
    app.open();

    setBox('todo', false);
    expect(tabButton('todo').hidden).toBe(false);
    expect(hiddenSave).not.toHaveBeenCalled();

    app.start();
    setBox('todo', false);
    expect(tabButton('todo').hidden).toBe(true);

    app.stop();
    setBox('todo', true);
    expect(tabButton('todo').hidden).toBe(true);
  });

  it('start() twice subscribes once', () => {
    app.start();
    app.open();

    setBox('todo', false);

    expect(hiddenSave).toHaveBeenCalledTimes(1);
  });
});
