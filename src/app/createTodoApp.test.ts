import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { TodoApp, TodoAppDependencies } from './createTodoApp';
import { CLEAR_CONFIRM_MESSAGE, createDailyTodoApp, createTodoApp } from './createTodoApp';
import { createUndo } from './createUndo';
import type { Undo } from './createUndo';
import type { Ticker } from '../services/ticker';
import type { ToastMessage } from '../ui/toastView';
import type { Clock } from '../services/clock';
import type { TodoItem } from '../domain/todo';
import { parseTodos } from '../domain/todo';
import type { TodoView } from '../ui/todoView';
import { createTodoView } from '../ui/todoView';
import type { TabBadge } from '../ui/tabBadge';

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

/** Тикер без таймеров: срок отмены в этих тестах не выходит. */
class SilentTicker implements Ticker {
  schedule(): void {}
  cancel(): void {}
}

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
  let viewRenderMock: Mock<(items: readonly TodoItem[], now: Date) => void>;
  let viewUpdateAgesMock: Mock<(now: Date) => void>;
  let viewItemForMock: Mock<(target: EventTarget | null) => TodoItem | null>;
  let viewFocusCheckMock: Mock<(item: TodoItem) => void>;
  let viewCheckButtonForMock: Mock<(target: EventTarget | null) => HTMLButtonElement | null>;
  let viewPopCheckMock: Mock<(item: TodoItem) => void>;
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
      updateAges: viewUpdateAgesMock,
      itemFor: viewItemForMock,
      focusCheck: viewFocusCheckMock,
      checkButtonFor: viewCheckButtonForMock,
      popCheck: viewPopCheckMock,
      actionFor: () => null,
      isTitle: () => false,
      isEditing: () => false,
      beginEdit: () => undefined,
      endEdit: () => undefined,
      onEdit: () => undefined,
      onReorder: () => undefined,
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
    viewRenderMock = vi.fn<(items: readonly TodoItem[], now: Date) => void>();
    viewUpdateAgesMock = vi.fn<(now: Date) => void>();
    viewItemForMock = vi.fn<(target: EventTarget | null) => TodoItem | null>().mockReturnValue(null);
    viewFocusCheckMock = vi.fn<(item: TodoItem) => void>();
    viewCheckButtonForMock = vi.fn<(target: EventTarget | null) => HTMLButtonElement | null>().mockReturnValue(null);
    viewPopCheckMock = vi.fn<(item: TodoItem) => void>();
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

    expect(app.items().map((item) => item.title)).toEqual(['Старая', 'Новая', 'Выполненная вчера']);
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
    expect(viewRenderMock).toHaveBeenCalledWith([], expect.any(Date));
    app.stop();

    storageLoadMock.mockReturnValue('{not json');
    viewRenderMock.mockClear();
    app.start();
    expect(app.items()).toEqual([]);
    expect(viewRenderMock).toHaveBeenCalledWith([], expect.any(Date));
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
    expect(viewRenderMock).toHaveBeenLastCalledWith(app.items(), expect.any(Date));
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
    expect(viewRenderMock).toHaveBeenLastCalledWith(app.items(), expect.any(Date));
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

  it('a completed task is celebrated: the confetti bursts from the pressed check button and the new row pops', () => {
    const first = makeItem('Первая', 1);
    storageLoadMock.mockReturnValue(JSON.stringify([first, makeItem('Вторая', 30)]));
    const burst = vi.fn<(anchor: HTMLElement) => void>();
    const wired = createTodoApp(makeDeps({ confetti: { burst } }));
    wired.start();
    const restored = wired.items()[0];
    if (restored === undefined) {
      throw new Error('task not restored');
    }
    const button = document.createElement('button');
    list.append(button);
    viewItemForMock.mockReturnValue(restored);
    viewCheckButtonForMock.mockReturnValue(button);

    clickOn(button);

    expect(wired.items().map((item) => [item.title, item.check])).toEqual([['Вторая', false], ['Первая', true]]);
    expect(burst).toHaveBeenCalledTimes(1);
    expect(burst).toHaveBeenCalledWith(button);
    expect(viewCheckButtonForMock).toHaveBeenCalledWith(button);
    // Подпрыгивает кнопка-отметка строки выполненной задачи — на новом месте, в конце списка.
    expect(viewPopCheckMock).toHaveBeenCalledTimes(1);
    expect(viewPopCheckMock).toHaveBeenCalledWith(wired.items()[1]);

    wired.stop();
  });

  it('an unchecked task is not celebrated: no confetti and no pop', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeFinished('Выполненная', 1)]));
    const burst = vi.fn<(anchor: HTMLElement) => void>();
    const wired = createTodoApp(makeDeps({ confetti: { burst } }));
    wired.start();
    const restored = wired.items()[0] ?? null;
    const button = document.createElement('button');
    list.append(button);
    viewItemForMock.mockReturnValue(restored);
    viewCheckButtonForMock.mockReturnValue(button);

    clickOn(button);

    expect(wired.items()[0]?.check).toBe(false);
    expect(burst).not.toHaveBeenCalled();
    expect(viewPopCheckMock).not.toHaveBeenCalled();

    wired.stop();
  });

  it('without the pressed check button (no anchor) the task is completed quietly: no confetti, the row still pops', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая')]));
    const burst = vi.fn<(anchor: HTMLElement) => void>();
    const wired = createTodoApp(makeDeps({ confetti: { burst } }));
    wired.start();
    const restored = wired.items()[0];
    if (restored === undefined) {
      throw new Error('task not restored');
    }
    viewItemForMock.mockReturnValue(restored);
    viewCheckButtonForMock.mockReturnValue(null);

    clickOn(list);

    expect(wired.items()[0]?.check).toBe(true);
    expect(burst).not.toHaveBeenCalled();
    expect(viewPopCheckMock).toHaveBeenCalledTimes(1);

    wired.stop();
  });

  it('without the confetti dependency a completed task is only popped', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая')]));
    app.start();
    const restored = app.items()[0];
    if (restored === undefined) {
      throw new Error('task not restored');
    }
    viewItemForMock.mockReturnValue(restored);

    clickOn(list);

    expect(app.items()[0]?.check).toBe(true);
    expect(viewPopCheckMock).toHaveBeenCalledTimes(1);
  });

  it('with the real view: the salute starts from the check button of the clicked row while it is still in the document', () => {
    const storageWarning = document.createElement('p');
    document.body.append(storageWarning);
    let connectedAtBurst: boolean | undefined;
    const burst = vi.fn<(anchor: HTMLElement) => void>((anchor) => {
      connectedAtBurst = anchor.isConnected;
    });
    const wired = createTodoApp(makeDeps({ view: createTodoView({ list, storageWarning, clearButton }), confetti: { burst } }));
    wired.start();
    input.value = 'Первая';
    pressEnter();
    const pressed = list.querySelector('.todo-check');
    const title = list.querySelector('.todo-title');
    if (pressed === null || title === null) {
      throw new Error('row not rendered');
    }

    // Клик по названию — не по самой кнопке: салют всё равно вылетает из кнопки-отметки строки.
    clickOn(title);

    expect(wired.items()[0]?.check).toBe(true);
    expect(burst).toHaveBeenCalledTimes(1);
    expect(burst).toHaveBeenCalledWith(pressed);
    expect(connectedAtBurst).toBe(true);
    // После перерисовки строка выполненной задачи построена заново — на новом месте, с подпрыгнувшей кнопкой.
    expect(list.contains(pressed)).toBe(false);
    expect(list.querySelector('.todo.done .todo-check')?.classList.contains('todo-check-pop')).toBe(true);

    wired.stop();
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

    // Снятие отметки возвращает задачу в конец невыполненных (порядок массива).
    expect(wired.items().map((item) => [item.title, item.check])).toEqual([['Первая', false], ['Вторая', false]]);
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
    expect(viewRenderMock).toHaveBeenCalledWith([], expect.any(Date));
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
    expect(viewRenderMock).toHaveBeenLastCalledWith(app.items(), expect.any(Date));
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

  it('items() keeps the saved order of unfinished tasks, finished at the bottom', () => {
    const older = makeItem('Старая', 120);
    const newer = makeItem('Новая', 10);
    const finished = makeFinished('Выполненная', 1);
    storageLoadMock.mockReturnValue(JSON.stringify([finished, older, newer]));

    app.start();
    // Невыполленные сохраняют порядок массива (из хранилища): [Старая, Новая], выполненные — в конце.
    expect(app.items().map((item) => item.title)).toEqual(['Старая', 'Новая', 'Выполненная']);

    const first = app.items()[0];
    if (first === undefined) {
      throw new Error('task not restored');
    }
    viewItemForMock.mockReturnValue(first);
    clickOn(list);

    // Отмеченная задача уходит в конец; оставшиеся сохраняют порядок.
    expect(app.items().map((item) => item.title)).toEqual(['Новая', 'Выполненная', 'Старая']);
    expect(app.items()[2]?.check).toBe(true);
  });

  it('onReorder moves tasks: reorder listener calls moveTodo', () => {
    const storageWarning = document.createElement('p');
    document.body.append(storageWarning);
    const a = makeItem('A');
    const b = makeItem('B', 10);
    const c = makeItem('C', 20);
    storageLoadMock.mockReturnValue(JSON.stringify([a, b, c]));

    // Создаём настоящее представление и перехватываем onReorder через spy.
    const realView = createTodoView({ list, storageWarning, clearButton });
    const renderSpy = vi.spyOn(realView, 'render');
    const originalOnReorder = realView.onReorder;
    let capturedCallback: ((item: TodoItem, before: TodoItem | null) => void) | undefined;
    (realView as unknown as Record<string, unknown>).onReorder = (cb: (item: TodoItem, before: TodoItem | null) => void) => {
      capturedCallback = cb;
      originalOnReorder(cb);
    };

    const wired = createTodoApp(makeDeps({ view: realView }));
    wired.start();

    expect(wired.items().map((item) => item.title)).toEqual(['A', 'B', 'C']);
    const initialRenderCount = renderSpy.mock.calls.length;
    storageSaveMock.mockClear();

    // Используем объекты из внутреннего массива приложения (те же ссылки, что в moveTodo).
    const items = wired.items();
    const itemC = items[2];
    const itemB = items[1];
    if (itemC === undefined || itemB === undefined) {
      throw new Error('items not found');
    }

    // Симулируем вызов onReorder от sortableList: C ставится перед B.
    if (capturedCallback === undefined) {
      throw new Error('onReorder callback not captured');
    }
    capturedCallback(itemC, itemB);

    // moveTodo([A,B,C], C, B): rest=[A,B], insertIndex=1 → [A,C,B].
    expect(wired.items().map((item) => item.title)).toEqual(['A', 'C', 'B']);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(renderSpy).toHaveBeenCalledTimes(initialRenderCount + 1);
    wired.stop();
  });

  it('click on drag handle does not toggle the task', () => {
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая')]));
    app.start();
    storageSaveMock.mockClear();

    // actionFor на рукоятке → 'drag' → клик игнорируется.
    const actionFor = vi.fn<TodoView['actionFor']>().mockReturnValue('drag');
    const wired = createTodoApp(makeDeps({ view: { ...makeDeps().view, actionFor } }));
    wired.start();

    list.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(wired.items()[0]?.check).toBe(false);
    expect(storageSaveMock).not.toHaveBeenCalled();
    wired.stop();
  });

  describe('счётчик невыполненных задач на вкладке', () => {
    /** Числа, переданные счётчику, по порядку вызовов. */
    function countsOf(set: Mock<TabBadge['set']>): number[] {
      return set.mock.calls.map((call) => call[0]);
    }

    it('после start() счётчик получает число невыполненных задач — выполненные не считаются', () => {
      storageLoadMock.mockReturnValue(
        JSON.stringify([makeItem('Первая'), makeFinished('Готова', 1), makeItem('Вторая')]),
      );
      const set = vi.fn<TabBadge['set']>();
      const wired = createTodoApp(makeDeps({ badge: { set } }));

      wired.start();

      expect(countsOf(set)).toEqual([2]);
      wired.stop();
    });

    it('пустой список → 0; без зависимости badge приложение работает как прежде', () => {
      storageLoadMock.mockReturnValue(null);
      const set = vi.fn<TabBadge['set']>();
      const wired = createTodoApp(makeDeps({ badge: { set } }));
      wired.start();
      expect(countsOf(set)).toEqual([0]);
      wired.stop();

      expect(() => {
        app.start();
        input.value = 'Первая';
        pressEnter();
      }).not.toThrow();
      expect(app.items().length).toBe(1);
    });

    it('счётчик обновляется после каждого изменения: добавление, отметка, снятие отметки, очистка', () => {
      storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая'), makeItem('Вторая')]));
      const set = vi.fn<TabBadge['set']>();
      const wired = createTodoApp(makeDeps({ badge: { set } }));
      wired.start();
      expect(countsOf(set)).toEqual([2]);

      input.value = 'Третья';
      pressEnter();
      expect(countsOf(set).at(-1)).toBe(3);

      /** Клик по строке задачи — представление возвращает объект задачи из текущего списка. */
      const clickTask = (title: string): void => {
        const target = wired.items().find((item) => item.title === title) ?? null;
        viewItemForMock.mockReturnValue(target);
        clickOn(list);
      };

      clickTask('Третья');
      expect(countsOf(set).at(-1)).toBe(2);

      clickTask('Первая');
      expect(countsOf(set).at(-1)).toBe(1);

      clickTask('Третья');
      expect(countsOf(set).at(-1)).toBe(2);

      clearButton.click();
      expect(countsOf(set).at(-1)).toBe(0);
      expect(wired.items()).toEqual([]);

      // Всё это — один и тот же счётчик: каждое изменение — по одному вызову.
      expect(countsOf(set)).toEqual([2, 3, 2, 1, 2, 0]);
      wired.stop();
    });

    it('отмена очистки возвращает и число на счётчике', () => {
      storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Первая'), makeItem('Вторая')]));
      const undo = createUndo({ show: () => undefined, hide: () => undefined }, { ticker: new SilentTicker() });
      const set = vi.fn<TabBadge['set']>();
      const wired = createTodoApp(makeDeps({ badge: { set }, undo }));
      wired.start();
      clearButton.click();
      expect(countsOf(set).at(-1)).toBe(0);

      expect(undo.undo()).toBe(true);

      expect(countsOf(set).at(-1)).toBe(2);
      expect(wired.items().length).toBe(2);
      wired.stop();
    });
  });
});

