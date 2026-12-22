import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { PageLocation } from '../services/pageLocation';
import type { HiddenTabsStorage, TabStorage } from '../services/storage';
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
  let hiddenSaveMock: Mock<(text: string) => boolean>;
  let location: PageLocation;
  let storage: TabStorage;
  let hiddenTabs: HiddenTabsStorage;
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

  /** Имитирует вкладки, скрытые при прошлом открытии страницы или загруженной конфигурацией. */
  function hide(...ids: string[]): void {
    hiddenTabs.save(JSON.stringify(ids));
    hiddenSaveMock.mockClear();
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    readTabMock = vi.fn<() => string | null>().mockReturnValue(null);
    replaceTabMock = vi.fn<(id: string) => void>();
    setTitleMock = vi.fn<(title: string) => void>();
    // Хранилища как настоящие: load возвращает то, что последним записал save.
    let stored: string | null = null;
    storageSaveMock = vi.fn<(text: string) => boolean>().mockImplementation((text) => {
      stored = text;
      return true;
    });
    storage = { load: () => stored, save: storageSaveMock };
    let hiddenStored: string | null = null;
    hiddenSaveMock = vi.fn<(text: string) => boolean>().mockImplementation((text) => {
      hiddenStored = text;
      return true;
    });
    hiddenTabs = { load: () => hiddenStored, save: hiddenSaveMock };
    location = { readTab: readTabMock, replaceTab: replaceTabMock, setTitle: setTitleMock };
    definitions = makeDefinitions();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('start() without a tab in the address or in the storage keeps «Режим дня» and sets its title', () => {
    createTabsApp({ definitions, location, storage, hiddenTabs }).start();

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

    createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();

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

    createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();

    expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(true);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
    expect(onSwitch).not.toHaveBeenCalled();
  });

  it('start() without a tab in the address opens the remembered tab like a usual switch', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    remember('shopping');

    createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();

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

    createTabsApp({ definitions, location, storage, hiddenTabs }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
    expect(panel('shopping').hidden).toBe(true);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(storageSaveMock).toHaveBeenCalledWith('todo');
  });

  it('start() with an unknown or empty tab in the address opens the remembered one', () => {
    remember('todo');
    readTabMock.mockReturnValue('nope');

    createTabsApp({ definitions, location, storage, hiddenTabs }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');

    readTabMock.mockReturnValue('');
    createTabsApp({ definitions, location, storage, hiddenTabs }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
  });

  it('a remembered tab that no longer exists is ignored: «Режим дня» stays and nothing is saved', () => {
    remember('notes');

    createTabsApp({ definitions, location, storage, hiddenTabs }).start();

    expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    expect(replaceTabMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('start() when the address names the already active tab switches nothing and saves nothing', () => {
    readTabMock.mockReturnValue('schedule');

    createTabsApp({ definitions, location, storage, hiddenTabs }).start();

    expect(replaceTabMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('a click on a tab writes its id to the address and the title', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();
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
    createTabsApp({ definitions, location, storage, hiddenTabs }).start();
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
    createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();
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
    createTabsApp({ definitions, location, storage, hiddenTabs }).start();
    storageSaveMock.mockClear();

    button('todo').click();

    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(storageSaveMock).toHaveBeenCalledWith('todo');

    press('End', button('todo'));

    expect(storageSaveMock).toHaveBeenLastCalledWith('shopping');
  });

  it('a failed save does not prevent the switch', () => {
    storageSaveMock.mockReturnValue(false);
    createTabsApp({ definitions, location, storage, hiddenTabs }).start();

    button('todo').click();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(false);
    expect(replaceTabMock).toHaveBeenCalledWith('todo');
    expect(storageSaveMock).toHaveBeenLastCalledWith('todo');
  });

  describe('hidden tabs', () => {
    it('the tabs stored as hidden are not shown at start; the others are, and nothing is written', () => {
      hide('todo');

      createTabsApp({ definitions, location, storage, hiddenTabs }).start();

      expect(button('todo').hidden).toBe(true);
      expect(button('schedule').hidden).toBe(false);
      expect(button('shopping').hidden).toBe(false);
      expect(button('schedule').getAttribute('aria-selected')).toBe('true');
      expect(hiddenSaveMock).not.toHaveBeenCalled();
    });

    it('a hidden tab named in the address and remembered does not open: the visible active tab stays', () => {
      const onSwitch = vi.fn<(id: string) => void>();
      hide('shopping');
      remember('shopping');
      readTabMock.mockReturnValue('shopping');

      createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();

      expect(button('schedule').getAttribute('aria-selected')).toBe('true');
      expect(panel('schedule').hidden).toBe(false);
      expect(replaceTabMock).not.toHaveBeenCalled();
      expect(storageSaveMock).not.toHaveBeenCalled();
      expect(onSwitch).not.toHaveBeenCalled();
      expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
    });

    it('a hidden tab named in the address gives way to the remembered one if it is visible', () => {
      hide('shopping');
      remember('todo');
      readTabMock.mockReturnValue('shopping');

      createTabsApp({ definitions, location, storage, hiddenTabs }).start();

      expect(button('todo').getAttribute('aria-selected')).toBe('true');
      expect(replaceTabMock).toHaveBeenCalledWith('todo');
      expect(storageSaveMock).toHaveBeenCalledWith('todo');
    });

    it('the default tab hidden: the first visible tab becomes active without being written anywhere', () => {
      const onSwitch = vi.fn<(id: string) => void>();
      hide('schedule');

      createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();

      expect(button('todo').getAttribute('aria-selected')).toBe('true');
      expect(panel('todo').hidden).toBe(false);
      expect(setTitleMock).toHaveBeenCalledWith('homeFlow - todo');
      expect(replaceTabMock).not.toHaveBeenCalled();
      expect(storageSaveMock).not.toHaveBeenCalled();
      expect(onSwitch).not.toHaveBeenCalled();
    });

    it('the default tab hidden and another tab in the address: it opens and is reported once', () => {
      const onSwitch = vi.fn<(id: string) => void>();
      hide('schedule');
      readTabMock.mockReturnValue('shopping');

      createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch }).start();

      expect(button('shopping').getAttribute('aria-selected')).toBe('true');
      expect(onSwitch).toHaveBeenCalledTimes(1);
      expect(onSwitch).toHaveBeenCalledWith('shopping');
      expect(replaceTabMock).toHaveBeenCalledTimes(1);
      expect(replaceTabMock).toHaveBeenCalledWith('shopping');
    });

    it('a stored list naming every tab, or one that is not valid JSON, hides nothing', () => {
      hide('schedule', 'todo', 'shopping');
      createTabsApp({ definitions, location, storage, hiddenTabs }).start();
      expect(button('schedule').hidden).toBe(false);
      expect(button('shopping').hidden).toBe(false);

      hiddenTabs.save('oops');
      createTabsApp({ definitions, location, storage, hiddenTabs }).start();
      expect(button('todo').hidden).toBe(false);
    });

    it('setTabHidden hides the tab, saves the list and leaves the active tab alone', () => {
      const app = createTabsApp({ definitions, location, storage, hiddenTabs });
      app.start();
      hiddenSaveMock.mockClear();

      app.setTabHidden('shopping', true);

      expect(button('shopping').hidden).toBe(true);
      expect(hiddenSaveMock).toHaveBeenCalledTimes(1);
      expect(hiddenSaveMock).toHaveBeenCalledWith('["shopping"]');
      expect(hiddenTabs.load()).toBe('["shopping"]');
      expect(app.hiddenTabs()).toEqual(['shopping']);
      expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    });

    it('hiddenTabs() lists the ids in the order of the switcher whatever the order of hiding', () => {
      const app = createTabsApp({ definitions, location, storage, hiddenTabs });
      app.start();

      app.setTabHidden('shopping', true);
      app.setTabHidden('schedule', true);

      expect(app.hiddenTabs()).toEqual(['schedule', 'shopping']);
    });

    it('hiding the active tab opens the first visible one like a usual switch', () => {
      const onSwitch = vi.fn<(id: string) => void>();
      const app = createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch });
      app.start();
      button('shopping').click();
      replaceTabMock.mockClear();
      setTitleMock.mockClear();
      storageSaveMock.mockClear();
      onSwitch.mockClear();

      app.setTabHidden('shopping', true);

      expect(button('schedule').getAttribute('aria-selected')).toBe('true');
      expect(panel('schedule').hidden).toBe(false);
      expect(panel('shopping').hidden).toBe(true);
      expect(replaceTabMock).toHaveBeenCalledWith('schedule');
      expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
      expect(storageSaveMock).toHaveBeenCalledWith('schedule');
      expect(onSwitch).toHaveBeenCalledTimes(1);
      expect(onSwitch).toHaveBeenCalledWith('schedule');
    });

    it('the last visible tab cannot be hidden: nothing changes and nothing is saved', () => {
      const app = createTabsApp({ definitions, location, storage, hiddenTabs });
      app.start();
      app.setTabHidden('todo', true);
      app.setTabHidden('shopping', true);
      hiddenSaveMock.mockClear();

      app.setTabHidden('schedule', true);

      expect(button('schedule').hidden).toBe(false);
      expect(button('schedule').getAttribute('aria-selected')).toBe('true');
      expect(app.hiddenTabs()).toEqual(['todo', 'shopping']);
      expect(hiddenSaveMock).not.toHaveBeenCalled();
    });

    it('showing a tab again saves the list without it; an unknown tab changes nothing', () => {
      const app = createTabsApp({ definitions, location, storage, hiddenTabs });
      app.start();
      app.setTabHidden('todo', true);
      hiddenSaveMock.mockClear();

      app.setTabHidden('notes', true);
      expect(hiddenSaveMock).not.toHaveBeenCalled();

      app.setTabHidden('todo', false);

      expect(button('todo').hidden).toBe(false);
      expect(hiddenSaveMock).toHaveBeenCalledWith('[]');
      expect(app.hiddenTabs()).toEqual([]);
    });

    it('a failed save does not prevent hiding the tab', () => {
      const app = createTabsApp({ definitions, location, storage, hiddenTabs });
      app.start();
      hiddenSaveMock.mockReturnValue(false);

      app.setTabHidden('todo', true);

      expect(button('todo').hidden).toBe(true);
      expect(hiddenSaveMock).toHaveBeenCalledWith('["todo"]');
    });

    it('refresh() re-reads the storage: a tab hidden by the loaded configuration is hidden', () => {
      const app = createTabsApp({ definitions, location, storage, hiddenTabs });
      app.start();

      hide('todo');
      app.refresh();

      expect(button('todo').hidden).toBe(true);
      expect(app.hiddenTabs()).toEqual(['todo']);
      expect(hiddenSaveMock).not.toHaveBeenCalled();
    });

    it('refresh() when the active tab became hidden opens the first visible one and reports the switch', () => {
      const onSwitch = vi.fn<(id: string) => void>();
      const app = createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch });
      app.start();
      button('shopping').click();
      replaceTabMock.mockClear();
      setTitleMock.mockClear();
      onSwitch.mockClear();

      hide('shopping');
      app.refresh();

      expect(button('schedule').getAttribute('aria-selected')).toBe('true');
      expect(replaceTabMock).toHaveBeenCalledWith('schedule');
      expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
      expect(onSwitch).toHaveBeenCalledTimes(1);
      expect(onSwitch).toHaveBeenCalledWith('schedule');
    });

    it('refresh() with an unchanged list switches nothing and saves nothing', () => {
      const onSwitch = vi.fn<(id: string) => void>();
      hide('todo');
      const app = createTabsApp({ definitions, location, storage, hiddenTabs, onSwitch });
      app.start();
      replaceTabMock.mockClear();
      storageSaveMock.mockClear();
      onSwitch.mockClear();

      app.refresh();

      expect(button('todo').hidden).toBe(true);
      expect(button('schedule').getAttribute('aria-selected')).toBe('true');
      expect(replaceTabMock).not.toHaveBeenCalled();
      expect(storageSaveMock).not.toHaveBeenCalled();
      expect(onSwitch).not.toHaveBeenCalled();
    });

    it('the keys skip a hidden tab in the page too', () => {
      hide('todo');
      createTabsApp({ definitions, location, storage, hiddenTabs }).start();
      replaceTabMock.mockClear();

      press('ArrowRight', button('schedule'));

      expect(button('shopping').getAttribute('aria-selected')).toBe('true');
      expect(replaceTabMock).toHaveBeenCalledWith('shopping');
    });
  });
});
