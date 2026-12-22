import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TabDefinition } from './tabs';
import { createTabs } from './tabs';

function press(key: string, target: HTMLButtonElement | undefined): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target?.dispatchEvent(event);
  return event;
}

/** Строит вкладку как в plan.html: кнопка role="tab" и её панель. */
function makeTab(id: string, active: boolean): TabDefinition {
  const button = document.createElement('button');
  button.id = `tab-${id}`;
  button.type = 'button';
  button.setAttribute('role', 'tab');
  button.setAttribute('aria-selected', active ? 'true' : 'false');
  const panel = document.createElement('section');
  panel.id = `panel-${id}`;
  panel.hidden = !active;
  document.body.append(button, panel);
  return { id, button, panel };
}

/** Строит разметку как в plan.html: первая вкладка («Режим дня») активна. */
function makeTabs(): readonly [TabDefinition, TabDefinition] {
  return [makeTab('schedule', true), makeTab('todo', false)];
}

/** Три вкладки: соседнюю можно скрыть, не задев активную. */
function makeThreeTabs(): readonly [TabDefinition, TabDefinition, TabDefinition] {
  return [makeTab('schedule', true), makeTab('todo', false), makeTab('shopping', false)];
}

describe('createTabs', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('initially the first tab is selected: aria-selected, tabindex and panel visibility', () => {
    const [schedule, todo] = makeTabs();

    const tabs = createTabs([schedule, todo]);

    expect(tabs.activeId()).toBe('schedule');
    expect(schedule.button.getAttribute('aria-selected')).toBe('true');
    expect(schedule.button.tabIndex).toBe(0);
    expect(schedule.panel.hidden).toBe(false);
    expect(todo.button.getAttribute('aria-selected')).toBe('false');
    expect(todo.button.tabIndex).toBe(-1);
    expect(todo.panel.hidden).toBe(true);
  });

  it('select("todo") switches aria-selected, tabindex and hidden', () => {
    const [schedule, todo] = makeTabs();
    const tabs = createTabs([schedule, todo]);

    tabs.select('todo');

    expect(tabs.activeId()).toBe('todo');
    expect(schedule.button.getAttribute('aria-selected')).toBe('false');
    expect(schedule.button.tabIndex).toBe(-1);
    expect(schedule.panel.hidden).toBe(true);
    expect(todo.button.getAttribute('aria-selected')).toBe('true');
    expect(todo.button.tabIndex).toBe(0);
    expect(todo.panel.hidden).toBe(false);
  });

  it('a click on the second tab selects it and onChange is called once with its id', () => {
    const [schedule, todo] = makeTabs();
    const onChange = vi.fn();
    createTabs([schedule, todo], onChange);

    todo.button.click();

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('todo');
  });

  it('onChange is not called for the already active tab or an unknown id', () => {
    const [schedule, todo] = makeTabs();
    const onChange = vi.fn();
    const tabs = createTabs([schedule, todo], onChange);

    tabs.select('schedule');
    schedule.button.click();
    tabs.select('nope');

    expect(onChange).not.toHaveBeenCalled();
    expect(tabs.activeId()).toBe('schedule');
    expect(todo.panel.hidden).toBe(true);
  });

  it('ArrowRight focuses and selects the next tab, ArrowLeft wraps around', () => {
    const [schedule, todo] = makeTabs();
    const onChange = vi.fn();
    createTabs([schedule, todo], onChange);

    press('ArrowRight', schedule.button);
    expect(todo.button.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(todo.button);

    press('ArrowLeft', todo.button);
    expect(schedule.button.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(schedule.button);

    press('ArrowLeft', schedule.button);
    expect(todo.button.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(todo.button);

    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('End selects the last tab and Home the first one', () => {
    const [schedule, todo] = makeTabs();
    createTabs([schedule, todo]);

    press('End', schedule.button);
    expect(todo.panel.hidden).toBe(false);
    expect(schedule.panel.hidden).toBe(true);

    press('Home', todo.button);
    expect(schedule.panel.hidden).toBe(false);
    expect(todo.panel.hidden).toBe(true);
  });

  it('other keys are left alone', () => {
    const [schedule, todo] = makeTabs();
    const onChange = vi.fn();
    createTabs([schedule, todo], onChange);

    const event = press('a', schedule.button);

    expect(event.defaultPrevented).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  describe('hidden tabs', () => {
    it('setHidden hides the button of the tab; the active tab and the other buttons are untouched', () => {
      const [schedule, todo, shopping] = makeThreeTabs();
      const tabs = createTabs([schedule, todo, shopping]);

      tabs.setHidden(['todo']);

      expect(todo.button.hidden).toBe(true);
      expect(schedule.button.hidden).toBe(false);
      expect(shopping.button.hidden).toBe(false);
      expect(tabs.activeId()).toBe('schedule');
      expect(schedule.panel.hidden).toBe(false);
    });

    it('a hidden tab is not opened — neither by select() nor by a click', () => {
      const [schedule, todo, shopping] = makeThreeTabs();
      const onChange = vi.fn();
      const tabs = createTabs([schedule, todo, shopping], onChange);
      tabs.setHidden(['shopping']);

      tabs.select('shopping');
      shopping.button.click();

      expect(tabs.activeId()).toBe('schedule');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('← → Home End skip hidden tabs', () => {
      const [schedule, todo, shopping] = makeThreeTabs();
      const tabs = createTabs([schedule, todo, shopping]);
      tabs.setHidden(['todo']);

      press('ArrowRight', schedule.button);
      expect(tabs.activeId()).toBe('shopping');
      expect(document.activeElement).toBe(shopping.button);

      press('Home', shopping.button);
      expect(tabs.activeId()).toBe('schedule');

      press('ArrowLeft', schedule.button);
      expect(tabs.activeId()).toBe('shopping');

      press('End', shopping.button);
      expect(tabs.activeId()).toBe('shopping');
    });

    it('hiding the active tab opens the first visible one and reports the switch', () => {
      const [schedule, todo, shopping] = makeThreeTabs();
      const onChange = vi.fn();
      const tabs = createTabs([schedule, todo, shopping], onChange);

      tabs.setHidden(['schedule']);

      expect(tabs.activeId()).toBe('todo');
      expect(schedule.button.hidden).toBe(true);
      expect(todo.button.getAttribute('aria-selected')).toBe('true');
      expect(todo.button.tabIndex).toBe(0);
      expect(schedule.panel.hidden).toBe(true);
      expect(todo.panel.hidden).toBe(false);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('todo');
    });

    it('showing the tab again restores its button and the keys reach it', () => {
      const [schedule, todo, shopping] = makeThreeTabs();
      const tabs = createTabs([schedule, todo, shopping]);
      tabs.setHidden(['todo']);

      tabs.setHidden([]);

      expect(todo.button.hidden).toBe(false);
      press('ArrowRight', schedule.button);
      expect(tabs.activeId()).toBe('todo');
    });

    it('a list hiding every tab is ignored', () => {
      const [schedule, todo, shopping] = makeThreeTabs();
      const onChange = vi.fn();
      const tabs = createTabs([schedule, todo, shopping], onChange);

      tabs.setHidden(['schedule', 'todo', 'shopping']);

      expect(schedule.button.hidden).toBe(false);
      expect(todo.button.hidden).toBe(false);
      expect(shopping.button.hidden).toBe(false);
      expect(tabs.activeId()).toBe('schedule');
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