describe('createTodoApp: undo', () => {
  let clock: FakeClock;
  let storageLoadMock: Mock<() => string | null>;
  let storageSaveMock: Mock<(text: string) => boolean>;
  let viewRenderMock: Mock<(items: readonly TodoItem[], now: Date) => void>;
  let viewUpdateAgesMock: Mock<(now: Date) => void>;
  let viewItemForMock: Mock<(target: EventTarget | null) => TodoItem | null>;
  let confirmMock: Mock<(message: string) => boolean>;
  let input: HTMLInputElement;
  let addButton: HTMLButtonElement;
  let clearButton: HTMLButtonElement;
  let list: HTMLElement;
  // Настоящая отмена с записывающим тостом: так проверяются и тексты, и срок действия.
  let toastShow: Mock<(message: ToastMessage) => void>;
  let undo: Undo;
  let app: TodoApp;
  /** Текст в хранилище: то, что вернёт load, — как в настоящем хранилище. */
  let storedText: string | null;

  function makeView(): TodoView {
    return {
      render: viewRenderMock,
      updateAges: viewUpdateAgesMock,
      itemFor: viewItemForMock,
      focusCheck: () => undefined,
      checkButtonFor: () => null,
      popCheck: () => undefined,
      actionFor: () => null,
      isTitle: () => false,
      isEditing: () => false,
      beginEdit: () => undefined,
      endEdit: () => undefined,
      onEdit: () => undefined,
      onReorder: () => undefined,
      setStorageWarning: () => undefined,
    };
  }

  function makeDeps(): TodoAppDependencies {
    return {
      input,
      addButton,
      clearButton,
      list,
      storage: { load: storageLoadMock, save: storageSaveMock },
      clock,
      confirmDialog: { confirm: confirmMock },
      view: makeView(),
    };
  }

  function startApp(withUndo: boolean): TodoApp {
    const deps = makeDeps();
    const created = createTodoApp(withUndo ? { ...deps, undo } : deps);
    created.start();
    return created;
  }

  function savedTitles(): string[] {
    const last = storageSaveMock.mock.calls[storageSaveMock.mock.calls.length - 1];
    const items = last === undefined ? null : parseTodos(last[0]);
    return items === null ? [] : items.map((item) => item.title);
  }

  /** Тексты тостов отмены в порядке показа. */
  function undoLabels(): string[] {
    return toastShow.mock.calls.map((call) => call[0].text);
  }

  /** Действие «Отменить» последнего тоста — как нажатие его кнопки. */
  function clickUndoAction(): void {
    toastShow.mock.calls.at(-1)?.[0].onAction?.();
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
    viewRenderMock = vi.fn<(items: readonly TodoItem[], now: Date) => void>();
    viewUpdateAgesMock = vi.fn<(now: Date) => void>();
    viewItemForMock = vi.fn<(target: EventTarget | null) => TodoItem | null>().mockReturnValue(null);
    confirmMock = vi.fn<(message: string) => boolean>().mockReturnValue(true);
    toastShow = vi.fn<(message: ToastMessage) => void>();
    undo = createUndo({ show: toastShow, hide: () => undefined }, { ticker: new SilentTicker() });
    storedText = JSON.stringify([makeItem('Первая'), makeItem('Вторая', 5)]);
    storageLoadMock.mockImplementation(() => storedText);
    storageSaveMock.mockImplementation((text) => {
      storedText = text;
      return true;
    });
    app = startApp(true);
  });

  afterEach(() => {
    app.stop();
  });

  it('the confirmation no longer says the action cannot be undone', () => {
    expect(CLEAR_CONFIRM_MESSAGE).toBe('Удалить все задачи?');
  });

  it('clearing the list offers undo; the toast button returns the previous tasks to the storage and the view', () => {
    const before = app.items();

    clearButton.click();

    expect(confirmMock).toHaveBeenCalledWith(CLEAR_CONFIRM_MESSAGE);
    expect(app.items()).toEqual([]);
    expect(savedTitles()).toEqual([]);
    expect(undoLabels()).toEqual(['Все задачи удалены']);
    expect(toastShow.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ actionLabel: 'Отменить', durationMs: 7000 }));

    clickUndoAction();

    expect(app.items()).toEqual(before);
    expect(savedTitles()).toEqual(['Первая', 'Вторая']);
    expect(viewRenderMock).toHaveBeenLastCalledWith(before, expect.any(Date));
    expect(undo.canUndo()).toBe(false);
  });

  it('a declined confirmation offers nothing to undo', () => {
    confirmMock.mockReturnValue(false);

    clearButton.click();

    expect(undoLabels()).toEqual([]);
    expect(app.items().length).toBe(2);
  });

  it('an empty list is not cleared and offers nothing to undo', () => {
    storedText = null;
    app.stop();
    app = startApp(true);

    clearButton.click();

    expect(confirmMock).not.toHaveBeenCalled();
    expect(undoLabels()).toEqual([]);
  });

  it('toggling a task is not offered for undo: it is undone by a second click', () => {
    viewItemForMock.mockReturnValue(app.items()[0] ?? null);

    list.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(app.items().find((item) => item.title === 'Первая')?.check).toBe(true);
    expect(undoLabels()).toEqual([]);
  });

  it('undo after a restart does nothing: the list was reloaded from the storage', () => {
    clearButton.click();
    app.stop();
    app = startApp(true);
    storageSaveMock.mockClear();

    clickUndoAction();

    expect(app.items()).toEqual([]);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(undo.undo()).toBe(false);
  });

  it('works without undo connected', () => {
    app.stop();
    app = startApp(false);

    clearButton.click();

    expect(app.items()).toEqual([]);
    expect(undoLabels()).toEqual([]);
  });

  it('the daily list is never cleared as a whole: a click on a clear button offers nothing to undo', () => {
    app.stop();
    const daily = createDailyTodoApp({
      ...makeDeps(),
      ticker: new SilentTicker(),
      undo,
    });
    daily.start();
    try {
      const before = daily.items();

      clearButton.click();

      expect(confirmMock).not.toHaveBeenCalled();
      expect(daily.items()).toEqual(before);
      expect(undoLabels()).toEqual([]);
    } finally {
      daily.stop();
    }
  });
});

