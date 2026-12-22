import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { TodoApp, TodoAppDependencies } from './createTodoApp';
import { CLEAR_CONFIRM_MESSAGE, createTodoApp } from './createTodoApp';
import type { Clock } from '../services/clock';
import type { TodoItem } from '../domain/todo';
import { parseTodos } from '../domain/todo';
import type { TodoView } from '../ui/todoView';
import { createTodoView } from '../ui/todoView';

class FakeClock implements Clock {
  current: Date;
  constructor(now?: Date) {
    this.current = now ?? new Date(2026, 11, 15, 12, 0, 0);
  }
  now() {
    return this.current;
  }
}

const NOW = new Date(2026, 11, 15, 12, 0, 0);
const DAY_MS = 86_400_000;

function makeItem(title: string, minutesOld = 0): TodoItem {
  return {
    check: false,
    title,
    dateStart: new Date(NOW.getTime() - minutesOld * 60_000).toISOString(),
    dateEnd: '',
  };
}

function makeFinished(title: string, daysAgo: number): TodoItem {
  return {
    check: true,
    title,
    dateStart: new Date(NOW.getTime() - daysAgo * DAY_MS - 3_600_000).toISOString(),
    dateEnd: new Date(NOW.getTime() - daysAgo * DAY_MS).toISOString(),
  };
}

