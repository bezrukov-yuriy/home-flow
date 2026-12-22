import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTabsSettingsView } from './tabsSettingsView';
import type { TabSetting, TabsSettingsView } from './tabsSettingsView';

/** Разметка настоящей страницы: <dialog> — окно настройки вкладок. */
function loadDialogMarkup(): void {
  // В happy-dom import.meta.url — не файловый адрес, путь берётся от корня проекта.
  const html = readFileSync('plan.html', 'utf8');
  document.body.innerHTML = /<dialog id="tabs-dialog"[\s\S]*?<\/dialog>/.exec(html)?.[0] ?? '';
}

function element<T extends HTMLElement>(id: string, constructor: { new (): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof constructor)) {
    throw new Error(`в разметке страницы нет элемента #${id}`);
  }
  return found;
}

/** Галочки окна — по порядку вкладок в списке. */
function boxes(): HTMLInputElement[] {
  return [...element('tabs-settings', HTMLElement).querySelectorAll('input')];
}

/** Названия вкладок в списке — по порядку. */
function titles(): string[] {
  return [...element('tabs-settings', HTMLElement).querySelectorAll('.tabs-setting-title')].map(
    (title) => title.textContent ?? '',
  );
}

const SETTINGS: readonly TabSetting[] = [
  { id: 'schedule', title: 'Режим дня', hidden: false, locked: false },
  { id: 'todo', title: 'Задачи', hidden: true, locked: false },
  { id: 'daily', title: 'Ежедневные задачи', hidden: false, locked: false },
  { id: 'shopping', title: 'Покупки', hidden: false, locked: false },
];

describe('createTabsSettingsView', () => {
  let dialog: HTMLDialogElement;
  let view: TabsSettingsView;

  beforeEach(() => {
    loadDialogMarkup();
    dialog = element('tabs-dialog', HTMLDialogElement);
    view = createTabsSettingsView({ dialog });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is built from the page markup; a missing element is named in the error', () => {
    expect(view.isOpen()).toBe(false);
    expect(element('tabs-title', HTMLElement).textContent).toBe('Настроить вкладки');

    document.getElementById('tabs-settings')?.remove();
    expect(() => createTabsSettingsView({ dialog })).toThrow('#tabs-settings');
  });

  it('render lists every tab in order: a label with the title and a checkbox — checked for a visible tab, unchecked for a hidden one', () => {
    view.render(SETTINGS);

    const items = [...element('tabs-settings', HTMLElement).children];
    expect(items.map((item) => item.tagName)).toEqual(['LI', 'LI', 'LI', 'LI']);
    expect(titles()).toEqual(['Режим дня', 'Задачи', 'Ежедневные задачи', 'Покупки']);
    expect(boxes().map((box) => box.type)).toEqual(['checkbox', 'checkbox', 'checkbox', 'checkbox']);
    expect(boxes().map((box) => box.checked)).toEqual([true, false, true, true]);
    expect(boxes().map((box) => box.disabled)).toEqual([false, false, false, false]);
    // Галочка лежит в метке с названием: её ставит и клик по названию.
    expect(boxes()[1]?.closest('label')?.textContent).toBe('Задачи');
  });

  it('the only visible tab gets a disabled box', () => {
    view.render([
      { id: 'schedule', title: 'Режим дня', hidden: false, locked: true },
      { id: 'todo', title: 'Задачи', hidden: true, locked: false },
    ]);

    expect(boxes()[0]?.checked).toBe(true);
    expect(boxes()[0]?.disabled).toBe(true);
    expect(boxes()[0]?.closest('li')?.classList.contains('tabs-setting-locked')).toBe(true);
    expect(boxes()[1]?.disabled).toBe(false);
  });

  it('render keeps the rows: the focused box stays in the list and in focus', () => {
    view.render(SETTINGS);
    const focused = boxes()[1];
    focused?.focus();

    view.render(SETTINGS.map((setting) => (setting.id === 'todo' ? { ...setting, hidden: false } : setting)));

    expect(boxes()[1]).toBe(focused);
    expect(document.activeElement).toBe(focused);
    expect(focused?.checked).toBe(true);
  });

  it('render drops the tabs that are gone from the list and adds the new ones', () => {
    view.render(SETTINGS);
    const kept = boxes()[0];

    view.render([
      { id: 'schedule', title: 'Режим дня', hidden: false, locked: false },
      { id: 'notes', title: 'Заметки', hidden: false, locked: false },
    ]);

    expect(titles()).toEqual(['Режим дня', 'Заметки']);
    expect(boxes()[0]).toBe(kept);
  });

  it('open() opens the window and focuses the first box that can be changed', () => {
    view.render([
      { id: 'schedule', title: 'Режим дня', hidden: false, locked: true },
      { id: 'todo', title: 'Задачи', hidden: true, locked: false },
    ]);

    view.open();

    expect(view.isOpen()).toBe(true);
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(boxes()[1]);
  });

  it('open() with nothing to change focuses the close button; close() closes the window', () => {
    view.render([{ id: 'schedule', title: 'Режим дня', hidden: false, locked: true }]);

    view.open();
    expect(document.activeElement).toBe(element('tabs-close', HTMLButtonElement));

    view.close();
    expect(view.isOpen()).toBe(false);
    // Закрытое окно закрывать безопасно.
    view.close();
    expect(view.isOpen()).toBe(false);
  });

  it('the close button, a click on the backdrop and the browser closing the window (Esc) close it', () => {
    view.render(SETTINGS);

    view.open();
    element('tabs-title', HTMLElement).click();
    expect(view.isOpen()).toBe(true);
    element('tabs-close', HTMLButtonElement).click();
    expect(view.isOpen()).toBe(false);

    view.open();
    dialog.click();
    expect(view.isOpen()).toBe(false);

    view.open();
    dialog.close();
    expect(view.isOpen()).toBe(false);
  });

  it('a change of a box reports the tab id; a disabled box reports nothing', () => {
    const listener = vi.fn<(id: string) => void>();
    view.onToggle(listener);
    view.render(SETTINGS);

    boxes()[2]?.click();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('daily');

    boxes()[2]?.dispatchEvent(new Event('change'));
    expect(listener).toHaveBeenCalledTimes(2);

    view.render([{ id: 'schedule', title: 'Режим дня', hidden: false, locked: true }]);
    boxes()[0]?.click();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('after unsubscribing the boxes report nothing', () => {
    const listener = vi.fn<(id: string) => void>();
    view.onToggle(listener)();
    view.render(SETTINGS);

    boxes()[0]?.dispatchEvent(new Event('change'));

    expect(listener).not.toHaveBeenCalled();
  });
});