describe('createTodoApp: подпись возраста', () => {
  let clock: FakeClock;
  let ticker: RecordingTicker;
  let storageLoadMock: Mock<() => string | null>;
  let storageSaveMock: Mock<(text: string) => boolean>;
  let viewRenderMock: Mock<(items: readonly TodoItem[], now: Date) => void>;
  let viewUpdateAgesMock: Mock<(now: Date) => void>;
  let viewItemForMock: Mock<(target: EventTarget | null) => TodoItem | null>;
  let viewFocusCheckMock: Mock<(item: TodoItem) => void>;
  let viewSetStorageWarningMock: Mock<(visible: boolean) => void>;
  let input: HTMLInputElement;
  let addButton: HTMLButtonElement;
  let list: HTMLElement;
  let app: TodoApp;

  class RecordingTicker implements Ticker {
    lastCallback: (() => void) | null = null;
    lastDelay: number | null = null;
    cancelCalls = 0;

    schedule(callback: () => void, delayMs: number) {
      this.lastCallback = callback;
      this.lastDelay = delayMs;
    }

    fire() {
      const callback = this.lastCallback;
      this.lastCallback = null;
      callback?.();
    }

    cancel() {
      this.cancelCalls++;
      this.lastCallback = null;
    }
  }

  function makeDeps(overrides?: Partial<TodoAppDependencies>): TodoAppDependencies {
    const view: TodoView = {
      render: viewRenderMock,
      updateAges: viewUpdateAgesMock,
      itemFor: viewItemForMock,
      focusCheck: viewFocusCheckMock,
      checkButtonFor: () => null,
      popCheck: () => undefined,
      actionFor: () => null,
      isTitle: () => false,
      isEditing: () => false,
      beginEdit: () => undefined,
      endEdit: () => undefined,
      onEdit: () => undefined,
      onReorder: () => undefined,
      setStorageWarning: viewSetStorageWarningMock,
    };
    return {
      input,
      addButton,
      list,
      storage: {
        load: storageLoadMock,
        save: storageSaveMock,
      },
      clock,
      ticker,
      view,
      ...overrides,
    };
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('input');
    addButton = document.createElement('button');
    list = document.createElement('ul');
    document.body.append(input, addButton, list);
    clock = new FakeClock();
    ticker = new RecordingTicker();
    storageLoadMock = vi.fn<() => string | null>().mockReturnValue(null);
    storageSaveMock = vi.fn<(text: string) => boolean>().mockReturnValue(true);
    viewRenderMock = vi.fn<(items: readonly TodoItem[], now: Date) => void>();
    viewUpdateAgesMock = vi.fn<(now: Date) => void>();
    viewItemForMock = vi.fn<(target: EventTarget | null) => TodoItem | null>().mockReturnValue(null);
    viewFocusCheckMock = vi.fn<(item: TodoItem) => void>();
    viewSetStorageWarningMock = vi.fn<(visible: boolean) => void>();
    app = createTodoApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('render получает текущее время часов: после app.start() второй аргумент первого вызова viewRenderMock — дата, равная clock.now()', () => {
    app.start();

    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    const calledWith = viewRenderMock.mock.calls[0];
    expect(calledWith?.[1]).not.toBeNull();
    expect(calledWith?.[1]?.getTime()).toBe(clock.now().getTime());
  });

  it('без тикера всё работает как раньше (никаких ошибок, updateAges не вызывается после start)', () => {
    app.start();

    expect(viewUpdateAgesMock).not.toHaveBeenCalled();
    app.stop();
  });

  it('задача создана за 30 с до NOW → после app.start() ticker.lastDelay === 30_100', () => {
    const item = makeItem('Первая', 0.5); // 30 секунд назад
    storageLoadMock.mockReturnValue(JSON.stringify([item]));

    app.start();

    expect(ticker.lastDelay).toBe(30_100);
  });

  it('новая задача добавляется через Enter в поле (dateStart = NOW) → ticker.lastDelay === 60_100', () => {
    app.start();
    storageSaveMock.mockClear();
    ticker.cancelCalls = 0;
    ticker.lastDelay = null;
    ticker.lastCallback = null;

    input.value = 'Новая задача';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(ticker.lastDelay).toBe(60_100);
  });

  it('пустой список → после start() ticker.lastCallback === null и ticker.cancelCalls === 1', () => {
    app.start();

    expect(ticker.lastCallback).toBeNull();
    expect(ticker.cancelCalls).toBe(1);
  });

  it('две задачи: 30 с назад и 90 минут назад → lastDelay === 30_100; только задача 90 минут назад → 1_800_100', () => {
    const item30s = makeItem('Быстрая', 0.5);
    const item90m = makeItem('Медленная', 90);
    storageLoadMock.mockReturnValue(JSON.stringify([item30s, item90m]));

    app.start();

    expect(ticker.lastDelay).toBe(30_100);

    // Только задача 90 минут назад.
    app.stop();
    storageLoadMock.mockClear();
    viewRenderMock.mockClear();
    viewUpdateAgesMock.mockClear();
    ticker.cancelCalls = 0;
    ticker.lastDelay = null;
    ticker.lastCallback = null;
    storageLoadMock.mockReturnValue(JSON.stringify([item90m]));
    app.start();

    expect(ticker.lastDelay).toBe(1_800_100);
  });

  it('задача с некорректной dateStart ("") единственная → cancel, без schedule; некорректная + задача 30 с назад → 30_100', () => {
    const badItem = { check: false, title: 'Плохая', dateStart: '', dateEnd: '' };
    storageLoadMock.mockReturnValue(JSON.stringify([badItem]));

    app.start();

    expect(ticker.lastCallback).toBeNull();
    expect(ticker.cancelCalls).toBe(1);

    // Некорректная + хорошая.
    app.stop();
    storageLoadMock.mockClear();
    viewRenderMock.mockClear();
    viewUpdateAgesMock.mockClear();
    ticker.cancelCalls = 0;
    ticker.lastDelay = null;
    ticker.lastCallback = null;
    storageLoadMock.mockReturnValue(JSON.stringify([badItem, makeItem('Хорошая', 0.5)]));
    app.start();

    expect(ticker.lastDelay).toBe(30_100);
  });

  it('выполненная задача (создана 30 с назад) единственная → cancel, без schedule: подписи у неё нет, ждать нечего; выполненная + невыполненная 30 с назад → 30_100', () => {
    const done = { ...makeItem('Выполненная', 0.5), check: true, dateEnd: NOW.toISOString() };
    storageLoadMock.mockReturnValue(JSON.stringify([done]));

    app.start();

    expect(ticker.lastCallback).toBeNull();
    expect(ticker.cancelCalls).toBe(1);

    // Выполненная + невыполненная.
    app.stop();
    storageLoadMock.mockClear();
    viewRenderMock.mockClear();
    viewUpdateAgesMock.mockClear();
    ticker.cancelCalls = 0;
    ticker.lastDelay = null;
    ticker.lastCallback = null;
    storageLoadMock.mockReturnValue(JSON.stringify([makeItem('Невыполненная', 0.5), done]));
    app.start();

    expect(ticker.lastDelay).toBe(30_100);
  });

  it('срабатывание по возрасту: задача добавлена (NOW), clock.current сдвинут на +1 минуту, ticker.fire() → viewUpdateAgesMock вызван один раз с датой, равной clock.now(); storageSaveMock НЕ вызывался; после fire ticker.lastDelay === 60_100; viewRenderMock не вызывался заново', () => {
    const item = makeItem('Первая', 0); // NOW
    storageLoadMock.mockReturnValue(JSON.stringify([item]));

    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    viewUpdateAgesMock.mockClear();

    // Сдвигаем часы на +1 минуту.
    clock.current = new Date(NOW.getTime() + 60_000);
    ticker.fire();

    expect(viewUpdateAgesMock).toHaveBeenCalledTimes(1);
    expect(viewUpdateAgesMock).toHaveBeenCalledWith(clock.now());
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
    expect(ticker.lastDelay).toBe(60_100);
  });

  it('app.stop() → ticker.cancelCalls увеличился на 1', () => {
    const item = makeItem('Первая', 0);
    storageLoadMock.mockReturnValue(JSON.stringify([item]));

    app.start();
    const cancelBefore = ticker.cancelCalls;

    app.stop();

    expect(ticker.cancelCalls).toBe(cancelBefore + 1);
  });
});

describe('createTodoApp: delete and edit with the real view', () => {
  let clock: FakeClock;
  let storedText: string | null;
  let input: HTMLInputElement;
  let addButton: HTMLButtonElement;
  let clearButton: HTMLButtonElement;
  let list: HTMLElement;
  let storageWarning: HTMLElement;
  let toastShow: Mock<(message: ToastMessage) => void>;
  let undo: Undo;
  let app: TodoApp;

  function row(index: number): Element | undefined {
    return list.children[index];
  }

  /** Кнопка действия строки по классу — как её видит пользователь. */
  function button(index: number, className: 'todo-edit-button' | 'todo-delete-button'): HTMLButtonElement {
    const found = row(index)?.querySelector<HTMLButtonElement>(`.${className}`);
    if (found === null || found === undefined) {
      throw new Error(`в строке ${index} нет кнопки .${className}`);
    }
    return found;
  }

  function editInput(index: number): HTMLInputElement {
    const found = row(index)?.querySelector<HTMLInputElement>('.todo-edit');
    if (found === null || found === undefined) {
      throw new Error(`в строке ${index} нет поля правки`);
    }
    return found;
  }

  function click(target: Element, detail = 1): void {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  }

  function doubleClick(target: Element): void {
    target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }));
  }

  function key(target: Element, key: string): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  function savedTitles(): string[] {
    const items = storedText === null ? null : parseTodos(storedText);
    return items === null ? [] : items.map((item) => item.title);
  }

  function undoLabels(): string[] {
    return toastShow.mock.calls.map((call) => call[0].text);
  }

  function startApp(): TodoApp {
    // Новое представление строит строки заново: строки прежнего убираются, как при перезагрузке страницы.
    list.replaceChildren();
    const created = createTodoApp({
      input,
      addButton,
      clearButton,
      list,
      storage: {
        load: () => storedText,
        save: (text) => {
          storedText = text;
          return true;
        },
      },
      clock,
      confirmDialog: { confirm: () => true },
      undo,
      view: createTodoView({ list, storageWarning, clearButton }),
    });
    created.start();
    return created;
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('input');
    addButton = document.createElement('button');
    clearButton = document.createElement('button');
    list = document.createElement('ul');
    storageWarning = document.createElement('p');
    document.body.append(input, addButton, clearButton, list, storageWarning);
    clock = new FakeClock();
    storedText = JSON.stringify([makeItem('Первая'), makeItem('Вторая', 1), makeItem('Третья', 2)]);
    toastShow = vi.fn<(message: ToastMessage) => void>();
    undo = createUndo({ show: toastShow, hide: () => undefined }, { ticker: new SilentTicker() });
    app = startApp();
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('each row has the edit and delete buttons; a click on «Удалить» removes only that task', () => {
    // Блок действий невыполненной задачи: рукоятка, «Изменить», «Удалить».
    expect(row(0)?.querySelectorAll('.todo-action').length).toBe(3);
    expect(row(0)?.querySelectorAll('.todo-edit-button, .todo-delete-button').length).toBe(2);

    click(button(1, 'todo-delete-button'));

    expect(app.items().map((item) => item.title)).toEqual(['Первая', 'Третья']);
    expect(savedTitles()).toEqual(['Первая', 'Третья']);
    expect([...list.querySelectorAll('.todo')].length).toBe(2);
  });

  it('deleting is offered for undo with the task title; undo returns the task to its place', () => {
    click(button(0, 'todo-delete-button'));

    expect(undoLabels()).toEqual(['Удалена задача: Первая']);

    toastShow.mock.calls.at(-1)?.[0].onAction?.();

    expect(app.items().map((item) => item.title)).toEqual(['Первая', 'Вторая', 'Третья']);
    expect(savedTitles()).toEqual(['Первая', 'Вторая', 'Третья']);
  });

  it('after a delete the focus moves to the check button of the next row', () => {
    const deleteButton = button(0, 'todo-delete-button');
    deleteButton.focus();

    click(deleteButton);

    expect(document.activeElement).toBe(row(0)?.querySelector('.todo-check'));
  });

  it('after deleting the last row the focus moves to the previous one', () => {
    const deleteButton = button(2, 'todo-delete-button');
    deleteButton.focus();

    click(deleteButton);

    expect(document.activeElement).toBe(row(1)?.querySelector('.todo-check'));
  });

  it('after deleting the only task the focus goes to the input field', () => {
    storedText = JSON.stringify([makeItem('Единственная')]);
    app.stop();
    app = startApp();
    const deleteButton = button(0, 'todo-delete-button');
    deleteButton.focus();

    click(deleteButton);

    expect(document.activeElement).toBe(input);
    expect(list.children.length).toBe(0);
  });

  it('a delete button works even for the repeated click of a double-click', () => {
    click(button(0, 'todo-delete-button'), 2);

    expect(app.items().length).toBe(2);
  });

  it('«Изменить» opens the edit field with the title; Enter saves the new title', () => {
    click(button(1, 'todo-edit-button'));
    const field = editInput(1);
    expect(field.value).toBe('Вторая');
    expect(document.activeElement).toBe(field);

    field.value = '  Вторая (правка)  ';
    key(field, 'Enter');

    expect(app.items().map((item) => item.title)).toEqual(['Первая', 'Вторая (правка)', 'Третья']);
    expect(savedTitles()).toEqual(['Первая', 'Вторая (правка)', 'Третья']);
    expect(list.querySelector('.todo-edit')).toBeNull();
    expect(row(1)?.querySelector('.todo-title')?.textContent).toBe('Вторая (правка)');
    expect(document.activeElement).toBe(row(1)?.querySelector('.todo-check'));
    // Правка — не разрушительное действие: отмены не предлагается.
    expect(undoLabels()).toEqual([]);
  });

  it('Escape in the edit field cancels: the title stays as it was', () => {
    click(button(0, 'todo-edit-button'));
    const field = editInput(0);
    field.value = 'Не сохранится';

    key(field, 'Escape');

    expect(app.items()[0]?.title).toBe('Первая');
    expect(savedTitles()).toEqual(['Первая', 'Вторая', 'Третья']);
    expect(list.querySelector('.todo-edit')).toBeNull();
  });

  it('leaving the edit field saves the new title', () => {
    click(button(0, 'todo-edit-button'));
    const field = editInput(0);
    field.value = 'Сохранённая';

    field.dispatchEvent(new Event('blur'));

    expect(app.items()[0]?.title).toBe('Сохранённая');
    expect(savedTitles()).toEqual(['Сохранённая', 'Вторая', 'Третья']);
  });

  it('an emptied title in the edit field keeps the former one', () => {
    click(button(0, 'todo-edit-button'));
    const field = editInput(0);
    field.value = '   ';

    key(field, 'Enter');

    expect(app.items()[0]?.title).toBe('Первая');
    expect(list.querySelector('.todo-edit')).toBeNull();
  });

  it('a double-click on the title opens the edit field', () => {
    const title = row(0)?.querySelector('.todo-title');
    if (title === null || title === undefined) {
      throw new Error('строка не отрисована');
    }

    doubleClick(title);

    expect(list.querySelector('.todo-edit')).not.toBeNull();
    expect(app.items()[0]?.check).toBe(false);
  });

  it('a double-click outside the title does not open the edit field', () => {
    doubleClick(row(0)?.querySelector('.todo-check') ?? list);

    expect(list.querySelector('.todo-edit')).toBeNull();
  });

  it('while editing, a click on the row does not toggle the task', () => {
    click(button(0, 'todo-edit-button'));

    click(row(0) ?? list);

    expect(app.items()[0]?.check).toBe(false);
    expect(list.querySelector('.todo-edit')).not.toBeNull();
  });

  it('the daily list edits and deletes the same way', () => {
    app.stop();
    const daily = createDailyTodoApp({
      input,
      addButton,
      clearButton,
      list,
      storage: {
        load: () => storedText,
        save: (text) => {
          storedText = text;
          return true;
        },
      },
      clock,
      confirmDialog: { confirm: () => true },
      ticker: new SilentTicker(),
      undo,
      view: createTodoView({ list, storageWarning, clearButton }),
    });
    list.replaceChildren();
    daily.start();
    try {
      click(button(0, 'todo-delete-button'));
      click(button(0, 'todo-edit-button'));
      const field = editInput(0);
      field.value = 'Вторая (правка)';
      key(field, 'Enter');

      expect(daily.items().map((item) => item.title)).toEqual(['Вторая (правка)', 'Третья']);
      expect(undoLabels()).toEqual(['Удалена задача: Первая']);
    } finally {
      daily.stop();
    }
  });
});