describe('createTodoApp', () => {
  let clock: FakeClock;
  let storageLoadMock: Mock<() => string | null>;
  let storageSaveMock: Mock<(text: string) => boolean>;
  let viewRenderMock: Mock<(items: readonly TodoItem[]) => void>;
  let viewItemForMock: Mock<(target: EventTarget | null) => TodoItem | null>;
  let viewFocusCheckMock: Mock<(item: TodoItem) => void>;
  let viewSetStorageWarningMock: Mock<(visible: boolean) => void>;
  let confirmMock: Mock<(message: string) => boolean>;
  let input: HTMLInputElement;
  let addButton: HTMLButtonElement;
  let clearButton: HTMLButtonElement;
  let list: HTMLElement;
  let app: TodoApp;

  function makeDeps(overrides?: Partial<TodoAppDependencies>): TodoAppDependencies {
    const view: TodoView = {
      render: viewRenderMock,
      itemFor: viewItemForMock,
      focusCheck: viewFocusCheckMock,
      setStorageWarning: viewSetStorageWarningMock,
    };
    return {
      input,
      addButton,
      clearButton,
      list,
      storage: {
        load: storageLoadMock,
        save: storageSaveMock,
      },
      clock,
      confirmDialog: { confirm: confirmMock },
      view,
      ...overrides,
    };
  }

  function pressEnter(): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    return event;
  }

  function clickOn(target: EventTarget): void {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }

  function savedItems(): readonly TodoItem[] | null {
    const last = storageSaveMock.mock.calls[storageSaveMock.mock.calls.length - 1];
    return last === undefined ? null : parseTodos(last[0]);
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('input');
    addButton = document.createElement('button');
    clearButton = document.createElement('button');
    list = document.createElement('ul');
    document.body.append(input, addButton, list);
    clock = new FakeClock();
    storageLoadMock = vi.fn<() => string | null>().mockReturnValue(null);
    storageSaveMock = vi.fn<(text: string) => boolean>().mockReturnValue(true);
    viewRenderMock = vi.fn<(items: readonly TodoItem[]) => void>();
    viewItemForMock = vi.fn<(target: EventTarget | null) => TodoItem | null>().mockReturnValue(null);
    viewFocusCheckMock = vi.fn<(item: TodoItem) => void>();
    viewSetStorageWarningMock = vi.fn<(visible: boolean) => void>();
    confirmMock = vi.fn<(message: string) => boolean>().mockReturnValue(true);
    app = createTodoApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('start() renders the saved tasks in display order and does not save when nothing is pruned', () => {
    const older = makeItem('Старая', 60);
    const newer = makeItem('Новая', 1);
    const finished = makeFinished('Выполненная вчера', 1);
    storageLoadMock.mockReturnValue(JSON.stringify([older, finished, newer]));

    app.start();

    expect(app.items().map((item) => item.title)).toEqual(['Новая', 'Старая', 'Выполненная вчера']);
    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    expect(viewRenderMock.mock.calls[0]?.[0]).toEqual(app.items());
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewSetStorageWarningMock).not.toHaveBeenCalled();
  });

  it('start() deletes tasks finished more than 7 days ago and saves the pruned list', () => {
    const expired = makeFinished('Давняя', 8);
    const recent = makeFinished('Недавняя', 6);
    const active = makeItem('Активная', 5);
    storageLoadMock.mockReturnValue(JSON.stringify([expired, recent, active]));

    app.start();

    expect(app.items().map((item) => item.title)).toEqual(['Активная', 'Недавняя']);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(savedItems()).toEqual(app.items());
    expect(viewSetStorageWarningMock).toHaveBeenCalledWith(false);
  });

  it('start() with nothing saved or unreadable storage renders an empty list', () => {
    app.start();
    expect(app.items()).toEqual([]);
    expect(viewRenderMock).toHaveBeenCalledWith([]);
    app.stop();

    storageLoadMock.mockReturnValue('{not json');
    viewRenderMock.mockClear();
    app.start();
    expect(app.items()).toEqual([]);
    expect(viewRenderMock).toHaveBeenCalledWith([]);
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('add button: a non-empty title adds the task first, clears the input and saves it', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Старая', 60)]));
    app.start();
    storageSaveMock.mockClear();

    input.value = '  Купить молоко  ';
    addButton.click();

    expect(input.value).toBe('');
    expect(app.items().map((item) => item.title)).toEqual(['Купить молоко', 'Старая']);
    expect(app.items()[0]).toEqual({
      check: false,
      title: 'Купить молоко',
      dateStart: NOW.toISOString(),
      dateEnd: '',
    });
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(savedItems()).toEqual(app.items());
    expect(viewRenderMock).toHaveBeenLastCalledWith(app.items());
  });

  it('add button: empty or whitespace-only input adds nothing', () => {
    app.start();
    viewRenderMock.mockClear();

    input.value = '   ';
    addButton.click();
    input.value = '';
    addButton.click();

    expect(app.items()).toEqual([]);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('Enter in the input adds the task and prevents the default; other keys are ignored', () => {
    app.start();

    input.value = 'Первая';
    const enter = pressEnter();
    expect(enter.defaultPrevented).toBe(true);
    expect(app.items().map((item) => item.title)).toEqual(['Первая']);

    input.value = 'Вторая';
    const other = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    input.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    expect(app.items().map((item) => item.title)).toEqual(['Первая']);
    expect(input.value).toBe('Вторая');
  });

  it('a click on a check button marks the task done with dateEnd, moves it to the end and saves', () => {
    const first = makeItem('Первая', 1);
    const second = makeItem('Вторая', 30);
    storageLoadMock.mockReturnValue(JSON.stringify([first, second]));
    app.start();
    storageSaveMock.mockClear();
    const restored = app.items()[0];
    if (restored === undefined) {
      throw new Error('task not restored');
    }
    viewItemForMock.mockReturnValue(restored);

    clickOn(list);

    expect(app.items().map((item) => item.title)).toEqual(['Вторая', 'Первая']);
    expect(app.items()[1]).toEqual({ ...first, check: true, dateEnd: NOW.toISOString() });
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(savedItems()).toEqual(app.items());
    expect(viewRenderMock).toHaveBeenLastCalledWith(app.items());
    expect(viewFocusCheckMock).not.toHaveBeenCalled();
  });

  it('a click on the check button of a finished task unchecks it and clears dateEnd', () => {
    const finished = makeFinished('Выполненная', 1);
    storageLoadMock.mockReturnValue(JSON.stringify([finished]));
    app.start();
    storageSaveMock.mockClear();
    viewItemForMock.mockReturnValue(app.items()[0] ?? null);

    clickOn(list);

    expect(app.items()).toEqual([{ ...finished, check: false, dateEnd: '' }]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
  });

  it('when the check button had focus, focus moves to the new button of the toggled task', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая')]));
    app.start();
    const restored = app.items()[0];
    if (restored === undefined) {
      throw new Error('task not restored');
    }
    const button = document.createElement('button');
    list.append(button);
    button.focus();
    viewItemForMock.mockImplementation((target) => (target === button ? restored : null));

    clickOn(button);

    expect(app.items()[0]?.check).toBe(true);
    expect(viewFocusCheckMock).toHaveBeenCalledTimes(1);
    expect(viewFocusCheckMock).toHaveBeenCalledWith(app.items()[0]);
  });

  it('a click in the list outside task rows does nothing', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая')]));
    app.start();
    storageSaveMock.mockClear();
    viewItemForMock.mockReturnValue(null);

    clickOn(list);

    expect(app.items().map((item) => item.check)).toEqual([false]);
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('with the real view: a click on the task text or on the row itself toggles the task', () => {
    const storageWarning = document.createElement('p');
    document.body.append(storageWarning);
    const wired = createTodoApp(makeDeps({ view: createTodoView({ list, storageWarning, clearButton }) }));
    wired.start();
    input.value = 'Первая';
    pressEnter();
    // «Вторая» на минуту новее — после снятия отметки она вернётся в начало.
    clock.current = new Date(2026, 11, 15, 12, 0, 1, 0);
    input.value = 'Вторая';
    pressEnter();
    storageSaveMock.mockClear();

    const title = list.querySelector('.todo-title');
    if (title === null) {
      throw new Error('task rows not rendered');
    }
    clickOn(title);

    expect(wired.items().map((item) => [item.title, item.check])).toEqual([['Первая', false], ['Вторая', true]]);
    expect(list.children[1]?.className).toBe('todo done');
    expect(savedItems()).toEqual(wired.items());

    const doneRow = list.children[1];
    if (doneRow === undefined) {
      throw new Error('done row not rendered');
    }
    clickOn(doneRow);

    expect(wired.items().map((item) => [item.title, item.check])).toEqual([['Вторая', false], ['Первая', false]]);
    expect(list.querySelector('.done')).toBeNull();

    wired.stop();
  });

  it('clear button: after confirmation all tasks are removed, the empty list is saved and rendered', () => {
    const active = makeItem('Активная', 1);
    const finished = makeFinished('Выполненная', 1);
    storageLoadMock.mockReturnValue(JSON.stringify([finished, active]));
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    clearButton.click();

    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(confirmMock).toHaveBeenCalledWith(CLEAR_CONFIRM_MESSAGE);
    expect(app.items()).toEqual([]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(storageSaveMock.mock.calls[0]?.[0]).toBe('[]');
    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    expect(viewRenderMock).toHaveBeenCalledWith([]);
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(false);
  });

  it('clear button: without confirmation nothing is removed, saved or rendered', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая'), makeFinished('Выполненная', 1)]));
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    confirmMock.mockReturnValue(false);

    clearButton.click();

    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(app.items().map((item) => item.title)).toEqual(['Первая', 'Выполненная']);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('clear button: an empty list is not cleared — no confirmation, no save, no render', () => {
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    clearButton.click();

    expect(confirmMock).not.toHaveBeenCalled();
    expect(app.items()).toEqual([]);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('clear button: a failed save shows the storage warning; the list is still cleared', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая')]));
    app.start();
    storageSaveMock.mockReturnValue(false);

    clearButton.click();

    expect(app.items()).toEqual([]);
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(true);
  });

  it('with the real view: the clear button is disabled while the list is empty and enabled when there are tasks', () => {
    const storageWarning = document.createElement('p');
    const wired = createTodoApp(makeDeps({ view: createTodoView({ list, storageWarning, clearButton }) }));
    wired.start();
    expect(clearButton.disabled).toBe(true);

    input.value = 'Первая';
    pressEnter();
    expect(clearButton.disabled).toBe(false);

    clearButton.click();
    expect(wired.items()).toEqual([]);
    expect(clearButton.disabled).toBe(true);
    expect(list.children.length).toBe(0);

    wired.stop();
  });

  it('a single click (detail 1) toggles; the repeated click of a double-click (detail 2) is ignored', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая')]));
    app.start();
    storageSaveMock.mockClear();
    viewItemForMock.mockReturnValue(app.items()[0] ?? null);

    list.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(app.items()[0]?.check).toBe(true);

    viewItemForMock.mockClear();
    list.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
    expect(viewItemForMock).not.toHaveBeenCalled();
    expect(app.items()[0]?.check).toBe(true);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
  });

  it('a click that finishes selecting text inside the list is ignored; a selection elsewhere does not block', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая'), makeItem('Вторая', 1)]));
    app.start();
    storageSaveMock.mockClear();
    viewItemForMock.mockImplementation((target) => (target === list ? (app.items()[0] ?? null) : null));
    const selection = document.getSelection();
    if (selection === null) {
      throw new Error('selection unavailable');
    }
    const inside = document.createTextNode('выделенный текст');
    list.append(inside);

    selection.setBaseAndExtent(inside, 0, inside, 9);
    clickOn(list);
    expect(viewItemForMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();

    const outside = document.createTextNode('текст вне списка');
    document.body.append(outside);
    selection.setBaseAndExtent(outside, 0, outside, 5);
    clickOn(list);
    expect(app.items().map((item) => [item.title, item.check])).toEqual([['Вторая', false], ['Первая', true]]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);

    selection.removeAllRanges();
  });

  it('storage.save returning false → view.setStorageWarning(true); the next success → false', () => {
    app.start();
    storageSaveMock.mockReturnValue(false);

    input.value = 'Первая';
    addButton.click();
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(true);

    storageSaveMock.mockReturnValue(true);
    input.value = 'Вторая';
    addButton.click();
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(false);
  });

  it('stop(): the add button, Enter, list clicks and the clear button no longer change the list', () => {
    const first = makeItem('Первая', 1);
    storageLoadMock.mockReturnValue(JSON.stringify([first]));
    app.start();
    app.stop();
    viewRenderMock.mockClear();
    storageSaveMock.mockClear();

    input.value = 'Вторая';
    addButton.click();
    pressEnter();
    viewItemForMock.mockReturnValue(first);
    clickOn(list);
    clearButton.click();

    expect(app.items().map((item) => item.title)).toEqual(['Первая']);
    expect(viewRenderMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it('start() after stop() restores the list from storage again', () => {
    app.start();
    input.value = 'Первая';
    addButton.click();
    const savedText = storageSaveMock.mock.calls[0]?.[0] ?? null;
    app.stop();

    storageLoadMock.mockReturnValue(savedText);
    app.start();

    expect(app.items().map((item) => item.title)).toEqual(['Первая']);
    expect(viewRenderMock).toHaveBeenLastCalledWith(app.items());
  });

  it('calling start() twice does not duplicate subscriptions', () => {
    app.start();
    app.start();
    storageSaveMock.mockClear();

    input.value = 'Первая';
    addButton.click();

    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(app.items().map((item) => item.title)).toEqual(['Первая']);

    clearButton.click();
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(app.items()).toEqual([]);
  });

  it('items() returns the list in display order: unfinished newest first, finished at the bottom', () => {
    const older = makeItem('Старая', 120);
    const newer = makeItem('Новая', 10);
    const finished = makeFinished('Выполненная', 1);
    storageLoadMock.mockReturnValue(JSON.stringify([finished, older, newer]));

    app.start();
    expect(app.items().map((item) => item.title)).toEqual(['Новая', 'Старая', 'Выполненная']);

    const newest = app.items()[0];
    if (newest === undefined) {
      throw new Error('task not restored');
    }
    viewItemForMock.mockReturnValue(newest);
    clickOn(list);

    expect(app.items().map((item) => item.title)).toEqual(['Старая', 'Выполненная', 'Новая']);
    expect(app.items()[2]?.check).toBe(true);
  });
});
