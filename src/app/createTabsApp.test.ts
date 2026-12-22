import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { PageLocation } from '../services/pageLocation';
import type { TabDefinition } from '../ui/tabs';
import { createTabsApp } from './createTabsApp';

/** Строит разметку как в plan.html: три вкладки, первая («Режим дня») активна. */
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
  let location: PageLocation;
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

  beforeEach(() => {
    document.body.innerHTML = '';
    readTabMock = vi.fn<() => string | null>().mockReturnValue(null);
    replaceTabMock = vi.fn<(id: string) => void>();
    setTitleMock = vi.fn<(title: string) => void>();
    location = { readTab: readTabMock, replaceTab: replaceTabMock, setTitle: setTitleMock };
    definitions = makeDefinitions();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('start() without a tab in the address keeps «Режим дня» and sets its title', () => {
    createTabsApp({ definitions, location }).start();

    expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(true);
    expect(setTitleMock).toHaveBeenCalledTimes(1);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
    expect(replaceTabMock).not.toHaveBeenCalled();
  });

  it('start() with ?tab=todo opens «Задачи», sets its title and notifies onSwitch', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    readTabMock.mockReturnValue('todo');

    createTabsApp({ definitions, location, onSwitch }).start();

    expect(button('todo').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(false);
    expect(panel('schedule').hidden).toBe(true);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - todo');
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledWith('todo');
  });

  it('start() with an unknown tab in the address keeps «Режим дня»', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    readTabMock.mockReturnValue('nope');

    createTabsApp({ definitions, location, onSwitch }).start();

    expect(button('schedule').getAttribute('aria-selected')).toBe('true');
    expect(panel('todo').hidden).toBe(true);
    expect(setTitleMock).toHaveBeenCalledWith('homeFlow - schedule');
    expect(onSwitch).not.toHaveBeenCalled();
  });

  it('a click on a tab writes its id to the address and the title', () => {
    const onSwitch = vi.fn<(id: string) => void>();
    createTabsApp({ definitions, location, onSwitch }).start();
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
    createTabsApp({ definitions, location }).start();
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
    createTabsApp({ definitions, location, onSwitch }).start();
    replaceTabMock.mockClear();
    setTitleMock.mockClear();

    button('schedule').click();

    expect(replaceTabMock).not.toHaveBeenCalled();
    expect(setTitleMock).not.toHaveBeenCalled();
    expect(onSwitch).not.toHaveBeenCalled();
  });
});
