import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { PageLocation } from '../services/pageLocation';
import type { TabStorage } from '../services/storage';
import type { TabDefinition } from '../ui/tabs';
import { createTabsApp } from './createTabsApp';

/** Строит разметку как в plan.html: несколько вкладок, первая («Режим дня») активна. */
function makeDefinitions(): readonly TabDefinition[] {
  return ['schedule', 'todo', 'shopping'].map((id, index) => {
    const button = document.createElement('button');
    button.id = `tab-${id}`;
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
    const panel = document.createElement('section');
    panel.id = `panel-${id}`;
    panel.hidden = index !== 0;
    document.body.append(button, panel);
    return { id, button, panel };
  });
}

function press(key: string, target: HTMLButtonElement | undefined): void {
  target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('createTabsApp', () => {
  let readTabMock: Mock<() => string | null>;
  let replaceTabMock: Mock<(id: string) => void>;
  let setTitleMock: Mock<(title: string) => void>;
  let storageSaveMock: Mock<(text: string) => boolean>;
  let location: PageLocation;
  let storage: TabStorage;
  let definitions: readonly TabDefinition[];

  /** Кнопка вкладки по id. */
  function button(id: string): HTMLButtonElement {
    const tab = definitions.find((definition) => definition.id === id);
    if (tab === undefined) {
      throw new Error(`вкладка «${id}» не создана`);
    }
    return tab.button;
  }

  /** Панель вкладки по id. */
  function panel(id: string): HTMLElement {
    const tab = definitions.find((definition) => definition.id === id);
    if (tab === undefined) {
      throw new Error(`вкладка «${id}» не создана`);
    }
    return tab.panel;
  }

  /** Имитирует вкладку, запомненную при прошлом открытии страницы. */
  function remember(id: string): void {
    storage.save(id);
    storageSaveMock.mockClear();
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    readTabMock = vi.fn<() => string | null>().mockReturnValue(null);
    replaceTabMock = vi.fn<(id: string) => void>();
    setTitleMock = vi.fn<(title: string) => void>();
    // Хранилище как настоящее: load возвращает то, что последним записал save.
    let stored: string | null = null;
    storageSaveMock = vi.fn<(text: string) => boolean>().mockImplementation((text) => {
      stored = text;
      return true;
    });
    storage = { load: () => stored, save: storageSaveMock };
    location = { readTab: readTabMock, replaceTab: replaceTabMock, setTitle: setTitleMock };
    definitions = makeDefinitions();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('start() without a tab in the address or in the storage keeps «Режим дня» and sets its title', () => {
    createTabsApp({ definitions, location, storage }).start();

    expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(true);
    expect(setTitleMock).toHaveBeenCalledTimes(1);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
    expect(replaceTabMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('start() with ?tab=todo opens «Задачи», sets its title and notifies onSwitch', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    readTabMock.mockReturnValue('todo');

    createTabsApp({ definitions, location, storage, onSwitch }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(false);
    expect(panel('schedule').hidden).toBe(true);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - todo');
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledWith('todo');
    // Открытая по адресу вкладка становится запомненной.
    expect(storageSaveMock).toHaveBeenCalledWith('todo');
  });

  it('start() with an unknown tab in the address and nothing remembered keeps «Режим дня»', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    readTabMock.mockReturnValue('nope');

    createTabsApp({ definitions, location, storage, onSwitch }).start();

    expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(true);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
    expect(onSwitch).not.toHaveBeenCalled();
  });

  it('start() without a tab in the address opens the remembered tab like a usual switch', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    remember('shopping');

    createTabsApp({ definitions, location, storage, onSwitch }).start();

    expect(button('shopping').getAttribute('aria-selected')).toBe('true');
    expect(panel('shopping').hidden).toBe(false);
    expect(panel('schedule').hidden).toBe(true);
    expect(replaceTabMock).toHaveBeenCalledWith('shopping');
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - shopping');
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledWith('shopping');
    expect(storageSaveMock).toHaveBeenCalledWith('shopping');
  });

  it('the tab from the address wins over the remembered one and is remembered instead', () => {
    remember('shopping');
    readTabMock.mockReturnValue('todo');

    createTabsApp({ definitions, location, storage }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
    expect(panel('shopping').hidden).toBe(true);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(storageSaveMock).toHaveBeenCalledWith('todo');
  });

  it('start() with an unknown or empty tab in the address opens the remembered one', () => {
    remember('todo');
    readTabMock.mockReturnValue('nope');

    createTabsApp({ definitions, location, storage }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');

    readTabMock.mockReturnValue('');
    createTabsApp({ definitions, location, storage }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
  });

  it('a remembered tab that no longer exists is ignored: «Режим дня» stays and nothing is saved', () => {
    remember('notes');

    createTabsApp({ definitions, location, storage }).start();

    expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    expect(replaceTabMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('start() when the address names the already active tab switches nothing and saves nothing', () => {
    readTabMock.mockReturnValue('schedule');

    createTabsApp({ definitions, location, storage }).start();

    expect(replaceTabMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('a click on a tab writes its id to the address and the title', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    createTabsApp({ definitions, location, storage, onSwitch }).start();
    replaceTabMock.mockClear();
    setTitleMock.mockClear();

    button('todo').click();

    expect(replaceTabMock).toHaveBeenCalledTimes(1);
    expect(replaceTabMock).toHaveBeenCalledWith('todo');
    expect(setTitleMock).toHaveBeenCalledTimes(1);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - todo');
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledWith('todo');

    button('shopping').click();

    expect(replaceTabMock).toHaveBeenLastCalledWith('shopping');
    expect(setTitleMock).toHaveBeenLastCalledWith('homeFlow - shopping');
  });

  it('ArrowRight and End switch the tab and write it to the address too', () => {
    createTabsApp({ definitions, location, storage }).start();
    replaceTabMock.mockClear();
    setTitleMock.mockClear();

    press('ArrowRight', button('schedule'));

    expect(replaceTabMock).toHaveBeenLastCalledWith('todo');
    expect(setTitleMock).toHaveBeenLastCalledWith('homeFlow - todo');

    press('End', button('todo'));

    expect(replaceTabMock).toHaveBeenLastCalledWith('shopping');
    expect(setTitleMock).toHaveBeenLastCalledWith('homeFlow - shopping');
    expect(replaceTabMock).toHaveBeenCalledTimes(2);
  });

  it('a click on the already active tab writes nothing', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    createTabsApp({ definitions, location, storage, onSwitch }).start();
    replaceTabMock.mockClear();
    setTitleMock.mockClear();
    storageSaveMock.mockClear();

    button('schedule').click();

    expect(replaceTabMock).not.toHaveBeenCalled();
    expect(setTitleMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(onSwitch).not.toHaveBeenCalled();
  });

  it('every switch is remembered: the storage receives the id of the opened tab', () => {
    createTabsApp({ definitions, location, storage }).start();
    storageSaveMock.mockClear();

    button('todo').click();

    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(storageSaveMock).toHaveBeenCalledWith('todo');

    press('End', button('todo'));

    expect(storageSaveMock).toHaveBeenLastCalledWith('shopping');
  });

  it('a failed save does not prevent the switch', () => {
    storageSaveMock.mockReturnValue(false);
    createTabsApp({ definitions, location, storage }).start();

    button('todo').click();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(false);
    expect(replaceTabMock).toHaveBeenCalledWith('todo');
    expect(storageSaveMock).toHaveBeenLastCalledWith('todo');
  });
});
